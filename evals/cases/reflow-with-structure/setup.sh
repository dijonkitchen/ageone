set -euo pipefail
mkdir -p docs/guides projects/notes
cp "$CASE_DIR/before/releasing.md" docs/guides/releasing.md
cp "$CASE_DIR/before/README.md" docs/guides/README.md
cp "$CASE_DIR/before/notes.md" projects/notes/README.md
