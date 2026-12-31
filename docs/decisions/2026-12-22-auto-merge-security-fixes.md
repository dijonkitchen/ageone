# Decision Record 2026-12-22: Auto-merge critical and high security fixes

## Status timeline

2026-12-22: Proposed by Claude, at JC's request

2026-12-31: Amended by Claude: the repository is public again, and Python security fixes come in groups.

## Objective Context

### Simple, lovable, complete must haves

#### Functional

Dependabot security pull requests rated critical or high merge on their own once every check passes.
Moderate and low fixes, and ordinary updates, still wait for the weekly sweep in [Dependency updates](2026-10-27-dependency-updates.md).

#### Non-functional

When a rating or a check can't be read, nothing merges.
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
- Dependabot signed every commit on it, and it changes nothing in `.github/`;
- the newest run of every workflow passed, and so did checks from other apps, such as Socket Security;
- the checks on the current `main` passed.

After a merge the workflow starts the checks on `main`, and the next fix waits for them.
So each fix lands on a `main` known to work, and a bad combination stops the merging instead of piling up.

### Choices and Tradeoffs/Risks

GitHub's own auto-merge isn't used.
It can't choose by severity, and it waits only for required checks, which `main` doesn't have (checked 2026-12-31).
Both are free [while the repository is public](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/configuring-pull-request-merges/managing-auto-merge-for-pull-requests-in-your-repository); on a private one they need GitHub Pro.

A pull request often fixes several alerts with different ratings.
It counts as its highest rating, because leaving it would leave the critical alert open too.
So when Dependabot groups minor and patch Python fixes, moderate and low ones merge along with a high one.

Major versions merge too when they are the fix, though the 2026-10-27 record holds other major versions back for a look at the release notes.
JC's rule for critical and high fixes is that passing checks are enough, so a break the checks don't cover can reach `main`.
Reverting the squash commit undoes it.

A newly published version merges without anyone reading it.
Socket Security's check is the guard against a malicious release.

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
