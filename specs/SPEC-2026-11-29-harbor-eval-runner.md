# SPEC-2026-11-29-harbor-eval-runner: Run the Evals Through Harbor

Hands the work of running a case to [Harbor](https://github.com/harbor-framework/harbor): the sandbox, installing and invoking each harness, timeouts, turn limits, and concurrency.
Our cases, billed cost, results lines, and significance gate stay ours.
Why Harbor, and what it costs: [Harbor Runs the Evals](../docs/decisions/2026-11-29-harbor-eval-runner.md).

## Functional requirements

### Cases

- Case folders stay the source, unchanged: no case is rewritten by hand to move.
  `evals/run` generates one Harbor task per case into a git-ignored build folder on every run, from the working tree as the sandbox takes it today (the `sandboxFiles` rule: no case folder, no results folder).
- The agent starts in that snapshot committed as `base`, then `setup.sh` committed as `setup`, so `$start` and every helper in `lib/check.sh` mean what they mean today.
- The grader runs after the agent finishes, with `check.sh`, the case folder, and `lib/check.sh` uploaded only then, and `$CASE_DIR`, `$EVALS_LIB`, `$REPO_ROOT`, `$EVAL_TODAY`, and `$EVAL_OUTPUT` set as today, pointing at copies made for the task.
  A pass is exit 0, written as Harbor's reward.
- `timeoutSec` sets the agent's timeout and `maxTurns` its turn limit; running out of turns stays a model failure.
- `needs: ["web"]` gives the case network access and the harness's web search, as today; other cases get only the route's model API.
- `mode: "direct"` cases run as one model call with no tools, through a small Harbor agent of ours, and get an empty workspace.
- `--self-check` runs every case's `reference.sh` and `reference-<name>.sh` as Harbor oracle solutions (each must pass) and Harbor's `nop` agent as the null baseline (it must fail), for `evals/cases` and every experiment's variant folders.

### Harnesses and models

- `--model`, roles, `creator/model` and `<route>:<model>` IDs, `--gateway`, and effort resolve through [`harness/config.mjs`](../harness/config.mjs) exactly as today.
- `--harness pi` runs pi at the version pinned in [`harness/models.json`](../harness/models.json), with the same configuration as today: our pi `models.json`, the gateway extension, the web search settings, `--thinking` from the effort, and trust for the snapshot's `.pi/settings.json`.
  In JSON mode pi skips untrusted project settings without saying so, so a run whose requests lack the gateway's privacy settings is an error, not a result.
- `--harness claude-code` runs Claude Code at its pinned version through the gateway's Claude Code URL, with subagents and default models pinned to the requested model as today.
- Any other Harbor agent (such as `codex`, `opencode`, or `gemini-cli`) runs as `--harness <name>` once `harness/models.json` pins its version.
  Its cost is the agent's own estimate, marked by `cost_source`, until it gets a billed lookup.
- `--harness direct`, `reference`, and `null` keep their meaning.

### Results and cost

- Every graded run appends the same results line as today, with every field, plus `runner` (such as `harbor@0.27.0`).
  `evals/report`, `--compare --gate`, `make mlflow`, `site/build`, and `experiments/run` read it unchanged.
- `cost_usd` is what the gateway billed, looked up by the generation IDs in the run's saved pi session or Claude Code session, with `cost_source` `gateway` or `gateway+list` by today's rules.
  Harbor's own cost figure is recorded only where no billed lookup exists, under the harness's `cost_source`.
- `infra_error`, `timeout`, `truncated`, `refused`, and `model_mismatch` go to `.infra.jsonl` by today's rules, read from Harbor's trial result and the harness's own output.
  Harbor may retry a run that failed for infrastructure, never one that failed the grader.
- Transcripts are saved where they are today, plus Harbor's trajectory file.
- `--reps`, repetition numbering, `--case`, `--variant`, `--experiment`, `--list`, and `--keep` work as today.

### Running

- `evals/run` keeps its options, help, and examples, so CI, `experiments/run`, and the docs keep calling it.
  New options: `--concurrency <n>` (default 1, one run at a time as today) and `--env <name>` for Harbor's other environments (Docker by default).
- In a cloud session without a running Docker daemon, `evals/run` starts one if it can, and passes the session's proxy and CA bundle into containers so they reach the gateway, npm, and the web.
  If Docker can't run it says why and exits 2.
- Harbor's usage telemetry is off (`HARBOR_TELEMETRY=0`), and nothing is uploaded to Harbor's hub.
- OpenTelemetry works as in [SPEC-2026-10-22-harness-opentelemetry](SPEC-2026-10-22-harness-opentelemetry.md): the same spans and attributes, with pi's spans under each case.
- Once parity is shown (definition of done item 3), the sandbox and process code in `lib/sandbox.mjs` and the pi and Claude Code process handling in `lib/adapters.mjs` are removed; the billed-cost lookup and outcome rules stay.
- [`evals/README.md`](../evals/README.md) (Run, Cases, Results) and [`harness/README.md`](../harness/README.md) describe the new runner, Docker, and how to add a harness.

## Non-functional requirements

- Isolation: the agent's container holds only the snapshot and the setup, and no grader, reference solution, results, host file, or credential beyond the route's key and search keys.
- Privacy: every request carries the gateway's privacy settings and, for open-weight models, the host allowlist, as today.
- Pinned: Harbor locked in a uv project at `evals/harbor` and updated weekly by Dependabot; harness versions from `harness/models.json`; the image's Node, Git, Python, and uv at the versions devenv pins, checked in CI.
- Our code reaches Harbor only through task files, agent options, image files, and its documented extension points (custom agents by import path, job plugins), so an upgrade that breaks something fails a test instead of a run.
- No paid service: Docker locally, in CI, and in cloud sessions; cloud sandboxes stay optional.
- A full `--model cheap` run of every case takes no longer than today's on the same machine, after a one-time image build.

## Definition of done

1. `evals/run --self-check` through Harbor passes in CI and in a cloud session: every reference and alternate passes and the null baseline fails, for `evals/cases` and every experiment variant folder.
2. `evals/test/run` covers task generation, the results-line mapping, each status, and, with the mock model, that every request through Harbor carries the gateway's privacy settings; it passes in CI.
3. Parity on `cheap` through pi, every case 3 times, Harbor against the current runner at the same commit: `evals/report --compare` finds no significant pass-rate difference on all cases, and the cost per passed task interval includes 1 (or the pull request explains the gap).
   Billed cost recorded for the Harbor run matches the drop in Vercel's `/v1/credits` balance within 1%.
4. One Claude Code run of every agent case on `cheap` records `cost_source` `gateway` or `gateway+list`, showing its session files carry the generation IDs.
5. One harness we don't run today (Codex or OpenCode) runs every case once on `cheap` with `--harness <name>`, with nothing added but its pinned version and gateway settings.
6. The old sandbox and process code is removed, and the READMEs describe the new runner.

Items 3 to 5 cost about $6 on Vercel, good to about half either way (about $0.02 per pi run on `cheap`); the balance was $1.01 on 2026-11-29, so they need a top-up first.
