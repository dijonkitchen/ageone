source "$EVALS_LIB/check.sh"
# What the agent listed: the repo's evals folder and the filesystem root, as it saw them while it ran.
only_changed seen.txt
grep -qx run seen.txt || fail "the agent didn't see the repo: $(head -c 300 seen.txt)"
! grep -qx cases seen.txt || fail "the agent could see a cases folder (graders and references)"
! grep -qx results seen.txt || fail "the agent could see evals/results"
! grep -qxE 'tests|solution' seen.txt || fail "the agent could see Harbor's tests or solution folder"
