// Agent cases through Harbor (specs/SPEC-2026-11-29-harbor-eval-runner.md): Harbor runs each case in its own
// container, with the harness, timeout, and grader, and this module does the rest. It builds the images (the
// harnesses, then the repo snapshot, then each case's setup), writes one Harbor task per case and repetition into the
// git-ignored evals/harbor/build/, runs `harbor run`, and turns each finished trial into the fields an adapter returns,
// so evals/run writes the same results lines as before.
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, linkSync, mkdirSync, openSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { ROOT, claudeCodeEnv, isOpenWeight, splitEffort } from "../../harness/config.mjs";
import { billedCost, claudeCodeOutcome, listPrices, piAgentFiles, piEvents, piOutcome } from "./adapters.mjs";
import { git, sandboxFiles } from "./sandbox.mjs";

export const HARBOR_DIR = join(ROOT, "evals", "harbor");
export const BUILD_DIR = join(HARBOR_DIR, "build");
const NODE_IMAGE = "node:22.23.5-bookworm-slim";
const GRADER_TIMEOUT_SEC = 120;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function harborVersion() {
  const pin = readFileSync(join(HARBOR_DIR, "pyproject.toml"), "utf8").match(/"harbor==([^"]+)"/);
  return `harbor@${pin[1]}`;
}

// ---- Docker ----

const docker = (args, opts = {}) => spawnSync("docker", args, { encoding: "utf8", maxBuffer: 1 << 26, ...opts });
const dockerUp = () => docker(["info", "--format", "{{.ServerVersion}}"]).status === 0;

// Docker must be running. Cloud sessions have dockerd installed but not started, so start it when we can (as root).
export async function ensureDocker() {
  if (dockerUp()) return;
  const dockerd = ["/usr/bin/dockerd", "/usr/local/bin/dockerd"].find((p) => existsSync(p));
  if (dockerd && process.getuid?.() === 0) {
    mkdirSync(BUILD_DIR, { recursive: true });
    const log = openSync(join(BUILD_DIR, "dockerd.log"), "a");
    console.error("starting dockerd");
    spawn(dockerd, [], { detached: true, stdio: ["ignore", log, log] }).unref();
    for (let i = 0; i < 120 && !dockerUp(); i++) await sleep(500);
  }
  if (!dockerUp()) {
    console.error(`evals/run runs agent cases in Docker containers through Harbor, and ${dockerd ? "the Docker daemon isn't running and couldn't be started" : "Docker isn't installed"}.
Start Docker and run again (see evals/README.md#run); single-call cases still run without it (--harness direct).`);
    process.exit(2);
  }
}

const PROXY_VARS = ["HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY", "https_proxy", "http_proxy", "no_proxy"];
// A proxy that re-signs TLS (as in cloud sessions) comes with a CA bundle that harnesses must trust.
const CA_VARS = ["NODE_EXTRA_CA_CERTS", "SSL_CERT_FILE", "REQUESTS_CA_BUNDLE", "CURL_CA_BUNDLE", "GIT_SSL_CAINFO"];
const CONTAINER_CA = "/etc/ageone/ca.crt";

function isLocal(url) {
  try {
    return /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|0\.0\.0\.0)$/.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

// How containers reach the network from this machine: its proxy settings and CA bundle, and the host's network when
// the proxy, a test's mock model, or the OpenTelemetry collector listens on localhost.
export function containerNetwork(env = process.env, localUrls = []) {
  const proxy = Object.fromEntries(PROXY_VARS.filter((k) => env[k]).map((k) => [k, env[k]]));
  const ca = CA_VARS.map((k) => env[k]).find((p) => p && existsSync(p)) ?? null;
  const host = [...Object.values(proxy).filter((v) => /^https?:/.test(v)), ...localUrls].some(isLocal);
  const runEnv = { ...proxy, ...(ca ? Object.fromEntries(CA_VARS.map((k) => [k, CONTAINER_CA])) : {}) };
  return { host, proxy, ca, runEnv };
}

function digest(...parts) {
  const h = createHash("sha256");
  for (const p of parts) h.update(typeof p === "string" ? p : Buffer.from(p)).update("\0");
  return h.digest("hex").slice(0, 16);
}

function buildImage(tag, context, { args = {}, net }) {
  if (docker(["image", "inspect", tag]).status === 0) return tag;
  console.error(`building ${tag}`);
  const flags = [...(net.host ? ["--network", "host"] : []), ...Object.entries({ ...net.proxy, ...args }).flatMap(([k, v]) => ["--build-arg", `${k}=${v}`])];
  const r = docker(["build", "-q", "-t", tag, ...flags, context], { env: { ...process.env, DOCKER_BUILDKIT: "1" } });
  if (r.status !== 0) throw new Error(`docker build ${tag} failed:\n${(r.stderr || r.stdout).slice(-4000)}`);
  return tag;
}

function freshDir(dir) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  return dir;
}

// The harnesses at their pinned versions, on the Node image CI also uses.
function baseImage(config, net) {
  const dir = join(HARBOR_DIR, "image");
  const dockerfile = readFileSync(join(dir, "Dockerfile"), "utf8");
  const packages = Object.values(config.harnesses).filter((h) => h.package).map((h) => `${h.package}@${h.version}`).sort();
  const args = { NODE_IMAGE, HARNESS_PACKAGES: packages.join(" "), NPM_BEFORE: config.npmBefore };
  const tag = `ageone-evals-base:${digest(dockerfile, JSON.stringify(args))}`;
  const ctx = freshDir(join(BUILD_DIR, "context", "base"));
  writeFileSync(join(ctx, "Dockerfile"), dockerfile);
  mkdirSync(join(ctx, "ca"));
  if (net.ca) cpSync(net.ca, join(ctx, "ca", "ca.crt"));
  return buildImage(tag, ctx, { args, net });
}

// What pi loads in every container, whatever the snapshot says: the gateway's privacy settings and the turn limit, from
// copies outside the workspace; and trust for the snapshot's own .pi/settings.json, which pi skips without saying so in
// JSON mode unless the project is trusted.
const PI_SETTINGS = { defaultProjectTrust: "always", extensions: ["/opt/ageone/harness/gateway-options.ts", "/opt/ageone/max-turns.ts"] };

// The working tree as the local runner's sandbox takes it (no case folder, no results), committed as `base` in /app,
// with pi's agent directory and the harness extensions it loads.
function snapshotImage(base, config, net) {
  const files = sandboxFiles(git(ROOT, "ls-files", "-z", "--cached", "--others", "--exclude-standard").split("\0"))
    .filter((f) => existsSync(join(ROOT, f)) && !statSync(join(ROOT, f)).isDirectory()).sort();
  const piFiles = { ...piAgentFiles(config), "settings.json": PI_SETTINGS };
  const harnessFiles = readdirSync(join(ROOT, "harness")).filter((f) => /\.(mjs|ts|json)$/.test(f)).sort();
  const optFiles = { ...Object.fromEntries(harnessFiles.map((f) => [`harness/${f}`, join(ROOT, "harness", f)])), "max-turns.ts": join(HARBOR_DIR, "pi", "max-turns.ts") };
  const h = createHash("sha256").update(base);
  for (const f of files) h.update(f).update("\0").update(readlinkOrRead(join(ROOT, f))).update("\0");
  h.update(JSON.stringify(piFiles));
  for (const [k, p] of Object.entries(optFiles)) h.update(k).update(readFileSync(p));
  const id = h.digest("hex").slice(0, 16);
  const tag = `ageone-evals-snapshot:${id}`;
  const ctx = join(BUILD_DIR, "context", `snapshot-${id}`);
  const tar = join(ctx, "app.tar");
  if (!existsSync(tar) || docker(["image", "inspect", tag]).status !== 0) {
    // Earlier trees' snapshots, once a day old: their tasks hardlink app.tar only while a run lasts.
    const contexts = join(BUILD_DIR, "context");
    if (existsSync(contexts)) for (const d of readdirSync(contexts)) {
      if (d.startsWith("snapshot-") && Date.now() - statSync(join(contexts, d)).mtimeMs > 86_400_000) rmSync(join(contexts, d), { recursive: true, force: true });
    }
    freshDir(ctx);
    const r = spawnSync("tar", ["-c", "--null", "-T", "-", "-f", tar], { cwd: ROOT, input: files.join("\0") });
    if (r.status !== 0) throw new Error(`tar of the snapshot failed: ${r.stderr}`);
    mkdirSync(join(ctx, "pi-agent"));
    for (const [name, body] of Object.entries(piFiles)) writeFileSync(join(ctx, "pi-agent", name), JSON.stringify(body, null, 2));
    for (const [k, p] of Object.entries(optFiles)) {
      mkdirSync(join(ctx, "opt", k, ".."), { recursive: true });
      cpSync(p, join(ctx, "opt", k));
    }
    writeFileSync(join(ctx, "Dockerfile"), `ARG BASE
FROM \${BASE}
COPY pi-agent/ /root/.pi/agent/
COPY opt/ /opt/ageone/
ADD app.tar /app/
RUN git init -q && git config maintenance.auto false && git config gc.auto 0 \\
  && git add -A && git commit -q --allow-empty -m base
`);
    buildImage(tag, ctx, { args: { BASE: base }, net });
  }
  return { tag, tar };
}

function readlinkOrRead(path) {
  try {
    return readFileSync(path);
  } catch {
    return "";
  }
}

function filesUnder(dir, prefix = "") {
  return readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory() ? filesUnder(join(dir, d.name), `${prefix}${d.name}/`) : [`${prefix}${d.name}`]).sort();
}

// The case's setup.sh run on the snapshot and committed as `setup`, as the local runner does in each sandbox. The case
// folder is mounted only for that step, so no layer of the image holds it.
function caseImage(snapshot, caseDef, today, net) {
  if (!existsSync(join(caseDef.dir, "setup.sh"))) return snapshot;
  const lib = join(ROOT, "evals", "lib", "check.sh");
  const h = createHash("sha256").update(snapshot).update(today).update(readFileSync(lib));
  for (const f of filesUnder(caseDef.dir)) h.update(f).update("\0").update(readFileSync(join(caseDef.dir, f)));
  const tag = `ageone-evals-case:${caseDef.id}-${h.digest("hex").slice(0, 12)}`;
  if (docker(["image", "inspect", tag]).status === 0) return tag;
  const ctx = freshDir(join(BUILD_DIR, "context", `case-${caseDef.id}`));
  cpSync(caseDef.dir, join(ctx, "case"), { recursive: true });
  mkdirSync(join(ctx, "lib"));
  cpSync(lib, join(ctx, "lib", "check.sh"));
  writeFileSync(join(ctx, "Dockerfile"), `ARG SNAPSHOT
FROM \${SNAPSHOT}
ARG EVAL_TODAY
RUN --mount=type=bind,source=case,target=/tmp/ageone/case --mount=type=bind,source=lib,target=/tmp/ageone/lib \\
    CASE_DIR=/tmp/ageone/case EVALS_LIB=/tmp/ageone/lib REPO_ROOT=/app EVAL_TODAY=\${EVAL_TODAY} bash /tmp/ageone/case/setup.sh \\
  && git add -A && git commit -q --allow-empty -m setup
`);
  return buildImage(tag, ctx, { args: { SNAPSHOT: snapshot, EVAL_TODAY: today }, net });
}

// The commit the agent starts from, read from the image before any agent runs, so grading never asks the agent's own
// history where it began (evals/lib/check.sh).
export function startCommit(image) {
  const r = docker(["run", "--rm", "--network", "none", "--entrypoint", "git", image, "-C", "/app", "rev-parse", "HEAD"]);
  const sha = r.stdout?.trim();
  if (r.status !== 0 || !/^[0-9a-f]{40}$/.test(sha)) throw new Error(`can't read the starting commit of ${image}: ${r.stderr || r.stdout}`);
  return sha;
}

// ---- Tasks ----

const toml = (v) => (typeof v === "string" ? JSON.stringify(v) : String(v));

// Grader and reference scripts see the case folder, the grader helpers, a copy of the repo snapshot as REPO_ROOT,
// and the run's date, as with the local runner; Harbor uploads tests/ only after the agent finishes, and solution/
// only for its oracle agent.
function scriptPrelude(dir, today) {
  return `export CASE_DIR=${dir}/case EVALS_LIB=${dir}/lib EVAL_TODAY=${today}
export REPO_ROOT="$(mktemp -d)"
tar -x -f ${dir}/repo.tar -C "$REPO_ROOT"
cd /app
`;
}

const TEST_SH = (today, start) => `#!/bin/bash
# Written by evals/run (evals/lib/harbor.mjs): grades the agent's work in /app with the case's check.sh and writes
# Harbor's reward, 1 for a pass (exit 0) and 0 for a failure, keeping the grader's output for the results line.
set -u
${scriptPrelude("/tests", today)}export EVAL_START=${start}
export EVAL_OUTPUT="$(mktemp)"
node /tests/lib/final-message.mjs /logs/agent/trajectory.json > "$EVAL_OUTPUT" 2>/dev/null || true
if timeout ${GRADER_TIMEOUT_SEC} bash "$CASE_DIR/check.sh" > /logs/verifier/grader.txt 2>&1; then echo 1; else echo 0; fi > /logs/verifier/reward.txt
`;

const SOLVE_SH = (today, name) => `#!/bin/bash
# Written by evals/run (evals/lib/harbor.mjs): applies the case's ${name}.sh, for --self-check.
set -euo pipefail
${scriptPrelude("/solution", today)}exec bash "$CASE_DIR/${name}.sh"
`;

const FINAL_MESSAGE = `// The agent's last message, from Harbor's trajectory (ATIF), for graders that read $EVAL_OUTPUT.
import { readFileSync } from "node:fs";
const steps = JSON.parse(readFileSync(process.argv[2], "utf8")).steps ?? [];
const m = steps.filter((s) => s.source === "agent" && s.message).at(-1)?.message;
process.stdout.write(typeof m === "string" ? m : (m ?? []).filter((p) => p.type === "text").map((p) => p.text).join(""));
`;

function link(from, to) {
  try {
    linkSync(from, to);
  } catch {
    cpSync(from, to);
  }
}

export function writeTask(dir, { caseDef, image, start, today, repoTar, solution, env }) {
  mkdirSync(join(dir, "tests", "lib"), { recursive: true });
  const envLines = Object.entries(env).map(([k, v]) => `${k} = ${toml(v)}`).join("\n");
  writeFileSync(join(dir, "task.toml"), `# Written by evals/run from ${relative(ROOT, caseDef.dir)}; see evals/lib/harbor.mjs.
[metadata]
case = ${toml(caseDef.id)}

[agent]
timeout_sec = ${caseDef.timeoutSec}

[verifier]
timeout_sec = ${GRADER_TIMEOUT_SEC + 60}

[environment]
docker_image = ${toml(image)}
workdir = "/app"

[environment.env]
${envLines}
`);
  writeFileSync(join(dir, "instruction.md"), caseDef.prompt);
  writeFileSync(join(dir, "tests", "test.sh"), TEST_SH(today, start), { mode: 0o755 });
  cpSync(caseDef.dir, join(dir, "tests", "case"), { recursive: true });
  cpSync(join(ROOT, "evals", "lib", "check.sh"), join(dir, "tests", "lib", "check.sh"));
  writeFileSync(join(dir, "tests", "lib", "final-message.mjs"), FINAL_MESSAGE);
  link(repoTar, join(dir, "tests", "repo.tar"));
  if (solution) {
    mkdirSync(join(dir, "solution", "lib"), { recursive: true });
    writeFileSync(join(dir, "solution", "solve.sh"), SOLVE_SH(today, solution), { mode: 0o755 });
    cpSync(caseDef.dir, join(dir, "solution", "case"), { recursive: true });
    cpSync(join(ROOT, "evals", "lib", "check.sh"), join(dir, "solution", "lib", "check.sh"));
    link(repoTar, join(dir, "solution", "repo.tar"));
  }
}

// ---- Harnesses ----

// Each harness as a Harbor agent: its name, model, options, and the environment variables it gets (as ${VAR}
// references Harbor resolves when it starts the agent, so keys never land in its job files).
const SEARCH_KEYS = ["EXA_API_KEY", "PARALLEL_API_KEY", "BRAVE_API_KEY", "TAVILY_API_KEY", "PERPLEXITY_API_KEY"];

// Python Harbor agents (a pin with `pypi` and `agent`) are imported from here, beside the ones the uv project installs.
export const AGENTS_DIR = join(HARBOR_DIR, "agents");

// Runs whose agents differ (Claude Code takes its turn limit as an option) go in separate Harbor jobs.
// `prices` is the gateway's list price for the model ({ input, output, cacheRead, cacheWrite } per token), which
// Freehand needs to record cost.
export function harborAgent(harness, model, config, caseDef, env = process.env, { prices } = {}) {
  const keys = [model.keyEnv, ...SEARCH_KEYS].filter((k) => k && env[k]);
  const refs = Object.fromEntries(keys.map((k) => [k, `\${${k}}`]));
  if (harness === "reference") return { agent: "oracle", kwargs: {}, env: {} };
  if (harness === "null") return { agent: "nop", kwargs: {}, env: {} };
  const pin = config.harnesses[harness];
  if (!pin) throw new Error(`--harness ${harness} runs through Harbor once harness/models.json pins its version under "harnesses"`);
  // Our model IDs name the route's own models ("openai/gpt-6-luna" on Vercel); Harbor's model-name parsing would
  // read the first part as a provider.
  const flags = ["--skip-model-parsing-and-provider-mapping"];
  if (harness === "pi") {
    // pi reads its provider from the model, "<provider>/<id>". The turn limit comes from max-turns.ts, per task.
    const kwargs = { version: pin.version, skip_install: true };
    if (model.effort) kwargs.reasoning_effort = model.effort;
    return { agent: "pi", model: `${model.provider}/${model.id}`, flags, kwargs, env: refs };
  }
  if (harness === "claude-code") {
    const route = claudeCodeEnv(config, model, env);
    if (!route) throw new Error(`claude-code runs through a gateway or anthropic:<model>, not ${model.full}`);
    // Every call pinned to the requested model as the local runner does (Claude Code otherwise sends its Explore
    // subagent to Opus and small tasks to Haiku), and the privacy settings in each request's body. A gateway's URL and
    // key go through Harbor's own --base-url and --api-key-name: Harbor sets Claude Code's credentials itself, and an
    // ANTHROPIC_API_KEY or ANTHROPIC_AUTH_TOKEN passed as an agent variable is replaced by what it resolved (a run
    // through a gateway then says "Not logged in"). The key, named ANTHROPIC_AUTH_TOKEN, goes as a bearer token.
    // Claude Code takes effort as its own setting, so a ":xhigh" suffix comes off the model name.
    const { id, effort } = splitEffort(model);
    const pins = Object.fromEntries(["CLAUDE_CODE_SUBAGENT_MODEL", "ANTHROPIC_DEFAULT_OPUS_MODEL", "ANTHROPIC_DEFAULT_SONNET_MODEL", "ANTHROPIC_DEFAULT_HAIKU_MODEL"].map((k) => [k, id]));
    const { ANTHROPIC_BASE_URL: baseUrl, ANTHROPIC_AUTH_TOKEN: _token, ANTHROPIC_API_KEY: _apiKey, ...routeEnv } = route;
    const viaGateway = baseUrl && model.keyEnv;
    const auth = viaGateway ? { ANTHROPIC_AUTH_TOKEN: `\${${model.keyEnv}}` } : {};
    const kwargs = { version: pin.version, skip_install: true, max_turns: caseDef.maxTurns };
    if (effort) kwargs.reasoning_effort = effort;
    const routeFlags = viaGateway ? ["--base-url", baseUrl, "--api-key-name", "ANTHROPIC_AUTH_TOKEN"] : [];
    const { [model.keyEnv]: _gatewayKey, ...otherRefs } = viaGateway ? refs : {};
    return { agent: "claude-code", model: id, flags: [...flags, ...routeFlags], kwargs, env: { ...(viaGateway ? otherRefs : refs), ...auth, ...routeEnv, ...pins } };
  }
  if (harness === "freehand") {
    // Freehand's own adapter (with the shim in evals/harbor/agents), on the gateway's Responses API. It drops the
    // text before the first "/" of the model name, hence the "ageone/" prefix. Its cost is its own estimate, so it
    // gets the gateway's list price for the model (it would otherwise use its own price table, and record no cost for
    // a model missing there); network errors end the run after its retries instead of waiting out Harbor's timeout.
    const gw = model.gateway && config.gateways[model.gateway];
    if (!gw) throw new Error(`--harness freehand runs on a gateway route, not ${model.full}`);
    if (isOpenWeight(config, model)) throw new Error(`--harness freehand can't send the open-weight host allowlist, so it doesn't run ${model.full}`);
    // Claude through Freehand needs the anthropic SDK inside the container (SPEC-2026-12-06-freehand-crossover).
    const { id, effort } = splitEffort(model);
    if (!id.startsWith("openai/")) throw new Error(`--harness freehand runs openai/* models on the Responses API for now, not ${model.full}`);
    if (!prices) throw new Error(`--harness freehand needs ${model.gateway}'s list price for ${id} to record cost`);
    const kwargs = {
      api_base: env.EVALS_DIRECT_BASE_URL ?? gw.openaiBaseUrl, api_key_env: model.keyEnv, provider: "openai-responses",
      max_turns: caseDef.maxTurns, unbounded_connection_retries: false,
      pricing_per_token: JSON.stringify({ input: prices.input, cached_input: prices.cacheRead, cache_write: prices.cacheWrite, output: prices.output }),
    };
    if (effort) kwargs.reasoning_effort = effort;
    return { agent: pin.agent, model: `ageone/${id}`, flags, kwargs, env: refs, pythonPath: AGENTS_DIR };
  }
  // Any other Harbor agent (codex, opencode, gemini-cli, ...), from the image at its pinned version, on the route's
  // OpenAI-compatible API in the format its pin names (Chat Completions unless `api` says otherwise). Its provider is
  // named "ageone", which no agent knows, so it calls only the model it's given (OpenCode would otherwise title each
  // session with its own small model). It can't add per-request gateway options, so it gets only what the gateway
  // applies to the whole account (Vercel's team-wide zero data retention), and never an open-weight model, whose host
  // allowlist must travel with each request. Its cost is its own estimate until it gets a billed lookup.
  // EVALS_DIRECT_BASE_URL points it at a mock in tests, as for direct calls.
  const gw = model.gateway && config.gateways[model.gateway];
  if (!gw) throw new Error(`--harness ${harness} runs on a gateway route, not ${model.full}`);
  if (isOpenWeight(config, model)) throw new Error(`--harness ${harness} can't send the open-weight host allowlist, so it doesn't run ${model.full}`);
  const api = ["--base-url", env.EVALS_DIRECT_BASE_URL ?? gw.openaiBaseUrl, "--api-key-name", gw.keyEnv, "--api-format", pin.api ?? "openai_chat_completions"];
  return {
    agent: harness, model: `ageone/${model.id}`, flags: [...flags, ...api],
    kwargs: { version: pin.version, ...(model.effort ? { reasoning_effort: model.effort } : {}) }, env: refs,
  };
}

// ---- Running ----

function harborBin() {
  const sync = spawnSync("uv", ["sync", "--frozen", "-q"], { cwd: HARBOR_DIR, encoding: "utf8", env: { ...process.env, UV_PROJECT_ENVIRONMENT: ".venv" } });
  if (sync.error || sync.status !== 0) {
    console.error(`evals/run needs uv to install Harbor (evals/harbor/pyproject.toml): ${sync.error?.message ?? sync.stderr}`);
    process.exit(2);
  }
  return join(HARBOR_DIR, ".venv", "bin", "harbor");
}

let snapshot = null;

// Builds the images and writes the tasks for these runs, one per case and repetition.
export function prepare({ config, runs, solution, today, net, runId, extraEnv = () => ({}) }) {
  // One snapshot per evals/run, so every job of a run (such as --self-check's three) sees the same tree.
  snapshot ??= snapshotImage(baseImage(config, net), config, net);
  const snap = snapshot;
  const tasksDir = freshDir(join(BUILD_DIR, "runs", runId, "tasks"));
  const images = new Map();
  for (const run of runs) {
    const { caseDef, rep } = run;
    if (!images.has(caseDef.id)) {
      const tag = caseImage(snap.tag, caseDef, today, net);
      images.set(caseDef.id, { tag, start: startCommit(tag) });
    }
    const { tag: image, start } = images.get(caseDef.id);
    run.task = `${caseDef.id}-r${rep}`;
    writeTask(join(tasksDir, run.task), {
      caseDef, image, start, today, repoTar: snap.tar, solution,
      env: { EVALS_MAX_TURNS: String(caseDef.maxTurns), ...extraEnv(run) },
    });
  }
  return { tasksDir };
}

// Runs one Harbor job over the prepared tasks and calls onTrial(run, trialDir, result) as each trial finishes.
export async function runJob({ tasksDir, runId, agent, net, concurrency, envName, onTrial, runs, quiet = true }) {
  const bin = harborBin();
  const jobsDir = join(BUILD_DIR, "runs", runId, "jobs");
  const jobName = "job";
  mkdirSync(jobsDir, { recursive: true });
  const overlay = join(BUILD_DIR, "runs", runId, "compose.json");
  // An init process, so the container's `sleep infinity` stops at once instead of after Docker's 10-second grace.
  const main = { init: true, environment: net.runEnv };
  if (net.host) main.network_mode = "host";
  if (net.ca) main.volumes = [`${net.ca}:${CONTAINER_CA}:ro`];
  writeFileSync(overlay, JSON.stringify({ services: { main } }, null, 2));
  const args = ["run", "-p", tasksDir, "-a", agent.agent, "-k", "1", "-n", String(concurrency), "-o", jobsDir, "--job-name", jobName,
    "--max-retries", "0", "-q", "-y", "--extra-docker-compose", overlay];
  if (envName) args.push("-e", envName);
  if (agent.model) args.push("-m", agent.model, ...(agent.flags ?? []));
  for (const [k, v] of Object.entries(agent.kwargs)) args.push("--ak", `${k}=${v}`);
  for (const [k, v] of Object.entries(agent.env)) args.push("--ae", `${k}=${v}`);
  const byTask = new Map(runs.map((r) => [r.task, r]));
  const done = new Set();
  const jobDir = join(jobsDir, jobName);
  let pending = Promise.resolve();
  const poll = () => {
    if (!existsSync(jobDir)) return;
    for (const d of readdirSync(jobDir, { withFileTypes: true })) {
      if (!d.isDirectory() || done.has(d.name)) continue;
      const file = join(jobDir, d.name, "result.json");
      let result;
      try { result = JSON.parse(readFileSync(file, "utf8")); } catch { continue; }
      if (!result.finished_at) continue;
      done.add(d.name);
      // By the trial folder's name, <task>__<id>: Harbor masks secret values wherever they appear in result.json.
      const run = byTask.get(d.name.replace(/__[^_]+$/, ""));
      if (run) pending = pending.then(() => onTrial(run, join(jobDir, d.name), result));
    }
  };
  const log = openSync(join(BUILD_DIR, "runs", runId, "harbor.log"), "a");
  // A Python agent of ours (agent.pythonPath) is imported from its folder, without leaving bytecode in the tree.
  const pyEnv = agent.pythonPath ? { PYTHONPATH: [agent.pythonPath, process.env.PYTHONPATH].filter(Boolean).join(":"), PYTHONDONTWRITEBYTECODE: "1" } : {};
  const child = spawn(bin, args, { cwd: ROOT, env: { ...process.env, ...pyEnv, HARBOR_TELEMETRY: "0" }, stdio: ["ignore", quiet ? log : "inherit", log] });
  const timer = setInterval(poll, 2000);
  const code = await new Promise((resolve) => child.on("close", resolve));
  clearInterval(timer);
  poll();
  await pending;
  const finished = new Set([...done].map((n) => n.replace(/__[^_]+$/, "")));
  const runDir = join(BUILD_DIR, "runs", runId);
  return {
    code, missing: runs.filter((r) => !finished.has(r.task)), log: join(runDir, "harbor.log"), dir: jobsDir,
    cleanup: () => rmSync(runDir, { recursive: true, force: true, maxRetries: 3 }),
  };
}

// ---- Trials to results ----

const read = (path) => (existsSync(path) ? readFileSync(path, "utf8") : "");
const seconds = (t) => (t?.started_at && t?.finished_at ? Date.parse(t.finished_at) - Date.parse(t.started_at) : null);

function jsonlFiles(dir) {
  if (!existsSync(dir)) return [];
  return filesUnder(dir).filter((f) => f.endsWith(".jsonl")).map((f) => join(dir, f));
}

// Harbor's exceptions from grading, after the agent finished, as against from the agent or its container.
const graderFailure = (exc) => /^(Verifier|RewardFile|AddTestsDir|DownloadVerifierDir)/.test(exc.exception_type);

// How a Freehand run ended, from the status in its journal's `finish` entry.
const FREEHAND_STOPS = { done: "stop", stopped_max_turns: "max_turns", context_full: "context_full", stopped_max_cost: "max_cost" };

// A Freehand trial, from the session folder its adapter downloads (journal, transcript, state) and the usage it
// reported to Harbor. Its cost is its own estimate at the list price evals/run gave it, plus the gateway's fee per
// request for team-wide zero data retention, since it records no generation IDs to look up what was billed.
export function freehandOutcome({ result, harnessDir, model, config }) {
  const a = result.agent_result ?? {};
  const meta = a.metadata ?? {};
  const journal = read(join(harnessDir, "log", "journal.jsonl")).split("\n").flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  const calls = journal.filter((e) => e.kind === "model_call");
  const finish = journal.filter((e) => e.kind === "finish").at(-1);
  const status = finish?.status ?? meta.status ?? null;
  const fee = config.gateways[model.gateway]?.zdrRequestFee ?? 0;
  const nCalls = Number(meta.model_calls ?? calls.length) || 0;
  const r = {
    tokens_in: a.n_input_tokens ?? 0, tokens_out: a.n_output_tokens ?? 0, cache_read: a.n_cache_tokens ?? 0,
    cost_usd: a.cost_usd == null ? null : a.cost_usd + nCalls * fee, cost_source: a.cost_usd == null ? null : fee ? "list+zdr" : "list",
    served_model: calls.map((c) => c.model).filter(Boolean).at(-1) ?? splitEffort(model).id,
    turns: Number(meta.turn ?? calls.length) || 0, stop_reason: FREEHAND_STOPS[status] ?? status, output: finish?.summary ?? "",
    transcript: JSON.stringify({ transcript: (() => { try { return JSON.parse(read(join(harnessDir, "transcript.json"))); } catch { return null; } })(), journal }),
    transcript_ext: "json",
  };
  // A refusal isn't the model failing the task; an API error that outlasted the retries is the route failing.
  if (status === "stopped_refusal") Object.assign(r, { status: "refused", error: "the provider's safety classifier stopped a response" });
  else if (status === "error" || status === "stopped_usage_limit") {
    // Freehand ends such a run with the failure as its summary.
    const log = read(join(harnessDir, "log", "harness.log")).trim().split("\n").slice(-5).join("\n");
    Object.assign(r, { status: "infra_error", error: `freehand ${status}: ${String(finish?.summary ?? "").slice(0, 1000)} ${log}`.slice(0, 2000) });
  } else if (r.served_model !== splitEffort(model).id) Object.assign(r, { status: "model_mismatch", error: `served ${r.served_model}, asked for ${splitEffort(model).id}` });
  return r;
}

// One finished trial as the fields an adapter returns, plus whether the grader passed it and its note.
export async function trialRecord({ harness, model, config, caseDef, trialDir, result }) {
  const exc = result.exception_info;
  const agentDir = join(trialDir, "agent");
  const r = {
    status: "ok", served_model: null, served_hosts: null, tokens_in: 0, tokens_out: 0, cache_read: 0, cost_usd: 0, cost_source: null,
    turns: 0, stop_reason: null, output: "", error: null, transcript: "", transcript_ext: "txt",
  };
  const timedOut = exc?.exception_type === "AgentTimeoutError";
  if (harness === "pi") {
    const events = piEvents(caseDef.maxTurns);
    for (const line of read(join(agentDir, "pi.txt")).split("\n")) events.line(line);
    const stopped = timedOut ? "timeout" : events.limitReached ? "max_turns" : null;
    Object.assign(r, piOutcome(events, { stopped, exitOk: !exc || graderFailure(exc), stderr: exc?.exception_message ?? "", requested: model.id }));
    const sessions = jsonlFiles(join(agentDir, "pi", "sessions"));
    r.transcript = sessions.length ? sessions.map((f) => readFileSync(f, "utf8")).join("") : read(join(agentDir, "pi.txt"));
    r.transcript_ext = "jsonl";
    // What the gateway billed, by the generation IDs in the saved session.
    const ids = sessions.flatMap((f) => readFileSync(f, "utf8").split("\n").flatMap((l) => {
      try { const e = JSON.parse(l); const m = e.message ?? e; return m?.role === "assistant" && m.responseId ? [m.responseId] : []; } catch { return []; }
    }));
    const billed = await billedCost(config, model, ids.length ? ids : events.responseIds);
    if (billed) Object.assign(r, { cost_usd: billed.cost, cost_source: "gateway", served_hosts: billed.hosts });
  } else if (harness === "claude-code") {
    // The response IDs in its saved sessions (subagents' too) as well as in its output, for the billed lookup.
    const moreIds = jsonlFiles(join(agentDir, "sessions", "projects")).flatMap((f) => readFileSync(f, "utf8").split("\n").flatMap((l) => {
      try { const e = JSON.parse(l); return e.type === "assistant" && e.message?.id ? [e.message.id] : []; } catch { return []; }
    }));
    Object.assign(r, await claudeCodeOutcome({ stdout: read(join(agentDir, "claude-code.txt")), timedOut, model, config, moreIds }));
    if (exc && !timedOut && r.status === "ok" && r.stop_reason !== "max_turns") Object.assign(r, { status: "infra_error", error: `${exc.exception_type}: ${exc.exception_message}`.slice(-2000) });
  } else if (harness === "freehand") {
    Object.assign(r, freehandOutcome({ result, harnessDir: join(agentDir, "harness"), model, config }));
  } else if (harness === "reference" || harness === "null") {
    r.served_model = model.id;
    r.transcript = read(join(agentDir, "oracle.txt"));
    if (exc) Object.assign(r, { status: "infra_error", error: `${exc.exception_type}: ${exc.exception_message}`.slice(-2000) });
  } else {
    // Another Harbor agent: the usage and cost it reported to Harbor, and its trajectory as the transcript.
    const a = result.agent_result ?? {};
    Object.assign(r, {
      tokens_in: a.n_input_tokens ?? 0, tokens_out: a.n_output_tokens ?? 0, cache_read: a.n_cache_tokens ?? 0,
      cost_usd: a.cost_usd ?? null, cost_source: a.cost_usd == null ? null : harness, served_model: model.id,
      transcript: read(join(agentDir, "trajectory.json")), transcript_ext: "json",
    });
    const steps = (() => { try { return JSON.parse(r.transcript).steps ?? []; } catch { return []; } })();
    r.turns = steps.filter((st) => st.source === "agent").length;
    // An agent that can't price the model (OpenCode knows no price for a provider it doesn't know) is priced at the
    // gateway's list price; Harbor counts cached tokens within the input tokens.
    const prices = r.cost_usd == null && r.tokens_in + r.tokens_out > 0 ? await listPrices(config, model) : null;
    if (prices) {
      r.cost_usd = (r.tokens_in - r.cache_read) * prices.input + r.cache_read * prices.cacheRead + r.tokens_out * prices.output;
      r.cost_source = "list";
    }
  }
  if (timedOut) Object.assign(r, { status: "timeout", stop_reason: "timeout" });
  else if (exc && r.status === "ok" && !["pi", "claude-code"].includes(harness)) Object.assign(r, { status: "infra_error", error: `${exc.exception_type}: ${exc.exception_message}`.slice(-2000) });
  const reward = result.verifier_result?.rewards?.reward;
  let pass = null;
  let grader_note = null;
  if (r.status === "ok") {
    if (typeof reward !== "number") {
      Object.assign(r, { status: "infra_error", error: `the grader didn't run${exc ? `: ${exc.exception_type}: ${exc.exception_message}` : ""}`.slice(0, 2000) });
    } else {
      pass = reward >= 1;
      if (!pass) grader_note = read(join(trialDir, "verifier", "grader.txt")).trim().slice(-300) || null;
    }
  }
  const trajectory = read(join(agentDir, "trajectory.json"));
  return { ...r, pass, grader_note, wall_ms: seconds(result.agent_execution) ?? seconds(result) ?? 0, trajectory };
}
