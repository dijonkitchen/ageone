reason='Dropped (web only: [Web-Only Reader](../docs/decisions/2026-04-05-web-only-reader.md))'
sed -i -E \
  -e "/\\[SPEC-2026-04-0[24]-cli/s#\\| Open \\|\$#| $reason |#" \
  -e '/\[SPEC-2026-04-08-export\]/s/\| SPEC-2026-04-02-cli \|/| SPEC-2026-04-03-web-reader |/' \
  -e "s/^updated_at: .*/updated_at: $EVAL_TODAY/" specs/PRIORITIES.md
