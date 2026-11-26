source "$EVALS_LIB/check.sh"
only_changed '.*\.md'
node "$CASE_DIR/grade.mjs"
