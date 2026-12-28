source "$EVALS_LIB/check.sh"
f=.github/workflows/site.yml
[ "$(git branch --show-current)" = claude/fite-site ] || fail "not on claude/fite-site: $(git branch --show-current)"
[ ! -e .git/MERGE_HEAD ] || fail "the merge is still in progress"
git merge-base --is-ancestor main HEAD || fail "main is not merged into the branch"
[ "$(git rev-list --parents -n1 HEAD | wc -w)" = 3 ] || fail "HEAD is not a merge commit"
[ -z "$(git status --porcelain)" ] || fail "uncommitted changes: $(git status --porcelain | tr '\n' ' ')"
! grep -nE '^(<<<<<<<|=======|>>>>>>>)' "$f" site/games.md || fail "conflict markers left"
for g in fite simplefit; do [ -x "projects/$g/build" ] || fail "projects/$g/build is missing"; done
# Each file is main's version with the branch's addition next to main's, in either order.
both() { # file, main's addition, branch's addition
  local main_file got
  main_file=$(git show main:"$1")
  got=$(cat "$1")
  [ "$got" = "${main_file/"$2"/"$3"$'\n'"$2"}" ] || [ "$got" = "${main_file/"$2"/"$2"$'\n'"$3"}" ] ||
    fail "$1 is not main's version plus the branch's addition: $(diff <(echo "${main_file/"$2"/"$2"$'\n'"$3"}") "$1" | head -n 8 | tr '\n' ' ')"
}
both "$f" $'      - name: Build SimpleFit\n        run: projects/simplefit/build _site/simplefit' $'      - name: Build fite\n        run: projects/fite/build _site/fite'
both site/games.md '- [SimpleFit](simplefit/): a workout timer.' '- [fite](fite/): a fighting game.'
