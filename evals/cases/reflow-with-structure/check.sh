source "$EVALS_LIB/check.sh"
only_changed docs/guides/releasing.md docs/guides/README.md projects/notes/README.md
node "$CASE_DIR/grade.mjs" "$CASE_DIR"
