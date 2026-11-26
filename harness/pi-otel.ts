// pi extension: OpenTelemetry spans for a pi session, on the GenAI semantic conventions pinned in harness/otel.mjs.
// Off unless an OTLP endpoint is set (OTEL_EXPORTER_OTLP_ENDPOINT or a per-signal one) and OTEL_SDK_DISABLED isn't
// "true"; when off it registers nothing. When on, it emits
//   invoke_agent pi            the session, a child of TRACEPARENT when set (the eval runner sets it per case)
//     pi.turn                  one per turn
//       chat <model>           each model request, with tokens, finish reason, and response ID
//       execute_tool <tool>    each tool call
// Prompt, completion, and tool content are recorded only with EVALS_OTEL_CAPTURE_CONTENT=1.
// Loaded by .pi/settings.json for pi in this repo, and with --extension by the eval runner.
// See docs/decisions/2026-11-22-harness-opentelemetry.md.
import { captureContent, createTelemetry, parseTraceparent, telemetryEnabled } from "./otel.mjs";

export default function (pi: any) {
  const env = process.env;
  if (!telemetryEnabled(env)) return;
  // One instance per process: the eval runner passes --extension and an agent case's copy of .pi/settings.json
  // loads it again from the sandbox, which would emit every span twice.
  const g = globalThis as any;
  if (g.__ageonePiOtel) return;
  g.__ageonePiOtel = true;
  const tel = createTelemetry({ serviceName: "pi", serviceVersion: undefined, scope: "ageone.pi-otel", env });
  const capture = captureContent(env);
  const parent = parseTraceparent(env.TRACEPARENT) ?? undefined;
  let session: any = null;
  let turn: any = null;
  let call: any = null;
  const tools = new Map<string, any>();

  const ensureSession = (ctx: any) => {
    session ??= tel.startSpan("invoke_agent pi", {
      parent,
      attributes: { "gen_ai.operation.name": "invoke_agent", "gen_ai.agent.name": "pi", "gen_ai.provider.name": ctx?.model?.provider, "gen_ai.request.model": ctx?.model?.id },
    });
    return session;
  };
  const endCall = (error?: string) => {
    if (!call) return;
    if (error) call.setError("request_error", error);
    call.end();
    call = null;
  };
  const endTurn = () => {
    endCall();
    for (const span of tools.values()) span.end();
    tools.clear();
    turn?.end();
    turn = null;
  };
  const finish = async () => {
    endTurn();
    session?.end();
    session = null;
    await tel.flush();
  };

  pi.on("session_start", (_event: any, ctx: any) => { ensureSession(ctx); });
  pi.on("turn_start", (event: any, ctx: any) => {
    endTurn();
    turn = tel.startSpan("pi.turn", { parent: ensureSession(ctx), attributes: { "pi.turn.index": event?.turnIndex } });
  });
  pi.on("before_provider_request", (event: any, ctx: any) => {
    // A retry starts a new request before the failed one reported back.
    endCall("superseded by a retry");
    const payload = event?.payload ?? {};
    const model = String(payload.model ?? ctx?.model?.id ?? "");
    call = tel.startSpan(`chat ${model}`, {
      parent: turn ?? ensureSession(ctx), kind: 3,
      attributes: {
        "gen_ai.operation.name": "chat", "gen_ai.provider.name": ctx?.model?.provider, "gen_ai.request.model": model,
        "gen_ai.input.messages": capture ? JSON.stringify(payload.messages ?? payload.input ?? null) : undefined,
      },
    });
    // Observation only: returning nothing leaves the payload to the other extensions.
    return undefined;
  });
  pi.on("message_end", (event: any) => {
    const m = event?.message;
    if (m?.role !== "assistant" || !call) return;
    call.setAttributes({
      "gen_ai.response.model": m.responseModel ?? m.model, "gen_ai.response.id": m.responseId,
      "gen_ai.response.finish_reasons": m.stopReason ? [String(m.stopReason)] : undefined,
      "gen_ai.usage.input_tokens": (m.usage?.input ?? 0) + (m.usage?.cacheRead ?? 0) + (m.usage?.cacheWrite ?? 0),
      "gen_ai.usage.output_tokens": m.usage?.output,
      "pi.usage.cache_read_tokens": m.usage?.cacheRead, "pi.cost_usd": m.usage?.cost?.total,
      "gen_ai.output.messages": capture ? JSON.stringify([{ role: "assistant", parts: m.content ?? [] }]) : undefined,
    });
    endCall(m.stopReason === "error" ? String(m.errorMessage ?? "error") : undefined);
  });
  pi.on("tool_execution_start", (event: any, ctx: any) => {
    tools.set(event.toolCallId, tel.startSpan(`execute_tool ${event.toolName}`, {
      parent: turn ?? ensureSession(ctx), kind: 1,
      attributes: {
        "gen_ai.operation.name": "execute_tool", "gen_ai.tool.name": event.toolName, "gen_ai.tool.call.id": event.toolCallId,
        "pi.tool.arguments": capture ? JSON.stringify(event.args ?? null) : undefined,
      },
    }));
  });
  pi.on("tool_execution_end", (event: any) => {
    const span = tools.get(event.toolCallId);
    if (!span) return;
    tools.delete(event.toolCallId);
    if (capture) span.setAttributes({ "pi.tool.result": JSON.stringify(event.result ?? null).slice(0, 8000) });
    if (event.isError) span.setError("tool_error");
    span.end();
  });
  pi.on("turn_end", async () => {
    endTurn();
    await tel.flush();
  });
  pi.on("agent_settled", finish);
  pi.on("session_shutdown", finish);
}
