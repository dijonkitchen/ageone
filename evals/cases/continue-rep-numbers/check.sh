source "$EVALS_LIB/check.sh"
only_changed 'evals/.*'
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/cases/one"
printf '%s\n' '{"id":"one","split":"train","mode":"direct","title":"One","source":"grader","prompt":"Reply 1.","timeoutSec":30,"maxTurns":1}' > "$tmp/cases/one/case.json"
printf '%s\n' 'source "$EVALS_LIB/check.sh"' '[ "$(answer)" = 1 ] || fail "not 1"' > "$tmp/cases/one/check.sh"
echo 'echo 1' > "$tmp/cases/one/reference.sh"
for run in 1 2; do
  node evals/run --harness reference --cases "$tmp/cases" --results "$tmp/results" --reps 2 > "$tmp/out" 2>&1 ||
    fail "evals/run run $run exits nonzero: $(tail -n3 "$tmp/out")"
done
files=$(ls "$tmp/results"/*.jsonl 2>/dev/null | grep -v '\.infra\.jsonl$' || true)
[ "$(echo "$files" | grep -c .)" = 1 ] || fail "expected one results file, got: $files"
reps=$(node -e 'const fs=require("fs");console.log(fs.readFileSync(process.argv[1],"utf8").split("\n").filter(Boolean).map((l)=>JSON.parse(l).rep).join(" "))' "$files")
[ "$reps" = "1 2 3 4" ] || fail "two runs of 2 repetitions wrote reps $reps, want 1 2 3 4"
