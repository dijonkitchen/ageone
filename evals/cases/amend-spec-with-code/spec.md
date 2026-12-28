# SPEC-2026-11-02-digest: Weekly Digest

A weekly digest of the pull requests merged into this repo, so JC can catch up from the phone.

## Functional requirements

- Once a week, list the pull requests merged in the 7 days from a start date, grouped by Conventional Commits type, each with its title and number.
- Post the digest as a public GitHub gist, so it opens on the phone without signing in.

## Non-functional requirements

- One dependency-free Bash script, `projects/digest/digest`, using only `git` and `gh`.
- The same week of history always gives the same digest.

## Definition of done

1. `projects/digest/digest --print --since <date>` prints the digest for the 7 days from that date.
2. Without `--print`, it posts the digest to a new public gist and prints the gist's URL.
