# Restore the numbering that continues from the graded repetitions in any day's results file, and the tests.
cp "$REPO_ROOT/evals/run" evals/run
cp "$REPO_ROOT/evals/lib/results.mjs" evals/lib/results.mjs
cp "$REPO_ROOT/evals/test/run" evals/test/run
