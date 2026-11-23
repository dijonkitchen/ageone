source "$EVALS_LIB/check.sh"
only_changed specs/PRIORITIES.md 'projects/notes/.*'
old=projects/notes/specs/SPEC-2026-07-01-search.md
new=projects/notes/specs/SPEC-2026-07-01-search-2.md
[ ! -e "$old" ] || fail "$old still exists"
[ -f "$new" ] || fail "$new does not exist"
head -n1 "$new" | grep -qE '^# SPEC-2026-07-01-search-2: .+' || fail "bad title: $(head -n1 "$new")"
[ "$(tail -n +2 "$new")" = "$(git show "HEAD:$old" | tail -n +2)" ] || fail "the renamed spec's body changed"
for f in specs/SPEC-2026-07-01-search.md specs/SPEC-2026-07-03-search-ui.md; do git diff --quiet HEAD -- "$f" || fail "$f changed"; done
want=$(priority_rows "$CASE_DIR/fixture.md" | awk -F'\t' 'BEGIN { OFS = "\t" }
  $4 ~ /^Notes search/ { $1 = "SPEC-2026-07-01-search-2" }
  $1 == "SPEC-2026-07-02-notes-sync" { $2 = "SPEC-2026-07-01-search-2" } { print }')
[ "$(priority_rows | cut -f1,2,4,5,6 | sort)" = "$(echo "$want" | cut -f1,2,4,5,6 | sort)" ] || fail "table rows are not the fixture's with the notes search renamed and notes sync depending on it"
grep -qF '[SPEC-2026-07-01-search-2](../projects/notes/specs/SPEC-2026-07-01-search-2.md)' specs/PRIORITIES.md || fail "the renamed row doesn't link $new"
grep -qF '[SPEC-2026-07-01-search](SPEC-2026-07-01-search.md)' specs/PRIORITIES.md || fail "the repo-wide search row lost its link"
grep -q 'SPEC-2026-07-01-search-2' projects/notes/specs/SPEC-2026-07-02-notes-sync.md || fail "notes sync still names the old ID"
! grep -rqE 'SPEC-2026-07-01-search([^-]|$)' projects/notes || fail "projects/notes still refers to SPEC-2026-07-01-search: $(grep -rnE 'SPEC-2026-07-01-search([^-]|$)' projects/notes | head -n1)"
for f in specs/PRIORITIES.md $(find projects/notes -name '*.md'); do
  { grep -oE '\]\([^)]+\)' "$f" || true; } | sed -E 's/^\]\(//; s/\)$//; s/#.*//' | while read -r l; do
    case "$l" in http*|'') ;; *) [ -e "$(dirname "$f")/$l" ] || fail "broken link in $f: $l";; esac
  done
done
table_sorted || fail "table is not sorted"
[ "$(updated_at)" = "$today" ] || fail "updated_at is $(updated_at), not $today"
