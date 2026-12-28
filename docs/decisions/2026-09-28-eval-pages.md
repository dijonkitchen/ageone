# Decision Record 2026-09-28: Eval Pages

## Status timeline

2026-09-28: Proposed by Claude, while implementing SPEC-2026-09-27-eval-benchmark-pages

2026-10-03: Accepted by JC, who merged it ([#14](https://github.com/dijonkitchen/ageone/pull/14))

2026-12-10: Amended by Claude, after the repository became private on 2026-11-27: the pages are Markdown and SVG committed to the repository instead of a GitHub Pages site.

2026-12-24: Amended by Claude, at JC's request: the pages call a variant better by the per-case significance test JC chose on 2026-11-22 ([Eval Hill-Climbing](2026-10-05-eval-hillclimbing.md)), not by the spread across repetitions, which had named a winner that test rejects (p = 0.25); the estimate and Markdown notes match how both work now.

## Objective Context

### Simple, lovable, complete must haves

#### Functional

Show every experiment's question, results, and conclusion as a page built only from committed files, as [SPEC-2026-09-27-eval-benchmark-pages](../../specs/SPEC-2026-09-27-eval-benchmark-pages.md) requires.

#### Non-functional

No server, database, or framework build; readable on a phone and in dark mode; honest about spread.

### Nice to haves

#### Functional

#### Non-functional

### Avoid out of scope runaway rabbit hole risks

#### Functional

A static site generator, a charting library, or a dashboard service before plain Markdown and SVG fall short.

#### Non-functional

## Decision

- **Experiments are folders** under `experiments/<id>/`: `experiment.json` (question, answer, decision record, models, repetitions, variants, outside results), a `README.md` write-up, case folders in the eval case format, and `results/` in NDJSON.
  Variants run through `evals/run`, so experiments and the harness evals share one runner, one results format, and one grader check.
  The format is documented in [experiments/README.md](../../experiments/README.md).
- **One dependency-free Node script** writes each experiment's results tables as Markdown and its chart as an SVG file, plus an index, and they are committed next to the results.
  It embeds no build time, so the same commit always writes the same pages.
- **GitHub renders the pages; nothing is deployed.**
  The repository is private since 2026-11-27, and GitHub Pages can't serve a private repository's site only to its readers without GitHub Enterprise Cloud: GitHub Free has no Pages for private repositories, and paid plans publish such a site to everyone.
  Every pull request reruns the script and fails if the committed pages differ, so they never go stale.
- **A variant is called better only when its pass rate is significantly higher than every other variant's.**
  The test is the one in [Eval Hill-Climbing](2026-10-05-eval-hillclimbing.md), from the same code as `evals/report --compare`: variants are paired by case, since repetitions of one case aren't separate evidence.
  When no variant wins, the page gives the widest gap and its p-value.
- **Grader checks are results too:** `experiments/run <id> --self-check` records the reference and null runs, and each page shows them.
- **Outside results** live in `experiment.json` and render in a separate, labeled section, never in our tables.
- **Runs cost money, so they are explicit:** `experiments/run` prints an estimate from the active gateway's public list prices and runs only with `--yes`.

### High-level C4(context/container/component/code) diagram

```
experiments/<id>/ (cases, experiment.json) ──> experiments/run ──> evals/run ──> experiments/<id>/results/*.jsonl
experiments/*/ + results ──> pages script ──> experiments/**/*.md + *.svg (committed) ──> rendered on GitHub
```

### Choices and Tradeoffs/Risks

- A hand-written SVG chart over a charting library: no dependencies to pin or update, but only a bar chart of pass rates.
  Mitigation: switch to a library if write-ups need more.
- Pass-rate ranges across repetitions are shown, but don't decide a winner: they are simple and visible, but coarse with 3 repetitions, and they miss that repetitions of one case move together.
- Committed generated pages over a hosted site: private with no paid plan, readable on GitHub's web and mobile apps, but generated files show up in diffs, and GitHub's Markdown has no page styling.
  Mitigation: the CI check keeps them in sync; if the repository turns public again, a Pages deploy can be added back from the same files.

### Dependencies

Node.js from the pinned environment and the eval runner from [SPEC-2026-09-26-vendor-neutral-ai-harness](../../specs/SPEC-2026-09-26-vendor-neutral-ai-harness.md).

### Interfaces

- `experiments/run <id> [--estimate | --yes | --self-check]`
- `site/build [--check]`

## Key Results and retrospective feedback
