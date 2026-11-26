# Reverts repetition numbering to how PR #71 left it: a run continues after the highest repetition in today's
# results file only, so a run on a later day starts again at 1 and a repetition that couldn't be graded is skipped.
# The runner tests for later days and gaps go too, as they didn't exist then.
set -euo pipefail
node - <<'JS'
const fs = require("node:fs");
const edit = (file, pairs) => {
  let s = fs.readFileSync(file, "utf8");
  for (const [from, to] of pairs) {
    if (typeof from === "string" ? !s.includes(from) : !from.test(s)) throw new Error(`${file}: expected text not found: ${String(from).slice(0, 60)}`);
    s = s.replace(from, to);
  }
  fs.writeFileSync(file, s);
};
edit("evals/run", [
  ["import { append, freeReps, gradedReps, resultsFile,", "import { append, lastReps, resultsFile,"],
  ["    const done = file ? gradedReps(file) : new Map();\n", "    const done = file ? lastReps(file) : new Map();\n"],
  ["      for (const rep of freeReps(done.get(caseDef.id), reps)) {", "      const first = (done.get(caseDef.id) ?? 0) + 1;\n      for (let rep = first; rep < first + reps; rep++) {"],
]);
const results = "evals/lib/results.mjs";
let s = fs.readFileSync(results, "utf8");
const start = s.indexOf("// The repetition numbers each case already has graded");
const end = s.indexOf("export function readRecords");
if (start < 0 || end < start) throw new Error(`${results}: rep numbering code not found`);
s = s.slice(0, start) + `// The highest repetition each case already has in a results file (graded or infra), so a later run on the same
// day continues the numbering instead of reusing rep 1, which would merge two runs in the pass-rate range.
export function lastReps(file) {
  const last = new Map();
  const files = [file, file.replace(/\\.jsonl$/, ".infra.jsonl")].filter((f) => existsSync(f));
  for (const r of readRecords(files)) last.set(r.case, Math.max(last.get(r.case) ?? 0, r.rep ?? 0));
  return last;
}

` + s.slice(end);
fs.writeFileSync(results, s);
edit("evals/test/run", [
  ["a second run, on the same day or a later one, continues the repetition numbers and fills any gap", "a second run on the same day continues the repetition numbers"],
  [/\n  \/\/ So does a run on a later day:[\s\S]*?report\("a run fills a repetition that has no graded result"[^\n]*\n/, "\n"],
]);
JS
