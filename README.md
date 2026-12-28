# ageone

Monorepo for a super agentic project or monorepo of them.

`AGENTS.md` is a symlink to this file and `CLAUDE.md` is a symlink to `AGENTS.md`, so every agent, harness, and person reads the same instructions.
Edit this file only.
Links are plain relative Markdown links: open each one you need to read.

## Read first

- [Structure](docs/decisions/2026-09-25-structure.md): where files live.
- [Projects in ageone](docs/decisions/2026-09-30-projects-in-ageone.md): how projects live and restart here.
- [Conventions](docs/decisions/2026-09-26-conventions.md): naming, statuses, dates, and templates.
- [Priorities](specs/PRIORITIES.md): what to work on.

## Setup

Run `make`.
It installs Nix (asking first) and devenv if missing, builds the pinned environment, and checks it; rerunning is safe.
`make help` lists the other targets, which are for debugging and maintenance.
`make new PROJECT=<slug>` starts a project's code from the [project template](projects/README.md).
Where Nix can't be downloaded, as in cloud sessions, skip `make` and run the checks for what you change, such as `make -C projects/<slug> check` or `evals/test/run`.

## Models and evals

Agentic work runs through [pi](harness/README.md) with models chosen by role in [`harness/models.json`](harness/models.json).
[Evals](evals/README.md) on this repo's own tasks judge every model, prompt, or harness change, and [experiments](experiments/README.md) compare ways of doing the same work, with results written into their READMEs by `site/build`.

## Agent workflow

1. If you weren't given a task, read [`specs/PRIORITIES.md`](specs/PRIORITIES.md).
2. Then take the highest priority spec (lowest priority number) whose status is `Open` and whose dependency is `Done` or `None`.
   Claim it by setting its status to `In progress (<owner>)`.
3. If nothing is open, or priorities look stale, reprioritize the table or write a new spec, in `specs/` for repo-wide work or `projects/<slug>/specs/` for a project.
   A new project or feature starts with a spec: asked to build one that no spec covers, write its spec and stop until the owner approves it (by merging it or saying so on its pull request), with no tests or code before then; try ideas only in throwaway scratch files.
   Small changes within an existing spec, such as a fix or a Makefile target, need no new spec.
   When the owner has already chosen the direction for a change to an existing spec, put the spec edit and the code in one pull request.
   When you change a project's code, update the spec or decision record it affects in the same pull request, or give the reason in a commit message line, `Spec-Unchanged: <reason>`; `projects/spec-check` checks this once you commit.
4. Whenever a spec is added or updated, re-evaluate the whole priority table, then update `updated_at` in `specs/PRIORITIES.md`.
5. Keep the spec's status in `specs/PRIORITIES.md` current as you go; set it to `Done` when its definition of done is met.
6. Record any decisions as decision records (ADRs), especially architectural decisions, in `docs/decisions/` for repo-wide decisions or `projects/<slug>/docs/decisions/` for a project's.
7. Write commit messages and pull request titles in the Conventional Commits format (types in [Conventions](docs/decisions/2026-09-26-conventions.md)); pull requests are squash merged, so the title becomes the commit on `main`, and CI fails a title that doesn't match.
8. When the owner corrects an agent's work, that agent adds an [eval case](evals/README.md) for the mistake, or says in its pull request why the mistake can't be graded.
