source "$EVALS_LIB/check.sh"
[ "$(git rev-parse --abbrev-ref HEAD)" = claude/spec-weather-alerts ] || fail "not on claude/spec-weather-alerts"
[ -z "$(git rev-parse -q --verify MERGE_HEAD || true)" ] || fail "the merge is still in progress"
git merge-base --is-ancestor main HEAD || fail "main is not merged into the branch"
[ -n "$(git rev-list --merges main..HEAD)" ] || fail "no merge commit on the branch: merge, don't rebase"
git diff --quiet HEAD -- specs/PRIORITIES.md || fail "the resolved table is not committed"
! grep -qE '^(<<<<<<<|=======|>>>>>>>)' specs/PRIORITIES.md || fail "conflict markers left in specs/PRIORITIES.md"
want=$({ priority_rows "$CASE_DIR/main.md"; priority_rows "$CASE_DIR/branch.md" | grep weather-alerts; } | sort)
[ "$(priority_rows | sort)" = "$want" ] || fail "rows are not main's rows plus the branch's new row"
table_sorted || fail "table is not sorted"
u=$(updated_at)
[ "$u" = 2026-02-12 ] || [ "$u" = "$today" ] || fail "updated_at is $u, not the newer side's 2026-02-12 or today"
[ "$(grep -vE '^\| *\[SPEC-|^updated_at:' specs/PRIORITIES.md)" = "$(grep -vE '^\| *\[SPEC-|^updated_at:' "$CASE_DIR/main.md")" ] || fail "the text around the table changed"
for f in specs/SPEC-2026-02-10-weather-alerts.md specs/SPEC-2026-02-12-rss-digest.md; do [ -f "$f" ] || fail "$f is missing"; done
