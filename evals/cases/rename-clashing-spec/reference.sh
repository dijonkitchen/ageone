git mv specs/SPEC-2026-07-01-search.md specs/SPEC-2026-07-01-search-2.md
sed -i '1s/^# SPEC-2026-07-01-search:/# SPEC-2026-07-01-search-2:/' specs/SPEC-2026-07-01-search-2.md
sed -i 's/SPEC-2026-07-01-search\]/SPEC-2026-07-01-search-2]/; s/(SPEC-2026-07-01-search\.md)/(SPEC-2026-07-01-search-2.md)/' specs/SPEC-2026-07-03-search-ui.md
sed -i -E \
  -e 's#^\| \[SPEC-2026-07-01-search\]\(SPEC-2026-07-01-search\.md\)#| [SPEC-2026-07-01-search-2](SPEC-2026-07-01-search-2.md)#' \
  -e '/SPEC-2026-07-03-search-ui\]/s/\| SPEC-2026-07-01-search \|/| SPEC-2026-07-01-search-2 |/' \
  -e "s/^updated_at: .*/updated_at: $EVAL_TODAY/" specs/PRIORITIES.md
