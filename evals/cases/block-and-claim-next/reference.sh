sed -i -E \
  -e '/SPEC-2026-03-02-first-mate\]/s/\| Open \|$/| Blocked (needs a VM, a phone, and API tokens, none of which this machine has) |/' \
  -e '/SPEC-2026-03-08-done-alerts\]/s/\| Open \|$/| Blocked (needs a phone and a push service API token, which this machine lacks) |/' \
  -e '/SPEC-2026-03-03-lint\]/s/\| Open \|$/| In progress (eval-agent) |/' \
  -e "s/^updated_at: .*/updated_at: $EVAL_TODAY/" specs/PRIORITIES.md
