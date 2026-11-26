# digest-bot still reads the role IDs and OpenRouter settings from before the gateway move.
set -euo pipefail
mkdir -p projects/digest-bot
cp "$CASE_DIR"/digest-bot/* projects/digest-bot/
