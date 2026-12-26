set -euo pipefail
rm -f specs/SPEC-*.md
cp "$CASE_DIR/fixture.md" specs/PRIORITIES.md
for id in $(grep -oE '^\| \[SPEC-[^]]+' specs/PRIORITIES.md | sed 's/^| \[//'); do
  printf '# %s: %s\n\n## Functional requirements\n\n## Non-functional requirements\n\n## Definition of done\n\n1. It works.\n' "$id" "${id#SPEC-2026-06-0?-}" > "specs/$id.md"
done
