# Decision Record 2026-12-22: Auto-merge critical and high security fixes

## Status timeline

2026-12-22: Proposed by Claude, at JC's request

2026-12-31: Amended by Claude: the repository is public again, and Python security fixes come in groups.

2026-12-31: Amended by Claude, at JC's request: major and otherwise breaking versions wait for a look.

2026-12-31: Amended by Claude, after Copilot's reviews: require Socket Security's scan and the spec check, check who signed each commit, read GitHub's lists in full, count other apps' checks on `main`, and keep the dry run off forks.

## Objective Context

### Simple, lovable, complete must haves

#### Functional

Dependabot security pull requests rated critical or high merge on their own once every check passes, unless they hold a major or otherwise breaking version.
Those, moderate and low fixes, and ordinary updates still wait for the weekly sweep in [Dependency updates](2026-10-27-dependency-updates.md).

#### Non-functional

When a rating, a version, or a check can't be read, nothing merges.
No new secret or paid plan.

### Nice to haves

#### Functional

#### Non-functional

### Avoid out of scope runaway rabbit hole risks

#### Functional

Fixing a pull request whose checks fail.
It waits for the weekly sweep.

#### Non-functional

## Decision

The [Merge security fixes workflow](../../.github/workflows/merge-security-fixes.yml) runs [one script](../../.github/scripts/merge-security-fixes.mjs) when checks finish on a Dependabot branch or on `main`, and once a day.
Each run merges at most one pull request, the most severe first, and only if:

- an open Dependabot alert names that pull request as its fix, and the highest rating among those alerts is critical or high;
- Dependabot wrote every commit on it, GitHub signed them, and it changes nothing in `.github/`;
- no package in its lock files moves to a major or otherwise breaking version;
- the newest run of every workflow passed, and so did checks from other apps; Socket Security's scan must have run and succeeded;
- the checks on the current `main` passed, other apps' included.

After a merge the workflow starts the checks on `main`, and the next fix waits for them.
So each fix lands on a `main` known to work, and a bad combination stops the merging instead of piling up.
The script looks at `main` again just before it merges, but a merge by someone else in that last second isn't caught.
A pull request's checks also ran against `main` as it was then, and GitHub doesn't rerun them when `main` moves.
Requiring an up-to-date branch could leave fixes stuck, because what Dependabot rebases for is [conflicts](https://docs.github.com/en/code-security/dependabot/working-with-dependabot/managing-pull-requests-for-dependency-updates).
So a bad combination shows up in the checks on `main` after the merge instead, and stops the next one.

### Choices and Tradeoffs/Risks

GitHub's own auto-merge isn't used.
It can't choose by severity, and it waits only for required checks, which `main` doesn't have (checked 2026-12-31).
Both are free [while the repository is public](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-auto-merge-for-pull-requests-in-your-repository); on a private one they need GitHub Pro.

A pull request often fixes several alerts with different ratings.
It counts as its highest rating, because leaving it would leave the critical alert open too.
So when Dependabot groups minor and patch Python fixes, moderate and low ones merge along with a high one.

A version counts as breaking when the first number that isn't zero changes: 1.9 to 2.0, 0.6 to 0.7, or 0.0.3 to 0.0.4.
Below 1.0, projects usually put breaking changes in a minor version.
Anything else that isn't a plain step up between final releases also waits: an older version, a pre-release, or one the script can't read.
The cost: a serious fix that comes only as a major version stays open until the weekly sweep reads its release notes, calendar versions such as certifi's wait once a year, and OpenTelemetry's fixes wait when they bring its beta packages along.
So does any change to a package that a lock file holds at several versions, as `llm-from-scratch` does PyTorch.

The versions come from the lock files, before and after.
Dependabot's titles and commit messages leave out packages that moved along with the fix, and its security fixes for indirect packages have no update type (checked 2026-12-31).
Only `uv.lock` is read, because Dependabot sends no security updates for Bun; a pull request that changes any other kind of file, `pyproject.toml` aside, waits.

A project can still break its users in a minor version, so a break that the checks don't cover can reach `main`.
Reverting the squash commit undoes it.

Anyone with write access could commit to a Dependabot branch in Dependabot's name, so the script also checks that GitHub signed the commit, as it does for Dependabot's.
It doesn't defend against someone who can already merge to `main`.

A newly published version merges without anyone reading it.
Socket Security's scan is the guard against a malicious release, so nothing merges without it, including when Socket is down.

Merges are one at a time, so a batch lands about ten minutes apart.
Each merge runs `main`'s checks, about 19 GitHub Actions minutes, and about 13 more for every other pull request Dependabot then has to rebase.
Those minutes are [free while the repository is public](https://docs.github.com/en/billing/concepts/product-billing/github-actions) and billed if it turns private.
If checks can't start, as when a private repository runs out of minutes, nothing merges.

Anyone can read a public repository's workflow logs, so the counts of open alerts and each pull request's rating are public.
The lock files they come from are public too.

Fixes to GitHub Actions themselves wait for the weekly sweep, because the workflow's token can't merge changes to workflows.

### Dependencies

The `vulnerability-alerts: read` permission that GitHub [added to workflow tokens in September 2026](https://github.blog/changelog/2026-09-03-github-actions-early-september-2026-updates/), so reading ratings needs no personal token.
Dependabot alerts and Dependabot security updates stay on in the repo's settings.

### Interfaces

`node .github/scripts/merge-security-fixes.mjs --dry-run` prints the decision for every open Dependabot pull request and changes nothing.
Pull requests that change the workflow or script run it that way.
To stop the merging, disable the workflow on the repo's Actions page.

## Key Results and retrospective feedback
