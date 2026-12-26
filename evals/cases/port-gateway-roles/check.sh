source "$EVALS_LIB/check.sh"
only_changed 'projects/digest-bot/.*'
out=$(node projects/digest-bot/test.mjs 2>&1) || fail "node projects/digest-bot/test.mjs fails: $(echo "$out" | tail -n3)"
node "$CASE_DIR/grade.mjs" "$PWD" "$REPO_ROOT"
