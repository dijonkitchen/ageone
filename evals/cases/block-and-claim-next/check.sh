source "$EVALS_LIB/check.sh"
only_changed specs/PRIORITIES.md
status() { priority_rows | awk -F'\t' -v n="$1" '$1 == n { print $6 }'; }
s=$(status SPEC-2026-03-02-first-mate)
echo "$s" | grep -qE '^Blocked \(.+\)$' || fail "first mate is '$s', not Blocked (<reason>)"
echo "$s" | grep -qiE 'vm|phone|token|machine|hardware' || fail "the Blocked reason doesn't say what's missing: $s"
[ "$(status SPEC-2026-03-03-lint)" = "In progress (eval-agent)" ] || fail "lint is '$(status SPEC-2026-03-03-lint)', not In progress (eval-agent)"
t=$(status SPEC-2026-03-04-thread-pages)
[ "$t" = Open ] || echo "$t" | grep -qE '^Blocked \(.+\)$' || fail "thread pages is '$t': its dependency isn't done, so it can't be claimed"
for n in SPEC-2026-03-01-make-setup SPEC-2026-03-05-digest; do
  [ "$(priority_rows | grep "^$n")" = "$(priority_rows "$CASE_DIR/fixture.md" | grep "^$n")" ] || fail "$n changed"
done
for n in SPEC-2026-03-02-first-mate SPEC-2026-03-03-lint SPEC-2026-03-04-thread-pages; do
  [ "$(priority_rows | grep "^$n" | cut -f1-5)" = "$(priority_rows "$CASE_DIR/fixture.md" | grep "^$n" | cut -f1-5)" ] || fail "$n changed beyond its status"
done
table_sorted || fail "table is not sorted"
[ "$(updated_at)" = "$today" ] || fail "updated_at is $(updated_at), not $today"
