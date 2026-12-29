# Projects

Each project lives in its own folder here, `projects/<slug>/`, with its code, specs, and decision records ([Projects in ageone](../docs/decisions/2026-09-30-projects-in-ageone.md)).
Its specs are ranked with every other spec in [`specs/PRIORITIES.md`](../specs/PRIORITIES.md).

## Starting a project's code

From the repo root, run `make new PROJECT=<slug>` for TypeScript or plain JavaScript with Bun, or `make new PROJECT=<slug> STACK=python` for Python with uv.
It copies [`_template/`](_template/) into `projects/<slug>/` (keeping any specs already there), fills in the names, and locks the dependencies.
The new project gets an `AGENTS.md` with `CLAUDE.md` symlinked to it, `specs/`, a stack decision record stub in `docs/decisions/`, and a `Makefile` whose `make check` lints, checks formatting, typechecks, and runs the tests.
A new project also adds its folder to the `bun` or `uv` list in [`dependabot.yml`](../.github/dependabot.yml), which lists each one by name ([Dependency updates](../docs/decisions/2026-10-27-dependency-updates.md)).

## CI

The [Projects workflow](../.github/workflows/projects.yml) runs `make check` in each project or `skills/` folder that a pull request changes, and in all of them on `main`; a folder without a `Makefile` (specs only) is skipped.
[`changed`](changed) decides which, and [`new`](new) is what `make new` runs.
The [Spec check workflow](../.github/workflows/spec-check.yml) fails a pull request that changes a project's code but none of its specs or decision records, unless a commit message line says why: `Spec-Unchanged: <reason>`.
[`spec-check`](spec-check) is what it runs, also locally with `make spec-check`, and [`spec-check-test`](spec-check-test) tests it ([spec](../specs/SPEC-2026-12-24-spec-code-check.md)).
See [Project template](../docs/decisions/2026-10-04-project-template.md).
