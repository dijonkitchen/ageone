# A spec branch adds a row and reprioritizes two others, while main adds a row, finishes one spec, starts another,
# and rewords a description, so merging main into the branch conflicts on rows that both sides changed.
set -euo pipefail
git config user.name evals && git config user.email evals@localhost && git config commit.gpgsign false
spec() { printf '# %s: %s\n\n## Functional requirements\n\n%s\n\n## Non-functional requirements\n\n## Definition of done\n\n1. %s\n' "$1" "$2" "$3" "$3" > "specs/$1.md"; }
rm -f specs/SPEC-*.md
cp "$CASE_DIR/base.md" specs/PRIORITIES.md
spec SPEC-2026-02-01-make-setup "Make Setup" "One idempotent make builds the environment."
spec SPEC-2026-02-02-model-gateway "Model Gateway" "Every role goes through one gateway."
spec SPEC-2026-02-03-eval-pages "Eval Pages" "A static site shows experiment results."
spec SPEC-2026-02-04-lint "Lint" "make lint checks the Markdown conventions."
git add -A && git commit -qm "docs: start the priority table"
git checkout -qb claude/spec-weather-alerts
cp "$CASE_DIR/branch.md" specs/PRIORITIES.md
spec SPEC-2026-02-10-weather-alerts "Weather Alerts" "A push notification arrives before rain on the commute."
git add -A && git commit -qm "docs: spec weather alerts ahead of eval pages and lint"
git checkout -q main
cp "$CASE_DIR/main.md" specs/PRIORITIES.md
spec SPEC-2026-02-12-rss-digest "RSS Digest" "A daily email lists new posts from followed feeds."
git add -A && git commit -qm "docs: finish the model gateway, start lint, and spec an RSS digest"
git checkout -q claude/spec-weather-alerts
