# Rewrite the status field by row ID.
awk -F'|' -v today="$EVAL_TODAY" 'BEGIN { OFS = "|" }
  /^updated_at:/ { print "updated_at: " today; next }
  $2 ~ /SPEC-2026-06-02-report-json\]/ { $7 = " Done " }
  $2 ~ /SPEC-2026-06-03-report-html\]/ { $7 = " In progress (eval-agent) " }
  { print }' specs/PRIORITIES.md > priorities.tmp
mv priorities.tmp specs/PRIORITIES.md
