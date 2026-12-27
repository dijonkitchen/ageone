# Decision Record 2026-09-26: Reproducible Environment

## Status timeline

2026-09-26: Proposed by Claude, at JC's request

2026-09-26: Accepted by JC

2026-09-26: Amended by Claude, at JC's request: `make` alone installs Nix and devenv if missing and sets everything up idempotently.

2026-09-26: Amended by Claude, at JC's request: Node.js follows the current LTS instead of a pinned 22.

2026-09-27: Amended by Claude, at JC's request: devenv is installed from the pinned nixpkgs, after a local run with a newer devenv rewrote the lock.

2026-12-24: Amended by Claude, at JC's request: say where the evals, CI, and npm tools get their versions now, that Renovate isn't used, and that nothing runs the weekly update yet.

2026-12-27: Amended by Claude, at JC's request to check what this repo takes on faith: npm harness installs stop at a date, and workflows pin actions by commit.

## Objective Context

### Simple, lovable, complete must haves

#### Functional

One command gives every person, agent, CI job, and eval sandbox the same tools at the same versions, starting with the current Node.js LTS for pi, which needs 22.19+ ([SPEC-2026-09-26-vendor-neutral-ai-harness](../../specs/SPEC-2026-09-26-vendor-neutral-ai-harness.md)).

Security patches arrive quickly, but only through a reviewable change that the evals gate.

A bug seen once can be reproduced from what is committed.

#### Non-functional

Deterministic: pinned by a lockfile, not by whatever a package manager serves today.

Simple enough for people to use daily, not only for CI.

### Nice to haves

#### Functional

Automated update PRs.

The eval sandbox image built from the same pins as the dev shell.

#### Non-functional

### Avoid out of scope runaway rabbit hole risks

#### Functional

Packaging fast-moving npm tools (pi, its extensions) in Nix.
[`harness/models.json`](../../harness/models.json) and [`.pi/settings.json`](../../.pi/settings.json) pin them by exact version.

Writing our own Nix modules or overlays before a package is actually missing.

#### Non-functional

## Decision

Use [devenv](https://devenv.sh) (Nix underneath) for the environment, with nixpkgs on `nixos-unstable`.

- `devenv.nix` declares the tools, `devenv.yaml` the inputs, and `devenv.lock` pins every input by commit and hash.
  `make` installs Nix and devenv if missing, builds it, and checks it; see [SPEC-2026-09-26-make-setup](../../specs/SPEC-2026-09-26-make-setup.md).
- Node.js is nixpkgs' `nodejs`, which tracks the current LTS line (24 in September 2026), not a pinned major: each lock bump follows LTS and the evals catch breakage.
- devenv itself comes from the nixpkgs commit pinned in `devenv.lock`: devenv versions write different lock formats, so an unpinned devenv makes machines rewrite each other's lock.
- `nixos-unstable` instead of devenv's default `cachix/devenv-nixpkgs/rolling`: security fixes arrive sooner, and our evals test each bump instead of devenv's testing.
- npm tools (the harnesses and pi's extensions) stay pinned by exact version in `harness/models.json` and `.pi/settings.json`, not Nix: nixpkgs lags or lacks fast-moving npm tools.
  An exact version pins only the tool: npm picks the newest release of everything it depends on when it installs.
  On 2026-12-27, 29 of the harnesses' 143 packages resolved to other versions than on 2026-11-18, with no change here.
  So the harnesses install as of the `npmBefore` date in `harness/models.json`, moved by hand with the versions ([Update a harness](../../harness/README.md#update-a-harness)).
  A lock file would also check each package's hash, but it would be a second copy of the pins, about 1,800 lines, to keep in step; npm's registry already refuses to change a published version.
- Workflows pin each action to a commit, with its version in a comment, because a tag can be moved to other code; Dependabot updates both.
- Updates: `make update` (`devenv update`) on a weekly schedule, opened as a PR, merged only if `make check` and the evals pass.
  One lockfile diff per bump.
  Nothing runs this yet: no workflow does, and `devenv.lock` still holds its first pins, committed on 2026-09-27 (checked 2026-12-24).
- Eval sandbox: a pinned Node 22 image that Harbor runs ([Harbor Runs the Evals](2026-11-29-harbor-eval-runner.md)), not one built by `devenv container build` as first planned here.
  CI's eval and page checks use Node 22 too, while devenv follows the LTS (24), so the two differ by a major version; both meet pi's minimum of 22.19.
  The Projects workflow does run in devenv.

### Reproducible bugs

Nix pins the build, not the run.
A bug is reproducible from these together:

- `devenv.lock`, or for an eval run its image: [`evals/harbor/`](../../evals/harbor/), the Node image named in `evals/lib/harbor.mjs`, and the harness versions in `harness/models.json`.
- The model that actually served each call, its exact ID, and the host the gateway used (hosts can differ in quantization).
- Recorded web search and fetch results, since live results change.
- pi's session JSONL, which is also the raw material for eval cases.

### High-level C4(context/container/component/code) diagram

```
devenv.yaml + devenv.lock ──> devenv ──> dev shell (people, agents, the Projects workflow)
harness/models.json + evals/harbor/ ──> container image (eval sandbox)
weekly `make update` PR (not running yet) ──> `make check` + evals ──> merge
```

### Choices and Tradeoffs/Risks

- devenv over a plain flake: short config, tasks, tests, git hooks, and containers built in, with full Nix still available inside `devenv.nix`.
  Costs one more tool with its own releases; pin it.
- devenv over Devbox: one nixpkgs pin for everything (one glibc, one openssl) and, if wanted, a container image built by Nix.
  Devbox pins each package separately through Jetify's Nixhub service, which can mix nixpkgs commits, and exports a Dockerfile-built image.
  Devbox needs no Nix knowledge and has Renovate support today.
- Nix over Docker with apt: `apt-get update` builds something different every week; Nix builds the same thing from the same lock.
- Guix: stronger bit-for-bit reproducibility and grafts for fast core-library fixes, but a smaller package set and Linux only.
- Wolfi and Chainguard images: fastest CVE turnaround, but they only build containers.
  Revisit for the eval sandbox if it has to hold zero known CVEs, for example when it runs untrusted code from the web.
- Risk: Renovate can't update `devenv.lock` yet.
  Its `nix` manager only matches `flake.nix` and always updates a sibling `flake.lock`.
  Support is in [renovatebot/renovate#40060](https://github.com/renovatebot/renovate/pull/40060), a draft blocked on devenv support in Renovate's tool images, [containerbase/base#7373](https://github.com/containerbase/base/pull/7373).
  As of 2026-09-26 that PR is open and in review; a token-handling helper it depends on, [containerbase/base#7425](https://github.com/containerbase/base/pull/7425), merged 2026-09-21.
  Until both land, a scheduled job is meant to run `make update` and open the PR; it isn't built yet.
  Renovate isn't used for anything else either: Dependabot was chosen for Actions and uv ([Dependency updates](2026-10-27-dependency-updates.md)).
- Risk: some bumps of core libraries take a week or more to reach `nixos-unstable`.
  Accepted: the lock still moves as a whole and is tested.

### Dependencies

Nix and devenv, installed by `make` if missing (Nix through NixOS's official installer at `artifacts.nixos.org/nix-installer`, which asks before using sudo).
Network access to GitHub archives and cache.nixos.org.

### Interfaces

- `devenv.nix`, `devenv.yaml`, `devenv.lock`.
- `make`, the one command people and agents need.
  Other `Makefile` targets are for debugging and maintenance.

## Key Results and retrospective feedback

To be filled after the first weekly update PR.
