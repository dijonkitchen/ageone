# Releasing

This guide covers how a release goes out.
It is short on purpose, because most of the work is automated.
Read [the conventions](../decisions/2026-09-26-conventions.md#commits-and-pull-requests) first.
They explain the commit types the changelog is built from.

## Steps

1. Merge every pull request meant for the release.
   Check that CI is green on `main`.
2. Run the release script.
   It tags the commit and writes the changelog,
   so don't edit `CHANGELOG.md` by hand.
3. Announce the release.
   Link the [changelog](../../CHANGELOG.md) and say what changed for users.
   Keep it to a few lines.

- Patch releases skip the announcement.
  They only fix bugs.
- Minor releases need one reviewer.
  Major releases need two.

| Kind | Rule |
|---|---|
| Patch | Bug fixes only. No new options. |
| Minor | New options. Nothing removed. |

```sh
scripts/release --dry-run
# Prints the plan. Nothing is pushed.
```

> If the release script fails halfway, don't rerun it.
> Delete the tag it made, then start again.
> The script refuses to reuse a tag.

A release takes about 10.5 minutes on CI.
Version 2.3 took longer, since its test suite was twice the size.
Ask in the release channel if anything looks wrong.
