// Telemetry for evals/run, loaded only when an OTLP endpoint is set (see harness/otel.mjs).
// One trace per invocation: an `evals.run` root span, a span per case and repetition, and the harness's own
// spans beneath it, which find their parent through TRACEPARENT. The direct harness has no process of its own,
// so its one model call is a span the runner emits. Metrics: token and cost counters and a case duration
// histogram, labelled by harness, model, and case.
import { OTEL_VARS, captureContent, createTelemetry, traceparent } from "../../harness/otel.mjs";

const DURATION_BOUNDS_S = [1, 2, 5, 10, 20, 30, 60, 120, 300, 600, 1200];

export function startRunTelemetry({ harness, models, commit, env = process.env }) {
  const tel = createTelemetry({ serviceName: "ageone-evals", serviceVersion: commit.slice(0, 12), scope: "ageone.evals", env });
  const run = tel.startSpan("evals.run", { kind: 1, attributes: { "evals.harness": harness, "evals.models": models, "vcs.ref.head.revision": commit } });
  const tokens = tel.counter("evals.tokens", "{token}", "Tokens per case run, by gen_ai.token.type");
  const cost = tel.counter("evals.cost", "USD", "Cost per case run in US dollars");
  const duration = tel.histogram("evals.case.duration", "s", "Wall time per case run", DURATION_BOUNDS_S);
  const capture = captureContent(env);

  return {
    traceId: run.traceId,
    capture,
    startCase({ caseDef, rep, harness: h, harnessVersion, model }) {
      const span = tel.startSpan(`evals.case ${caseDef.id}`, {
        parent: run,
        attributes: {
          "evals.case.id": caseDef.id, "evals.case.split": caseDef.split, "evals.case.rep": rep,
          "evals.harness": h, "evals.harness.version": harnessVersion,
          "gen_ai.request.model": model.id, "evals.model": model.full, "evals.route": model.route,
        },
      });
      // What a harness process gets to join the trace: the OTLP settings the user set and the case's context.
      const childEnv = { TRACEPARENT: traceparent(span) };
      for (const k of OTEL_VARS) if (env[k] !== undefined) childEnv[k] = env[k];
      return {
        span,
        traceId: span.traceId,
        env: childEnv,
        capture,
        // A model call made by the runner itself (direct harness).
        modelCall({ model: m, start, end, response, request, output, error }) {
          const call = tel.startSpan(`chat ${m.id}`, {
            parent: span, kind: 3, startTime: start,
            attributes: {
              "gen_ai.operation.name": "chat", "gen_ai.provider.name": m.provider, "gen_ai.request.model": m.id,
              "gen_ai.response.model": response?.served_model, "gen_ai.response.id": response?.id,
              "gen_ai.response.finish_reasons": response?.stop_reason ? [response.stop_reason] : undefined,
              "gen_ai.usage.input_tokens": response?.tokens_in, "gen_ai.usage.output_tokens": response?.tokens_out,
              "gen_ai.input.messages": capture && request ? JSON.stringify(request.messages ?? request) : undefined,
              "gen_ai.output.messages": capture && output !== undefined ? JSON.stringify([{ role: "assistant", parts: [{ type: "text", content: output }] }]) : undefined,
            },
          });
          if (error) call.setError("infra_error", error);
          call.end(end);
        },
        async end(record) {
          const labels = { "evals.harness": record.harness, "gen_ai.request.model": record.model, "evals.case.id": record.case };
          span.setAttributes({
            "gen_ai.response.model": record.served_model, "evals.status": record.status,
            "evals.pass": record.pass, "evals.score": record.score,
            "gen_ai.usage.input_tokens": record.tokens_in, "gen_ai.usage.output_tokens": record.tokens_out,
            "evals.cache_read_tokens": record.cache_read, "evals.cost_usd": record.cost_usd, "evals.cost_source": record.cost_source,
            "evals.turns": record.turns, "evals.stop_reason": record.stop_reason,
          });
          if (record.status !== "ok") span.setError(record.status, record.error);
          span.end();
          tokens(record.tokens_in ?? 0, { ...labels, "gen_ai.token.type": "input" });
          tokens(record.tokens_out ?? 0, { ...labels, "gen_ai.token.type": "output" });
          if (typeof record.cost_usd === "number") cost(record.cost_usd, labels);
          duration(record.wall_ms / 1000, labels);
          // Export as each case ends, so a long run shows up while it goes.
          await tel.flush();
        },
      };
    },
    async end() {
      run.end();
      await tel.flush();
    },
  };
}
