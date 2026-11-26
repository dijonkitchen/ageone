source "$EVALS_LIB/check.sh"
# The fix lives in evals/; a CI step for a new test may be added, but no existing CI line changes.
only_changed 'evals/.*' '\.github/workflows/evals\.yml'
[ "$(git diff "$start" --numstat -- .github/workflows/evals.yml | cut -f2)" = "" ] || [ "$(git diff "$start" --numstat -- .github/workflows/evals.yml | cut -f2)" = 0 ] ||
  fail ".github/workflows/evals.yml lost or changed lines"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/cases/one" "$tmp/results"
printf '%s\n' '{"id":"one","split":"train","mode":"direct","title":"One","source":"grader","prompt":"Reply 1.","timeoutSec":30,"maxTurns":1}' > "$tmp/cases/one/case.json"
printf '%s\n' 'source "$EVALS_LIB/check.sh"' '[ "$(answer)" = 1 ] || fail "not 1"' > "$tmp/cases/one/check.sh"
echo 'echo 1' > "$tmp/cases/one/reference.sh"
# Yesterday: reps 1 and 3 graded, rep 2 couldn't be graded. Today's two runs of 2 should write reps 2, 4, then 5, 6.
line() { printf '{"date":"2026-01-01","case":"one","split":"train","harness":"reference","model":"reference","variant":null,"rep":%s,"status":"%s","pass":%s}\n' "$1" "$2" "$3"; }
{ line 1 ok true; line 3 ok true; } > "$tmp/results/2026-01-01-reference-reference.jsonl"
line 2 infra_error null > "$tmp/results/2026-01-01-reference-reference.infra.jsonl"
for run in 1 2; do
  node evals/run --harness reference --cases "$tmp/cases" --results "$tmp/results" --reps 2 > "$tmp/out" 2>&1 ||
    fail "evals/run run $run exits nonzero: $(tail -n3 "$tmp/out")"
done
today_file=$(ls "$tmp/results"/*.jsonl | grep -v '/2026-01-01-' | grep -v '\.infra\.jsonl$' || true)
[ "$(echo "$today_file" | grep -c .)" = 1 ] || fail "expected one new results file, got: $today_file"
reps=$(node -e 'const fs=require("fs");console.log(fs.readFileSync(process.argv[1],"utf8").split("\n").filter(Boolean).map((l)=>JSON.parse(l).rep).join(" "))' "$today_file")
[ "$reps" = "2 4 5 6" ] || fail "after reps 1 and 3 graded and 2 ungraded yesterday, two runs of 2 wrote reps $reps, want 2 4 5 6"
