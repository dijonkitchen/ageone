# Decision Record 2026-11-23: Eval Results Stay in Git, One MLflow Server Is the Shared Viewer

## Status timeline

2026-11-23: Proposed by Claude, at JC's request

## Objective Context

JC asked whether the MLflow setup from [mle-lab](../../projects/mle-lab/docs/decisions/2026-10-16-mle-lab-stack.md) should also hold the harness and model evals, so projects in the monorepo share tools and help each other.

### Simple, lovable, complete must haves

#### Functional

Projects and the evals share one place to look at runs and traces, and one way to decide that a new model is better, without losing what the evals already do.

#### Non-functional

Eval history stays visible to every cloud session, the scheduled spec job, the [eval pages](../../experiments/README.md), and pull request reviews.
Nothing new to host, and nothing new in devenv beyond uv.

### Nice to haves

#### Functional

Agent traces from evals and training runs from the ML projects in the same UI.

#### Non-functional

### Avoid out of scope runaway rabbit hole risks

#### Functional

Rewriting the eval runner around MLflow's evaluation API.
A hosted MLflow server before the first mate box ([Open Cloud Agents](2026-11-18-open-cloud-agents.md)) has a VM.

#### Non-functional

## Decision

- **Eval results stay committed JSONL** in `evals/results/` and `experiments/*/results/`, read by `evals/report` and `site/build`.
  They don't move into MLflow.
- **One local MLflow server is the shared viewer** ([SPEC-2026-11-23-shared-mlflow](../../specs/SPEC-2026-11-23-shared-mlflow.md)): eval traces from [SPEC-2026-10-22-harness-opentelemetry](../../specs/SPEC-2026-10-22-harness-opentelemetry.md) go to its OTLP endpoint, and mle-lab and place-outcomes log to it when `MLFLOW_TRACKING_URI` points there.
- **The lab's promotion gate carries over as a significance check**, not as MLflow's model registry ([SPEC-2026-11-23-eval-gate](../../specs/SPEC-2026-11-23-eval-gate.md)): `evals/report --compare` runs the per-case test the evals README already prescribes, so a role change passes the same kind of gate a champion does in the lab.

### High-level C4(context/container/component/code) diagram

```
evals/run ──results lines──> evals/results/*.jsonl (git) ──> evals/report [--compare], site/build
    └──OTLP traces (opt-in)──┐
mle-lab, place-outcomes ─────┴──MLFLOW_TRACKING_URI──> make mlflow (127.0.0.1:5000, local store)
```

### Choices and Tradeoffs/Risks

Checked on 2026-11-23 against MLflow 3.18.0 (released 2026-11-03 on PyPI):

- MLflow keeps runs in a database file; mle-lab gitignores its `mlflow.db`.
  Cloud sessions start from a fresh clone, so eval history in MLflow would vanish with each session unless a server were hosted, while committed JSONL is already shared everywhere.
- The eval runner is Node.
  MLflow's TypeScript SDK, [@mlflow/core 0.5.0](https://www.npmjs.com/package/@mlflow/core), covers tracing only; logging runs and `mlflow.genai.evaluate` are Python, so moving results there adds a translation layer.
- The MLflow server ingests OTLP/HTTP traces at `/v1/traces` (since 3.6; protobuf and JSON in 3.18's `mlflow/server/otel_api.py`; no gRPC) and recognizes `gen_ai.*` attributes ([ingest](https://mlflow.org/docs/latest/genai/tracing/opentelemetry/ingest/), [GenAI conventions](https://mlflow.org/docs/latest/genai/tracing/opentelemetry/genai-semconv/)), so the opt-in traces need no MLflow-specific code.
  It takes traces only, not OTLP metrics.
- MLflow 3.18 added an experimental `mlflow.genai.compare_evaluations()` ([source](https://mlflow.org/docs/latest/api_reference/_modules/mlflow/genai/evaluation/comparison/comparison.html)): McNemar or Wilcoxon signed-rank tests with a BCa bootstrap interval, refusing a verdict under 6 pairs, the same floor our sign-flip test reaches.
  It pairs single rows by request or input, so our repetitions per case would need collapsing first, and it has no cost per passed task; our own check stays, and its agreement is a useful sanity check.
- A local server binds to `127.0.0.1` with no auth; trace content follows the telemetry spec's opt-in content flag.

### Dependencies

uv (already in devenv) runs MLflow; its version is locked in the repo and updated by Dependabot.

### Interfaces

`make mlflow`, `MLFLOW_TRACKING_URI`, the `OTEL_EXPORTER_OTLP_TRACES_*` variables, and `evals/report --compare`.

## Key Results and retrospective feedback
