# SPEC-2026-12-06-freehand-crossover: Freehand Harness and Its Crossover With pi

Adds [Freehand](https://github.com/microsoft/FreeHand) as an eval harness and finds, by binary search over models and efforts, where on our own cases it starts to beat pi on cost per passed task without losing pass rate.

Freehand (Microsoft Research, MIT, `freehand-ai` 0.1.2 on 2026-12-04, alpha) gives the model a ~200-word descriptive prompt, one bash tool whose timeout the model sets, a transcript the model can edit to prune its own context, and a meter of context, tokens, cost, and time after every turn.
Its [paper](https://arxiv.org/abs/2612.02442) reports it beating pi by 3.9 points pooled at 28% lower cost on frontier models at high effort (no single benchmark's gap is significant after correction), and losing to first-party harnesses with lower-tier models.
Our `default` and `cheap` roles sit below the paper's frontier models, so whether any role should change harness depends on where that crossover falls on our cases, which only our evals can say.
JC asked on 2026-12-06 to compare it with the pi default and binary search through models and efforts.

Two probes ran in scratch on 2026-12-06, outside the repo's runner (Freehand's adapter called directly on the tasks `evals/run` built, pi through `evals/run`, same commit, 13 agent cases 3 times each, $3.74 in all):

| Rung | pi pass rate | Freehand pass rate | Cases that differ | Cost per pass, pi / Freehand | Ratio [95% CI] | Verdict |
|---|---|---|---|---|---|---|
| Terra medium (`default`) | 79% | 82% | 3 | $0.050 / $0.052 | 1.05 [0.84, 1.43] | tie |
| Luna medium | 54% | 49% | 5 | $0.013 / $0.014 | 1.13 [0.65, 2.57] | tie |

Freehand's recorded cost plus pi's billed cost matched the drop in Vercel's balance to the cent both times.
Freehand didn't get `AGENTS.md` in its first message in these runs (most runs opened it anyway), so the Terra probe is repeated under this spec.

## Functional requirements

### Harness

- `harness/models.json` pins Freehand under `harnesses.freehand` as a Python package (`freehand-ai` at an exact version) with its Harbor agent's import path.
  Freehand's adapter runs on the host and uploads its standard-library runtime into the task container, so the package goes into the `evals/harbor` uv project, locked and updated weekly by Dependabot, not into the image.
- `evals/run --harness freehand` runs every agent case through Harbor with that adapter.
  A subclass in `evals/harbor/agents/` declares the `reasoning_effort` capability, which Harbor 0.27 checks and the 0.1.2 adapter (written for Harbor 0.22) doesn't declare, and puts `AGENTS.md` in front of the task (below); nothing else in Freehand is patched.
- Each run gets: the gateway's OpenAI-compatible URL as `api_base`, the route's key variable as `api_key_env`, `reasoning_effort` from the effort, `max_turns` from the case's `maxTurns`, and `unbounded_connection_retries` off, so a lost network ends as an infra error instead of waiting out Harbor's timeout.
  The adapter drops everything before the first `/` of the model name, so the runner passes `ageone/<creator>/<model>`.
- Freehand's command-line tool puts the folder's `AGENTS.md` in the first message when the folder is trusted, but its Harbor runtime doesn't; the subclass reads the container's `/app/AGENTS.md` (or `CLAUDE.md`) and prepends it to the instruction in the command-line tool's `<project_instructions>` tag and 40,000-character limit, so the harness is measured as it would be used, as pi (which loads `AGENTS.md` itself) is.
- `openai/*` models use the Responses API, which Vercel serves, and are the only ones the runner gives Freehand until the Claude search runs.
  `anthropic/*` models would use Vercel's Anthropic Messages API through Freehand's `anthropic` provider, whose runtime imports the `anthropic` SDK inside the container, so the evals image installs it at the version Freehand's own pin allows when (and only if) the Claude search runs; its first run checks that cache reads are recorded (Freehand sets `cache_control` at the top level, which [some gateways drop](https://github.com/microsoft/FreeHand/issues/30)).
- Like other Harbor agents it can't send per-request gateway options on these APIs, so it gets only Vercel's team-wide zero data retention and never runs an open-weight model.

### Cost

- `cost_usd` is Freehand's own estimate with `pricing_per_token` set from the gateway's list price for the model (input, cache read, cache write, output; prompt-length tiers above 272,000 tokens don't arise in our cases), plus Vercel's team-wide zero data retention fee per model call ($0.10 per 1,000 requests), with `cost_source` `list+zdr`.
  Without it the adapter uses Freehand's own price table and records no cost for a model missing there (before 0.1.6 it priced every model at $10 / $1 / $50 per million tokens, GPT-6-astra's old list price).
- Every Freehand job's recorded total is checked against the drop in Vercel's `/v1/credits` balance while nothing else runs, and must match within 2%.
  In the scratch run of 2026-12-06 it matched within 0.2% ($0.0722 recorded, $0.0721 dropped, two runs on Terra).
- A billed lookup by generation ID replaces this once Freehand records response IDs; its journal and call trace keep none today.

### Search

- An experiment folder, `experiments/freehand-crossover/`, compares variants `pi` and `freehand` on the 13 agent cases of [`evals/cases`](../evals/cases) that came with the harder cases (PR #78), listed in its `experiment.json` under `case`, which `experiments/run` now honors.
  Single-call cases are left out, since they use no harness, and so are the 10 older agent cases: every role passes nearly all of them, so they would add cost and almost no cases where the harnesses differ.
- The ladder orders each family's rungs, a model at an effort, by expected capability:
  - GPT: Luna medium, Terra low, Terra medium (the `default` role), Terra high, Terra xhigh, Astra medium (the `frontier` role), Astra high, Astra xhigh.
  - Claude: Haiku 5.5 medium, Haiku 5.5 max, Opus 5.5 medium, Opus 5.5 high, Opus 5.5 xhigh.
- A probe runs both harnesses on one rung at the same commit on the same day: every agent case 3 times on rungs under $0.10 a run, and twice above that.
  Its verdict comes from `evals/report --compare` with pi as A and Freehand as B:
  - `freehand` when `--gate` passes: Freehand's pass rate isn't significantly worse, and it is significantly better or significantly cheaper per passed task.
  - `pi` when pi's pass rate is significantly better, or Freehand's cost per passed task is significantly higher without a better pass rate.
  - `tie` otherwise, which counts as `pi` for choosing the next probe, since keeping pi costs nothing.
- The GPT search starts at Terra medium, then bisects toward the end the verdict points to (down to Luna when `freehand`, up to Astra xhigh otherwise), and stops when two neighboring rungs disagree or an end is reached.
  One extra probe at the opposite end checks that the verdicts really change in one direction only; if they don't, the conclusion says the crossover isn't a single point on our cases.
  After the scratch probes, that means Terra medium again, then Astra medium, then Astra high or Terra xhigh by its verdict, with Luna medium as the low-end check.
- With 13 agent cases a pass-rate verdict needs at least 6 cases to differ, so where pi already passes 90% or more, cost per passed task decides the verdict; a tie there means our cases can't tell the harnesses apart, not that they are equal.
  The cases of [SPEC-2026-11-27-frontier-eval-cases](https://github.com/dijonkitchen/ageone/pull/93), if approved and built, join the probes at the top rungs.
- The Claude search runs the same way from Opus 5.5 medium only if the GPT search finds a rung where Freehand wins, since otherwise our cases give no sign it will.
- Before each probe, its cost is estimated from pi's billed cost per run at that rung (or the nearest measured one), and the search stops to ask JC when the Vercel balance won't cover it.

### Outcome

- The experiment's `README.md` gives each probe's pass rates, cost per passed task with its interval, and verdict, and names the crossover rung for each family searched; `answer` says which roles, if any, Freehand would serve better.
- The [Vendor-Neutral AI Harness](../docs/decisions/2026-09-26-vendor-neutral-ai-harness.md) record gets an amendment with the result.
  A role changes harness only through `--gate` on that role's own rung, in a later change.

## Non-functional requirements

- Same conditions for both harnesses: the same image, snapshot, cases, turn limits, timeouts, and gateway, and no host files or credentials beyond the route's key.
- Freehand runs only inside Harbor's containers: it has no sandbox and no approval step of its own.
- Pinned: Freehand at an exact version in `harness/models.json` and the uv lock; Harbor stays at its locked version.
- Freehand sends no telemetry; Harbor's stays off.
- `evals/test/run` covers the Freehand agent's options and results mapping with the mock model, with no keys.

## Definition of done

1. `evals/run --harness freehand` runs every agent case once on `cheap`, and `evals/test/run` covers it in CI.
2. One Freehand job's recorded cost matches the drop in Vercel's balance within 2%.
3. The GPT search is finished as described above, with every probe's results committed in `experiments/freehand-crossover/results/` and the conclusion, crossover rung, and `answer` written.
4. The Claude search is finished, or the experiment's `README.md` says why it was skipped.
5. The harness decision record is amended with the result.

Cost per probe (13 agent cases, both harnesses), measured or from pi's billed cost per run on these cases, good to about half either way: Luna medium $0.54 and Terra medium $3.20 (measured 2026-12-06), Opus 5.5 medium $5.70 (2 runs), Astra medium $8.30 (2 runs), Opus 5.5 xhigh $12 (2 runs); higher efforts not yet measured, likely $10 to $20 each.
The rest of the GPT search (Terra medium again, Astra medium, one or two more) comes to about $25 to $35, and the Claude search, if it runs, $15 to $30 more.
The Vercel balance was $4.87 after the scratch probes on 2026-12-06; JC approved the spec on 2026-12-06 for that balance only, which ran the check on `cheap` ($0.16) and the Terra medium probe ($3.00, a tie).
JC topped up $20 on 2026-12-07 to climb the ladder while the balance lasted: Astra medium ($9.31, two repetitions), Astra high ($9.84 with the rerun below, one repetition), and Luna medium ($0.61) at the low end, all ties.

## Outcome (2026-12-07)

- No rung shows Freehand winning, so the GPT search ended with ties on Luna medium, Terra medium, Astra medium, and Astra high, and the Claude search was skipped as planned; the [experiment](../experiments/freehand-crossover/README.md) has the numbers.
- Astra xhigh, the last rung up, isn't a harness comparison we can run: Freehand's configuration takes low, medium, or high, and pi sends xhigh to GPT models as high.
- pi's effort hadn't been reaching GPT models: pi sent a thinking budget, which Vercel runs at medium effort on OpenAI models whatever its size, so the first Astra high run compared Freehand at high with pi at medium.
  [`harness/config.mjs`](../harness/config.mjs) now sets pi's Vercel provider to adaptive thinking, which sends the effort by name, with a test in `evals/test/run`, and pi's Astra high run was repeated that way; the first one is kept in the experiment's `results/superseded/`.
