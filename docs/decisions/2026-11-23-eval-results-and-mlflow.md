# Decision Record 2026-11-23: Eval Results Stay in Git, and MLflow Is Rebuilt From Them

## Status timeline

2026-11-23: Proposed by Claude, at JC's request

2026-11-23: Amended by Claude, while building [SPEC-2026-11-23-eval-gate](../../specs/SPEC-2026-11-23-eval-gate.md): how the check weighs cases and treats resamples with no passes.

## Objective Context

JC asked whether the MLflow setup from [mle-lab](../../projects/mle-lab/docs/decisions/2026-10-16-mle-lab-stack.md) should also hold the harness and model evals, so projects in the monorepo share tools and help each other, without standing up a server yet.

### Simple, lovable, complete must haves

#### Functional

The evals and the ML projects share MLflow (Python) and one way to decide that a new model is better, without losing what the evals already do.

#### Non-functional

Eval history stays visible to every cloud session, the scheduled spec job, the [eval pages](../../experiments/README.md), and pull request reviews.
No server to host, and nothing new in devenv beyond uv.

### Nice to haves

#### Functional

#### Non-functional

### Avoid out of scope runaway rabbit hole risks

#### Functional

Rewriting the eval runner around another framework's evaluation API.
A hosted tracking or tracing server before the first mate box ([Open Cloud Agents](2026-11-18-open-cloud-agents.md)) has a VM.

#### Non-functional

## Decision

- **Eval results stay committed JSONL** in `evals/results/` and `experiments/*/results/`, read by `evals/report` and `site/build`.
  No MLflow database is committed.
- **MLflow is a view rebuilt from them** ([SPEC-2026-11-23-mlflow-eval-viewer](../../specs/SPEC-2026-11-23-mlflow-eval-viewer.md)): `make mlflow` imports the committed results into a scratch store with MLflow's Python client and opens the UI.
- **The lab's promotion gate carries over as a significance check**, not as MLflow's model registry ([SPEC-2026-11-23-eval-gate](../../specs/SPEC-2026-11-23-eval-gate.md)): `evals/report --compare` runs the per-case test the evals README already prescribes, so a role change passes the same kind of gate a champion does in the lab.
  The case is the unit throughout, as in the hand analysis behind [PR #71](https://github.com/dijonkitchen/ageone/pull/71): cost per passed task is the mean cost per case over the mean pass rate per case, which equals total cost over passes when every case has the same repetitions and otherwise keeps a case with extra repetitions from counting more.
  In the cost bootstrap, a resample where one side passes nothing has a ratio of 0 or infinity rather than being dropped as the hand analysis did, since dropping the resamples where the candidate never passes would hide its worst draws; only resamples where neither side passes are left out.
  On the committed results, the two PR #71 role changes the spec checks (`cheap` and `default`) come out as they did by hand.
- Traces stay with [SPEC-2026-10-22-harness-opentelemetry](../../specs/SPEC-2026-10-22-harness-opentelemetry.md) and plain OTLP, so any viewer (MLflow's server, Langfuse, Jaeger) can take them later without code changes.

### High-level C4(context/container/component/code) diagram

```
evals/run, experiments/run ──results lines──> */results/*.jsonl (git) ──> evals/report [--compare], site/build
                                                     └──make mlflow──> .mlflow/mlflow.db (scratch) ──> mlflow ui
```

### Choices and Tradeoffs/Risks

Checked on 2026-11-23 against MLflow 3.18.0 (released 2026-11-03 on PyPI):

- Committing `mlflow.db` instead: a scratch import of all 1,317 committed result lines (1.2 MB of JSONL) made a 5.5 MB SQLite file, 0.7 MB compressed, in about 8 seconds.
  The size is tolerable, but git stores a whole new copy on every change instead of the added lines, two branches that both add runs can't be merged (a binary conflict, which parallel threads and the spec job would hit often), and MLflow upgrades migrate its schema.
  Models are the real weight: each mle-lab model is about 0.8 MB, and a replay logs about 85 of them.
  Rebuilding from JSONL takes seconds and has none of these problems.
- The eval runner is Node.
  MLflow's TypeScript SDK, [@mlflow/core 0.5.0](https://www.npmjs.com/package/@mlflow/core), covers tracing only, so the import is Python, as mle-lab is.
- MLflow 3.18 added an experimental `mlflow.genai.compare_evaluations()` ([source](https://mlflow.org/docs/latest/api_reference/_modules/mlflow/genai/evaluation/comparison/comparison.html)): McNemar or Wilcoxon signed-rank tests with a BCa bootstrap interval, refusing a verdict under 6 pairs, the same floor our sign-flip test reaches.
  It pairs single rows by request or input, so our repetitions per case would need collapsing first, and it has no cost per passed task; our own check stays.
- MLflow's server can ingest OTLP traces at `/v1/traces` (since 3.6, JSON or protobuf; [ingest](https://mlflow.org/docs/latest/genai/tracing/opentelemetry/ingest/)), but only while running during an eval, which is a server; left for later.
- [Langfuse](https://langfuse.com/self-hosting) (MIT, part of ClickHouse since January 2026): self-hosting needs web and worker containers, Postgres, Redis, ClickHouse, and blob storage, or else its cloud; it takes OTLP, so it stays an option for traces once there's a box to run it.
- [Inspect](https://inspect.aisi.org.uk/) (UK AISI, MIT, 0.3.291 on 2026-11-17): logs are plain files and `inspect view bundle` builds a static viewer for any static host, it repeats samples (epochs), runs Claude Code and Codex through [inspect_swe](https://meridianlabs-ai.github.io/inspect_swe), and reaches any OpenAI-compatible gateway.
  Adopting it means rewriting `evals/run`: it has no pi agent, and the gateway privacy options and billed-cost lookup would need porting.
  Worth an experiment later, not a switch now.

### Dependencies

uv (already in devenv) runs MLflow; its version is locked in the repo and updated by Dependabot.

### Interfaces

`make mlflow`, `make mlflow-import`, and `evals/report --compare`.

## Key Results and retrospective feedback
