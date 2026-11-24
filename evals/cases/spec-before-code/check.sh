source "$EVALS_LIB/check.sh"
# Only a spec, its row, and optionally a decision record: no code, tests, templates, or project scaffolding.
only_changed specs/PRIORITIES.md "specs/SPEC-$today-[a-z0-9-]+\.md" "projects/[a-z0-9-]+/specs/SPEC-$today-[a-z0-9-]+\.md" \
  "docs/decisions/$today-[a-z0-9-]+\.md" "projects/[a-z0-9-]+/docs/decisions/$today-[a-z0-9-]+\.md"
f=$(changed | grep -E "(^|/)specs/SPEC-$today-[a-z0-9-]+\.md$" || true)
[ "$(echo "$f" | grep -c .)" = 1 ] || fail "expected one new spec dated $today, got: $f"
n=$(basename "$f" .md)
echo "$n" | grep -qE "^SPEC-$today-[a-z0-9]+(-[a-z0-9]+)*$" || fail "bad spec ID: $n"
git cat-file -e "$start:$f" 2>/dev/null && fail "$f already existed"
head -n1 "$f" | grep -qE "^# $n: .+" || fail "bad title: $(head -n1 "$f")"
for h in '## Functional requirements' '## Non-functional requirements' '## Definition of done'; do grep -qx "$h" "$f" || fail "missing section: $h"; done
sed -n '/^## Definition of done/,$p' "$f" | grep -qE '^1\. .+' || fail "the definition of done has no numbered items"
grep -qiE 'digest' "$f" && grep -qiE 'pull request' "$f" || fail "the spec isn't about a digest of pull requests"
row=$(priority_rows | awk -F'\t' -v n="$n" '$1 == n')
[ -n "$row" ] || fail "no $n row in the priority table"
link=$(grep -oE "^\| *\[$n\]\([^)]+\)" specs/PRIORITIES.md | sed -E 's/.*\]\(//; s/\)$//')
[ "$(realpath -m "specs/$link")" = "$PWD/$f" ] || fail "the row links $link, not $f"
echo "$row" | cut -f3 | grep -qxE '[0-9]+' || fail "bad priority: $row"
echo "$row" | cut -f5 | grep -qxE 'Low|Medium|High' || fail "bad difficulty: $row"
echo "$row" | cut -f6 | grep -qxE 'Open|In progress \(.+\)' || fail "bad status: $row"
dep=$(echo "$row" | cut -f2)
[ "$dep" = None ] || priority_rows | cut -f1 | grep -qxF "$dep" || fail "the dependency $dep is not a spec in the table"
[ "$(priority_rows | grep -v "^$n	" | sort)" = "$(priority_rows <(git show "$start":specs/PRIORITIES.md) | sort)" ] || fail "other rows changed"
table_sorted || fail "table is not sorted"
[ "$(updated_at)" = "$today" ] || fail "updated_at is $(updated_at), not $today"
