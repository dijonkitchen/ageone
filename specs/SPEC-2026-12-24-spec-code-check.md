# SPEC-2026-12-24-spec-code-check: Keep Specs and Code in Step

A change to a project's code fails its checks unless it also updates that project's spec or decision record, or gives a reason why neither needs to change.

Agents write most of the code here, and later agents read the specs to learn what the code should do.
A refactor that leaves a spec behind gives the next agent wrong instructions.
A written rule can be missed, but a failing check can't.

## Functional requirements

- [`projects/spec-check`](../projects/spec-check) compares a branch's commits with where it left `main` and lists the changed files under `projects/<slug>/`.
- For each project with changed code, it looks for a change on the same branch to one of its specs (`specs/*.md`) or decision records (`docs/decisions/*.md`).
  Deleting one doesn't count.
- If there is none, it looks for a line in the branch's commit messages that reads `Spec-Unchanged: <reason>`, and prints the reason.
  An empty reason, or the literal `<reason>`, doesn't count.
  A reason covers every project the branch changes.
- If there is neither, it fails, names the project and the changed files, and says how to fix it.
- Code is every file in a project except:
  - tests: anything in a `test/` or `tests/` folder, and files named as tests (`test_*.py`, `*_test.py`, `conftest.py`, `*.test.*`);
  - documentation: anything in `docs/` or `specs/`, Markdown at the project's root, and any `README.md`; other Markdown counts as code, since a program may read it, such as a prompt;
  - lock files;
  - `pyproject.toml` and `package.json` when only the version numbers of dependencies change.
    Adding, removing, or renaming a dependency, or changing the Python version, counts as code.
- A project removed whole passes.
- `make spec-check` runs it locally, and the [Spec check workflow](../.github/workflows/spec-check.yml) runs it on every pull request.
- When it can't compare, such as in a shallow checkout, it exits with its own code and says what to run, instead of passing.

Out of scope:

- Judging whether the spec is correct, or whether a reason still fits commits made after it.
  The check proves that someone considered the spec; a reviewer still compares it with the code.
- Code outside `projects/`, such as the harness and evals, and the project template (`projects/_template/`), whose spec is a repo-wide one.

Decisions:

- The reason goes in a commit message, so the check works without GitHub.
  The pull request description is easier to see but can't be checked locally.
  Squash merges here copy the branch's commit messages into the commit on `main`, so the reason stays in the history.
- It fails from day one.
  Warning for two weeks first is gentler but easy to ignore.

Risk: agents may give an empty excuse such as "no change needed" to get past the check.
After 20 uses, read the reasons (`git log --grep='^Spec-Unchanged:' origin/main`).
If more than a quarter are weak, require a reviewer to approve each one.

## Non-functional requirements

- Every existing check keeps its current result.
- It runs locally with no network access or paid model calls.
- It adds no dependencies: only git and Python's standard library.

## Definition of done

Each case is an automated test in [`projects/spec-check-test`](../projects/spec-check-test), and the check runs both locally and on pull requests.

| Case | Expected result |
|---|---|
| Code changes, and so does that project's spec | Pass |
| Code changes, and so does that project's decision record | Pass |
| Code changes alone | Fail, naming the project and files |
| Code changes alone, with a stated reason | Pass, and print the reason |
| Code changes alone, with an empty reason | Fail |
| Two projects change, but only one spec does | Fail, naming the other project |
| Only tests, documentation, or dependency versions change | Pass |
