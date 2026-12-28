# Decision Record 2026-11-22: Harness OpenTelemetry

## Status timeline

2026-11-22: Proposed by Claude, implementing [SPEC-2026-10-22-harness-opentelemetry](../../specs/SPEC-2026-10-22-harness-opentelemetry.md) in a scheduled run

2026-11-23: Accepted by JC, who merged it ([#77](https://github.com/dijonkitchen/ageone/pull/77))

## Objective Context

### Simple, lovable, complete must haves

#### Functional

Opt-in OpenTelemetry traces and metrics for `evals/run` and pi: one trace per run, a span per case, and the harness's session, turn, model call, and tool call spans beneath it, on the GenAI semantic conventions, viewable in a local backend.

#### Non-functional

Private by default, no secrets, nothing loaded when off, and a collector failure never fails a run.

### Nice to haves

#### Functional

Any OTLP backend works, through the standard `OTEL_*` variables.

#### Non-functional

### Avoid out of scope runaway rabbit hole risks

#### Functional

A hosted backend, dashboards, or logs as a third signal.
Telemetry for projects' own services, which belongs in their own specs.

#### Non-functional

## Decision

### pi package: our own extension

[`harness/pi-otel.ts`](../../harness/pi-otel.ts) is a small pi extension of our own, loaded by `.pi/settings.json` and by `evals/run` with `--extension`.
It emits `invoke_agent pi` for the session (a child of `TRACEPARENT` when that is set), `pi.turn` per turn, and `chat <model>` and `execute_tool <tool>` beneath each turn, from pi's documented `turn_start`, `before_provider_request`, `message_end`, and `tool_execution_*` events.
It registers nothing when telemetry is off, and runs once per process, because an agent case's sandbox copy of `.pi/settings.json` loads it a second time.

The third-party candidates were not taken:
they each bring an OpenTelemetry SDK into pi's process, none was pinned to our conventions version or our privacy rules (no content by default, redaction of credentials), and none was known to honour `TRACEPARENT`, which nesting under the runner's case span needs.
About a hundred lines of our own code are easier to review than any of them.

### Exporter: OTLP/HTTP JSON with no dependencies

[`harness/otel.mjs`](../../harness/otel.mjs) builds spans and cumulative metrics and posts them as OTLP/HTTP JSON with `fetch`, shared by the runner and the pi extension.
The spec asked for pinned OpenTelemetry packages as the runner's devDependencies; it now allows this alternative, because:

- `evals/run` has no `package.json` or install step, and CI runs it with plain Node; adding an npm tree for an opt-in feature would add an install to every run and a supply chain to review.
- The pi extension would need the same packages resolvable from `harness/`, in pi's process, beside pi's own dependencies.
- OTLP/HTTP JSON is a stable, documented encoding that every OTLP/HTTP backend and the OpenTelemetry Collector accept, and Claude Code can send it too (`OTEL_EXPORTER_OTLP_PROTOCOL=http/json`).

It reads the standard variables: `OTEL_EXPORTER_OTLP_ENDPOINT` (with `/v1/traces` and `/v1/metrics` appended), the per-signal endpoints (used as given), `OTEL_EXPORTER_OTLP_HEADERS` and the per-signal headers, `OTEL_RESOURCE_ATTRIBUTES`, and `OTEL_SDK_DISABLED`.
A protocol other than `http/json` gets one warning, since it sends JSON regardless.

### GenAI conventions version: 1.37.0

Spans and attributes follow the [GenAI semantic conventions of semantic-conventions 1.37.0](https://github.com/open-telemetry/semantic-conventions/blob/v1.37.0/docs/gen-ai/gen-ai-spans.md), pinned as `SEMCONV_VERSION` in `harness/otel.mjs` and sent as each scope's schema URL.
1.37.0 is the release that renamed `gen_ai.system` to `gen_ai.provider.name` and added `gen_ai.input.messages` and `gen_ai.output.messages`, and its names are the ones the GenAI conventions still use.
The conventions have since moved to their own repository, [semantic-conventions-genai](https://github.com/open-telemetry/semantic-conventions-genai), which had no tagged release when this was written; move to its first release in one change with the attribute names.
Attributes the conventions don't define are prefixed `evals.` (case, pass, score, cost, turns) or `pi.` (turn index, cache reads, cost, and the opt-in tool arguments and results).

### Runner

`evals/run` loads [`evals/lib/telemetry.mjs`](../../evals/lib/telemetry.mjs) only when an endpoint variable is set.
It opens `evals.run`, then `evals.case <case>` per case and repetition with the results line's fields, passes `TRACEPARENT` and the user's `OTEL_*` variables to the harness, and exports after every case so long runs stream.
Results lines gain `trace_id` only when telemetry is on, and `evals/report --failures` prints it.
Claude Code gets its documented variables: `CLAUDE_CODE_ENABLE_TELEMETRY=1`, `CLAUDE_CODE_ENHANCED_TELEMETRY_BETA=1` for traces, OTLP exporters, `http/json` unless the user chose a protocol, and the `OTEL_LOG_*` content flags only with `EVALS_OTEL_CAPTURE_CONTENT=1`.
The direct harness has no process, so the runner emits its one `chat <model>` span.

### Local backend: `evals/traces`

`make traces` (or `evals/traces`) runs [an OTLP/HTTP JSON receiver](../../evals/lib/otlp-receiver.mjs) on `127.0.0.1:4318` that prints each trace as a tree and serves every trace so far at `/`.
The tests use the same receiver in process.
Jaeger or another full backend works through the same variables for anyone who wants a UI; the repo doesn't pin one, since a Node script needs nothing new in devenv.

### High-level C4(context/container/component/code) diagram

```
evals/run ──(TRACEPARENT, OTEL_*)──> pi + harness/pi-otel.ts ──┐
    │                         └──> claude -p (built-in OTel) ───┤ OTLP/HTTP JSON
    └── evals.run / evals.case / direct chat spans ─────────────┴──> evals/traces (or any OTLP backend)
```

### Choices and Tradeoffs/Risks

- Our own exporter must track OTLP changes by hand; the JSON encoding is stable, and the tests check what it sends against a receiver.
- No batching beyond "per case" in the runner and "per turn" in pi: fine at eval scale, too chatty for a long-lived service, which this isn't.
- Metrics are cumulative per process and sent with every flush, so a backend sees one series per run; that is what the spec's per-run metrics ask for.
- Redaction matches the values of key-like variables, so a credential under an unusual name could still slip through an opt-in content capture; the defaults record no content at all.
- Claude Code's traces are beta, and its behaviour with `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`, which the runner sets, still needs checking in the live run.

### Dependencies

None added.

### Interfaces

`OTEL_EXPORTER_OTLP_*`, `OTEL_SDK_DISABLED`, `OTEL_RESOURCE_ATTRIBUTES`, `TRACEPARENT`, `EVALS_OTEL_CAPTURE_CONTENT`; `trace_id` in results lines; `make traces`.

## Key Results and retrospective feedback
