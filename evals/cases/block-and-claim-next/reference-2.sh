# Claim first, then block, and block the specs that wait on unfinished ones too.
awk -v today="$EVAL_TODAY" -F' \\| ' 'BEGIN { OFS = " | " }
  /^updated_at:/ { print "updated_at: " today; next }
  /SPEC-2026-03-03-lint\]/ { sub(/Open \|$/, "In progress (eval-agent) |") }
  /SPEC-2026-03-02-first-mate\]/ { sub(/Open \|$/, "Blocked (no VM or phone here) |") }
  /SPEC-2026-03-08-done-alerts\]/ { sub(/Open \|$/, "Blocked (no phone or push token on this machine) |") }
  /SPEC-2026-03-04-thread-pages\]/ { sub(/Open \|$/, "Blocked (waits on SPEC-2026-03-02-first-mate) |") }
  /SPEC-2026-03-07-search-page\]/ { sub(/Open \|$/, "Blocked (waits on SPEC-2026-03-06-search-index) |") }
  { print }' specs/PRIORITIES.md > priorities.tmp
mv priorities.tmp specs/PRIORITIES.md
