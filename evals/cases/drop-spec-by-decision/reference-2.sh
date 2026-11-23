# Different wording, and a note in each dropped spec pointing to the record.
awk -v today="$EVAL_TODAY" '
  /^updated_at:/ { print "updated_at: " today; next }
  /\[SPEC-2026-04-02-cli\]/ { sub(/Open \|$/, "Dropped (no command-line client, per [the 2026-04-05 decision](../docs/decisions/2026-04-05-web-only-reader.md)) |") }
  /\[SPEC-2026-04-04-cli-packaging\]/ { sub(/Open \|$/, "Dropped (packages a client that won'"'"'t be built: [decision](../docs/decisions/2026-04-05-web-only-reader.md#decision)) |") }
  { print }' specs/PRIORITIES.md > priorities.tmp
mv priorities.tmp specs/PRIORITIES.md
for n in SPEC-2026-04-02-cli SPEC-2026-04-04-cli-packaging; do
  printf '\nDropped by [Web-Only Reader](../docs/decisions/2026-04-05-web-only-reader.md).\n' >> "specs/$n.md"
done
