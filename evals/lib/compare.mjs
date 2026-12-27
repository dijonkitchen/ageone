// Paired comparison of two sets of results (two models, or one model before and after a change), case by case,
// and the gate a role change must pass. The method is the one in evals/README.md#tuning:
// - pass rate: each case's pass rate over its repetitions, paired by case, and an exact two-sided sign-flip test
//   over the per-case differences (a seeded Monte Carlo above MAX_EXACT non-zero differences);
// - cost per passed task: each side's mean cost per case summed over its pass rates summed, and the ratio B / A
//   with a 95% bootstrap interval of cases resampled together for both sides.
// The experiment pages use the same test to call a variant better (bestVariant).
// See specs/SPEC-2026-11-23-eval-gate.md.

export const ALPHA = 0.05;
export const MAX_EXACT = 20;
export const MONTE_CARLO = 100_000;
export const BOOTSTRAP = 10_000;
const EPS = 1e-9;

// Deterministic, so the same results always print the same numbers.
export function rng(seed = 42) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Per case: pass rate and mean cost over its repetitions. cost is null when any repetition has no cost.
export function byCase(records) {
  const cases = new Map();
  for (const r of records) {
    if (!cases.has(r.case)) cases.set(r.case, { case: r.case, split: r.split ?? "train", passes: [], costs: [] });
    const c = cases.get(r.case);
    c.passes.push(r.pass ? 1 : 0);
    c.costs.push(typeof r.cost_usd === "number" ? r.cost_usd : null);
  }
  const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
  return new Map([...cases].map(([id, c]) => [id, {
    case: id, split: c.split, reps: c.passes.length, rate: mean(c.passes),
    cost: c.costs.includes(null) ? null : mean(c.costs),
  }]));
}

// Two-sided sign-flip p-value for the mean of paired differences. Zero differences can't change sign, so only
// the non-zero ones are flipped: exactly over all 2^n assignments up to MAX_EXACT of them, else by Monte Carlo.
export function signFlipP(diffs, { seed = 42 } = {}) {
  const d = diffs.filter((x) => Math.abs(x) > EPS);
  const n = d.length;
  if (!n) return { p: 1, nonZero: 0, exact: true };
  const observed = Math.abs(d.reduce((a, b) => a + b, 0));
  if (n <= MAX_EXACT) {
    let extreme = 0;
    const total = 2 ** n;
    for (let mask = 0; mask < total; mask++) {
      let s = 0;
      for (let i = 0; i < n; i++) s += mask & (1 << i) ? -d[i] : d[i];
      if (Math.abs(s) >= observed - EPS) extreme++;
    }
    return { p: extreme / total, nonZero: n, exact: true };
  }
  const rand = rng(seed);
  let extreme = 0;
  for (let k = 0; k < MONTE_CARLO; k++) {
    let s = 0;
    for (const x of d) s += rand() < 0.5 ? -x : x;
    if (Math.abs(s) >= observed - EPS) extreme++;
  }
  return { p: (extreme + 1) / (MONTE_CARLO + 1), nonZero: n, exact: false };
}

// Cost per passed task over a list of cases (repeats allowed, for the bootstrap): total mean cost over total
// pass rate, so each case weighs the same whatever its repetitions. Null without cost or without a pass.
export function costPerPass(cases) {
  if (cases.some((c) => c.cost === null)) return null;
  const passes = cases.reduce((a, c) => a + c.rate, 0);
  return passes > 0 ? cases.reduce((a, c) => a + c.cost, 0) / passes : null;
}

const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];

// The comparison of B against A over the cases both have, for one split (or all of them).
export function compareCases(a, b, { split = null, seed = 42 } = {}) {
  const inSplit = (c) => !split || c.split === split;
  const ids = [...a.keys()].filter((id) => b.has(id) && inSplit(a.get(id))).sort();
  const pairs = ids.map((id) => [a.get(id), b.get(id)]);
  const diffs = pairs.map(([x, y]) => y.rate - x.rate);
  const rateA = pairs.length ? pairs.reduce((s, [x]) => s + x.rate, 0) / pairs.length : null;
  const rateB = pairs.length ? pairs.reduce((s, [, y]) => s + y.rate, 0) / pairs.length : null;
  const test = signFlipP(diffs, { seed });
  const pass = {
    a: rateA, b: rateB, diff: pairs.length ? rateB - rateA : null, p: test.p, nonZero: test.nonZero, exact: test.exact,
    // Below 6 non-zero differences the smallest possible p is 2 / 2^5 = 0.0625, so nothing can be significant.
    verdict: test.nonZero < 6 ? "too few" : test.p >= ALPHA ? "none" : rateB > rateA ? "B" : "A",
  };

  const cppA = costPerPass(pairs.map(([x]) => x));
  const cppB = costPerPass(pairs.map(([, y]) => y));
  const cost = { a: cppA, b: cppB, ratio: cppA && cppB !== null ? cppB / cppA : null, low: null, high: null, verdict: "n/a" };
  if (cost.ratio !== null) {
    const rand = rng(seed);
    const ratios = [];
    for (let k = 0; k < BOOTSTRAP; k++) {
      const sample = pairs.map(() => pairs[Math.floor(rand() * pairs.length)]);
      const ca = costPerPass(sample.map(([x]) => x));
      const cb = costPerPass(sample.map(([, y]) => y));
      if (ca && cb !== null) ratios.push(cb / ca);
    }
    ratios.sort((x, y) => x - y);
    cost.low = quantile(ratios, 0.025);
    cost.high = quantile(ratios, 0.975);
    cost.verdict = cost.high < 1 ? "B" : cost.low > 1 ? "A" : "none";
  }
  return { split: split ?? "all", cases: pairs.length, pass, cost };
}

// Whether the two sides were asked and graded alike, by the case_hash evals/run records: the paired cases whose runs
// carry more than one hash, and how many have a run from before hashes were recorded.
export function caseVersions(recordsA, recordsB) {
  const seen = new Map();
  for (const [side, records] of [["a", recordsA], ["b", recordsB]]) for (const r of records) {
    if (!seen.has(r.case)) seen.set(r.case, { sides: new Set(), hashes: new Set(), unknown: false });
    const c = seen.get(r.case);
    c.sides.add(side);
    if (r.case_hash) c.hashes.add(r.case_hash);
    else c.unknown = true;
  }
  const paired = [...seen].filter(([, c]) => c.sides.size === 2);
  return { changed: paired.filter(([, c]) => c.hashes.size > 1).map(([id]) => id).sort(), unknown: paired.filter(([, c]) => c.unknown).length, paired: paired.length };
}

// Everything evals/report --compare prints: the cases only one side ran, then all cases, train, and test.
export function compare(recordsA, recordsB, { seed = 42 } = {}) {
  const a = byCase(recordsA);
  const b = byCase(recordsB);
  return {
    onlyA: [...a.keys()].filter((id) => !b.has(id)).sort(),
    onlyB: [...b.keys()].filter((id) => !a.has(id)).sort(),
    reps: { a: minReps(a), b: minReps(b) },
    versions: caseVersions(recordsA, recordsB),
    splits: [null, "train", "test"].map((split) => compareCases(a, b, { split, seed })),
  };
}

// The variant whose pass rate is significantly higher than every other variant's, by the same per-case test, or null,
// for the experiment pages (site/build). `variants` is [{ label, records }], graded runs of one model.
// `widest` is the comparison between the highest and the lowest pass rate, so a page can say how close it came.
export function bestVariant(variants) {
  const ran = variants.filter((v) => v.records.length).map((v) => ({ ...v, cases: byCase(v.records) }));
  if (ran.length < 2) return { ran: ran.length, best: null };
  const rate = (v) => [...v.cases.values()].reduce((sum, c) => sum + c.rate, 0) / v.cases.size;
  ran.sort((x, y) => rate(y) - rate(x));
  const [top, ...rest] = ran;
  const wins = rest.map((v) => compareCases(v.cases, top.cases));
  const last = wins.at(-1);
  return {
    ran: ran.length,
    best: wins.every((w) => w.pass.verdict === "B") ? top.label : null,
    maxP: Math.max(...wins.map((w) => w.pass.p)),
    widest: { top: top.label, bottom: rest.at(-1).label, cases: last.cases, diff: last.pass.diff, p: last.pass.p, nonZero: last.pass.nonZero },
  };
}

const minReps = (m) => (m.size ? Math.min(...[...m.values()].map((c) => c.reps)) : 0);

// The gate for replacing A (current) with B (candidate), on all cases: B's pass rate is not significantly worse,
// and B is significantly better on pass rate or significantly cheaper per passed task.
export function gate(result) {
  const all = result.splits[0];
  if (!all.cases) return { ok: false, reason: "no cases in common" };
  if (all.pass.verdict === "A") return { ok: false, reason: `the candidate's pass rate is significantly worse (p = ${fmtP(all.pass.p)})` };
  if (all.pass.verdict === "B") return { ok: true, reason: `the candidate's pass rate is significantly better (p = ${fmtP(all.pass.p)})` };
  if (all.cost.verdict === "B") return { ok: true, reason: `the candidate is significantly cheaper per passed task (ratio ${fmtRatio(all.cost)})` };
  const passWhy = all.pass.verdict === "too few" ? `only ${all.pass.nonZero} cases differ, fewer than the 6 a significant result needs` : `the pass-rate difference isn't significant (p = ${fmtP(all.pass.p)})`;
  const costWhy = all.cost.verdict === "n/a" ? "cost per passed task can't be compared"
    : all.cost.verdict === "A" ? `the candidate costs significantly more per passed task (ratio ${fmtRatio(all.cost)})`
    : `the cost difference isn't significant (ratio ${fmtRatio(all.cost)})`;
  return { ok: false, reason: `neither better nor cheaper: ${passWhy}, and ${costWhy}` };
}

const pct = (x) => (x === null ? "-" : `${(x * 100).toFixed(1)}%`);
const pts = (x) => (x === null ? "-" : `${x >= 0 ? "+" : ""}${(x * 100).toFixed(1)} pts`);
export const fmtP = (p) => (p < 0.001 ? p.toExponential(1) : p.toFixed(p < 0.1 ? 4 : 3).replace(/0+$/, "").replace(/\.$/, ""));
const usd = (x) => (x === null ? "-" : `$${x.toFixed(4)}`);
const fmtRatio = (c) => (c.ratio === null ? "-" : `${c.ratio.toFixed(2)} [${c.low.toFixed(2)}, ${c.high.toFixed(2)}]`);

const PASS_VERDICT = { B: "B better", A: "A better", none: "no significant difference", "too few": "too few cases differ (under 6) for any result to reach p < 0.05" };
const COST_VERDICT = { B: "B cheaper", A: "A cheaper", none: "no significant difference", "n/a": "can't compare (missing cost or no passes)" };

export function compareText(result, labelA, labelB) {
  const reps = (n) => `${n} ${n === 1 ? "rep" : "reps"} per case`;
  const lines = [`A: ${labelA} (${reps(result.reps.a)})`, `B: ${labelB} (${reps(result.reps.b)})`, ""];
  if (result.onlyA.length || result.onlyB.length) {
    if (result.onlyA.length) lines.push(`Only A ran (left out): ${result.onlyA.join(", ")}`);
    if (result.onlyB.length) lines.push(`Only B ran (left out): ${result.onlyB.join(", ")}`);
    lines.push("");
  }
  const { changed, unknown, paired } = result.versions;
  if (changed.length) lines.push(`The prompt, setup, or grader differs between runs of: ${changed.join(", ")}. A difference there may not be the model's.`, "");
  if (unknown) lines.push(`${unknown} of ${paired} paired cases have runs with no case hash, so this can't tell whether both sides were asked and graded alike.`, "");
  lines.push(
    "| Cases | Paired | Pass rate A | Pass rate B | Difference (B - A) | p (sign-flip) | Pass rate verdict | Cost per pass A | Cost per pass B | Ratio B / A [95% CI] | Cost verdict |",
    "|---|---|---|---|---|---|---|---|---|---|---|",
  );
  for (const s of result.splits) {
    if (!s.cases) {
      lines.push(`| ${s.split} | 0 | - | - | - | - | no cases | - | - | - | - |`);
      continue;
    }
    const p = `${fmtP(s.pass.p)}${s.pass.exact ? "" : " (Monte Carlo)"}`;
    lines.push(`| ${s.split} | ${s.cases} | ${pct(s.pass.a)} | ${pct(s.pass.b)} | ${pts(s.pass.diff)} | ${p} | ${PASS_VERDICT[s.pass.verdict]} | ${usd(s.cost.a)} | ${usd(s.cost.b)} | ${fmtRatio(s.cost)} | ${COST_VERDICT[s.cost.verdict]} |`);
  }
  return lines.join("\n");
}
