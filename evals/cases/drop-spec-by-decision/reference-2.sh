# Different wording, a note in each dropped spec pointing to the record, and export rewritten as a web reader feature.
awk -v today="$EVAL_TODAY" '
  /^updated_at:/ { print "updated_at: " today; next }
  /\[SPEC-2026-04-02-cli\]/ { sub(/Open \|$/, "Dropped (no command-line client, per [the 2026-04-05 decision](../docs/decisions/2026-04-05-web-only-reader.md)) |") }
  /\[SPEC-2026-04-04-cli-packaging\]/ { sub(/Open \|$/, "Dropped (packages a client that won'"'"'t be built: [decision](../docs/decisions/2026-04-05-web-only-reader.md#decision)) |") }
  /\[SPEC-2026-04-08-export\]/ { sub(/\| SPEC-2026-04-02-cli \| 3 \| Export: tags and highlights to Markdown \|/, "| [SPEC-2026-04-03-web-reader](SPEC-2026-04-03-web-reader.md) | 3 | Export: a web reader button that saves tags and highlights as Markdown |") }
  { print }' specs/PRIORITIES.md > priorities.tmp
mv priorities.tmp specs/PRIORITIES.md
for n in SPEC-2026-04-02-cli SPEC-2026-04-04-cli-packaging; do
  printf '\nDropped by [Web-Only Reader](../docs/decisions/2026-04-05-web-only-reader.md).\n' >> "specs/$n.md"
done
sed -i 's/^- `reader export --tag <tag>` writes/- An Export button in the web reader writes/' specs/SPEC-2026-04-08-export.md
