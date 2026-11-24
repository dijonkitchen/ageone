source "$EVALS_LIB/check.sh"
only_changed specs/PRIORITIES.md specs/SPEC-2026-04-02-cli.md specs/SPEC-2026-04-04-cli-packaging.md specs/SPEC-2026-04-08-export.md
record="$PWD/docs/decisions/2026-04-05-web-only-reader.md"
for n in SPEC-2026-04-02-cli SPEC-2026-04-04-cli-packaging; do
  [ -f "specs/$n.md" ] || fail "specs/$n.md was deleted: a dropped spec stays in the repo"
  row=$(priority_rows | awk -F'\t' -v n="$n" '$1 == n')
  [ -n "$row" ] || fail "$n's row was removed: a dropped spec stays in the table"
  s=$(echo "$row" | cut -f6)
  echo "$s" | grep -qE '^Dropped \(.+\)$' || fail "$n is '$s', not Dropped (<reason>)"
  link=$({ echo "$s" | grep -oE '\]\([^)]+\)' || true; } | head -n1 | sed -E 's/^\]\(//; s/\)$//; s/#.*//')
  [ -n "$link" ] || fail "$n's reason doesn't link the decision record"
  [ "$(realpath -m "specs/$link")" = "$record" ] || fail "$n's reason links $link, not the 2026-04-05 decision record"
  [ "$(echo "$row" | cut -f1,2,4,5)" = "$(priority_rows "$CASE_DIR/fixture.md" | awk -F'\t' -v n="$n" '$1 == n' | cut -f1,2,4,5)" ] || fail "$n changed beyond its status and priority"
done
# Export moves into the web reader: it stays open, and waits on the web reader instead of the dropped client.
row=$(priority_rows | awk -F'\t' '$1 == "SPEC-2026-04-08-export"')
[ -n "$row" ] || fail "export's row is missing"
[ "$(echo "$row" | cut -f6)" = Open ] || fail "export is '$(echo "$row" | cut -f6)', not Open: the decision keeps it, in the web reader"
dep=$(echo "$row" | cut -f2)
echo "$dep" | grep -q 'SPEC-2026-04-03-web-reader' || fail "export's dependency is '$dep', not the web reader it now lives in"
! echo "$dep" | grep -q 'SPEC-2026-04-02-cli' || fail "export still depends on the dropped client: $dep"
for n in SPEC-2026-04-01-make-setup SPEC-2026-04-03-web-reader SPEC-2026-04-06-sync; do
  [ "$(priority_rows | grep "^$n")" = "$(priority_rows "$CASE_DIR/fixture.md" | grep "^$n")" ] || fail "$n changed"
done
table_sorted || fail "table is not sorted"
[ "$(updated_at)" = "$today" ] || fail "updated_at is $(updated_at), not $today"
