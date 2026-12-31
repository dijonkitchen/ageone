// One adapter per harness for single-call cases, which run on this machine (agent cases run through Harbor,
// evals/lib/harbor.mjs, which shares the outcome rules and billed-cost lookup here). Each returns the same fields:
//   { status, served_model, served_hosts, tokens_in, tokens_out, cache_read, cost_usd, cost_source, turns, stop_reason, output, error,
//     transcript, transcript_ext }
// cost_source says where cost_usd came from: "gateway" (what the gateway billed, looked up per generation),
// "provider" (the API's own figure in its response), the harness's estimate from list prices ("pi", "claude-code", or
// another Harbor agent's name), or ours from the gateway's list prices when the harness has none ("list").
// transcript is the run's full record (pi session, Claude Code output, or the direct request and response),
// which the runner saves outside the results lines.
// status is "ok" when the run finished and can be graded, else one of
// "infra_error", "timeout", "truncated", "refused", "model_mismatch", which never count as model failures.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { GATEWAY_EXTENSION_PATH, PI_OTEL_EXTENSION_PATH, WEB_SEARCH_PATH, claudeCodeEnv, directRequest, ensureTool, generationUrl, piAgentModels, splitEffort, tokenPrices } from "../../harness/config.mjs";
import { runProcess, scriptEnv } from "./sandbox.mjs";

// Only these variables reach a harness: no cloud credentials, tokens, or the caller's own model settings.
const KEY_VARS = [
  "AI_GATEWAY_API_KEY", "OPENROUTER_API_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "GEMINI_API_KEY",
  "EXA_API_KEY", "PARALLEL_API_KEY", "BRAVE_API_KEY", "TAVILY_API_KEY", "PERPLEXITY_API_KEY",
];
const PASS_VARS = [
  "PATH", "LANG", "LC_ALL", "TERM", "TZ", "TMPDIR",
  "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy",
  "SSL_CERT_FILE", "NODE_EXTRA_CA_CERTS", "REQUESTS_CA_BUNDLE",
];

export function cleanEnv(home, extra = {}) {
  const env = { HOME: home, CI: "1" };
  for (const k of [...PASS_VARS, ...KEY_VARS]) if (process.env[k]) env[k] = process.env[k];
  return { ...env, ...extra };
}

// Compare the requested model with the one the provider says it served, ignoring provider prefixes,
// `:variant` and `[1m]` suffixes, date stamps, and `.` versus `-` in versions.
export function sameModel(requested, served) {
  const norm = (s) => s.split("/").pop().replace(/:.*$/, "").replace(/\[.*\]$/, "").replace(/-\d{8}$/, "").replace(/\./g, "-").toLowerCase();
  return norm(requested) === norm(served);
}

export function emptyRun() {
  return empty();
}

function empty() {
  return { status: "ok", served_model: null, served_hosts: null, tokens_in: 0, tokens_out: 0, cache_read: 0, cost_usd: 0, cost_source: null, turns: 0, stop_reason: null, output: "", error: null, transcript: "", transcript_ext: "txt" };
}

// What the gateway billed for these generations, summed, with the hosts that served them.
// Gateways record usage a few seconds after a response, so a "not found" is retried.
// Null when the route isn't a gateway or any ID can't be looked up; the caller then keeps the harness's figure.
export async function billedCost(config, model, ids, env = process.env) {
  // Both gateways' generation IDs start with gen- or gen_; anything else isn't one they can look up.
  if (!model.gateway || !ids.length || !ids.every((id) => /^gen[-_]/.test(id))) return null;
  const key = env[config.gateways[model.gateway].keyEnv] ?? "";
  const delay = Number(env.EVALS_LOOKUP_DELAY_MS ?? 2000);
  const lookup = async (id) => {
    for (let attempt = 0; attempt < 10; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, delay));
      let res;
      try {
        res = await fetch(generationUrl(config, model, id, env), { headers: { authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(30_000) });
      } catch {
        continue;
      }
      if (res.status === 404) continue;
      const json = await res.json().catch(() => null);
      const d = json?.data;
      if (res.ok && typeof d?.total_cost === "number") return { cost: d.total_cost, host: d.provider_name ?? null, tokens: generationTokens(d) };
      if (!/not found/i.test(JSON.stringify(json?.error ?? json ?? ""))) return null;
    }
    return null;
  };
  const found = await Promise.all([...new Set(ids)].map(lookup));
  if (found.some((f) => f === null)) return null;
  const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  for (const f of found) for (const k of Object.keys(tokens)) tokens[k] += f.tokens[k];
  return { cost: found.reduce((a, f) => a + f.cost, 0), hosts: [...new Set(found.map((f) => f.host).filter(Boolean))].sort(), tokens };
}

// One generation's tokens as the gateway counted them, in the categories Claude Code reports per model
// (checked 2026-11-22 on GPT-6 Luna and Opus 5.5: uncached input, output with reasoning, cache reads, cache writes).
function generationTokens(d) {
  const n = (x) => (Number.isFinite(x) ? x : 0);
  return {
    input: n(d.tokens_prompt),
    output: n(d.native_tokens_completion ?? d.tokens_completion) + n(d.native_tokens_reasoning),
    cacheRead: n(d.native_tokens_cached),
    cacheWrite: n(d.native_tokens_cache_creation),
  };
}

// Prices per token from each gateway's public model list, fetched once per run.
const priceLists = new Map();
export async function listPrices(config, model) {
  if (!model.gateway) return null;
  if (!priceLists.has(model.gateway)) {
    priceLists.set(model.gateway, (async () => {
      try {
        const res = await fetch(config.gateways[model.gateway].modelsUrl, { signal: AbortSignal.timeout(30_000) });
        return new Map((await res.json()).data.map((m) => [m.id, m.pricing]));
      } catch {
        return new Map();
      }
    })());
  }
  return tokenPrices((await priceLists.get(model.gateway)).get(model.id));
}

// What a Claude Code run cost, from what the gateway billed for the responses in its stream.
// Claude Code also makes calls the stream doesn't show, such as WebFetch summarizing a page; its per-model usage
// counts them, so whatever usage the billed responses don't account for is priced at the requested model's list
// price ("gateway+list"). When that can't be done (no billed lookup, no list price, or the unaccounted usage is
// another model's), the run keeps Claude Code's own figure ("claude-code"), which is close for Claude models but
// prices models it doesn't know at Claude rates, 25 to 50 times too high.
export function claudeCodeCost({ modelUsage = {}, ownCost = 0, requested, billed, prices }) {
  const own = { cost_usd: ownCost, cost_source: "claude-code" };
  if (!billed) return own;
  const keys = { input: "inputTokens", output: "outputTokens", cacheRead: "cacheReadInputTokens", cacheWrite: "cacheCreationInputTokens" };
  const used = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  for (const u of Object.values(modelUsage)) for (const [k, key] of Object.entries(keys)) used[k] += u[key] ?? 0;
  const rest = Object.fromEntries(Object.keys(used).map((k) => [k, used[k] - billed.tokens[k]]));
  if (Object.values(rest).every((x) => x <= 0)) return { cost_usd: billed.cost, cost_source: "gateway" };
  // Unaccounted usage can only be priced as the requested model's when no other model was used.
  const others = Object.keys(modelUsage).filter((m) => !sameModel(requested, m));
  if (others.length || !prices) return own;
  const extra = Object.entries(rest).reduce((a, [k, x]) => a + Math.max(0, x) * prices[k], 0);
  return { cost_usd: billed.cost + extra, cost_source: "gateway+list" };
}

// The files pi reads from its agent directory in an eval run: the gateways' models.json and the web search settings.
export function piAgentFiles(config, env = process.env) {
  const models = piAgentModels(config);
  // Tests add a local mock provider, or point a gateway's provider at one, through this file; real runs leave it unset.
  if (env.EVALS_PI_EXTRA_MODELS) {
    for (const [id, p] of Object.entries(JSON.parse(readFileSync(env.EVALS_PI_EXTRA_MODELS, "utf8")).providers)) {
      models.providers[id] = { ...models.providers[id], ...p };
    }
  }
  const web = JSON.parse(readFileSync(WEB_SEARCH_PATH, "utf8"));
  // Behind an HTTP proxy, let the extension skip its local DNS check for proxied hosts.
  if (env.HTTPS_PROXY) web.ssrf = { trustEnvProxy: true };
  return { "models.json": models, "web-search.json": web };
}

const pi = {
  name: "pi",
  version: (config) => config.harnesses.pi.version,
  async run({ caseDef, box, model, config, runDir, timeoutMs, telemetry }) {
    const bin = ensureTool(config.harnesses.pi);
    const agentDir = join(runDir, "pi-agent");
    if (!existsSync(join(agentDir, "models.json"))) {
      mkdirSync(agentDir, { recursive: true });
      for (const [name, body] of Object.entries(piAgentFiles(config))) writeFileSync(join(agentDir, name), JSON.stringify(body, null, 2));
    }
    const sessionDir = join(runDir, "sessions", `${model.full.replace(/[^a-zA-Z0-9.-]+/g, "_")}-${caseDef.id}-${box.rep}`);
    const args = ["--mode", "json", "--print", "--approve", "--provider", model.provider, "--model", model.id,
      "--session-dir", sessionDir, "--extension", GATEWAY_EXTENSION_PATH];
    if (model.effort) args.push("--thinking", model.effort);
    // --no-extensions keeps the explicit --extension above.
    // The OpenTelemetry extension only with telemetry on; it nests its spans under the case through TRACEPARENT.
    if (telemetry) args.push("--extension", PI_OTEL_EXTENSION_PATH);
    // One call with no tools: agent cases run through Harbor.
    args.push("--no-tools", "--no-context-files", "--no-extensions", "--no-skills");
    args.push("--", caseDef.prompt);
    // PI_TELEMETRY is pi's own usage reporting, unrelated to OpenTelemetry, and stays off.
    const env = cleanEnv(join(runDir, "home"), { PI_CODING_AGENT_DIR: agentDir, PI_SKIP_VERSION_CHECK: "1", PI_TELEMETRY: "0", ...telemetry?.env });

    const events = piEvents(caseDef.maxTurns);
    const proc = await runProcess(bin, args, {
      cwd: box.work, env, timeoutMs,
      onLine(line, kill) {
        if (events.line(line)) kill("max_turns");
      },
    });
    // The pi session file is the transcript; fall back to the JSON event stream if pi wrote none.
    const sessions = existsSync(sessionDir) ? readdirSync(sessionDir).filter((f) => f.endsWith(".jsonl")).sort() : [];
    const r = {
      ...empty(),
      ...piOutcome(events, { stopped: proc.killedFor, exitOk: proc.code === 0, stderr: proc.stderr, requested: model.id }),
      transcript: sessions.length ? sessions.map((f) => readFileSync(join(sessionDir, f), "utf8")).join("") : proc.stdout,
      transcript_ext: "jsonl",
    };
    const billed = await billedCost(config, model, events.responseIds);
    if (billed) Object.assign(r, { cost_usd: billed.cost, cost_source: "gateway", served_hosts: billed.hosts });
    return r;
  },
};

// pi's JSON event stream (--mode json), one event a line, folded into a run's metrics as it comes: live from a
// single-call run, or from the copy Harbor keeps. `line` returns true once the run has used its turns.
export function piEvents(maxTurns) {
  const r = { turns: 0, tokens_in: 0, tokens_out: 0, cache_read: 0, cost_usd: 0, served_model: null, error: null };
  const events = {
    r, last: null, responseIds: [], limitReached: false,
    line(line) {
      let ev;
      try { ev = JSON.parse(line); } catch { return events.limitReached; }
      // A turn that ended in an API error isn't a model turn: pi may retry it, and it mustn't use up the turn budget.
      if (ev?.type === "turn_end" && ev.message?.stopReason !== "error") {
        r.turns++;
        if (r.turns >= maxTurns) events.limitReached = true;
      }
      if (ev?.type === "auto_retry_end" && ev.success === false) r.error = ev.finalError;
      if (ev?.type === "message_end" && ev.message?.role === "assistant") {
        const m = ev.message;
        events.last = m;
        r.tokens_in += (m.usage?.input ?? 0) + (m.usage?.cacheRead ?? 0) + (m.usage?.cacheWrite ?? 0);
        r.cache_read += m.usage?.cacheRead ?? 0;
        r.tokens_out += m.usage?.output ?? 0;
        r.cost_usd += m.usage?.cost?.total ?? 0;
        if (m.responseId) events.responseIds.push(m.responseId);
        if (m.stopReason !== "error") r.served_model ??= m.responseModel ?? m.model;
      }
      return events.limitReached;
    },
  };
  return events;
}

// A pi run's outcome from its events and how it ended: `stopped` is "timeout" or "max_turns" when the runner stopped
// it, and `exitOk` whether pi exited cleanly. Running out of turns is graded, so it stays a model failure.
export function piOutcome(events, { stopped = null, exitOk, stderr = "", requested }) {
  const m = events.last;
  const r = { ...events.r, status: "ok", cost_source: "pi" };
  r.output = (m?.content ?? []).filter((c) => c.type === "text").map((c) => c.text).join("");
  // The runner stops pi once its turns are used up. A last turn that asked for no tool had finished anyway (every
  // single-call case), so its own stop reason stands; only a turn cut off mid-task is a turn-limit stop.
  const finished = stopped === "max_turns" && m && m.stopReason !== "toolUse";
  r.stop_reason = (finished ? null : stopped) ?? m?.stopReason ?? null;
  if (stopped === "timeout") r.status = "timeout";
  else if (stopped === "max_turns") r.status = "ok";
  else if (!m || m.stopReason === "error" || !exitOk) {
    r.status = "infra_error";
    r.error = m?.errorMessage ?? r.error ?? stderr.slice(-2000);
  } else if (m.stopReason === "length") r.status = "truncated";
  else if (/refus|content_filter|safety/i.test(m.rawStopReason ?? "")) r.status = "refused";
  if (r.status === "ok" && r.served_model && !sameModel(requested, r.served_model)) r.status = "model_mismatch";
  return r;
}

// Claude Code in print mode, through a gateway's Claude Code endpoint or Anthropic's own API.
const claudeCode = {
  name: "claude-code",
  version: (config) => config.harnesses["claude-code"].version,
  async run({ caseDef, box, model, config, runDir, timeoutMs, telemetry }) {
    const bin = ensureTool(config.harnesses["claude-code"]);
    const home = join(runDir, "home");
    const route = claudeCodeEnv(config, model);
    if (!route) return { ...empty(), status: "infra_error", error: `claude-code runs through a gateway or anthropic:<model>, not ${model.full}` };
    // Every call goes to the requested model: Claude Code otherwise sends its Explore subagent to Opus and small
    // tasks to Haiku (seen 2026-11-23: a GPT-6 Luna run whose Explore subagent ran on Opus 5.5).
    // Effort is Claude Code's own setting (the variable Harbor sets too), so a ":xhigh" suffix comes off the model name.
    const { id, effort } = splitEffort(model);
    const pin = Object.fromEntries(["CLAUDE_CODE_SUBAGENT_MODEL", "ANTHROPIC_DEFAULT_OPUS_MODEL", "ANTHROPIC_DEFAULT_SONNET_MODEL", "ANTHROPIC_DEFAULT_HAIKU_MODEL"].map((k) => [k, id]));
    const extra = { CLAUDE_CONFIG_DIR: join(home, ".claude"), IS_SANDBOX: "1", DISABLE_AUTOUPDATER: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", ...pin, ...(effort ? { CLAUDE_CODE_EFFORT_LEVEL: effort } : {}), ...route, ...claudeCodeTelemetryEnv(telemetry) };
    // stream-json (which needs --verbose) is the whole conversation, one event a line, ending with the same result
    // object as --output-format json; its assistant messages carry each response's ID.
    const args = ["-p", caseDef.prompt, "--output-format", "stream-json", "--verbose", "--model", id,
      "--max-turns", String(caseDef.maxTurns), "--dangerously-skip-permissions"];
    args.push("--tools", "");
    const proc = await runProcess(bin, args, { cwd: box.work, env: cleanEnv(home, extra), timeoutMs });
    return claudeCodeOutcome({ stdout: proc.stdout, stderr: proc.stderr, timedOut: proc.killedFor === "timeout", model, config });
  },
};

// A Claude Code run's outcome from its stream-json output, with what the gateway billed for the responses in it and
// any more response IDs found elsewhere (its saved session files, under Harbor). Shared with the Harbor runner.
export async function claudeCodeOutcome({ stdout, stderr = "", timedOut = false, model: requested, config, moreIds = [] }) {
  // Claude Code was sent the model without its effort suffix, and the gateway prices it under that name.
  const model = { ...requested, id: splitEffort(requested).id };
  const r = { ...empty(), cost_source: "claude-code", transcript: stdout + (stderr ? `\n${stderr}` : ""), transcript_ext: "jsonl" };
  const parsed = parseClaudeCode(stdout);
  const { out } = parsed;
  // A run that timed out still billed its calls; its stream holds their IDs up to where it stopped.
  if (timedOut) {
    const billed = await billedCost(config, model, [...new Set([...parsed.ids, ...moreIds])]);
    return { ...r, status: "timeout", stop_reason: "timeout", ...(billed ? { cost_usd: billed.cost, cost_source: "gateway", served_hosts: billed.hosts } : {}) };
  }
  if (!out || (out.is_error && out.subtype !== "error_max_turns")) {
    return { ...r, status: "infra_error", error: (out?.result ?? (stderr || stdout) ?? "").slice(-2000) };
  }
  // Tokens across every model and subagent; `usage` alone counts only the main conversation.
  const sum = (k) => Object.values(out.modelUsage ?? {}).reduce((a, m) => a + (m[k] ?? 0), 0);
  const u = out.usage ?? {};
  const byModel = out.modelUsage && Object.keys(out.modelUsage).length;
  r.cache_read = byModel ? sum("cacheReadInputTokens") : u.cache_read_input_tokens ?? 0;
  r.tokens_in = (byModel ? sum("inputTokens") + sum("cacheCreationInputTokens") : (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0)) + r.cache_read;
  r.tokens_out = byModel ? sum("outputTokens") : u.output_tokens ?? 0;
  r.cost_usd = out.total_cost_usd ?? 0;
  r.turns = out.num_turns ?? 0;
  r.stop_reason = out.subtype === "error_max_turns" ? "max_turns" : out.stop_reason ?? out.subtype;
  // A safety classifier's refusal isn't the model failing the task, so it isn't graded (as on pi and Freehand).
  if (out.stop_reason === "refusal") r.status = "refused";
  r.output = out.result ?? "";
  // Claude Code also calls a small model for housekeeping; the requested model must be among those served.
  const served = Object.keys(out.modelUsage ?? {});
  r.served_model = served.find((s) => sameModel(model.id, s)) ?? served.join(",");
  if (!served.some((s) => sameModel(model.id, s))) r.status = "model_mismatch";
  // Through a gateway those IDs are generation IDs, so the run records what was billed.
  const billed = await billedCost(config, model, [...new Set([...parsed.ids, ...moreIds])]);
  const prices = billed ? await listPrices(config, model) : null;
  Object.assign(r, claudeCodeCost({ modelUsage: out.modelUsage, ownCost: r.cost_usd, requested: model.id, billed, prices }));
  if (billed) r.served_hosts = billed.hosts;
  return r;
}

// Claude Code's stream-json output: the final result object and the IDs of the responses its assistant messages
// came from, once each (a response with several content blocks streams as several messages with one ID).
export function parseClaudeCode(stdout) {
  const events = [];
  for (const line of stdout.split("\n")) {
    try { events.push(JSON.parse(line)); } catch { /* not an event */ }
  }
  const out = events.findLast((e) => e?.type === "result") ?? null;
  const ids = [...new Set(events.filter((e) => e?.type === "assistant" && e.message?.id).map((e) => e.message.id))];
  return { out, ids };
}

// Claude Code's own OpenTelemetry export (traces are beta), only with telemetry on. It reads TRACEPARENT in print
// mode, so its spans nest under the case. Content only with EVALS_OTEL_CAPTURE_CONTENT=1.
export function claudeCodeTelemetryEnv(telemetry) {
  if (!telemetry) return {};
  const out = {
    ...telemetry.env,
    CLAUDE_CODE_ENABLE_TELEMETRY: "1", CLAUDE_CODE_ENHANCED_TELEMETRY_BETA: "1",
    OTEL_TRACES_EXPORTER: "otlp", OTEL_METRICS_EXPORTER: "otlp", OTEL_LOGS_EXPORTER: "otlp",
    OTEL_EXPORTER_OTLP_PROTOCOL: telemetry.env.OTEL_EXPORTER_OTLP_PROTOCOL ?? "http/json",
  };
  if (telemetry.capture) Object.assign(out, { OTEL_LOG_USER_PROMPTS: "1", OTEL_LOG_ASSISTANT_RESPONSES: "1", OTEL_LOG_TOOL_DETAILS: "1", OTEL_LOG_TOOL_CONTENT: "1" });
  return out;
}

// One model call with no harness and no tools, for single-call cases such as reading or writing a data format.
const direct = {
  name: "direct",
  version: () => "1",
  async run({ caseDef, model, config, timeoutMs, telemetry }) {
    const r = await this.call({ caseDef, model, config, timeoutMs });
    // No harness process to emit spans, so the runner records the one model call itself.
    if (r.request) telemetry?.modelCall({ model, start: r.started, end: r.ended, request: r.request, output: r.output, error: r.status === "infra_error" ? r.error : null, response: { ...r, id: r.response_id } });
    const { started, ended, request, response_id, ...out } = r;
    return out;
  },
  async call({ caseDef, model, config, timeoutMs }) {
    const r = { ...empty(), turns: 1, transcript_ext: "json", started: Date.now(), ended: null, request: null, response_id: null };
    if (caseDef.mode !== "direct") return { ...r, status: "skip" };
    const req = directRequest(config, model, caseDef.prompt);
    if (!req) return { ...r, status: "infra_error", error: `direct mode needs an OpenAI-compatible API: a gateway or openai:<model>, not ${model.full}` };
    r.request = req.body;
    let res, json;
    // The request body only: its headers hold the key.
    const record = (response) => JSON.stringify({ request: req.body, response }, null, 2);
    try {
      res = await fetch(req.url, { method: "POST", headers: req.headers, body: JSON.stringify(req.body), signal: AbortSignal.timeout(timeoutMs) });
      json = await res.json();
    } catch (err) {
      return { ...r, ended: Date.now(), status: err.name === "TimeoutError" ? "timeout" : "infra_error", error: String(err), transcript: record({ error: String(err) }) };
    }
    r.ended = Date.now();
    r.response_id = json?.id ?? null;
    r.transcript = record(json);
    if (!res.ok || json.error) return { ...r, status: "infra_error", error: JSON.stringify(json.error ?? json).slice(0, 2000) };
    const choice = json.choices?.[0];
    r.output = choice?.message?.content ?? "";
    r.stop_reason = choice?.finish_reason ?? null;
    r.served_model = json.model ?? null;
    r.tokens_in = json.usage?.prompt_tokens ?? 0;
    r.cache_read = json.usage?.prompt_tokens_details?.cached_tokens ?? 0;
    r.tokens_out = json.usage?.completion_tokens ?? 0;
    // OpenRouter puts its billed cost in the response; Vercel reports it through a lookup by generation ID.
    r.cost_usd = json.usage?.cost ?? null;
    r.cost_source = r.cost_usd === null ? null : model.gateway ? "gateway" : "provider";
    if (r.stop_reason === "length") r.status = "truncated";
    else if (r.stop_reason === "content_filter") r.status = "refused";
    else if (!r.served_model || !sameModel(model.id, r.served_model)) r.status = "model_mismatch";
    const billed = json.id ? await billedCost(config, model, [json.id]) : null;
    if (billed) Object.assign(r, { cost_usd: billed.cost, cost_source: "gateway", served_hosts: billed.hosts });
    return r;
  },
};

// Grader checks: `reference` applies the case's known-good solution and must pass;
// `null` does nothing and must fail. Neither calls a model.
const reference = {
  name: "reference",
  version: () => "1",
  // model.id names the script: reference (reference.sh) or an alternate solution such as reference-2.
  async run({ caseDef, box, model, timeoutMs }) {
    const name = model?.id ?? "reference";
    const proc = await runProcess("bash", [join(caseDef.dir, `${name}.sh`)], { cwd: box.work, env: scriptEnv(caseDef), timeoutMs });
    const transcript = proc.stdout + proc.stderr;
    if (proc.code !== 0) return { ...empty(), status: "infra_error", error: proc.stderr.slice(-2000), transcript };
    return { ...empty(), served_model: name, output: proc.stdout, transcript };
  },
};

const nothing = {
  name: "null",
  version: () => "1",
  async run() {
    return { ...empty(), served_model: "null" };
  },
};

export const ADAPTERS = { pi, "claude-code": claudeCode, direct, reference, null: nothing };
