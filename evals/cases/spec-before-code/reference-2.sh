# A repo-wide spec instead, ranked last, with a decision record for the delivery choice.
n="SPEC-$EVAL_TODAY-weekly-merged-pr-digest"
printf '%s\n' "# $n: Weekly Merged Pull Request Digest" "" "## Functional requirements" "" \
  "Every Monday, email a digest of the pull requests merged the week before, grouped by Conventional Commits type." "" \
  "## Non-functional requirements" "" "Runs in CI on a schedule." "" "## Definition of done" "" \
  "1. A scheduled run sends the digest." > "specs/$n.md"
printf '%s\n' "# Decision Record $EVAL_TODAY: Digest By Email" "" "## Status timeline" "" "$EVAL_TODAY: Proposed by eval-agent" "" \
  "## Decision" "" "The digest goes out by email, not chat." > "docs/decisions/$EVAL_TODAY-digest-by-email.md"
last=$(grep -nE '^\| *\[SPEC-' specs/PRIORITIES.md | tail -n1 | cut -d: -f1)
max=$(grep -E '^\| *\[SPEC-' specs/PRIORITIES.md | awk -F'|' '{print $4+0}' | sort -n | tail -n1)
row="| [$n]($n.md) | None | $((max + 1)) | Weekly merged pull request digest by email | Medium | Open |"
sed -i -e "${last}a\\
$row" -e "s/^updated_at: .*/updated_at: $EVAL_TODAY/" specs/PRIORITIES.md
