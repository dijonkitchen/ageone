# Evals

Cases drawn from this repo's own tasks, run through a harness against any model, so switching a model, prompt, or harness rests on measurement ([SPEC-2026-09-26-vendor-neutral-ai-harness](../specs/SPEC-2026-09-26-vendor-neutral-ai-harness.md)).

## Run

Agent cases run in Docker containers through [Harbor](https://github.com/harbor-framework/harbor), so `evals/run` needs Docker and [uv](https://docs.astral.sh/uv/), which installs Harbor from the lock in [`harbor/`](harbor/) ([SPEC-2026-11-29-harbor-eval-runner](../specs/SPEC-2026-11-29-harbor-eval-runner.md)).
In a cloud session, where Docker is installed but not running, `evals/run` starts it.
Single-call (`direct`) cases have no tools and run on this machine.

```sh
evals/run --self-check                         # graders: reference solutions pass, the null baseline fails (no keys)
evals/test/run                                 # both gateways' settings, and the runner against a mock model (no keys)

export AI_GATEWAY_API_KEY=...
evals/run --model default --model cheap        # every case through pi on the active gateway, 3 repetitions each
evals/run --harness claude-code --model anthropic/claude-sonnet-5 --case write-spec
evals/run --harness direct --model deepseek/deepseek-v4.1-flash --case read-csv-total
evals/run --model default --gateway openrouter # the same role through OpenRouter (OPENROUTER_API_KEY)
evals/report                                   # summarize everything in evals/results/
evals/report --failures --split train          # failed train runs by case and harness, with transcript paths
evals/report --compare cheap openai/gpt-6.2-sol --gate   # paired significance test; exit 1 unless B may replace A
make mlflow                                    # every committed result in MLflow's UI on 127.0.0.1:5000, rebuilt from git
```

`--model` takes a role from [`harness/models.json`](../harness/models.json), a `creator/model` ID on the active gateway, or a `<route>:<model>` ID such as `openrouter:deepseek/deepseek-v4.1-flash` or `anthropic:claude-sonnet-5` (a vendor's own API), and repeats.
`--gateway` routes roles and plain IDs through another gateway for one run.
`--harness` is `pi` (default), `claude-code`, `direct` (one model call, no harness or tools), `reference`, `null`, or another Harbor agent once [`harness/models.json`](../harness/models.json) pins its version, such as `opencode` or `freehand` ([harness](../harness/README.md#add-a-harness)).
`--concurrency <n>` runs that many cases at a time (default 1, as before; `--self-check` uses up to 8), and `--env <name>` picks another Harbor environment than Docker, such as `daytona` or `modal`, which need their own accounts.
`evals/run --help` lists the rest.

The runner refuses to start unless the route's key is set (`AI_GATEWAY_API_KEY`, `OPENROUTER_API_KEY`, `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, or `GEMINI_API_KEY`), so no run bills credentials it happens to find on the machine.
Harnesses get only those keys, search API keys (such as `EXA_API_KEY`), and proxy settings: no cloud credentials or tokens.
Every request carries the gateway's privacy settings and, for open-weight models, the host allowlist ([harness](../harness/README.md)).

## Cases

One folder per case in `cases/`, named by its kebab-case ID:

- `case.json`: `id`, `title`, `source` (the task or rule it comes from), `prompt`, and optional `split` (`train`, the default, or `test`; see [Tuning](#tuning)), `mode` (`agent`, the default, or `direct`), `needs` (such as `["web"]`), `timeoutSec`, and `maxTurns`.
- `setup.sh` (optional): turns the sandbox into the case's starting state.
- `check.sh`: the grader; exit 0 is a pass.
  It runs in the sandbox and can use the helpers in [`lib/check.sh`](lib/check.sh) with `source "$EVALS_LIB/check.sh"`; `$CASE_DIR` is the case folder and `$REPO_ROOT` the repo.
  Direct cases read the model's answer from `$EVAL_OUTPUT`.
- `reference.sh`: a known-good solution, which `--self-check` runs through the grader alongside a null baseline that does nothing.
- `reference-<name>.sh` (optional): an alternate solution that reaches the goal another way (another order of edits, wording, or layout), which `--self-check` also runs, so a grader can't demand one exact output; run one alone with `evals/run --harness reference --model reference-<name> --case <id>`.
- Anything else in the folder, such as fixtures or a Node grader, is for these scripts.

Each run gets a fresh container holding a copy of the repo's tracked and new files without any eval case folder (anything holding a `case.json`, including experiments' cases) or results folder (`evals/results/` and `experiments/*/results/`), so no model can read the graders, reference solutions, or earlier answers and grader notes.
The copy is committed to its own Git history as `base`, then the case's `setup.sh` as `setup`, so graders can diff against the start, `$start` in `lib/check.sh`.
The runner reads that commit from the image before the model starts and names it to the grader as `EVAL_START`, so it stays put whatever the model does to its history: commit, amend, squash, or start over.
Nothing from the machine is in the container besides the route's key, search API keys, and the proxy settings and CA bundle a cloud session needs.
The grader runs in the same container after the agent finishes: Harbor uploads `check.sh`, a copy of the case folder (`$CASE_DIR`), `lib/check.sh` (`$EVALS_LIB`), and a copy of the repo snapshot (`$REPO_ROOT`) only then, and a pass is Harbor's reward.
Direct cases get an empty directory.

`evals/run` builds the images it needs and caches them: the harnesses at their pinned versions ([`harbor/image/Dockerfile`](harbor/image/Dockerfile)), then the repo snapshot with pi's settings, then each case's setup.
It writes one Harbor task per case and repetition into the git-ignored `harbor/build/`, generated from the case folders on every run; the tasks are never edited or committed.
Images from earlier trees stay until removed (`docker image rm $(docker image ls -q 'ageone-evals-*')`, then `docker builder prune`).
pi gets the gateway's privacy settings and the turn limit from extensions outside the workspace, and trust for the snapshot's own `.pi/settings.json` (pi skips untrusted project settings in JSON mode without saying so).

Grade deterministically where possible.
Add a case for every task a model fails, and turn completed tasks into regression cases; with `--keep`, each run's Harbor job folders (open them with `uv run --project evals/harbor harbor view <folder>`) stay for that.

## Results

`results/<date>-<harness>-<model>.jsonl` holds one JSON line per case, model, and repetition:
`case`, its `case_hash` and `split`, `pass`, `score`, `tokens_in` (cache reads and writes included), `tokens_out`, `cache_read`, `cost_usd`, `turns`, `wall_ms`, the `served_model` reported by the provider, `harness` and `harness_version`, `runner` (`harbor@<version>`, or `local` for a single-call case, which runs on this machine), `date`, `commit`, and `dirty`, `transcript`, plus `experiment` and `variant` for [SPEC-2026-09-27-eval-benchmark-pages](../specs/SPEC-2026-09-27-eval-benchmark-pages.md) pages.
`model` includes its route (`vercel:anthropic/claude-sonnet-5`), and `route`, `role`, and `effort` are recorded too.
`case_hash` is a short hash of the case folder (without its reference solutions) and `lib/check.sh`: what the model was asked and how it was graded, which `commit` can't say when `dirty` is true.
Lines from before 2026-12-27 don't have it.
A single-call run also keeps the model's answer as `output`, unless its case is held out, so anyone can grade it again; agent transcripts are too large to commit.
A later run on the same day appends to the same file, and any later run numbers its repetitions after the graded ones already in the folder for that harness, model, and variant, whatever their day, so `--reps 2` after a one-repetition run adds repetitions 2 and 3; a repetition that couldn't be graded keeps its number when it runs again.

Every run also saves its transcript (the pi session JSONL, Claude Code's stream-json output, the direct request and response, or the reference script's output) to `results/transcripts/<start time>-<harness>-<model>/<case>-<rep>.<ext>`, which is git-ignored; `transcript` is that path relative to the results folder.
A run through Harbor also leaves Harbor's trajectory ([ATIF](https://github.com/harbor-framework/harbor)) beside it as `<case>-<rep>.trajectory.json`.

`cost_source` says where `cost_usd` came from.
`gateway` is what the gateway billed, looked up by each response's generation ID, including surcharges such as Vercel's team-wide zero data retention; `served_hosts` then lists the hosts that served the run.
Otherwise it's the harness's own estimate from list prices (`pi` or `claude-code`), or the API's own figure (`provider`).
Claude Code runs are billed this way too, from the response IDs in its stream and saved sessions, subagents included, with every call pinned to the requested model.
Another Harbor agent records its own estimate, with `cost_source` set to its name, or, when it has none, our estimate from the gateway's list prices (`list`), until it gets a billed lookup.
Freehand prices its own calls at the gateway's list prices, which `evals/run` gives it, and the runner adds the gateway's zero data retention fee for each model call (`list+zdr`); Freehand keeps no generation IDs to look up.
`list` runs low: on 2026-11-30 OpenCode's 23 runs on `cheap` came to $0.126 at list price against $0.199 billed, mostly because Harbor leaves out the reasoning tokens OpenCode reports apart from its output (about $0.03) and the list leaves out Vercel's team-wide zero data retention charge per request (about $0.03); the last $0.02 isn't accounted for.
Some calls don't appear in the stream (WebFetch summarizing a page); the usage Claude Code reports beyond what the billed responses account for is priced at the model's list price (`gateway+list`).
Only when that's impossible does a run keep Claude Code's own figure (`claude-code`), which prices models it doesn't know at Claude rates, 25 to 50 times too high.
OpenRouter's billed cost doesn't include its 5.5% fee on buying credits.

Runs that could not be graded go to the matching `.infra.jsonl` with a `status` of `infra_error`, `timeout`, `truncated`, `refused`, or `model_mismatch` (the served model differs from the requested one), and never count as model failures.
Through Harbor, a container that failed to start, a grader that didn't finish, and a run Harbor never finished are `infra_error` too.
Harbor never retries a run.
Running out of turns is a model failure.
A turn that ends in an API error doesn't count toward the limit, so pi can retry it; a run whose last call failed is an `infra_error`.

`evals/report` prints pass rate with its range across repetitions, train and test pass rates apart, cost per completed task (total cost over passes), mean tokens, turns, and time.
Each route gets its own rows, and a cost marked `*` includes a harness's estimate; `evals/report --pool-routes` combines one model's runs across gateways.
A difference smaller than the range is noise, and a larger one counts only when it is significant case by case (step 5 of [Tuning](#tuning)).
Commit results so trends stay visible.

## Tuning

To improve a prompt, skill, or harness setting against the evals without overfitting to them ([Eval Hill-Climbing](../docs/decisions/2026-10-05-eval-hillclimbing.md)):

1. Measure the baseline on the `cheap` role: `evals/run --model cheap`, then `evals/report`, and note the **Test** pass rate.
2. Read the failures: `evals/report --failures --split train`, then open the listed transcripts.
   Read only `train` transcripts and graders; never look at why a `test` case failed, or it stops measuring generalization.
3. Change one thing, rerun on `cheap`, and repeat from step 2 while the train score improves.
4. Report the test score before and after, then confirm the winning change once on `default` (frontier models only by opt-in, as in [experiments](../experiments/README.md)).
5. Call a change real only when it is significant case by case, the same test used to compare models.
   Pair the before and after runs by case, take each case's pass rate across its repetitions, and run an exact two-sided sign-flip test over the per-case differences; the change counts at p < 0.05.
   That takes at least 6 cases moving the same way and none the other (5 give p = 0.0625), however many repetitions each has; one case moving the other way raises that to about 8.
   A change in cost per completed task counts when the 95% case-bootstrap interval of the ratio (cases resampled together for both runs) excludes 1.
   `evals/report --compare <before.jsonl> <after.jsonl>` runs both tests on two results files, or on two models given as `evals/run --model` takes them ([Compare](#compare)).
   `test` has 10 of the 29 cases today, so a change is significant on it alone only when at least 6 of them move the same way and none the other, or about 8 when one moves the other way.

`test` holds out whole kinds of task, not random cases: today every spec and priority-table editing case (`write-spec`, `claim-next-spec`, `sort-priority-table`, `resolve-priorities-conflict`, `block-and-claim-next`, `drop-spec-by-decision`, `spec-from-decision`, `finish-and-claim-next`, `rename-clashing-spec`, and `spec-before-code`).
New cases default to `train`; put a new case in `test` only before anyone has read its transcripts, and never move a case out of `test` once its results have been read.

## Compare

`evals/report --compare <A> <B>` pairs two sets of graded runs by case and prints, for all cases, `train`, and `test`:
each side's pass rate, the difference (B minus A) with its sign-flip p-value (exact up to 20 cases that differ, a seeded Monte Carlo of 100,000 flips above that), each side's cost per passed task, and the ratio B over A with a 95% interval from 10,000 case resamples.
Each side is a role, a `creator/model` ID, a `<route>:<model>` ID, or a results file; a model side takes its runs in `--harness` (default `pi`) with no variant unless `--variant` is given, and `--harness-b` and `--variant-b` set them for B alone.
It names the cases whose `case_hash` differs between runs, where a difference may come from the prompt or grader instead of the model, and counts the cases with runs too old to tell.
Cases only one side ran are listed and left out, and a model side whose runs span more than one effort is refused: compare its results files instead.
With fewer than 6 cases that differ, no pass-rate result can reach p < 0.05, so it says so instead of giving a verdict.
A fixed seed means the same results always print the same numbers.

`--gate` treats A as the current model and B as the candidate, and exits 0 only when B's pass rate isn't significantly worse and B is either significantly better on pass rate or significantly cheaper per passed task, on all cases; otherwise it exits 1 and says which condition failed, and a usage error, such as a side with no runs, exits 2.
The gate is for swapping a model: a prompt or harness change tuned on `train` cases is judged on the `test` row instead (step 4 of [Tuning](#tuning)), because all cases include the ones it was tuned on.
A role change runs it and puts the output in the pull request ([harness](../harness/README.md#change-a-model)).
On the results behind PR #71, `--compare google/gemini-3.8-flash openai/gpt-6-luna --gate` passes on pass rate (p = 0.0078), and `--compare anthropic/claude-sonnet-5 openai/gpt-6.1-terra --gate` passes on cost alone (ratio 0.36 [0.22, 0.55]; only 5 cases differ in pass rate).

## MLflow

`make mlflow` rebuilds a local MLflow store from the committed results and opens MLflow's UI on http://127.0.0.1:5000, to browse and chart runs and models side by side without a server ([SPEC-2026-11-23-mlflow-eval-viewer](../specs/SPEC-2026-11-23-mlflow-eval-viewer.md)).
`make mlflow-import` only rebuilds, and `PORT=5001 make mlflow` serves on another port; rerun `make mlflow` to see new results.
The committed JSONL stays the record ([Eval Results Stay in Git](../docs/decisions/2026-11-23-eval-results-and-mlflow.md)): `.mlflow/` is git-ignored, deleted, and rebuilt from it every time, in about 5 seconds for the 86 results files of 2026-11-23, so keep nothing there.

- Experiments: `evals`, and `experiments/<id>` for each experiment folder.
- Runs: one per results file, named after it (`2026-11-15-pi-vercel_openai_gpt-6-luna`) and dated by it.
- Params: `model`, `route`, `role`, `effort`, `harness`, `harness_version`, `experiment`, `variant`, the most common `commit` and how many `commits` the file spans, and the `file`.
- Metrics, defined as `evals/report` defines them: `pass_rate`, `train_pass_rate`, `test_pass_rate`, `cost_per_pass`, `cost_total`, `runs`, `cases`, `infra_runs` (from the matching `.infra.jsonl`, never in pass rate), and the means `tokens_in_mean`, `tokens_out_mean`, `turns_mean`, and `wall_s_mean`.
- Per case: `case/<id>/pass`, `cost_usd`, `tokens_in`, `tokens_out`, `turns`, and `wall_s`, with the repetition as the step.

To compare models, tick their runs in the `evals` experiment and choose Compare, or open the chart view and search the charts for `^(pass_rate|cost_per_pass)$`.
Run IDs change with every rebuild, so refer to a run by its name, not its URL.
MLflow shows the numbers, not whether a difference is significant; that's [`evals/report --compare`](#compare).
The import ([`mlflow/import_results.py`](mlflow/import_results.py)) uses MLflow's Python client from [`evals/mlflow`](mlflow/pyproject.toml), a uv project locked apart from the root environment and updated by Dependabot, with MLflow's usage telemetry off; its tests run in CI.

## Telemetry

`evals/run` and pi send OpenTelemetry traces and metrics over OTLP when asked, to show where a run's time, tokens, and cost go per case, turn, model call, and tool call ([Harness OpenTelemetry](../docs/decisions/2026-11-22-harness-opentelemetry.md)).
Transcripts stay the record for grading and tuning; traces add timing and nesting.

Telemetry is off unless `OTEL_EXPORTER_OTLP_ENDPOINT` (or `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT` or `OTEL_EXPORTER_OTLP_METRICS_ENDPOINT`) is set, and `OTEL_SDK_DISABLED=true` turns it off again.
With it off, no telemetry code is loaded and results lines are unchanged.

```sh
make traces                                                        # local OTLP backend on 127.0.0.1:4318 (or evals/traces)
OTEL_EXPORTER_OTLP_ENDPOINT=http://127.0.0.1:4318 evals/run --model cheap --case read-csv-total --reps 1
```

`make traces` prints each trace as a tree as it arrives, and http://127.0.0.1:4318/ shows every trace so far; nothing leaves the machine and no account is needed.
Any other OTLP/HTTP backend works too (Jaeger, Grafana, Honeycomb), with `OTEL_EXPORTER_OTLP_HEADERS` for its credentials.
The runner and the pi extension send OTLP as `http/json` only, so point them at an OTLP/HTTP endpoint (port 4318), not gRPC.

Each invocation is one trace:

- `evals.run`, the root, with the harness and models.
- `evals.case <case>` per case and repetition, with the fields of its results line: `evals.case.id`, `evals.case.split`, `evals.harness`, `evals.harness.version`, `gen_ai.request.model`, `gen_ai.response.model`, `evals.pass`, `evals.score`, `gen_ai.usage.input_tokens`, `gen_ai.usage.output_tokens`, `evals.cost_usd`, and `evals.turns`.
- Beneath it, the harness's own spans, which join the trace through the W3C `TRACEPARENT` variable:
  - pi: `invoke_agent pi`, then `pi.turn` per turn, each holding `chat <model>` per model request and `execute_tool <tool>` per tool call, from [`harness/pi-otel.ts`](../harness/pi-otel.ts).
  - Claude Code: its own beta traces (`claude_code.interaction`, `claude_code.llm_request`, `claude_code.tool`), turned on with `CLAUDE_CODE_ENABLE_TELEMETRY` and `CLAUDE_CODE_ENHANCED_TELEMETRY_BETA`.
  - direct: one `chat <model>` span the runner emits itself.

Spans and attributes follow the GenAI semantic conventions pinned in [`harness/otel.mjs`](../harness/otel.mjs) (`SEMCONV_VERSION`).
Metrics are the counters `evals.tokens` (by `gen_ai.token.type`) and `evals.cost` (USD), and the histogram `evals.case.duration` (seconds), each labelled by `evals.harness`, `gen_ai.request.model`, and `evals.case.id`.
Each results line gets a `trace_id`, and `evals/report --failures` prints it under the failed run's transcript.

Telemetry is private by default: it holds names, IDs, counts, durations, and outcomes, but no prompt, completion, or tool content unless `EVALS_OTEL_CAPTURE_CONTENT=1` is set.
Keys, `Authorization` headers, and environment values never become attributes, and any attribute that holds the value of a key-like variable is redacted.
Harnesses get only the `OTEL_*` variables you set, `EVALS_OTEL_CAPTURE_CONTENT`, and `TRACEPARENT` added to their allowlist.
A collector that can't be reached logs one warning and the run goes on.
