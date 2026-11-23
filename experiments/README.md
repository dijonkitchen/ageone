# Experiments

Each experiment asks one question and compares variants of one choice on the same cases and models ([SPEC-2026-09-27-eval-benchmark-pages](../specs/SPEC-2026-09-27-eval-benchmark-pages.md)).
[`site/build`](../site/build) publishes every experiment here as a page; adding a folder is enough.

## Run

```sh
experiments/run formats --estimate     # runs, tokens, cache reads, and estimated cost per model; no model calls
experiments/run formats --yes          # run it (AI_GATEWAY_API_KEY), writing experiments/formats/results/
experiments/run formats --self-check   # reference solutions pass and null baselines fail; recorded for the page
site/build                             # rebuild _site/ from committed files
make mlflow                            # browse every experiment's results in MLflow's UI, rebuilt from committed files
```

Without `--yes`, a run stops after printing the estimate.
A run tops up each case to the experiment's repetitions for every variant and model, counting the graded runs already in `results/`, so the same command finishes a run that stopped part way (a budget cap, a lost machine) and does nothing once it's complete; runs that couldn't be graded run again.
`--model`, `--reps` (the graded runs each case should have), and `--variant` override the experiment's defaults; frontier models and extra repetitions are opt-in this way.
`--gateway openrouter` runs the same models through another gateway.
The estimate prices each model from its gateway's public model list at list prices, before any gateway fee or surcharge.
An agent case counts 8 turns on a growing context (a 6,000-token system prompt and tools, then 800 output and 1,200 tool-result tokens a turn), with each turn after the first reading the earlier context from the prompt cache.

`make mlflow` imports each experiment folder's `results/` as an MLflow experiment named `experiments/<id>`, one run per results file with its `experiment` and `variant` as params, next to the evals ([MLflow](../evals/README.md#mlflow)).
The pages stay the place for conclusions; MLflow is for browsing and comparing runs.

## Folder format

`experiments/<id>/`:

- `experiment.json`:
  - `question`: the one question it answers.
  - `answer`: a one-line answer for the index, or `null` until it has run.
  - `decision`: the repo path of the decision record it informs.
  - `models`: roles or model IDs (anything `evals/run --model` takes) to run by default, and `reps`: repetitions per case.
  - `variants`: `id`, `label`, `harness` (`pi`, `claude-code`, or `direct`), and `cases`, a folder of eval cases relative to the experiment, or `evals/...` to reuse the repo's cases.
  - `outside` (optional): results from outside benchmarks, shown apart from ours, each with `source`, `url`, and `rows` of `[label, result]`.
- `README.md`: `# Title`, then `## Question`, `## Setup`, `## Conclusion`, and `## Not measured`, rendered on the page.
- Case folders in the [eval case format](../evals/README.md#cases), with a reference solution each.
- `results/`: NDJSON written by `experiments/run`, one line per case, variant, model, and repetition; commit it.

When a run settles the question, write the conclusion in `README.md`, set `answer`, and amend the decision record (or write a new one).
