# Evals

Cases drawn from this repo's own tasks, run through a harness against any model, so switching a model, prompt, or harness rests on measurement ([SPEC-2026-09-26-vendor-neutral-ai-harness](../specs/SPEC-2026-09-26-vendor-neutral-ai-harness.md)).

## Run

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
```

`--model` takes a role from [`harness/models.json`](../harness/models.json), a `creator/model` ID on the active gateway, or a `<route>:<model>` ID such as `openrouter:deepseek/deepseek-v4.1-flash` or `anthropic:claude-sonnet-5` (a vendor's own API), and repeats.
`--gateway` routes roles and plain IDs through another gateway for one run.
`--harness` is `pi` (default), `claude-code`, `direct` (one model call, no harness or tools), `reference`, or `null`.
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

Each run gets a fresh sandbox: a copy of the repo's tracked and new files without any eval case folder (anything holding a `case.json`, including experiments' cases) or results folder (`evals/results/` and `experiments/*/results/`), so no model can read the graders, reference solutions, or earlier answers and grader notes; it is committed to its own Git history so graders can diff against the start.
Direct cases get an empty directory.

Grade deterministically where possible.
Add a case for every task a model fails, and turn completed tasks into regression cases; with `--keep`, each run's sandboxes stay in its temporary directory for that.

## Results

`results/<date>-<harness>-<model>.jsonl` holds one JSON line per case, model, and repetition:
`case` and its `split`, `pass`, `score`, `tokens_in` (cache reads and writes included), `tokens_out`, `cache_read`, `cost_usd`, `turns`, `wall_ms`, the `served_model` reported by the provider, `harness` and `harness_version`, `date`, `commit`, and `dirty`, `transcript`, plus `experiment` and `variant` for [SPEC-2026-09-27-eval-benchmark-pages](../specs/SPEC-2026-09-27-eval-benchmark-pages.md) pages.
`model` includes its route (`vercel:anthropic/claude-sonnet-5`), and `route`, `role`, and `effort` are recorded too.
A later run on the same day appends to the same file, and any later run numbers its repetitions after the graded ones already in the folder for that harness, model, and variant, whatever their day, so `--reps 2` after a one-repetition run adds repetitions 2 and 3; a repetition that couldn't be graded keeps its number when it runs again.

Every run also saves its transcript (the pi session JSONL, Claude Code's stream-json output, the direct request and response, or the reference script's output) to `results/transcripts/<start time>-<harness>-<model>/<case>-<rep>.<ext>`, which is git-ignored; `transcript` is that path relative to the results folder.

`cost_source` says where `cost_usd` came from.
`gateway` is what the gateway billed, looked up by each response's generation ID, including surcharges such as Vercel's team-wide zero data retention; `served_hosts` then lists the hosts that served the run.
Otherwise it's the harness's own estimate from list prices (`pi` or `claude-code`), or the API's own figure (`provider`).
Claude Code runs are billed this way too, from the response IDs in its stream, subagents included, with every call pinned to the requested model.
Some calls don't appear in the stream (WebFetch summarizing a page); the usage Claude Code reports beyond what the billed responses account for is priced at the model's list price (`gateway+list`).
Only when that's impossible does a run keep Claude Code's own figure (`claude-code`), which prices models it doesn't know at Claude rates, 25 to 50 times too high.
OpenRouter's billed cost doesn't include its 5.5% fee on buying credits.

Runs that could not be graded go to the matching `.infra.jsonl` with a `status` of `infra_error`, `timeout`, `truncated`, `refused`, or `model_mismatch` (the served model differs from the requested one), and never count as model failures.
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
   `evals/report` doesn't run these tests yet, so compute them from the results lines.
   `test` has 10 of the 28 cases today, so a change is significant on it alone only when at least 6 of them move the same way and none the other, or about 8 when one moves the other way.

`test` holds out whole kinds of task, not random cases: today every spec and priority-table editing case (`write-spec`, `claim-next-spec`, `sort-priority-table`, `resolve-priorities-conflict`, `block-and-claim-next`, `drop-spec-by-decision`, `spec-from-decision`, `finish-and-claim-next`, `rename-clashing-spec`, and `spec-before-code`).
New cases default to `train`; put a new case in `test` only before anyone has read its transcripts, and never move a case out of `test` once its results have been read.
