# Decision Record 2026-10-27: Dependency updates

## Status timeline

2026-10-27: Proposed by Claude, at JC's request

2026-10-28: Accepted by JC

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

Auto-merging major versions.
A major bump is merged only after its release notes show nothing in this repo breaks; otherwise it waits for JC.

#### Non-functional

## Decision

Use Dependabot, configured in [`.github/dependabot.yml`](../../.github/dependabot.yml), on a weekly schedule.

- `github-actions` for the workflows, titled `ci(deps): ...`.
- `uv` for each project with a `uv.lock`, and for the two eval folders that have one (`evals/harbor` and `evals/mlflow`), titled `chore(deps): ...` or `chore(deps-dev): ...`.
  The config lists each folder by name, so a new project's pull request adds its own; `skills/prompt-injection-prevention/uv.lock` isn't listed yet (checked 2026-12-24).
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
