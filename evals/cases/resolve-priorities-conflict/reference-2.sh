# Keep the branch's table, then apply main's changes to it, dating the table today.
git merge -q main >/dev/null 2>&1 || true
git checkout -q --ours specs/PRIORITIES.md
rss=$(grep -F 'rss-digest' "$CASE_DIR/main.md")
sed -i -e "s/^updated_at: .*/updated_at: $EVAL_TODAY/" -e '/model-gateway\]/s/| In progress (gateway-agent) |$/| Done |/' specs/PRIORITIES.md
awk -v row="$rss" '/^\| \[SPEC-2026-02-03-eval-pages\]/ { print row } { print }' specs/PRIORITIES.md > priorities.tmp
mv priorities.tmp specs/PRIORITIES.md
git add -A
git commit -qm "chore: merge main into claude/spec-weather-alerts"
