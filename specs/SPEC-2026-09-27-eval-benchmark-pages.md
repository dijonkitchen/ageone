# SPEC-2026-09-27-eval-benchmark-pages: Eval and Benchmark Pages

## Functional requirements

Pages in the repository that show our evals and benchmarks comparing different ways of doing the same work, across different models, so decisions in this repo rest on our own measurements and anyone who can read the repository can read them on GitHub.

- An **experiment** asks one question and compares **variants** of one choice, holding everything else fixed.
  Each variant runs on the same cases against more than one model.
  Planned experiments, starting with the choices already open in decision records:
  - Output formats a model reads and writes: CSV, TOON, NDJSON, minified and pretty JSON, `key: value` ([Agent Tool Interfaces](../docs/decisions/2026-09-27-agent-tool-interfaces.md)).
  - Tool interfaces for the same task: an existing CLI (such as `gh`), an MCP server called directly, the same MCP server through pi's codemode, and an AXI-style wrapper.
  - Harnesses running the same tasks: pi, Claude Code, and OpenCode ([Vendor-Neutral AI Harness](../docs/decisions/2026-09-26-vendor-neutral-ai-harness.md)).
  - Later: prompt and instruction styles, effort or thinking levels, and providers serving the same open-weight model.
- An experiment is a folder of plain files in the repo: the question, the variants, the cases, the models, and the grader.
  Adding one needs no code change to the command that writes the pages.
- Experiments run through the eval runner from [SPEC-2026-09-26-vendor-neutral-ai-harness](SPEC-2026-09-26-vendor-neutral-ai-harness.md), with models chosen by `provider/model` ID and the harness chosen per variant: an agent harness (pi, Claude Code, OpenCode) for task experiments, or `direct` for single model calls such as the format experiment.
  They write their results as committed NDJSON, one line per case, variant, model, and repetition.
- Each run records: pass or fail and score, tokens in and out, cost, turns, wall-clock time, the served model ID, harness and version, date, and the commit it ran on.
  Infra failures, truncation, and refusals are recorded apart from model failures.
- The pages are:
  - an index listing every experiment with its question, a one-line answer, the date of its latest run, and the models covered;
  - one page per experiment with the question, the variants, a results table per model (pass rate, tokens, cost per completed task, turns, time), a chart comparing variants, the conclusion, and a link to the decision record it informs;
  - the exact command to rerun it, and links to the raw results and cases.
- Results from outside benchmarks (such as a format's authors' own numbers) may be shown for context, but are labeled as outside and kept apart from ours.
- One command writes the pages from the committed results; another runs an experiment.
  Both are AXI-style CLIs ([Agent Tool Interfaces](../docs/decisions/2026-09-27-agent-tool-interfaces.md)).

## Non-functional requirements

- Simple: Markdown and SVG files generated from the results files and committed next to them, which GitHub renders for anyone who can read the repository, with no server, database, framework build, or hosting.
  Nothing is deployed: the repository is private, GitHub Free serves Pages only from public repositories, and on a paid plan a Pages site from a private repository is still public unless the organization uses GitHub Enterprise Cloud.
- Honest: every number shows its repetition count and spread; a variant is called better only when it is significantly better than every other variant by the per-case test in [Eval Hill-Climbing](../docs/decisions/2026-10-05-eval-hillclimbing.md).
  Each page states what was not measured.
  The reference solution and null baseline from SPEC-2026-09-26-vendor-neutral-ai-harness run through each grader before its numbers are published.
- Reproducible: the pages are generated only from committed files, so rebuilding from any commit gives the same pages, and CI fails a pull request whose committed pages differ from what the command writes; rerunning an experiment needs only the command shown and API keys.
- Cheap: experiments default to the `cheap` role and few repetitions; frontier models and extra repetitions are opt-in per run, and the estimated cost is shown before a run starts.
- Readable: works at phone width, in light and dark themes, and with tables that stay readable without the charts.
- Private: cases and results contain no secrets or private data, since the repository was public before and may be again.

## Definition of done

1. The experiment folder format is documented, and a new experiment gets its page and a line in the index with no change to the command's code.
2. The output-format experiment (CSV, TOON, NDJSON, JSON) has run on at least three models from at least two vendors, covering both a model reading data and a model writing it, with at least three repetitions per case.
3. The tool-interface or harness experiment has run on at least two models.
4. One command writes the pages from committed results, a CI job fails any pull request whose committed pages are out of date, and no job deploys them anywhere.
5. The index and each experiment page show the metrics, repetition counts, rerun command, and links above, and each conclusion is recorded as an amendment to, or a new, decision record.
