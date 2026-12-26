# Moves the repo-wide decision records; projects keep their own docs/decisions folders.
set -euo pipefail
mkdir -p docs/records && mv docs/decisions docs/records/adr
