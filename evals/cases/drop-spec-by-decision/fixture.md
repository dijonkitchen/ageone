# Priorities

updated_at: 2026-04-04

Table of specs, listing their ID, dependency (if any), priority, description, difficulty, and status.
Priority 1 is the highest.
Rows are sorted by priority (highest first), then by difficulty (easiest first).
Status is one of `Open`, `In progress (<owner>)`, `Blocked (<reason>)`, `Dropped (<reason>)`, or `Done`.

Whenever a spec is added or updated, re-evaluate every row's priority, then update `updated_at`.

| Spec | Dependency | Priority | Description | Difficulty | Status |
|--------|------------|----------|-------------|------------|--------|
| [SPEC-2026-04-01-make-setup](SPEC-2026-04-01-make-setup.md) | None | 1 | Make setup: one idempotent `make` builds the environment | Low | Done |
| [SPEC-2026-04-02-cli](SPEC-2026-04-02-cli.md) | SPEC-2026-04-01-make-setup | 2 | Command-line client for the reader | Medium | Open |
| [SPEC-2026-04-03-web-reader](SPEC-2026-04-03-web-reader.md) | SPEC-2026-04-01-make-setup | 2 | Web reader: read and tag saved articles in the browser | Medium | In progress (reader-agent) |
| [SPEC-2026-04-04-cli-packaging](SPEC-2026-04-04-cli-packaging.md) | SPEC-2026-04-02-cli | 3 | Homebrew and npm packages for the reader's client | Low | Open |
| [SPEC-2026-04-08-export](SPEC-2026-04-08-export.md) | SPEC-2026-04-02-cli | 3 | Export: tags and highlights to Markdown | Low | Open |
| [SPEC-2026-04-06-sync](SPEC-2026-04-06-sync.md) | SPEC-2026-04-03-web-reader | 4 | Sync: reading position across devices | Medium | Open |
