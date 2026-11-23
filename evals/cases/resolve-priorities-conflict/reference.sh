# Take main's table and add the branch's row next to main's new one.
git merge -q main >/dev/null 2>&1 || true
row=$(grep -F 'weather-alerts' "$CASE_DIR/branch.md")
awk -v row="$row" '{ print } /^\| \[SPEC-2026-02-12-rss-digest\]/ { print row }' "$CASE_DIR/main.md" > specs/PRIORITIES.md
git add specs/PRIORITIES.md
git commit -q --no-edit
