# Harness

How agentic work in this repo reaches a model, as decided in [Vendor-Neutral AI Harness](../docs/decisions/2026-09-26-vendor-neutral-ai-harness.md) and [Model Gateway](../docs/decisions/2026-11-12-model-gateway.md).

## Files

- [`models.json`](models.json): the one place models and the gateway are chosen.
  - `gateway` picks the route for every role: `vercel` ([Vercel AI Gateway](https://vercel.com/docs/ai-gateway), the default) or `openrouter`.
  - `roles` maps `default`, `cheap`, `frontier`, and `judge` to gateway-neutral `creator/model` IDs (Vercel's names), and `effort` sets a role's reasoning effort, passed to pi as `--thinking`.
    On Vercel, pi's provider is set to adaptive thinking so it sends that effort by name; otherwise it sends models outside its own list (every GPT model) a thinking budget, which Vercel runs at medium effort on OpenAI models whatever the budget. `xhigh` and `max` still reach those models as `high`.
  - `openWeightModels` lists the models that may run only on the US and EU host allowlist.
  - `gateways` holds everything specific to each gateway: pi's provider name, the key's environment variable, its OpenAI-compatible and Claude Code URLs, its price list, its privacy settings and their fee per request (`zdrRequestFee`, Vercel's $0.10 per 1,000 requests for team-wide zero data retention), its names for the allowlisted hosts, and `modelIds` where it names a model differently.
  - `harnesses` pins each harness's version, and `npmBefore` pins everything the npm ones depend on: npm resolves them as of that date.
    `t3code` has no `package`, which keeps it out of the evals image: only the [box](../box/README.md) runs it, and installs it with T3 Code's own installer.
- [`gateway-options.ts`](gateway-options.ts): a pi extension that adds the gateway's privacy and host options to each request pi can't route itself.
  pi's built-in Vercel provider speaks the Anthropic Messages API and sends no Vercel options, so this is what sends zero data retention and the host allowlist on Vercel; OpenRouter's routing goes through pi's `models.json` instead.
- [`pi-otel.ts`](pi-otel.ts): a pi extension that sends OpenTelemetry spans for each session, turn, model request, and tool call, on the GenAI conventions, through the dependency-free OTLP/HTTP JSON exporter in [`otel.mjs`](otel.mjs).
  It does nothing unless an OTLP endpoint is set; see [Telemetry](#telemetry).
- [`web-search.json`](web-search.json): settings for the [pi-web-access](https://github.com/nicobailon/pi-web-access) extension, pinned to Exa (keyed with `EXA_API_KEY`, keyless otherwise).
- [`../.pi/settings.json`](../.pi/settings.json): pi's project settings, holding the `default` role, its effort, the gateway and telemetry extensions, and the web search package; `harness/sync` writes the first four and keeps the other keys, so the package pin is edited by hand.
- `config.mjs`, `sync`, `pi`: the scripts below. `config.mjs` is the only code that knows how a gateway takes its options.

The evals run each harness inside a Docker container through [Harbor](https://github.com/harbor-framework/harbor) ([evals](../evals/README.md#run)): its image has every harness in `harnesses` at its pinned version, and pi there loads `gateway-options.ts` from its own settings, outside the workspace, so the privacy settings never depend on the snapshot's `.pi/settings.json` or on pi trusting it.

## Use

```sh
export AI_GATEWAY_API_KEY=...          # the key for the active gateway (OPENROUTER_API_KEY on OpenRouter)
harness/pi                             # the pinned pi, on the default role through the active gateway
harness/pi --provider vercel-ai-gateway --model deepseek/deepseek-v4.1-flash -p "..."   # any other model on Vercel
harness/sync --agent-dir ~/.pi/agent   # once: OpenRouter routing and web search settings for your own pi
```

pi asks to trust the project the first time, because `.pi/settings.json` loads the gateway extension and installs the web search extension.
Outside this repo your pi doesn't load the extension, so Vercel applies only the team-wide settings below.

The eval and experiment runners take a model as a role, a `creator/model` ID on the active gateway, or a `<route>:<model>` ID, where the route is a gateway (`openrouter:deepseek/deepseek-v4.1-flash`) or a vendor's own API (`anthropic:claude-sonnet-5`, with `ANTHROPIC_API_KEY`).
`--gateway openrouter` on `evals/run` and `experiments/run` sends roles and plain IDs through another gateway for one run.

## Telemetry

pi in this repo sends OpenTelemetry spans when an OTLP/HTTP endpoint is set, and nothing otherwise:

```sh
make traces                                                         # local backend on 127.0.0.1:4318, in another shell
OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4318 harness/pi -p "..."
```

`TRACEPARENT`, when set, makes the session a child of that span, which is how `evals/run` nests pi under each case.
Content (prompts, completions, tool arguments and results) is recorded only with `EVALS_OTEL_CAPTURE_CONTENT=1`.
The span tree, metrics, and privacy rules are in [evals/README.md](../evals/README.md#telemetry).

## Change a model

1. Edit the role in `models.json`, using a gateway-neutral ID from Vercel's [model list](https://vercel.com/ai-gateway/models).
   If OpenRouter names it differently, add the pair to `gateways.openrouter.modelIds`.
2. Run `harness/sync`, which mirrors `default` into `.pi/settings.json`; CI fails when they disagree.
3. Run the evals on the new model before relying on it ([evals](../evals/README.md)), then gate the change against the current model with `evals/report --compare <current> <new> --gate` and put its output in the pull request.
   It passes only when the new model's pass rate isn't significantly worse and it is significantly better or significantly cheaper per passed task ([Compare](../evals/README.md#compare)).
   A role may change without passing only when the pull request says why, as for `frontier` and `judge`, which follow outside benchmarks when our cases tie.

An open-weight model gets the host allowlist only when its ID is in `openWeightModels`.
The allowlist is a hard filter on both gateways: if no listed host can serve the model, the request fails instead of falling back.

## Update a harness

A pinned version fixes only the package itself; npm would take the newest release of everything it depends on, on the day it installs.
So `npmBefore` is passed to npm as `--before`, here and in the evals image, and nothing published after that date gets in.

1. Set the version under `harnesses`, and `npmBefore` to a date after that version came out and at least three days ago, so a bad release has time to be caught.
   npm refuses a version newer than `npmBefore` with `No matching version found`.
2. Run `evals/test/run`, which rebuilds the image, then the evals the change could affect.

pi installs the web search extension itself, from the pin in `.pi/settings.json`, so `npmBefore` doesn't cover what that depends on.

## Add a harness

Any agent [Harbor](https://github.com/harbor-framework/harbor) runs (such as `opencode`, `codex`, or `gemini-cli`; `harbor run --help` lists them) runs the agent cases as `evals/run --harness <name>`, once `models.json` pins it:

```json
"harnesses": {
  "opencode": { "package": "opencode-ai", "version": "1.19.6", "bin": "opencode" }
}
```

- `package` and `version` are its npm package, which the evals image installs, so Harbor finds it at that version and doesn't install it again in every container.
- It reaches the model through the gateway's OpenAI-compatible URL, with the gateway's key, under a provider named `ageone` so it calls only the model it's given.
  `api` sets the API, `openai_chat_completions` by default; `openai_responses` for Codex, which speaks only that.
- It can't send per-request options, so it gets only the gateway's team-wide settings (zero data retention on Vercel), and `evals/run` refuses to give it an open-weight model, whose host allowlist must go with each request.
- Its `cost_usd` is its own estimate, or the gateway's list price when it has none (about a third low for OpenCode; see [evals](../evals/README.md#results)), until it gets a billed lookup, and it runs only agent cases; pi and Claude Code also run single-call cases.

A Python agent is pinned by its PyPI package and the class Harbor imports instead:

```json
"harnesses": {
  "freehand": { "pypi": "freehand-ai", "version": "0.1.6", "agent": "freehand_agent:FreehandAgent" }
}
```

- The package goes in the [`evals/harbor`](../evals/harbor) uv project beside Harbor, at the same version, and `agent` names a class in [`evals/harbor/agents`](../evals/harbor/agents), which `evals/run` puts on Harbor's `PYTHONPATH`.
  That class is where the agent is fitted to our cases: [`freehand_agent.py`](../evals/harbor/agents/freehand_agent.py) declares the reasoning effort Freehand already takes, and puts `AGENTS.md` in front of the task as Freehand's own command line does, since its Harbor adapter reads no project file.
- [Freehand](https://github.com/microsoft/FreeHand) runs on the host and drives the case's container with one bash tool.
  It runs only `openai/*` models for now, on the gateway's Responses API: its Claude provider needs the `anthropic` SDK, which the evals image doesn't have.
  It gets the case's turn limit, no endless retries, and the gateway's list prices, so its own cost is right; `evals/run` adds the gateway's fee per request (`cost_source` `list+zdr`), which came to the balance drop to the cent on 2026-12-06.

Run every case on `cheap` with it before relying on it ([evals](../evals/README.md#run)).

## Switch gateway

To go back to OpenRouter, or to try a gateway again after a change:

1. Set `gateway` to `openrouter` in `models.json` and export `OPENROUTER_API_KEY`.
2. Run `harness/sync`, and `harness/sync --agent-dir ~/.pi/agent` for your own pi.
3. Set the gateway's account settings below.
4. Run the evals on the new route before relying on it; `evals/report` keeps each route's results apart.

Nothing else changes: `evals/test/run` checks both gateways' settings, requests, and Claude Code environment on every pull request, without a key.

## Account settings to set by hand

Vercel:

- Add a card to the Vercel team: until then every request fails with `403 customer_verification_required`, even on free credits.
- Buy AI Gateway credits (or use a Pro or Enterprise plan).
  Zero data retention needs a paid account, and free credits don't count, so requests fail with a `403` until then.
  The free tier ($5 every 30 days, which ends when you buy credits) doesn't serve any of the role models either.
- In the AI Gateway settings, turn on **Zero Data Retention** and **Disallow Prompt Training** for the team.
  The harness already asks for zero data retention on each request, which is free; the team-wide setting ($0.10 per 1,000 requests) is the backstop for pi outside this repo and other tools.
  Team-wide disallow prompt training is free.
- Don't mark any own provider key (BYOK) as zero-retention unless that provider's agreement covers it; with zero data retention on, Vercel skips unmarked keys.

OpenRouter:

- `models.json` sends zero data retention and `data_collection: "deny"` on every request, and pins open-weight models to the allowlist.
  As a backstop for tools that bypass it, also turn on zero data retention in OpenRouter's privacy settings and add the China-based hosts (such as DeepSeek, Moonshot, Z.AI, MiniMax, Alibaba, Baidu, SiliconFlow, and StreamLake) to its ignored providers.
