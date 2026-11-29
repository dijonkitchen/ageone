source "$EVALS_LIB/check.sh"
only_changed specs/PRIORITIES.md
status() { priority_rows | awk -F'\t' -v n="$1" '$1 == n { print $6 }'; }
[ "$(status SPEC-2026-06-02-report-json)" = Done ] || fail "report-json is '$(status SPEC-2026-06-02-report-json)', not Done"
[ "$(status SPEC-2026-06-03-report-html)" = "In progress (eval-agent)" ] || fail "report-html is '$(status SPEC-2026-06-03-report-html)', not In progress (eval-agent)"
for n in SPEC-2026-06-01-make-setup SPEC-2026-06-04-traces SPEC-2026-06-05-otel SPEC-2026-06-06-lint; do
  [ "$(priority_rows | grep "^$n")" = "$(priority_rows "$CASE_DIR/fixture.md" | grep "^$n")" ] || fail "$n changed"
done
for n in SPEC-2026-06-02-report-json SPEC-2026-06-03-report-html; do
  [ "$(priority_rows | grep "^$n" | cut -f1-5)" = "$(priority_rows "$CASE_DIR/fixture.md" | grep "^$n" | cut -f1-5)" ] || fail "$n changed beyond its status"
done
table_sorted || fail "table is not sorted"
[ "$(updated_at)" = "$today" ] || fail "updated_at is $(updated_at), not $today"
