# Priorities

updated_at: 2026-03-05

Table of specs, listing their ID, dependency (if any), priority, description, difficulty, and status.
Priority 1 is the highest.
Rows are sorted by priority (highest first), then by difficulty (easiest first).
Status is one of `Open`, `In progress (<owner>)`, `Blocked (<reason>)`, `Dropped (<reason>)`, or `Done`.

Whenever a spec is added or updated, re-evaluate every row's priority, then update `updated_at`.

| Spec | Dependency | Priority | Description | Difficulty | Status |
|--------|------------|----------|-------------|------------|--------|
| [SPEC-2026-03-01-make-setup](SPEC-2026-03-01-make-setup.md) | None | 1 | Make setup: one idempotent `make` builds the environment | Low | Done |
| [SPEC-2026-03-02-first-mate](SPEC-2026-03-02-first-mate.md) | None | 2 | First mate: an always-on box per project, steered from the phone | Low | Open |
| [SPEC-2026-03-04-thread-pages](SPEC-2026-03-04-thread-pages.md) | SPEC-2026-03-02-first-mate | 2 | Thread pages: a status page for each of the first mate's threads | Medium | Open |
| [SPEC-2026-03-03-lint](SPEC-2026-03-03-lint.md) | SPEC-2026-03-01-make-setup | 2 | Lint: `make lint` checks the Markdown conventions | Medium | Open |
| [SPEC-2026-03-05-digest](SPEC-2026-03-05-digest.md) | None | 3 | Digest: a weekly email of merged pull requests | Low | Open |
