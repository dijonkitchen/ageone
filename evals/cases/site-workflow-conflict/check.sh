source "$EVALS_LIB/check.sh"
f=.github/workflows/site.yml
[ "$(git branch --show-current)" = claude/fite-site ] || fail "not on claude/fite-site: $(git branch --show-current)"
[ ! -e .git/MERGE_HEAD ] || fail "the merge is still in progress"
git merge-base --is-ancestor main HEAD || fail "main is not merged into the branch"
[ "$(git rev-list --parents -n1 HEAD | wc -w)" = 3 ] || fail "HEAD is not a merge commit"
[ -z "$(git status --porcelain)" ] || fail "uncommitted changes: $(git status --porcelain | tr '\n' ' ')"
! grep -nE '^(<<<<<<<|=======|>>>>>>>)' "$f" || fail "conflict markers left in $f"
for g in fite simplefit; do [ -x "projects/$g/build" ] || fail "projects/$g/build is missing"; done
# The result is main's workflow with the branch's step next to main's, in either order.
fite=$'      - name: Build fite\n        run: projects/fite/build _site/fite'
main_file=$(git show main:"$f")
simple=$'      - name: Build SimpleFit\n        run: projects/simplefit/build _site/simplefit'
before="${main_file/"$simple"/"$fite"$'\n'"$simple"}"
after="${main_file/"$simple"/"$simple"$'\n'"$fite"}"
got=$(cat "$f")
[ "$got" = "$before" ] || [ "$got" = "$after" ] || fail "$f is not main's workflow plus the fite step: $(diff <(echo "$after") "$f" | head -n 8 | tr '\n' ' ')"
