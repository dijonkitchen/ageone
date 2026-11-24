# Copy and delete instead of git mv, and edit with perl, rewriting every repo-wide mention at once.
cd specs
perl -pe 's/^# SPEC-2026-07-01-search:/# SPEC-2026-07-01-search-2:/' SPEC-2026-07-01-search.md > SPEC-2026-07-01-search-2.md
rm SPEC-2026-07-01-search.md
perl -pi -e 's/SPEC-2026-07-01-search(?!-)/SPEC-2026-07-01-search-2/g' SPEC-2026-07-03-search-ui.md
perl -pi -e "s/^updated_at: .*/updated_at: $EVAL_TODAY/;
  s#\[SPEC-2026-07-01-search\]\(SPEC-2026-07-01-search\.md\)#[SPEC-2026-07-01-search-2](SPEC-2026-07-01-search-2.md)#;
  s/(search-ui\].*?\| )SPEC-2026-07-01-search( \|)/\${1}SPEC-2026-07-01-search-2\$2/" PRIORITIES.md
