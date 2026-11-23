# Start after the highest repetition already in today's results file.
node - <<'JS'
const fs = require("node:fs");
let s = fs.readFileSync("evals/run", "utf8");
s = s.replace(
  "for (let rep = 1; rep <= reps; rep++) {",
  "const used = file && existsSync(file) ? readFileSync(file, \"utf8\").split(\"\\n\").filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.case === caseDef.id).map((r) => r.rep) : [];\n      const first = Math.max(0, ...used) + 1;\n      for (let rep = first; rep < first + reps; rep++) {",
);
s = s.replace("import { existsSync, mkdirSync,", "import { existsSync, mkdirSync, readFileSync,");
fs.writeFileSync("evals/run", s);
JS
