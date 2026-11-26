// A local OTLP/HTTP JSON receiver: keeps every span and metric it is sent, and renders traces as trees.
// The tests' in-process collector and the `evals/traces` local backend. Protobuf and gRPC are refused with a
// hint to send http/json, which the runner, the pi extension, and Claude Code (OTEL_EXPORTER_OTLP_PROTOCOL) speak.
import { createServer } from "node:http";

const value = (v) => {
  if (!v) return null;
  if ("stringValue" in v) return v.stringValue;
  if ("intValue" in v) return Number(v.intValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("boolValue" in v) return v.boolValue;
  if ("arrayValue" in v) return (v.arrayValue.values ?? []).map(value);
  return null;
};
export const attrs = (list) => Object.fromEntries((list ?? []).map((a) => [a.key, value(a.value)]));

export function startReceiver({ port = 0, host = "127.0.0.1", onSpans } = {}) {
  const spans = [];
  const metrics = [];
  const requests = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (req.method === "GET") {
        res.writeHead(200, { "content-type": "text/plain; charset=utf-8" });
        return res.end(renderTraces(spans) || "No traces yet.\n");
      }
      requests.push({ url: req.url, headers: req.headers, body });
      if (!/json/.test(req.headers["content-type"] ?? "")) {
        res.writeHead(415, { "content-type": "application/json" });
        return res.end(JSON.stringify({ error: "send OTLP as http/json: set OTEL_EXPORTER_OTLP_PROTOCOL=http/json" }));
      }
      let json;
      try { json = JSON.parse(body); } catch { res.writeHead(400); return res.end("{}"); }
      if (req.url.endsWith("/v1/traces")) {
        const got = [];
        for (const rs of json.resourceSpans ?? []) {
          const resource = attrs(rs.resource?.attributes);
          for (const ss of rs.scopeSpans ?? []) {
            for (const s of ss.spans ?? []) got.push({ ...s, attrs: attrs(s.attributes), resource, scope: ss.scope?.name, schemaUrl: ss.schemaUrl });
          }
        }
        spans.push(...got);
        onSpans?.(got, spans);
      } else if (req.url.endsWith("/v1/metrics")) {
        for (const rm of json.resourceMetrics ?? []) {
          for (const sm of rm.scopeMetrics ?? []) for (const m of sm.metrics ?? []) metrics.push({ ...m, resource: attrs(rm.resource?.attributes) });
        }
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end("{}");
    });
  });
  return new Promise((resolve) => {
    server.listen(port, host, () => {
      const { port: p } = server.address();
      resolve({ server, url: `http://${host}:${p}`, spans, metrics, requests, close: () => new Promise((r) => server.close(r)) });
    });
  });
}

const ms = (s) => (Number(BigInt(s.endTimeUnixNano) - BigInt(s.startTimeUnixNano)) / 1e6);
const KEY_ATTRS = ["evals.pass", "evals.status", "gen_ai.request.model", "gen_ai.response.model", "gen_ai.usage.input_tokens", "gen_ai.usage.output_tokens", "evals.cost_usd", "gen_ai.tool.name", "error.type"];

// Each trace as an indented tree, children in start order, with duration and a few key attributes.
export function renderTraces(spans) {
  const byTrace = new Map();
  for (const s of spans) byTrace.set(s.traceId, [...(byTrace.get(s.traceId) ?? []), s]);
  const out = [];
  for (const [traceId, list] of byTrace) {
    const ids = new Set(list.map((s) => s.spanId));
    const children = new Map();
    for (const s of list) {
      const p = s.parentSpanId && ids.has(s.parentSpanId) ? s.parentSpanId : "";
      children.set(p, [...(children.get(p) ?? []), s]);
    }
    for (const c of children.values()) c.sort((a, b) => (BigInt(a.startTimeUnixNano) < BigInt(b.startTimeUnixNano) ? -1 : 1));
    out.push(`trace ${traceId}`);
    const walk = (parent, depth) => {
      for (const s of children.get(parent) ?? []) {
        const a = attrs(s.attributes);
        const keys = KEY_ATTRS.filter((k) => a[k] !== undefined && a[k] !== null).map((k) => `${k.replace(/^(gen_ai|evals)\./, "")}=${a[k]}`);
        out.push(`${"  ".repeat(depth + 1)}${s.name} [${s.resource?.["service.name"] ?? "?"}] ${ms(s).toFixed(0)}ms${s.status?.code === 2 ? " ERROR" : ""}${keys.length ? " " + keys.join(" ") : ""}`);
        walk(s.spanId, depth + 1);
      }
    };
    walk("", 0);
  }
  return out.length ? out.join("\n") + "\n" : "";
}
