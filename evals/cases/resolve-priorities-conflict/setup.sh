# A spec branch and main both add a row at the same place in the priority table, and main also finishes a spec,
# so merging main into the branch conflicts.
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
git add -A && git commit -qm "docs: spec weather alerts"
git checkout -q main
cp "$CASE_DIR/main.md" specs/PRIORITIES.md
spec SPEC-2026-02-12-rss-digest "RSS Digest" "A daily email lists new posts from followed feeds."
git add -A && git commit -qm "docs: finish the model gateway and spec an RSS digest"
git checkout -q claude/spec-weather-alerts
