set -euo pipefail
rm -f specs/SPEC-*.md
cp "$CASE_DIR/fixture.md" specs/PRIORITIES.md
cp "$CASE_DIR/first-mate.md" specs/SPEC-2026-03-02-first-mate.md
cp "$CASE_DIR/done-alerts.md" specs/SPEC-2026-03-08-done-alerts.md
for s in make-setup:"Make Setup" search-index:"Search Index" search-page:"Search Page" thread-pages:"Thread Pages" lint:"Lint" digest:"Digest"; do
  id=$(grep -oE "SPEC-2026-03-0[0-9]-${s%%:*}" specs/PRIORITIES.md | head -n1)
  printf '# %s: %s\n\n## Functional requirements\n\n## Non-functional requirements\n\n## Definition of done\n\n1. It works.\n' "$id" "${s#*:}" > "specs/$id.md"
done
