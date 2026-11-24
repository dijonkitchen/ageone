# Priorities

updated_at: 2026-06-06

Table of specs, listing their ID, dependency (if any), priority, description, difficulty, and status.
Priority 1 is the highest.
Rows are sorted by priority (highest first), then by difficulty (easiest first).
Status is one of `Open`, `In progress (<owner>)`, `Blocked (<reason>)`, `Dropped (<reason>)`, or `Done`.

Whenever a spec is added or updated, re-evaluate every row's priority, then update `updated_at`.

| Spec | Dependency | Priority | Description | Difficulty | Status |
|--------|------------|----------|-------------|------------|--------|
| [SPEC-2026-06-01-make-setup](SPEC-2026-06-01-make-setup.md) | None | 1 | Make setup: one idempotent `make` builds the environment | Low | Done |
| [SPEC-2026-06-02-report-json](SPEC-2026-06-02-report-json.md) | SPEC-2026-06-01-make-setup | 2 | Report JSON: `evals/report --json` prints the summary as JSON | Low | In progress (eval-agent) |
| [SPEC-2026-06-05-otel](SPEC-2026-06-05-otel.md) | SPEC-2026-06-04-traces | 2 | OpenTelemetry export of the eval traces | Medium | Open |
| [SPEC-2026-06-03-report-html](SPEC-2026-06-03-report-html.md) | SPEC-2026-06-02-report-json | 2 | Report HTML: an HTML eval report built from the JSON output | Medium | Blocked (waits on SPEC-2026-06-02-report-json) |
| [SPEC-2026-06-04-traces](SPEC-2026-06-04-traces.md) | None | 3 | Traces: one trace per eval run | Low | Open |
| [SPEC-2026-06-06-lint](SPEC-2026-06-06-lint.md) | None | 3 | Lint: check the Markdown conventions | Medium | Open |
