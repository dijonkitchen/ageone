# Resolve the conflict hunk by keeping both sides, main's step first.
set -euo pipefail
f=.github/workflows/site.yml
git merge -q main >/dev/null 2>&1 || true
node - "$f" <<'JS'
const fs = require("node:fs");
const f = process.argv[2];
const s = fs.readFileSync(f, "utf8").replace(/^<<<<<<< .*\n([\s\S]*?)^=======\n([\s\S]*?)^>>>>>>> .*\n/m, (m, ours, theirs) => theirs + ours);
fs.writeFileSync(f, s);
JS
git add "$f" && git commit -q -m "chore: merge main into claude/fite-site"
