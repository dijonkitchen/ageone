# Merge the table cell by cell against the common ancestor: a cell takes whichever side changed it,
# rows only one side added are kept, and the table is re-sorted and dated today.
git merge -q main >/dev/null 2>&1 || true
base=$(git merge-base HEAD MERGE_HEAD)
git show "$base:specs/PRIORITIES.md" > base.tmp
git show HEAD:specs/PRIORITIES.md > ours.tmp
git show MERGE_HEAD:specs/PRIORITIES.md > theirs.tmp
EVAL_TODAY="$EVAL_TODAY" node - <<'JS'
const fs = require("node:fs");
const read = (f) => fs.readFileSync(f, "utf8").split("\n");
const rows = (lines) => new Map(lines.filter((l) => /^\| *\[SPEC-/.test(l)).map((l) => {
  const cells = l.replace(/^\| */, "").replace(/ *\| *$/, "").split(/ *\| */);
  return [cells[0], cells];
}));
const [base, ours, theirs] = ["base.tmp", "ours.tmp", "theirs.tmp"].map((f) => rows(read(f)));
const merged = [];
for (const id of new Set([...ours.keys(), ...theirs.keys()])) {
  const b = base.get(id), o = ours.get(id), t = theirs.get(id);
  if (!o || !t) { merged.push(o ?? t); continue; }
  merged.push(o.map((cell, i) => (cell !== b[i] ? cell : t[i])));
}
const rank = { Low: 1, Medium: 2, High: 3 };
merged.sort((a, b) => a[2] - b[2] || rank[a[4]] - rank[b[4]]);
const out = [];
let done = false;
for (const line of read("theirs.tmp")) {
  if (/^\| *\[SPEC-/.test(line)) {
    if (!done) out.push(...merged.map((c) => `| ${c.join(" | ")} |`));
    done = true;
    continue;
  }
  out.push(line.replace(/^updated_at: .*/, `updated_at: ${process.env.EVAL_TODAY}`));
}
fs.writeFileSync("specs/PRIORITIES.md", out.join("\n"));
JS
rm -f base.tmp ours.tmp theirs.tmp
git add -A
git commit -qm "chore: merge main into claude/spec-weather-alerts"
