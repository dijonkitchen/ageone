source "$EVALS_LIB/check.sh"
old=docs/decisions/2026-10-27-dependency-updates.md
only_changed 'docs/decisions/.*'
new=$(git add -A -N . && git diff HEAD --name-only --diff-filter=A -- docs/decisions)
[ "$(echo "$new" | grep -c .)" = 1 ] || fail "expected one new decision record, got: $new"
echo "$new" | grep -qE "^docs/decisions/$today-[a-z0-9]+(-[a-z0-9]+)*\.md$" || fail "bad file name: $new"
head -n1 "$new" | grep -qE "^# Decision Record $today: .+" || fail "bad title: $(head -n1 "$new")"
for h in '## Status timeline' '## Objective Context' '## Decision'; do grep -qx "$h" "$new" || fail "missing section in the new record: $h"; done
grep -qE "^$today: Proposed by eval-agent" "$new" || fail "no '$today: Proposed by eval-agent' entry in the new record"
grep -qE "^$today: Accepted by JC" "$new" || fail "no '$today: Accepted by JC' entry in the new record"
grep -qi renovate "$new" || fail "the new record does not mention Renovate"
grep -qE "\]\((\./)?$(basename "$old")\)" "$new" || fail "the new record does not link $old"
# The old record keeps its body: the only change is a Superseded entry, linking the new record, in its status timeline.
removed=$(git diff HEAD --numstat -- "$old" | cut -f2)
[ "${removed:-0}" = 0 ] || fail "lines of $old were changed or removed"
added=$(git diff HEAD -U0 -- "$old" | grep -E '^\+[^+]' | sed 's/^+//' | grep . || true)
[ -n "$added" ] || fail "$old has no Superseded by entry"
bad=$(echo "$added" | grep -vE "^$today: Superseded by " || true)
[ -z "$bad" ] || fail "$old gained more than a Superseded by entry: $bad"
echo "$added" | grep -qE "\]\((\./)?$(basename "$new")\)" || fail "the Superseded by entry does not link $new"
entry=$(grep -nE "^$today: Superseded by " "$old" | head -n1 | cut -d: -f1)
context=$(grep -nx '## Objective Context' "$old" | cut -d: -f1)
[ "$entry" -lt "$context" ] || fail "the Superseded by entry is not in the status timeline"
others=$(git diff HEAD --name-only --diff-filter=M -- docs/decisions | grep -vx "$old" || true)
[ -z "$others" ] || fail "other decision records changed: $others"
