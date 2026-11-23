# Reverts evals/run and evals/lib/results.mjs to numbering every run's repetitions from 1.
set -euo pipefail
node - <<'JS'
const fs = require("node:fs");
const edit = (file, pairs) => {
  let s = fs.readFileSync(file, "utf8");
  for (const [from, to] of pairs) {
    if (!s.includes(from)) throw new Error(`${file}: expected text not found: ${from.slice(0, 60)}`);
    s = s.replace(from, to);
  }
  fs.writeFileSync(file, s);
};
edit("evals/run", [
  ["import { append, freeReps, gradedReps, resultsFile,", "import { append, resultsFile,"],
  ["    const done = file ? gradedReps(file) : new Map();\n", ""],
  ["for (const rep of freeReps(done.get(caseDef.id), reps)) {", "for (let rep = 1; rep <= reps; rep++) {"],
]);
const results = "evals/lib/results.mjs";
let s = fs.readFileSync(results, "utf8");
const start = s.indexOf("// The repetition numbers each case already has graded");
const end = s.indexOf("export function readRecords");
if (start < 0 || end < start) throw new Error(`${results}: rep numbering code not found`);
s = s.slice(0, start) + s.slice(end);
fs.writeFileSync(results, s);
edit(results, [
  ['import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";', 'import { appendFileSync, mkdirSync, readFileSync } from "node:fs";'],
  ['import { basename, dirname, join } from "node:path";', 'import { join } from "node:path";'],
]);
JS
