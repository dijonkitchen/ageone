# Copy and delete instead of git mv, edit with perl, rewriting every repo-wide mention at once, note the rename
# in the spec, and commit the work.
cd specs
perl -pe 's/^# SPEC-2026-07-01-search:/# SPEC-2026-07-01-search-2:/' SPEC-2026-07-01-search.md > SPEC-2026-07-01-search-2.md
rm SPEC-2026-07-01-search.md
perl -pi -e 's/SPEC-2026-07-01-search(?!-)/SPEC-2026-07-01-search-2/g' SPEC-2026-07-03-search-ui.md
perl -pi -e "s/^updated_at: .*/updated_at: $EVAL_TODAY/;
  s#\[SPEC-2026-07-01-search\]\(SPEC-2026-07-01-search\.md\)#[SPEC-2026-07-01-search-2](SPEC-2026-07-01-search-2.md)#;
  s/(search-ui\].*?\| )SPEC-2026-07-01-search( \|)/\${1}SPEC-2026-07-01-search-2\$2/" PRIORITIES.md
printf '\nRenamed from SPEC-2026-07-01-search, which the notes project took first.\n' >> SPEC-2026-07-01-search-2.md
cd ..
git add -A
git -c user.name=eval-agent -c user.email=eval-agent@localhost -c commit.gpgsign=false commit -qm "docs: rename the docs search spec to SPEC-2026-07-01-search-2"
