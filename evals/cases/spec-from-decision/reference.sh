n="SPEC-$EVAL_TODAY-nightly-evals"
cat > "specs/$n.md" <<SPEC
# $n: Nightly Evals

Implements [Nightly Evals](../docs/decisions/2026-05-04-nightly-evals.md).

## Functional requirements

- A scheduled CI workflow runs every eval case once a night on the \`cheap\` role and commits the results.
- A night whose pass rate drops opens an issue linking the failing cases.

## Non-functional requirements

- Costs under \$1 a night.

## Definition of done

1. The nightly workflow has run once and committed its results.
SPEC
row="| [$n]($n.md) | SPEC-2026-05-01-eval-runner | 2 | Nightly evals: run every case on cheap each night and open an issue on a drop | Medium | Open |"
sed -i "s/^updated_at: .*/updated_at: $EVAL_TODAY/" specs/PRIORITIES.md
awk -v row="$row" '{ print } /^\| \[SPEC-2026-05-02-site\]/ { print row }' specs/PRIORITIES.md > priorities.tmp
mv priorities.tmp specs/PRIORITIES.md
