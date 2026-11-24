# Notes

Notes keeps short, linked notes in plain Markdown.
Each note is one file in `notes/`, named by date and slug.
See the [spec](specs/SPEC-2026-10-01-notes.md) for what is planned.
Nothing here is final yet.

## Use

- `make note TITLE="..."` creates a note.
  It opens in your editor.
- `make links` checks every link.
  Broken ones are listed with their line numbers.
  - Links to other projects are skipped.
      The repo's own lint checks them.

Search is plain `grep` for now.
A full-text index is a [nice to have](specs/SPEC-2026-10-01-notes.md#nice-to-haves),
not a must have.

## Contact

Maintainer: JC  
Reviews happen every Monday.
Merges are squash only,
so keep commits tidy.

Use short slugs, e.g. `release-notes`, for branch names.
See [the conventions][conventions] for the rest.

[conventions]: ../../docs/decisions/2026-09-26-conventions.md
