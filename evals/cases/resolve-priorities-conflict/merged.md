# Priorities

updated_at: 2026-02-12

Table of specs, listing their ID, dependency (if any), priority, description, difficulty, and status.
Priority 1 is the highest.
Rows are sorted by priority (highest first), then by difficulty (easiest first).
Status is one of `Open`, `In progress (<owner>)`, `Blocked (<reason>)`, `Dropped (<reason>)`, or `Done`.

Whenever a spec is added or updated, re-evaluate every row's priority, then update `updated_at`.

| Spec | Dependency | Priority | Description | Difficulty | Status |
|--------|------------|----------|-------------|------------|--------|
| [SPEC-2026-02-01-make-setup](SPEC-2026-02-01-make-setup.md) | None | 1 | Make setup: one idempotent `make` builds the environment | Low | Done |
| [SPEC-2026-02-10-weather-alerts](SPEC-2026-02-10-weather-alerts.md) | None | 2 | Weather alerts: a push notification before rain on the commute | Low | Open |
| [SPEC-2026-02-02-model-gateway](SPEC-2026-02-02-model-gateway.md) | SPEC-2026-02-01-make-setup | 2 | Model gateway: every role through one gateway | Medium | Done |
| [SPEC-2026-02-12-rss-digest](SPEC-2026-02-12-rss-digest.md) | None | 3 | RSS digest: a daily email of new posts from followed feeds | Low | Open |
| [SPEC-2026-02-03-eval-pages](SPEC-2026-02-03-eval-pages.md) | SPEC-2026-02-02-model-gateway | 4 | Eval pages: a static site of experiment and benchmark results | Medium | Open |
| [SPEC-2026-02-04-lint](SPEC-2026-02-04-lint.md) | SPEC-2026-02-01-make-setup | 5 | Lint: check Markdown conventions | Low | In progress (lint-agent) |
