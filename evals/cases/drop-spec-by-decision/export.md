# SPEC-2026-04-08-export: Export

Export saved articles' tags and highlights to Markdown, for notes apps.

## Functional requirements

- `reader export --tag <tag>` writes one Markdown file per article with that tag, listing its highlights.

## Non-functional requirements

- Exporting a thousand articles takes under ten seconds.

## Definition of done

1. Exporting a tag writes a Markdown file per article, with every highlight.
