set -euo pipefail
rm -f specs/SPEC-*.md
cp "$CASE_DIR/fixture.md" specs/PRIORITIES.md
cp "$CASE_DIR/decision.md" docs/decisions/2026-04-05-web-only-reader.md
for id in $(grep -oE '^\| \[SPEC-[^]]+' specs/PRIORITIES.md | sed 's/^| \[//'); do
  printf '# %s: %s\n\n## Functional requirements\n\n## Non-functional requirements\n\n## Definition of done\n\n1. It works.\n' "$id" "${id#SPEC-2026-04-0?-}" > "specs/$id.md"
done
cp "$CASE_DIR/export.md" specs/SPEC-2026-04-08-export.md
