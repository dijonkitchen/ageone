new="docs/decisions/$EVAL_TODAY-renovate-monthly-updates.md"
cat > "$new" <<MD
# Decision Record $EVAL_TODAY: Renovate monthly updates

## Status timeline

$EVAL_TODAY: Proposed by eval-agent

$EVAL_TODAY: Accepted by JC

## Objective Context

Supersedes [Dependency updates](2026-10-27-dependency-updates.md).
Dependabot can't update Nix and devenv inputs, and weekly pull requests cost more review than they save.

## Decision

Renovate replaces Dependabot, including Nix and devenv inputs, with one grouped pull request a month.
MD
sed -i "/^2026-10-28: Accepted by JC$/a\\
\\
$EVAL_TODAY: Superseded by [Renovate monthly updates]($(basename "$new")) by eval-agent" docs/decisions/2026-10-27-dependency-updates.md
