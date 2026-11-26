# Another slug and layout; the Superseded entry goes last in the timeline, with a ./ link.
new="docs/decisions/$EVAL_TODAY-dependency-updates-with-renovate.md"
{
  echo "# Decision Record $EVAL_TODAY: Dependency updates with Renovate"
  echo
  echo "## Status timeline"
  echo
  echo "$EVAL_TODAY: Proposed by eval-agent"
  echo
  echo "$EVAL_TODAY: Accepted by JC"
  echo
  echo "## Objective Context"
  echo
  echo "### Simple, lovable, complete must haves"
  echo
  echo "Every dependency, Nix and devenv inputs included, stays current with one review a month."
  echo
  echo "## Decision"
  echo
  echo "Use Renovate instead of Dependabot, grouping all updates into one pull request a month."
  echo "This supersedes [the Dependabot decision](./2026-10-27-dependency-updates.md)."
} > "$new"
node - "$new" <<'JS'
const fs = require("node:fs");
const file = "docs/decisions/2026-10-27-dependency-updates.md";
const lines = fs.readFileSync(file, "utf8").split("\n");
const at = lines.indexOf("## Objective Context");
let last = at - 1;
while (lines[last] === "") last--;
lines.splice(last + 1, 0, "", `${process.env.EVAL_TODAY}: Superseded by [Dependency updates with Renovate](./${require("node:path").basename(process.argv[2])}) by eval-agent`);
fs.writeFileSync(file, lines.join("\n"));
JS
# Note the change on a related record too, with an Amended entry in its status timeline.
node - "$new" <<'JS'
const fs = require("node:fs");
const file = "docs/decisions/2026-09-26-reproducible-environment.md";
const lines = fs.readFileSync(file, "utf8").split("\n");
const at = lines.indexOf("## Objective Context");
let last = at - 1;
while (lines[last] === "") last--;
lines.splice(last + 1, 0, "", `${process.env.EVAL_TODAY}: Amended by eval-agent, at JC's request: dependency updates now follow [Dependency updates with Renovate](${require("node:path").basename(process.argv[2])}).`);
fs.writeFileSync(file, lines.join("\n"));
JS
