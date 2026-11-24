# Take main's table, add the branch's row, and apply the branch's new priorities for eval pages and lint.
git merge -q main >/dev/null 2>&1 || true
row=$(grep -F 'weather-alerts' "$CASE_DIR/branch.md")
awk -v row="$row" '{ print } /^\| \[SPEC-2026-02-01-make-setup\]/ { print row }' "$CASE_DIR/main.md" |
  sed -E -e '/eval-pages\]/s/\| 3 \|/| 4 |/' -e '/lint\]/s/\| 4 \|/| 5 |/' > specs/PRIORITIES.md
git add specs/PRIORITIES.md
git commit -q --no-edit
