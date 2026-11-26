// A small OpenTelemetry exporter with no dependencies: spans and metrics as OTLP/HTTP JSON.
// Shared by the eval runner (evals/lib/telemetry.mjs) and the pi extension (harness/pi-otel.ts).
// Telemetry is opt-in through the standard variables: on only when an OTLP endpoint is set and
// OTEL_SDK_DISABLED isn't "true". See docs/decisions/2026-11-22-harness-opentelemetry.md.
import { randomBytes } from "node:crypto";

// Spans and attributes follow the GenAI semantic conventions of this one release, which are still at
// Development stability; bump it and the attribute names together.
export const SEMCONV_VERSION = "1.37.0";
export const SCHEMA_URL = `https://opentelemetry.io/schemas/${SEMCONV_VERSION}`;

// The variables a harness may receive when telemetry is on, besides TRACEPARENT. Never collector credentials
// beyond the headers the user set.
export const OTEL_VARS = [
  "OTEL_SDK_DISABLED", "OTEL_EXPORTER_OTLP_ENDPOINT", "OTEL_EXPORTER_OTLP_HEADERS", "OTEL_EXPORTER_OTLP_PROTOCOL",
  "OTEL_EXPORTER_OTLP_TRACES_ENDPOINT", "OTEL_EXPORTER_OTLP_TRACES_HEADERS", "OTEL_EXPORTER_OTLP_TRACES_PROTOCOL",
  "OTEL_EXPORTER_OTLP_METRICS_ENDPOINT", "OTEL_EXPORTER_OTLP_METRICS_HEADERS", "OTEL_EXPORTER_OTLP_METRICS_PROTOCOL",
  "OTEL_RESOURCE_ATTRIBUTES", "EVALS_OTEL_CAPTURE_CONTENT",
];

export function telemetryEnabled(env = process.env) {
  if (String(env.OTEL_SDK_DISABLED ?? "").toLowerCase() === "true") return false;
  return Boolean(env.OTEL_EXPORTER_OTLP_ENDPOINT || env.OTEL_EXPORTER_OTLP_TRACES_ENDPOINT || env.OTEL_EXPORTER_OTLP_METRICS_ENDPOINT);
}

// Prompt, completion, and tool content are recorded only when asked for.
export const captureContent = (env = process.env) => env.EVALS_OTEL_CAPTURE_CONTENT === "1";

// A per-signal endpoint is used as is; the shared one gets /v1/<signal> appended, as the OTLP exporter spec says.
export function endpointFor(signal, env = process.env) {
  const own = env[`OTEL_EXPORTER_OTLP_${signal.toUpperCase()}_ENDPOINT`];
  if (own) return own;
  const base = env.OTEL_EXPORTER_OTLP_ENDPOINT;
  return base ? `${base.replace(/\/+$/, "")}/v1/${signal}` : null;
}

// "k1=v1,k2=v2", values URL-encoded, per the OTLP exporter spec.
export function parseHeaders(value) {
  const out = {};
  for (const pair of String(value ?? "").split(",")) {
    const i = pair.indexOf("=");
    if (i <= 0) continue;
    try {
      out[decodeURIComponent(pair.slice(0, i).trim())] = decodeURIComponent(pair.slice(i + 1).trim());
    } catch {
      out[pair.slice(0, i).trim()] = pair.slice(i + 1).trim();
    }
  }
  return out;
}

const hex = (bytes) => randomBytes(bytes).toString("hex");
export const newTraceId = () => hex(16);
export const newSpanId = () => hex(8);

// W3C trace context: 00-<32 hex trace ID>-<16 hex parent span ID>-<2 hex flags>.
export function parseTraceparent(value) {
  const m = /^00-([0-9a-f]{32})-([0-9a-f]{16})-([0-9a-f]{2})$/.exec(String(value ?? "").trim());
  if (!m || /^0+$/.test(m[1]) || /^0+$/.test(m[2])) return null;
  return { traceId: m[1], spanId: m[2] };
}
export const traceparent = ({ traceId, spanId }) => `00-${traceId}-${spanId}-01`;

// Values of variables that look like credentials, so no attribute can carry one even by accident.
function secretValues(env) {
  return Object.entries(env)
    .filter(([k, v]) => /KEY|TOKEN|SECRET|PASSWORD|HEADERS|AUTH/i.test(k) && typeof v === "string" && v.length >= 8)
    .flatMap(([k, v]) => (/HEADERS/i.test(k) ? Object.values(parseHeaders(v)).filter((h) => h.length >= 8) : [v]));
}

function anyValue(v) {
  if (typeof v === "boolean") return { boolValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { intValue: String(v) } : { doubleValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(anyValue) } };
  return { stringValue: String(v) };
}

function attributes(obj, redact) {
  return Object.entries(obj ?? {})
    .filter(([, v]) => v !== null && v !== undefined && !(typeof v === "number" && !Number.isFinite(v)))
    .map(([key, value]) => ({ key, value: anyValue(redact(value)) }));
}

const nanos = (ms) => String(BigInt(Math.round(ms * 1000)) * 1000n);

// One exporter per process. Spans are buffered as they end and sent on flush(); metrics are cumulative and sent
// with every flush. A failed export logs one warning and drops the batch: telemetry never fails a run.
export function createTelemetry({ serviceName, serviceVersion, scope, env = process.env, warn = (m) => console.error(m) }) {
  const secrets = secretValues(env);
  const redact = (v) => {
    if (typeof v === "string") return secrets.reduce((s, x) => s.split(x).join("[REDACTED]"), v);
    if (Array.isArray(v)) return v.map(redact);
    return v;
  };
  const resource = {
    attributes: attributes({ ...parseResourceAttributes(env.OTEL_RESOURCE_ATTRIBUTES), "service.name": serviceName, "service.version": serviceVersion }, redact),
  };
  const scopeInfo = { name: scope, version: serviceVersion };
  const pending = [];
  const instruments = new Map();
  const startedAt = Date.now();
  let warned = false;
  // Spans in flight, so flush() can wait for an export still running.
  let inflight = Promise.resolve();

  function startSpan(name, { parent, kind = 1, attributes: attrs = {}, startTime = Date.now() } = {}) {
    const span = {
      traceId: parent?.traceId ?? newTraceId(),
      spanId: newSpanId(),
      parentSpanId: parent?.spanId,
      name, kind, startTime, attrs: { ...attrs }, status: null, ended: false,
      setAttributes(more) { Object.assign(span.attrs, more); return span; },
      setError(type, message) { span.status = { code: 2, message: message ? redact(String(message)).slice(0, 500) : undefined }; span.attrs["error.type"] = type; return span; },
      end(endTime = Date.now()) {
        if (span.ended) return;
        span.ended = true;
        pending.push({
          traceId: span.traceId, spanId: span.spanId, parentSpanId: span.parentSpanId, name: span.name, kind: span.kind,
          startTimeUnixNano: nanos(span.startTime), endTimeUnixNano: nanos(Math.max(endTime, span.startTime)),
          attributes: attributes(span.attrs, redact), status: span.status ?? { code: 0 },
        });
      },
    };
    return span;
  }

  // Counters sum per attribute set; histograms keep explicit buckets per attribute set.
  function instrument(kind, name, unit, description, bounds) {
    if (!instruments.has(name)) instruments.set(name, { kind, name, unit, description, bounds, points: new Map() });
    const inst = instruments.get(name);
    return (value, attrs = {}) => {
      if (typeof value !== "number" || !Number.isFinite(value)) return;
      const key = JSON.stringify(Object.entries(attrs).sort());
      const p = inst.points.get(key) ?? { attrs, sum: 0, count: 0, buckets: new Array((bounds?.length ?? 0) + 1).fill(0) };
      p.sum += value;
      p.count++;
      if (bounds) {
        const i = bounds.findIndex((b) => value <= b);
        p.buckets[i === -1 ? bounds.length : i]++;
      }
      inst.points.set(key, p);
    };
  }
  const counter = (name, unit, description) => instrument("sum", name, unit, description);
  const histogram = (name, unit, description, bounds) => instrument("histogram", name, unit, description, bounds);

  function metricsPayload() {
    const now = nanos(Date.now());
    const start = nanos(startedAt);
    const metrics = [...instruments.values()].filter((i) => i.points.size).map((i) => {
      const points = [...i.points.values()];
      const common = (p) => ({ attributes: attributes(p.attrs, redact), startTimeUnixNano: start, timeUnixNano: now });
      if (i.kind === "sum") {
        return { name: i.name, unit: i.unit, description: i.description, sum: { aggregationTemporality: 2, isMonotonic: true, dataPoints: points.map((p) => ({ ...common(p), asDouble: p.sum })) } };
      }
      return { name: i.name, unit: i.unit, description: i.description, histogram: { aggregationTemporality: 2, dataPoints: points.map((p) => ({ ...common(p), count: String(p.count), sum: p.sum, bucketCounts: p.buckets.map(String), explicitBounds: i.bounds })) } };
    });
    return metrics.length ? { resourceMetrics: [{ resource, scopeMetrics: [{ scope: scopeInfo, schemaUrl: SCHEMA_URL, metrics }] }] } : null;
  }

  async function post(signal, body) {
    const url = endpointFor(signal, env);
    if (!url || !body) return;
    const protocol = env[`OTEL_EXPORTER_OTLP_${signal.toUpperCase()}_PROTOCOL`] ?? env.OTEL_EXPORTER_OTLP_PROTOCOL;
    if (protocol && protocol !== "http/json" && !warned) {
      warned = true;
      warn(`telemetry: only OTLP http/json is sent by this exporter, not ${protocol}; point it at an OTLP/HTTP endpoint (port 4318)`);
    }
    const headers = { "content-type": "application/json", ...parseHeaders(env.OTEL_EXPORTER_OTLP_HEADERS), ...parseHeaders(env[`OTEL_EXPORTER_OTLP_${signal.toUpperCase()}_HEADERS`]) };
    try {
      const res = await fetch(url, { method: "POST", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await res.arrayBuffer().catch(() => {});
    } catch (err) {
      if (!warned) {
        warned = true;
        warn(`telemetry: could not export ${signal} to ${url} (${err?.cause?.code ?? err?.message ?? err}); the run goes on without it`);
      }
    }
  }

  async function flush() {
    const spans = pending.splice(0);
    const traces = spans.length ? { resourceSpans: [{ resource, scopeSpans: [{ scope: scopeInfo, schemaUrl: SCHEMA_URL, spans }] }] } : null;
    const job = inflight.then(() => Promise.all([post("traces", traces), post("metrics", metricsPayload())]));
    inflight = job.catch(() => {});
    await inflight;
  }

  return { startSpan, counter, histogram, flush, redact };
}

function parseResourceAttributes(value) {
  return parseHeaders(value);
}
