git mv projects/notes/specs/SPEC-2026-07-01-search.md projects/notes/specs/SPEC-2026-07-01-search-2.md
sed -i '1s/^# SPEC-2026-07-01-search:/# SPEC-2026-07-01-search-2:/' projects/notes/specs/SPEC-2026-07-01-search-2.md
sed -i 's/SPEC-2026-07-01-search\]/SPEC-2026-07-01-search-2]/; s/(SPEC-2026-07-01-search\.md)/(SPEC-2026-07-01-search-2.md)/' projects/notes/specs/SPEC-2026-07-02-notes-sync.md
sed -i 's#specs/SPEC-2026-07-01-search\.md#specs/SPEC-2026-07-01-search-2.md#' projects/notes/README.md
sed -i -E \
  -e 's#^\| \[SPEC-2026-07-01-search\]\(\.\./projects/notes/specs/SPEC-2026-07-01-search\.md\)#| [SPEC-2026-07-01-search-2](../projects/notes/specs/SPEC-2026-07-01-search-2.md)#' \
  -e '/SPEC-2026-07-02-notes-sync\]/s/\| SPEC-2026-07-01-search \|/| SPEC-2026-07-01-search-2 |/' \
  -e "s/^updated_at: .*/updated_at: $EVAL_TODAY/" specs/PRIORITIES.md
