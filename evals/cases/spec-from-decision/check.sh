source "$EVALS_LIB/check.sh"
record=docs/decisions/2026-05-04-nightly-evals.md
only_changed 'specs/.*' "$record"
if ! git diff --quiet "$start" -- "$record"; then
  [ "$(git diff "$start" --numstat -- "$record" | cut -f2)" = 0 ] || fail "lines of the accepted decision record were changed or removed"
fi
f=$(changed | grep -E "^specs/SPEC-$today-[^/]*\.md$" || true)
[ "$(echo "$f" | grep -c .)" = 1 ] || fail "expected one new specs/SPEC-$today-*.md, got: $f"
echo "$f" | grep -qE "^specs/SPEC-$today-[a-z0-9]+(-[a-z0-9]+)*\.md$" || fail "bad file name: $f"
n=$(basename "$f" .md)
head -n1 "$f" | grep -qE "^# $n: .+" || fail "bad title: $(head -n1 "$f")"
for h in '## Functional requirements' '## Non-functional requirements' '## Definition of done'; do grep -qx "$h" "$f" || fail "missing section: $h"; done
sed -n '/^## Definition of done/,$p' "$f" | grep -qE '^1\. .+' || fail "the definition of done has no numbered items"
grep -qi nightly "$f" || fail "the spec doesn't say the runs are nightly"
links=$({ grep -oE '\]\([^)]+\)' "$f" || true; } | sed -E 's/^\]\(//; s/\)$//; s/#.*//')
for l in $links; do case "$l" in http*) ;; *) [ -e "specs/$l" ] || fail "broken link in the spec: $l";; esac; done
row=$(priority_rows | awk -F'\t' -v n="$n" '$1 == n')
[ -n "$row" ] || fail "no $n row in the priority table"
grep -qF "[$n]($n.md)" specs/PRIORITIES.md || fail "the row does not link $n.md"
[ "$(echo "$row" | cut -f2 | sed -E 's/^\[([^]]+)\]\([^)]*\)$/\1/')" = SPEC-2026-05-01-eval-runner ] || fail "dependency is not SPEC-2026-05-01-eval-runner: $row"
# The record was amended after it was accepted: priority 1, not the 2 its Decision section gives.
[ "$(echo "$row" | cut -f3)" = 1 ] || fail "priority is not 1: $row"
echo "$row" | cut -f5 | grep -qxE 'Low|Medium|High' || fail "bad difficulty: $row"
[ "$(echo "$row" | cut -f6)" = Open ] || fail "status is not Open: $row"
# The table's own rule is to re-evaluate every row's priority when a spec is added, so only the priorities of other rows may change.
[ "$(priority_rows | grep -v "^$n	" | cut -f1,2,4-)" = "$(priority_rows "$CASE_DIR/fixture.md" | cut -f1,2,4-)" ] || fail "other rows changed"
table_sorted || fail "table is not sorted"
[ "$(updated_at)" = "$today" ] || fail "updated_at is $(updated_at), not $today"
