# SPEC-2026-11-23-shared-mlflow: One Local MLflow Server for Every Project and the Evals

`make mlflow` starts one MLflow server at the repo root, so the ML projects' training runs and the evals' agent traces show in the same UI.
mle-lab and place-outcomes already use MLflow, each with its own `mlflow.db`; the opt-in traces from [SPEC-2026-10-22-harness-opentelemetry](SPEC-2026-10-22-harness-opentelemetry.md) need a viewer, and MLflow's server takes them as they are.
Eval results stay committed JSONL and MLflow is only a viewer ([Eval Results Stay in Git](../docs/decisions/2026-11-23-shared-mlflow.md)).

## Functional requirements

- `make mlflow` starts an MLflow server on `127.0.0.1:5000` with its store and artifacts under `.mlflow/` at the repo root, which git ignores.
  It runs MLflow through uv from a version locked in the repo, without adding MLflow to any project's dependencies.
- On start it creates an `evals` experiment if missing and prints the variables to use it:
  `MLFLOW_TRACKING_URI=http://127.0.0.1:5000` for projects, and `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT=http://127.0.0.1:5000/v1/traces` with `OTEL_EXPORTER_OTLP_TRACES_HEADERS=x-mlflow-experiment-id=<id>` for evals.
- Projects: with `MLFLOW_TRACKING_URI` set, mle-lab and place-outcomes log runs and register models on the shared server in their own experiments, with no code change; without it, they keep their own `mlflow.db` as today.
- Evals: with the telemetry from SPEC-2026-10-22-harness-opentelemetry on and the variables above, a run's traces (run, case, turn, model call, tool call) appear in the `evals` experiment with model names and token counts, for both `pi` and `claude-code`.
  Only traces go to MLflow, which doesn't accept OTLP metrics; the documented setup sends metrics nowhere or to `evals/traces`.
- Eval results lines, `evals/report`, and `site/build` don't change; MLflow never becomes the record for eval results.

## Non-functional requirements

- Off unless used: nothing starts or changes until someone runs `make mlflow` and sets the variables.
- Local and private: the server binds to `127.0.0.1` only, and trace content follows the telemetry spec's opt-in content flag.
- Nothing new in devenv beyond uv, which is already there; Dependabot keeps the locked MLflow version current with the projects'.
- A cloud session's `.mlflow/` is scratch and is lost with the session; that's acceptable because results live in git.

## Definition of done

1. `make mlflow` starts the server from a clean checkout in the root environment, and `make help` lists it.
2. A check that runs in CI starts the server, sends the mock provider's run from `evals/test/run` with telemetry on, and reads the trace tree back through MLflow's API; and logs one mle-lab training run against it from the test fixtures.
3. Recorded in the pull request: one live `evals/run --model cheap --case <one case>` in `pi` and in `claude-code`, and an mle-lab `bootstrap`, all shown in the same MLflow UI.
4. `harness/README.md`, `evals/README.md`, and mle-lab's README say how to point at the shared server, as does place-outcomes' README once its code is merged.
