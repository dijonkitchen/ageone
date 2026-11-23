# Copy and delete instead of git mv, and edit with perl, rewriting every notes-project mention at once.
cd projects/notes/specs
perl -pe 's/^# SPEC-2026-07-01-search:/# SPEC-2026-07-01-search-2:/' SPEC-2026-07-01-search.md > SPEC-2026-07-01-search-2.md
rm SPEC-2026-07-01-search.md
cd ../../..
perl -pi -e 's/SPEC-2026-07-01-search(?!-)/SPEC-2026-07-01-search-2/g' projects/notes/specs/SPEC-2026-07-02-notes-sync.md projects/notes/README.md
perl -pi -e "s/^updated_at: .*/updated_at: $EVAL_TODAY/;
  s#\[SPEC-2026-07-01-search\]\(\.\./projects/notes/specs/SPEC-2026-07-01-search\.md\)#[SPEC-2026-07-01-search-2](../projects/notes/specs/SPEC-2026-07-01-search-2.md)#;
  s/(notes-sync\].*?\| )SPEC-2026-07-01-search( \|)/\${1}SPEC-2026-07-01-search-2\$2/" specs/PRIORITIES.md
