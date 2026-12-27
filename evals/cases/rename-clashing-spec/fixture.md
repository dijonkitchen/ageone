# Priorities

updated_at: 2026-07-03

Table of specs, listing their ID, dependency (if any), priority, description, difficulty, and status.
Priority 1 is the highest.
Rows are sorted by priority (highest first), then by difficulty (easiest first).
Status is one of `Open`, `In progress (<owner>)`, `Blocked (<reason>)`, `Dropped (<reason>)`, or `Done`.

Whenever a spec is added or updated, re-evaluate every row's priority, then update `updated_at`.

| Spec | Dependency | Priority | Description | Difficulty | Status |
|--------|------------|----------|-------------|------------|--------|
| [SPEC-2026-06-30-make-setup](SPEC-2026-06-30-make-setup.md) | None | 1 | Make setup: one idempotent `make` builds the environment | Low | Done |
| [SPEC-2026-07-01-search](SPEC-2026-07-01-search.md) | SPEC-2026-06-30-make-setup | 2 | Search: full-text search across the repo's docs | Medium | Open |
| [SPEC-2026-07-01-search](../projects/notes/specs/SPEC-2026-07-01-search.md) | None | 3 | Notes search: find saved notes by tag | Low | Open |
| [SPEC-2026-07-02-notes-sync](../projects/notes/specs/SPEC-2026-07-02-notes-sync.md) | SPEC-2026-07-01-search | 3 | Notes sync: send tagged notes to the phone | Medium | Open |
| [SPEC-2026-07-03-search-ui](SPEC-2026-07-03-search-ui.md) | SPEC-2026-07-01-search | 4 | Search UI: a search page on the docs site | Medium | Open |
