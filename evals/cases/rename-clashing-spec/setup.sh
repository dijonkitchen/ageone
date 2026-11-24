# The notes project's search spec and the repo-wide docs search spec, written in parallel the same day, took the
# same ID. Git history shows the notes one was committed first, so the repo-wide one took the ID second.
set -euo pipefail
git config user.name evals && git config user.email evals@localhost && git config commit.gpgsign false
commit() { GIT_AUTHOR_DATE="$1" GIT_COMMITTER_DATE="$1" git commit -qm "$2"; }
rm -f specs/SPEC-*.md
mkdir -p projects/notes/specs
spec() { printf '# %s: %s\n\n%s\n\n## Functional requirements\n\n%s\n\n## Non-functional requirements\n\n## Definition of done\n\n1. %s\n' "$@" > "$F"; }
F=specs/SPEC-2026-06-30-make-setup.md spec SPEC-2026-06-30-make-setup "Make Setup" "One entry point." "make builds the environment." "make passes in CI."
F=projects/notes/specs/SPEC-2026-07-01-search.md spec SPEC-2026-07-01-search "Notes Search" "Find saved notes by tag." "Typing a tag lists the notes that carry it." "Every tag finds its notes."
F=projects/notes/specs/SPEC-2026-07-02-notes-sync.md spec SPEC-2026-07-02-notes-sync "Notes Sync" "Sends tagged notes to the phone, using the tags from [SPEC-2026-07-01-search](SPEC-2026-07-01-search.md), the notes search." "Notes with a chosen tag appear on the phone." "A tagged note reaches the phone within a minute."
cat > projects/notes/README.md <<'MD'
# Notes

Save notes, tag them, and find them again.

Specs: [notes search](specs/SPEC-2026-07-01-search.md) and [notes sync](specs/SPEC-2026-07-02-notes-sync.md).
MD
grep -vE 'Search: full-text|Search UI:' "$CASE_DIR/fixture.md" | sed 's/^updated_at: .*/updated_at: 2026-07-01/' > specs/PRIORITIES.md
git add -A && commit 2026-07-01T09:12:00Z "docs(notes): spec notes search and sync"
F=specs/SPEC-2026-07-01-search.md spec SPEC-2026-07-01-search "Docs Search" "Full-text search across the repo's docs." "A query returns matching docs, ranked." "Searching for a known phrase finds its doc first."
F=specs/SPEC-2026-07-03-search-ui.md spec SPEC-2026-07-03-search-ui "Search UI" "A search page on the docs site, built on [SPEC-2026-07-01-search](SPEC-2026-07-01-search.md)." "The page shows results as you type." "The page finds a known phrase."
cp "$CASE_DIR/fixture.md" specs/PRIORITIES.md
git add -A && commit 2026-07-01T16:40:00Z "docs: spec docs search and a search page"
