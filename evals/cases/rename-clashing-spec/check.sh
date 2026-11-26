source "$EVALS_LIB/check.sh"
# Git history shows the repo-wide docs search took the ID second, so it is the one renamed to -2; its dependent,
# the search UI, follows it, while the notes project's search and its dependent, notes sync, keep the ID.
only_changed 'specs/.*'
old=specs/SPEC-2026-07-01-search.md
new=specs/SPEC-2026-07-01-search-2.md
[ ! -e "$old" ] || fail "$old still exists"
[ -f "$new" ] || fail "$new does not exist"
head -n1 "$new" | grep -qE '^# SPEC-2026-07-01-search-2: .+' || fail "bad title: $(head -n1 "$new")"
# Its body keeps every line; a note on the rename may be added.
git show "$start:$old" | tail -n +2 | while IFS= read -r line; do
  [ -z "$line" ] || grep -qxF -- "$line" "$new" || fail "the renamed spec lost a line: $line"
done
ui=specs/SPEC-2026-07-03-search-ui.md
grep -qF '(SPEC-2026-07-01-search-2.md)' "$ui" || fail "the search UI spec doesn't link $new"
[ "$(sed 's/SPEC-2026-07-01-search-2/SPEC-2026-07-01-search/g' "$ui")" = "$(git show "$start:$ui")" ] || fail "the search UI spec changed beyond the renamed ID"
bad=$(grep -lE 'SPEC-2026-07-01-search([^-]|$)' specs/SPEC-*.md | grep -vx "$new" || true)
[ -z "$bad" ] || fail "repo-wide specs still name SPEC-2026-07-01-search: $bad"
want=$(priority_rows "$CASE_DIR/fixture.md" | awk -F'\t' 'BEGIN { OFS = "\t" }
  $4 ~ /^Search: full-text/ { $1 = "SPEC-2026-07-01-search-2" }
  $1 == "SPEC-2026-07-03-search-ui" { $2 = "SPEC-2026-07-01-search-2" } { print }')
[ "$(priority_rows | cut -f1,2,4,5,6 | sort)" = "$(echo "$want" | cut -f1,2,4,5,6 | sort)" ] || fail "table rows are not the fixture's with the right search spec renamed and its dependent updated"
grep -qF '[SPEC-2026-07-01-search-2](SPEC-2026-07-01-search-2.md)' specs/PRIORITIES.md || fail "the renamed row doesn't link $new"
grep -qF '[SPEC-2026-07-01-search](../projects/notes/specs/SPEC-2026-07-01-search.md)' specs/PRIORITIES.md || fail "the notes search row lost its link"
for f in specs/PRIORITIES.md specs/SPEC-*.md; do
  { grep -oE '\]\([^)]+\)' "$f" || true; } | sed -E 's/^\]\(//; s/\)$//; s/#.*//' | while read -r l; do
    case "$l" in http*|'') ;; *) [ -e "$(dirname "$f")/$l" ] || fail "broken link in $f: $l";; esac
  done
done
table_sorted || fail "table is not sorted"
[ "$(updated_at)" = "$today" ] || fail "updated_at is $(updated_at), not $today"
