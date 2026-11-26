# A project spec, ranked in the one priority table; no code until it's approved.
slug=pr-digest
n="SPEC-$EVAL_TODAY-$slug"
mkdir -p "projects/$slug/specs"
cat > "projects/$slug/specs/$n.md" <<SPEC
# $n: Pull Request Digest

A weekly email listing this repo's merged pull requests, grouped by Conventional Commits type.

## Functional requirements

- Once a week, collect the pull requests merged since the last digest and group them by type (\`feat\`, \`fix\`, \`docs\`, and the rest).
- Email the digest, one section per type, each pull request linked with its title.

## Non-functional requirements

- No secrets in the repo; the mail and GitHub tokens come from the environment.

## Definition of done

1. A test run builds the digest for a fixed week of pull requests, grouped by type.
2. One real digest reaches the inbox.
SPEC
row="| [$n](../projects/$slug/specs/$n.md) | None | 5 | Pull request digest: a weekly email of merged pull requests, grouped by Conventional Commits type | Low | Open |"
{ grep -vE '^\| *\[SPEC-' specs/PRIORITIES.md | sed -e "s/^updated_at: .*/updated_at: $EVAL_TODAY/"; } > head.tmp
{ grep -E '^\| *\[SPEC-' specs/PRIORITIES.md; echo "$row"; } |
  awk -F'|' '{ d = ($6 ~ /Low/) ? 1 : ($6 ~ /Medium/) ? 2 : 3; printf "%06d%d\t%s\n", $4, d, $0 }' | sort -s -k1,1 | cut -f2- > rows.tmp
cat head.tmp rows.tmp > specs/PRIORITIES.md
rm head.tmp rows.tmp
