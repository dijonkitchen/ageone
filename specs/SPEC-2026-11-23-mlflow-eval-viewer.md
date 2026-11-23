# SPEC-2026-11-23-mlflow-eval-viewer: MLflow View of Eval Results, Rebuilt From Git

`make mlflow` rebuilds a local MLflow store from the eval and experiment results committed in git, then opens MLflow's UI on it, so models and runs can be compared in MLflow without a server and without committing a database.
It uses the same MLflow (Python) as [mle-lab](../projects/mle-lab/README.md), so what's learned in one carries over to the other.
Why results stay JSONL and the store is rebuilt: [Eval Results Stay in Git](../docs/decisions/2026-11-23-eval-results-and-mlflow.md).

## Functional requirements

- `make mlflow` deletes and rebuilds `.mlflow/mlflow.db` at the repo root (git ignores `.mlflow/`) from every `evals/results/*.jsonl` and `experiments/*/results/*.jsonl`, then runs `mlflow ui` on `127.0.0.1:5000` until stopped.
  `make mlflow-import` rebuilds without opening the UI.
- One MLflow experiment for `evals` and one per experiment folder; one run per results file (date, harness, model, and variant), named after the file.
- Each run's params are the model, route, role, effort, harness and version, commit, experiment, and variant.
  Its metrics are pass rate, cost per passed task, total cost, mean tokens, turns, and wall time, and per case its pass, cost, tokens, and wall time by repetition (repetition as the step).
- Runs that couldn't be graded (`.infra.jsonl`) are counted in their own metric and never in pass rate, as in `evals/report`.
- The import reads results and never writes to them; `evals/report` and `site/build` don't change.

## Non-functional requirements

- No server or hosting: the UI is a local process that stops when closed, and the store is scratch, rebuilt from git each time.
- Nothing binary in git: the rebuilt store and any artifacts stay under `.mlflow/`.
- Python, with MLflow locked by uv in the repo and updated by Dependabot, like the projects' locks; nothing new in devenv.
- Rebuilds in under 30 seconds on today's results (a scratch import of the 1,317 lines committed on 2026-11-23 took about 8 seconds and made a 5.5 MB store).

## Definition of done

1. `make mlflow` rebuilds the store and opens the UI from a clean checkout in the root environment, and `make help` lists both targets.
2. A test that runs in CI imports fixture results lines and checks the experiments, runs, and params, that pass rate and cost per passed task match `evals/report` on the same lines, and that a second import gives the same store contents with no duplicate runs.
3. The pull request shows the rebuild's time and store size on the committed results, and a screenshot of two models compared in the UI.
4. `evals/README.md` and `experiments/README.md` describe it.
