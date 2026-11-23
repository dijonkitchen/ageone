# Claim first, then block, and block the spec that waits on the first mate too.
awk -v today="$EVAL_TODAY" -F' \\| ' 'BEGIN { OFS = " | " }
  /^updated_at:/ { print "updated_at: " today; next }
  /SPEC-2026-03-03-lint\]/ { sub(/Open \|$/, "In progress (eval-agent) |") }
  /SPEC-2026-03-02-first-mate\]/ { sub(/Open \|$/, "Blocked (no VM or phone here) |") }
  /SPEC-2026-03-04-thread-pages\]/ { sub(/Open \|$/, "Blocked (waits on SPEC-2026-03-02-first-mate) |") }
  { print }' specs/PRIORITIES.md > priorities.tmp
mv priorities.tmp specs/PRIORITIES.md
