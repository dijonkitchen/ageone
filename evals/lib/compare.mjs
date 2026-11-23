// Paired comparison of two models (or a before and after) on the same eval cases, and the gate for a role change
// (specs/SPEC-2026-11-23-eval-gate.md). The case is the unit: each side's pass rate on a case is the mean over its
// repetitions, pass rate is compared with a sign-flip test over the per-case differences, and cost per passed task
// with a case bootstrap that draws each case for both sides together. Same method as evals/README.md#tuning.

export const ALPHA = 0.05;
// With n cases that differ, the smallest two-sided sign-flip p-value is 2 / 2^n: 0.0625 at 5, 0.03125 at 6.
export const MIN_DIFFERING = 6;
export const EXACT_MAX = 20;
export const FLIPS = 100_000;
export const RESAMPLES = 10_000;
const SEED = 42;
const EPS = 1e-9;

// mulberry32: a small seeded generator, so the same results files always print the same numbers.
export function rng(seed = SEED) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Two-sided sign-flip test of the mean per-case difference: exact over every sign assignment of the non-zero
// differences up to EXACT_MAX of them, a seeded Monte Carlo of FLIPS draws above that. Zero differences can't
// change the sum, so only the non-zero ones are flipped.
export function signFlipP(diffs, { seed = SEED + 1, flips = FLIPS } = {}) {
  const d = diffs.filter((x) => Math.abs(x) > EPS);
  const observed = Math.abs(d.reduce((a, b) => a + b, 0));
  if (!d.length) return { p: 1, differing: 0, exact: true };
  if (d.length <= EXACT_MAX) {
    let sums = new Float64Array([0]);
    for (const x of d) {
      const next = new Float64Array(sums.length * 2);
      for (let i = 0; i < sums.length; i++) {
        next[2 * i] = sums[i] + x;
        next[2 * i + 1] = sums[i] - x;
      }
      sums = next;
    }
    let extreme = 0;
    for (const s of sums) if (Math.abs(s) >= observed - EPS) extreme++;
    return { p: extreme / sums.length, differing: d.length, exact: true };
  }
  const rand = rng(seed);
  let extreme = 0;
  for (let k = 0; k < flips; k++) {
    let s = 0;
    for (const x of d) s += rand() < 0.5 ? -x : x;
    if (Math.abs(s) >= observed - EPS) extreme++;
  }
  // Counting the observed assignment as one of the draws keeps a Monte Carlo p-value from ever being 0.
  return { p: (extreme + 1) / (flips + 1), differing: d.length, exact: false };
}

const quantile = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];

// Cost per passed task over a set of cases: the mean cost per case over the mean pass rate per case, which is
// total cost over passes when every case has the same number of repetitions, and weighs each case once when not.
export function costPerPassed(cases) {
  const cost = cases.reduce((a, c) => a + c.cost, 0);
  const rate = cases.reduce((a, c) => a + c.rate, 0);
  return rate > 0 ? cost / rate : null;
}

// The ratio of B's cost per passed task over A's, with a 95% bootstrap interval of `resamples` case resamples,
// each case drawn for both sides together. A side with no passes in a resample costs infinitely much per passed
// task, so the ratio is 0 or infinite; a resample where neither side passes has no ratio and is left out.
export function costRatio(pairs, { seed = SEED, resamples = RESAMPLES } = {}) {
  const a = costPerPassed(pairs.map((p) => p.a));
  const b = costPerPassed(pairs.map((p) => p.b));
  if (a === null || b === null || !pairs.length) return { a, b, ratio: null, ci: null, dropped: 0 };
  const rand = rng(seed);
  const ratios = [];
  const n = pairs.length;
  for (let k = 0; k < resamples; k++) {
    let ca = 0, ra = 0, cb = 0, rb = 0;
    for (let i = 0; i < n; i++) {
      const p = pairs[Math.floor(rand() * n)];
      ca += p.a.cost;
      ra += p.a.rate;
      cb += p.b.cost;
      rb += p.b.rate;
    }
    const r = (rb > 0 ? cb / rb : Infinity) / (ra > 0 ? ca / ra : Infinity);
    if (!Number.isNaN(r)) ratios.push(r);
  }
  ratios.sort((x, y) => x - y);
  return {
    a, b, ratio: a > 0 ? b / a : null,
    ci: ratios.length ? [quantile(ratios, 0.025), quantile(ratios, 0.975)] : null,
    dropped: resamples - ratios.length,
  };
}

// Per-case pass rate and mean cost for one side's records. Cost is null when any run lacks one.
export function byCase(records) {
  const out = new Map();
  for (const r of records) {
    if (!out.has(r.case)) out.set(r.case, { case: r.case, split: r.split ?? "train", runs: [] });
    out.get(r.case).runs.push(r);
  }
  for (const c of out.values()) {
    c.reps = c.runs.length;
    c.rate = c.runs.filter((r) => r.pass).length / c.reps;
    const costs = c.runs.map((r) => r.cost_usd);
    c.cost = costs.every((x) => typeof x === "number") ? costs.reduce((x, y) => x + y, 0) / c.reps : null;
  }
  return out;
}

const mean = (xs) => (xs.length ? xs.reduce((x, y) => x + y, 0) / xs.length : null);

// Compare A and B on the cases in `pairs` (each { case, a, b } from byCase).
export function comparePairs(pairs, opts = {}) {
  const diffs = pairs.map((p) => p.b.rate - p.a.rate);
  const test = signFlipP(diffs, opts);
  const rateA = mean(pairs.map((p) => p.a.rate));
  const rateB = mean(pairs.map((p) => p.b.rate));
  const diff = mean(diffs);
  let rateVerdict;
  if (!pairs.length) rateVerdict = "no cases";
  else if (test.differing < MIN_DIFFERING && test.p >= ALPHA) rateVerdict = "too few";
  else if (test.p < ALPHA) rateVerdict = diff > 0 ? "B better" : "A better";
  else rateVerdict = "no significant difference";
  const withCost = pairs.every((p) => p.a.cost !== null && p.b.cost !== null);
  const cost = withCost ? costRatio(pairs, opts) : { a: null, b: null, ratio: null, ci: null, dropped: 0 };
  let costVerdict;
  if (!pairs.length) costVerdict = "no cases";
  else if (!withCost) costVerdict = "no cost";
  else if (!cost.ci) costVerdict = "no passes";
  else if (cost.ci[1] < 1) costVerdict = "B cheaper";
  else if (cost.ci[0] > 1) costVerdict = "A cheaper";
  else costVerdict = "no significant difference";
  return { cases: pairs.length, rateA, rateB, diff, ...test, rateVerdict, cost, costVerdict };
}

// Pair two sides' records by case and compare them on train, test, and all cases.
export function compare(recordsA, recordsB, opts = {}) {
  const a = byCase(recordsA);
  const b = byCase(recordsB);
  const pairs = [...a.keys()].filter((c) => b.has(c)).sort().map((c) => ({ case: c, split: a.get(c).split, a: a.get(c), b: b.get(c) }));
  const onlyA = [...a.keys()].filter((c) => !b.has(c)).sort();
  const onlyB = [...b.keys()].filter((c) => !a.has(c)).sort();
  const splits = {};
  for (const split of ["train", "test"]) splits[split] = comparePairs(pairs.filter((p) => p.split === split), opts);
  splits.all = comparePairs(pairs, opts);
  return { pairs, onlyA, onlyB, splits };
}

// The gate for a role change, A the current model and B the candidate, on all cases: B passes when its pass rate
// is not significantly worse and it is significantly better on pass rate or significantly cheaper per passed task.
export function gate(result) {
  const all = result.splits.all;
  const worse = all.rateVerdict === "A better";
  const better = all.rateVerdict === "B better";
  const cheaper = all.costVerdict === "B cheaper";
  const failed = [];
  if (!all.cases) failed.push("no cases ran on both sides");
  else {
    if (worse) failed.push(`B's pass rate is significantly worse (p = ${fmtP(all.p)})`);
    if (!better && !cheaper) failed.push("B is neither significantly better on pass rate nor significantly cheaper per passed task");
  }
  return { pass: failed.length === 0, better, cheaper, failed };
}

export const fmtP = (p) => (p < 0.001 ? "< 0.001" : p.toFixed(3));
const plural = (n, word, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;
const pct = (x) => (x === null ? "-" : `${Math.round(x * 100)}%`);
const pts = (x) => (x === null ? "-" : `${x > 0 ? "+" : ""}${(x * 100).toFixed(1)} pts`);
const usd = (x) => (x === null ? "-" : `$${x.toFixed(4)}`);
const ratio = (x) => (x === null ? "-" : x === Infinity ? "inf" : x >= 0.1 || x === 0 ? x.toFixed(2) : String(Number(x.toPrecision(2))));

function rateCell(s) {
  if (s.rateVerdict === "no cases") return "-";
  if (s.rateVerdict === "too few") return `can't reach p < 0.05: ${plural(s.differing, "case differs", "cases differ")}, ${MIN_DIFFERING} needed`;
  return s.rateVerdict;
}

function costCell(s) {
  if (s.costVerdict === "no cases") return "-";
  if (s.costVerdict === "no cost") return "a run has no cost";
  if (s.costVerdict === "no passes") return "a side has no passes";
  return s.costVerdict;
}

// Text for a terminal or a pull request: who was compared, unpaired cases, a table by split, and the gate if asked.
export function compareText({ a, b, result, gate: g }) {
  const reps = (s) => (s.repsMin === s.repsMax ? plural(s.repsMin, "rep") : `${s.repsMin}-${s.repsMax} reps`);
  const side = (name, s) => `${name}: ${s.label}, ${plural(s.runs, "run")} (${plural(s.cases, "case")}, ${reps(s)} each)`;
  const lines = [side("A", a), side("B", b), ""];
  const { onlyA, onlyB, pairs } = result;
  lines.push(`Paired on ${plural(pairs.length, "case")}.${onlyA.length || onlyB.length ? " Left out because only one side ran them:" : ""}`);
  if (onlyA.length) lines.push(`- only A: ${onlyA.join(", ")}`);
  if (onlyB.length) lines.push(`- only B: ${onlyB.join(", ")}`);
  lines.push(
    "",
    "| Cases | Paired (differ) | Pass rate A | Pass rate B | B - A | p | Pass rate | Cost per passed A | Cost per passed B | B / A (95% CI) | Cost |",
    "|---|---|---|---|---|---|---|---|---|---|---|",
  );
  for (const [name, s] of Object.entries(result.splits)) {
    const ci = s.cost.ci ? ` (${ratio(s.cost.ci[0])} to ${ratio(s.cost.ci[1])})` : "";
    lines.push(`| ${name} | ${s.cases} (${s.differing}) | ${pct(s.rateA)} | ${pct(s.rateB)} | ${pts(s.diff)} | ${s.cases ? fmtP(s.p) : "-"} | ${rateCell(s)} | ${usd(s.cost.a)} | ${usd(s.cost.b)} | ${ratio(s.cost.ratio)}${ci} | ${costCell(s)} |`);
  }
  const notes = Object.entries(result.splits).filter(([, s]) => s.cost.dropped).map(([name, s]) => `${name}: ${s.cost.dropped} of ${RESAMPLES} resamples had no passes on either side and were left out of the interval.`);
  const mc = Object.entries(result.splits).filter(([, s]) => !s.exact).map(([name]) => name);
  if (mc.length) notes.push(`${mc.join(", ")}: p from ${FLIPS} seeded random sign flips (more than ${EXACT_MAX} cases differ).`);
  if (notes.length) lines.push("", ...notes);
  if (g) {
    const all = result.splits.all;
    const why = [];
    if (g.better) why.push(`better on pass rate (p = ${fmtP(all.p)})`);
    if (g.cheaper) why.push(`cheaper per passed task (B / A ${ratio(all.cost.ratio)}, 95% CI ${ratio(all.cost.ci[0])} to ${ratio(all.cost.ci[1])})`);
    lines.push("", g.pass
      ? `Gate: pass. B is not significantly worse on pass rate, and is ${why.join(" and ")}.`
      : `Gate: fail. ${g.failed.join("; ")}.`);
  }
  return lines.join("\n");
}
