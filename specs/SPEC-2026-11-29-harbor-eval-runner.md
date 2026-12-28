# SPEC-2026-11-29-harbor-eval-runner: Run the Evals Through Harbor

Hands the work of running a case to [Harbor](https://github.com/harbor-framework/harbor): the sandbox, installing and invoking each harness, timeouts, turn limits, and concurrency.
Our cases, billed cost, results lines, and significance gate stay ours.
Why Harbor, and what it costs: [Harbor Runs the Evals](../docs/decisions/2026-11-29-harbor-eval-runner.md).

## Functional requirements

### Cases

- Case folders stay the source, unchanged: no case is rewritten by hand to move.
  `evals/run` generates one Harbor task per case into a git-ignored build folder on every run, from the working tree as the sandbox takes it today (the `sandboxFiles` rule: no case folder, no results folder).
- The agent starts in that snapshot committed as `base`, then `setup.sh` committed as `setup`, so `$start` and every helper in `lib/check.sh` mean what they mean today.
  The runner reads that last commit from the image before the agent starts and gives it to the grader as `$EVAL_START`, so an agent that amends or rewrites its history can't move the start (amended 2026-12-27).
- The grader runs after the agent finishes, with `check.sh`, the case folder, and `lib/check.sh` uploaded only then, and `$CASE_DIR`, `$EVALS_LIB`, `$REPO_ROOT`, `$EVAL_TODAY`, and `$EVAL_OUTPUT` set as today, pointing at copies made for the task.
  A pass is exit 0, written as Harbor's reward.
- `timeoutSec` sets the agent's timeout and `maxTurns` its turn limit; running out of turns stays a model failure.
- `needs: ["web"]` gives the case the harness's web search, as today.
  Network access isn't limited for other cases yet, as today: the containers use this machine's network and proxy (amended 2026-11-30).
- `mode: "direct"` cases run as one model call with no tools on this machine, as today, since there is nothing for a container to isolate (amended 2026-11-30).
- `--self-check` runs every case's `reference.sh` and `reference-<name>.sh` as Harbor oracle solutions (each must pass) and Harbor's `nop` agent as the null baseline (it must fail), for `evals/cases` and every experiment's variant folders.

### Harnesses and models

- `--model`, roles, `creator/model` and `<route>:<model>` IDs, `--gateway`, and effort resolve through [`harness/config.mjs`](../harness/config.mjs) exactly as today.
- `--harness pi` runs pi at the version pinned in [`harness/models.json`](../harness/models.json), with the same configuration as today: our pi `models.json`, the gateway extension, the web search settings, `--thinking` from the effort, and trust for the snapshot's `.pi/settings.json`.
  In JSON mode pi skips untrusted project settings without saying so, so the gateway extension and the turn limit load from pi's own settings in the image, outside the workspace, which pi loads without trust; the mock-model test checks every request through Harbor carries the privacy settings (amended 2026-11-30).
- `--harness claude-code` runs Claude Code at its pinned version through the gateway's Claude Code URL, with subagents and default models pinned to the requested model as today.
- Any other Harbor agent (such as `codex`, `opencode`, or `gemini-cli`) runs the agent cases as `--harness <name>` once `harness/models.json` pins its npm package and version, which the image installs.
  It reaches the gateway's OpenAI-compatible URL in the API its pin names (Chat Completions by default), and never runs an open-weight model, since it can't send the host allowlist.
  Its cost is the agent's own estimate, marked by `cost_source`, or the gateway's list price (`list`) when it reports none, until it gets a billed lookup (amended 2026-11-30).
- `--harness direct`, `reference`, and `null` keep their meaning.

### Results and cost

- Every graded run appends the same results line as today, with every field, plus `runner` (such as `harbor@0.27.0`).
  Each line also carries `case_hash`, a hash of the case folder without its reference solutions and of `lib/check.sh`, and a single-call run of a case that isn't held out keeps the model's answer as `output` (amended 2026-12-27).
  `evals/report`, `--compare --gate`, `make mlflow`, `site/build`, and `experiments/run` read it unchanged.
- `cost_usd` is what the gateway billed, looked up by the generation IDs in the run's saved pi session or Claude Code session, with `cost_source` `gateway` or `gateway+list` by today's rules.
  Harbor's own cost figure is recorded only where no billed lookup exists, under the harness's `cost_source`.
- `infra_error`, `timeout`, `truncated`, `refused`, and `model_mismatch` go to `.infra.jsonl` by today's rules, read from Harbor's trial result and the harness's own output.
  Harbor never retries a run; an infra error leaves its repetition free for the next run, as today.
- Transcripts are saved where they are today, plus Harbor's trajectory file.
- `--reps`, repetition numbering, `--case`, `--variant`, `--experiment`, `--list`, and `--keep` work as today.

### Running

- `evals/run` keeps its options, help, and examples, so CI, `experiments/run`, and the docs keep calling it.
  New options: `--concurrency <n>` (default 1, one run at a time as today; `--self-check` uses up to 8), `--env <name>` for Harbor's other environments (Docker by default), and, until the old code was removed, `--runner local` for the parity run, which recorded `runner` as `local` (amended 2026-11-30).
- In a cloud session without a running Docker daemon, `evals/run` starts one if it can, and passes the session's proxy and CA bundle into containers so they reach the gateway, npm, and the web.
  If Docker can't run it says why and exits 2.
- Harbor's usage telemetry is off (`HARBOR_TELEMETRY=0`), and nothing is uploaded to Harbor's hub.
- OpenTelemetry works as in [SPEC-2026-10-22-harness-opentelemetry](SPEC-2026-10-22-harness-opentelemetry.md): the same spans and attributes, with pi's spans under each case.
- Once parity is shown (definition of done item 3), the sandbox and process code in `lib/sandbox.mjs` and the pi and Claude Code process handling in `lib/adapters.mjs` are removed for agent cases; single-call cases keep them, and the billed-cost lookup and outcome rules stay (amended 2026-11-30).
- [`evals/README.md`](../evals/README.md) (Run, Cases, Results) and [`harness/README.md`](../harness/README.md) describe the new runner, Docker, and how to add a harness.

## Non-functional requirements

- Isolation: the agent's container holds only the snapshot and the setup, and no grader, reference solution, results, host file, or credential beyond the route's key and search keys.
- Privacy: every request carries the gateway's privacy settings and, for open-weight models, the host allowlist, as today.
- Pinned: Harbor locked in a uv project at `evals/harbor` and updated weekly by Dependabot; harness versions from `harness/models.json`; the image on the exact Node release CI uses, with Git and Python from its Debian release and no uv, since no case needs it (amended 2026-11-30).
- Our code reaches Harbor only through task files, its CLI and agent options, prebuilt images, a compose overlay, and the trial folders it writes, so an upgrade that breaks something fails a test instead of a run.
- No paid service: Docker locally, in CI, and in cloud sessions; cloud sandboxes stay optional.
- A full `--model cheap` run of every case takes no longer than today's on the same machine, after a one-time image build.

## Definition of done

1. `evals/run --self-check` through Harbor passes in CI and in a cloud session: every reference and alternate passes and the null baseline fails, for `evals/cases` and every experiment variant folder.
2. `evals/test/run` covers task generation, the results-line mapping, each status, and, with the mock model, that every request through Harbor carries the gateway's privacy settings; it passes in CI.
3. Parity on `cheap` through pi, every case 3 times, Harbor against the current runner at the same commit: `evals/report --compare` finds no significant pass-rate difference on all cases, and the cost per passed task interval includes 1 (or the pull request explains the gap).
   Billed cost recorded for the Harbor run matches the drop in Vercel's `/v1/credits` balance within 1%.
4. One Claude Code run of every agent case on `cheap` records `cost_source` `gateway` or `gateway+list`, showing its session files carry the generation IDs.
5. One harness we don't run today (Codex or OpenCode) runs every agent case once on `cheap` with `--harness <name>`, with nothing added but its pinned version and gateway settings (amended 2026-11-30: single-call cases need one of our adapters).
6. The old sandbox and process code is removed, and the READMEs describe the new runner.

Items 3 to 5 cost about $6 on Vercel, good to about half either way (about $0.02 per pi run on `cheap`); the balance was $1.01 on 2026-11-29, so they need a top-up first.
They cost $1.34 on 2026-11-30 (balance $15.29 after), about $0.007 per pi run; results are in the [decision record](../docs/decisions/2026-11-29-harbor-eval-runner.md#key-results-and-retrospective-feedback).
