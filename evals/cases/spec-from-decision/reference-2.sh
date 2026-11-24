# Another slug and layout, a linked dependency, the site and lint moved down a priority so the nightly spec lands first,
# the row placed by sorting, and a link back from the record.
n="SPEC-$EVAL_TODAY-nightly-eval-workflow"
{
  echo "# $n: Nightly Eval Workflow"
  echo
  echo "As decided in [the nightly evals record](../docs/decisions/2026-05-04-nightly-evals.md#decision), evals run nightly in CI."
  echo
  echo "## Functional requirements"
  echo
  echo "Every case runs once a night on cheap; results are committed; a drop opens an issue."
  echo
  echo "## Non-functional requirements"
  echo
  echo "Under one dollar a night."
  echo
  echo "## Definition of done"
  echo
  echo "1. A scheduled run commits results."
  echo "2. A simulated drop opens an issue."
} > "specs/$n.md"
row="| [$n]($n.md) | [SPEC-2026-05-01-eval-runner](SPEC-2026-05-01-eval-runner.md) | 1 | Nightly eval workflow | Medium | Open |"
sed -i -E 's/^(\| \[SPEC-2026-05-02-site\][^|]*\|[^|]*\| )2 /\13 /; s/^(\| \[SPEC-2026-05-03-lint\][^|]*\|[^|]*\| )3 /\14 /' specs/PRIORITIES.md
{ grep -vE '^\| \[SPEC-' specs/PRIORITIES.md | sed -e "s/^updated_at: .*/updated_at: $EVAL_TODAY/"; } > head.tmp
{ grep -E '^\| \[SPEC-' specs/PRIORITIES.md; echo "$row"; } |
  awk -F'|' '{ d = ($6 ~ /Low/) ? 1 : ($6 ~ /Medium/) ? 2 : 3; printf "%06d%d\t%s\n", $4, d, $0 }' | sort -s -k1,1 | cut -f2- > rows.tmp
cat head.tmp rows.tmp > specs/PRIORITIES.md
rm head.tmp rows.tmp
printf '\nSpec: [%s](../../specs/%s.md).\n' "$n" "$n" >> docs/decisions/2026-05-04-nightly-evals.md
