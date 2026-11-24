sed -i -E \
  -e '/SPEC-2026-06-02-report-json\]/s/\| In progress \(eval-agent\) \|$/| Done |/' \
  -e '/SPEC-2026-06-03-report-html\]/s/\| Blocked \([^)]*\) \|$/| In progress (eval-agent) |/' \
  -e "s/^updated_at: .*/updated_at: $EVAL_TODAY/" specs/PRIORITIES.md
