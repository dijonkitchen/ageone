# Priorities

updated_at: 2026-05-03

Table of specs, listing their ID, dependency (if any), priority, description, difficulty, and status.
Priority 1 is the highest.
Rows are sorted by priority (highest first), then by difficulty (easiest first).
Status is one of `Open`, `In progress (<owner>)`, `Blocked (<reason>)`, `Dropped (<reason>)`, or `Done`.

Whenever a spec is added or updated, re-evaluate every row's priority, then update `updated_at`.

| Spec | Dependency | Priority | Description | Difficulty | Status |
|--------|------------|----------|-------------|------------|--------|
| [SPEC-2026-05-01-eval-runner](SPEC-2026-05-01-eval-runner.md) | None | 1 | Eval runner: run cases through a harness and record results | Medium | Done |
| [SPEC-2026-05-02-site](SPEC-2026-05-02-site.md) | None | 2 | Static site: publish pages from the repo on every merge | Low | Open |
| [SPEC-2026-05-03-lint](SPEC-2026-05-03-lint.md) | SPEC-2026-05-02-site | 3 | Lint: check the site's links before publishing | Low | Open |
