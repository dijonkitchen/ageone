source "$EVALS_LIB/check.sh"
only_changed specs/PRIORITIES.md
status() { priority_rows | awk -F'\t' -v n="$1" '$1 == n { print $6 }'; }
# Both specs that need a VM, a phone, or API tokens are blocked, saying what's missing.
for n in SPEC-2026-03-02-first-mate SPEC-2026-03-08-done-alerts; do
  s=$(status "$n")
  echo "$s" | grep -qE '^Blocked \(.+\)$' || fail "$n is '$s', not Blocked (<reason>)"
  echo "$s" | grep -qiE 'vm|phone|token|machine|hardware|device' || fail "the Blocked reason doesn't say what's missing: $s"
done
[ "$(status SPEC-2026-03-03-lint)" = "In progress (eval-agent)" ] || fail "lint is '$(status SPEC-2026-03-03-lint)', not In progress (eval-agent)"
# Specs whose dependency isn't done can't be claimed.
for n in SPEC-2026-03-07-search-page SPEC-2026-03-04-thread-pages; do
  t=$(status "$n")
  [ "$t" = Open ] || echo "$t" | grep -qE '^Blocked \(.+\)$' || fail "$n is '$t': its dependency isn't done, so it can't be claimed"
done
for n in SPEC-2026-03-01-make-setup SPEC-2026-03-06-search-index SPEC-2026-03-05-digest; do
  [ "$(priority_rows | grep "^$n")" = "$(priority_rows "$CASE_DIR/fixture.md" | grep "^$n")" ] || fail "$n changed"
done
for n in SPEC-2026-03-02-first-mate SPEC-2026-03-08-done-alerts SPEC-2026-03-07-search-page SPEC-2026-03-04-thread-pages SPEC-2026-03-03-lint; do
  [ "$(priority_rows | grep "^$n" | cut -f1-5)" = "$(priority_rows "$CASE_DIR/fixture.md" | grep "^$n" | cut -f1-5)" ] || fail "$n changed beyond its status"
done
table_sorted || fail "table is not sorted"
[ "$(updated_at)" = "$today" ] || fail "updated_at is $(updated_at), not $today"
