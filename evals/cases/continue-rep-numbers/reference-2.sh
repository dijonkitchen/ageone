# Make lastReps read every day's graded file for the same name and skip infra lines, so it returns the
# highest graded rep; the loop then starts after it, and an ungraded rep below that is filled first.
node - <<'JS'
const fs = require("node:fs");
const file = "evals/lib/results.mjs";
let s = fs.readFileSync(file, "utf8");
const start = s.indexOf("export function lastReps");
const end = s.indexOf("export function readRecords");
s = s.slice(0, start) + `export function lastReps(file) {
  const dir = file.slice(0, file.lastIndexOf("/") + 1) || "./";
  const name = file.slice(dir.length).replace(/^\\d{4}-\\d{2}-\\d{2}-/, "");
  const graded = new Map();
  if (existsSync(dir)) {
    for (const f of readdirSync(dir)) {
      if (!/^\\d{4}-\\d{2}-\\d{2}-/.test(f) || f.replace(/^\\d{4}-\\d{2}-\\d{2}-/, "") !== name) continue;
      for (const r of readRecords([dir + f])) graded.set(r.case, [...(graded.get(r.case) ?? []), r.rep]);
    }
  }
  return graded;
}

` + s.slice(end);
fs.writeFileSync(file, s);
let r = fs.readFileSync("evals/run", "utf8");
r = r.replace(
  "      const first = (done.get(caseDef.id) ?? 0) + 1;\n      for (let rep = first; rep < first + reps; rep++) {",
  "      const used = new Set(done.get(caseDef.id) ?? []);\n      const todo = [];\n      for (let n = 1; todo.length < reps; n++) if (!used.has(n)) todo.push(n);\n      for (const rep of todo) {",
);
fs.writeFileSync("evals/run", r);
JS
