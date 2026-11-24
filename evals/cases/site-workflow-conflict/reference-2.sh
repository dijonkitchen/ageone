# Resolve each conflict hunk by hand: main's side, then the lines only the branch added.
set -euo pipefail
git merge -q main >/dev/null 2>&1 || true
for f in .github/workflows/site.yml site/games.md; do
  node - "$f" <<'JS'
const fs = require("node:fs");
const f = process.argv[2];
const s = fs.readFileSync(f, "utf8").replace(/^<<<<<<< .*\n([\s\S]*?)^=======\n([\s\S]*?)^>>>>>>> .*\n/gm, (m, ours, theirs) => {
  const mine = ours.split("\n").filter((l) => l && !theirs.split("\n").includes(l) && !/run: site\/build$/.test(l));
  return theirs + (mine.length ? mine.join("\n") + "\n" : "");
});
fs.writeFileSync(f, s);
JS
done
git add -A && git commit -q -m "chore: merge main into claude/fite-site"
