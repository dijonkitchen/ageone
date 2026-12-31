# Decision Record 2026-10-27: Dependency updates

## Status timeline

2026-10-27: Proposed by Claude, at JC's request

2026-10-28: Accepted by JC

2026-12-22: Amended by Claude, at JC's request: security fixes rated critical or high merge without waiting for the sweep; see [Auto-merge critical and high security fixes](2026-12-22-auto-merge-security-fixes.md).

2026-12-29: Amended by Claude, at JC's request: cover the Bun projects, and every project and skill folder with a lock file.

2026-12-29: Amended by Claude: group minor and patch security fixes for Python.

2026-12-29: Amended by Claude: Freehand gets its own pull request.

## Objective Context

### Simple, lovable, complete must haves

#### Functional

Dependencies stay current without JC reviewing every bump.
A weekly sweep brings each update pull request up to date with `main`, waits for CI, and squash merges it only if CI passes and the update has no breaking changes.
Anything risky, or worth knowing for future work, is reported to JC instead of merged.

#### Non-functional

Update pull request titles pass the Conventional Commits check, since pull requests are squash merged.

### Nice to haves

#### Functional

Minor and patch updates are grouped per ecosystem, so a week is a few pull requests rather than dozens.

#### Non-functional

### Avoid out of scope runaway rabbit hole risks

#### Functional

Auto-merging major versions, except when one is the fix for a critical or high security alert ([Auto-merge critical and high security fixes](2026-12-22-auto-merge-security-fixes.md)).
A major bump is merged only after its release notes show nothing in this repo breaks; otherwise it waits for JC.

#### Non-functional

## Decision

Use Dependabot, configured in [`.github/dependabot.yml`](../../.github/dependabot.yml), on a weekly schedule.

- `github-actions` for the workflows, titled `ci(deps): ...`.
- `uv` for each project or skill with a `uv.lock`, and for the two eval folders that have one (`evals/harbor` and `evals/mlflow`), titled `chore(deps): ...` or `chore(deps-dev): ...`.
- `bun` for each project with a `bun.lock`, titled the same way.
  GitHub [supports version updates for Bun but not security updates](https://docs.github.com/en/code-security/reference/supply-chain-security/supported-ecosystems-and-repositories) (checked 2026-12-29), and version updates move only the dependencies a `package.json` names, so a fix deeper in a `bun.lock` still needs a person or agent to notice it.
  Biome gets its own group, because a new release can reformat files and would hold back the other updates until someone runs `make fix`.
- Python security fixes that are minor or patch updates are grouped too; without that, each package in each folder gets its own pull request (18 opened from 2026-12-22 to 2026-12-27).
  A major version that fixes a security problem still gets its own, because it waits for a look at its release notes unless it's rated critical or high.
  The cost: one grouped fix that fails the checks holds back the others in its group.
- Freehand, an eval harness, is left out of the Python groups, so it gets its own pull request.
  `harness/models.json` pins it too, which Dependabot can't change, and a new version can change what the model sees, so each one needs a look ([when to rerun](../../experiments/freehand-crossover/README.md#when-to-rerun)).
- The config lists each folder by name, so a new project's or skill's pull request adds its own.
- The project template (`projects/_template/`) is left out: it has no lock files and its `package.json` name is a placeholder.
- Nix and devenv inputs are left out: Dependabot updates `flake.lock` ([since April 2026](https://github.blog/changelog/2026-04-07-dependabot-version-updates-now-support-the-nix-ecosystem/)), but not the `devenv.lock` this repo uses.
  Those pins are meant to move by the weekly `make update` in [Reproducible Environment](2026-09-26-reproducible-environment.md), which nothing runs yet (checked 2026-12-24).

A weekly scheduled Claude task does the sweep and reports back in the project thread.

### Choices and Tradeoffs/Risks

Renovate also covers Nix and the template, and its onboarding pull request (#27) is open.
Dependabot was chosen because JC asked for it and it needs no third-party app.
Running both would open duplicate pull requests, so #27 was closed.

### Dependencies

### Interfaces

## Key Results and retrospective feedback
