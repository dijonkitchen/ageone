# SPEC-2026-11-22-harder-eval-cases: Harder Eval Cases

Makes [`evals/`](../evals/README.md) hard enough to rank models and tuning changes.
On the 2026-11-15 to 11-21 Vercel sweeps, five models passed all 13 cases, and the `test` split from [SPEC-2026-10-05-eval-hillclimbing](SPEC-2026-10-05-eval-hillclimbing.md) has 3 cases, too few for the per-case significance test in the Tuning section of `evals/README.md` ever to reach p < 0.05.

## Functional requirements

- Add 15 cases built from this repo's own past work and from JC's corrections of Claude, each citing in `source` the pull request, decision record, rule, or correction it comes from.
  They are harder than the current ones because each needs several steps, several files, or a bug found from its symptom, not because the prompt is vague.
- Seven of them hold out the same kind of task as today's `test` split, spec and priority-table editing, bringing `test` to 10 cases:
  - `resolve-priorities-conflict`: finish a merge whose only conflict is `specs/PRIORITIES.md`, keeping both sides' rows, the newer `updated_at`, and the sort order, then commit the merge (the 2026-11-21 sweep of open pull requests).
  - `block-and-claim-next`: the top `Open` spec needs a machine the agent doesn't have, so mark it `Blocked (<reason>)` and claim the next spec it can take ([#75](https://github.com/dijonkitchen/ageone/pull/75)).
  - `drop-spec-by-decision`: a merged decision rules out a spec, so mark it `Dropped (<reason>)` with a link to that record, keeping its row and file ([#32](https://github.com/dijonkitchen/ageone/pull/32)).
  - `spec-from-decision`: write the spec that a new decision record calls for, with its dependency taken from the record, and add its row in sorted order ([#66](https://github.com/dijonkitchen/ageone/pull/66)).
  - `finish-and-claim-next`: a spec's definition of done is met, so mark it `Done` and claim the spec it unblocks (agent workflow, steps 2 and 5).
  - `rename-clashing-spec`: two parallel specs took the same ID, so rename the newer one with `-2` and fix every link and dependency that names it ([#20](https://github.com/dijonkitchen/ageone/pull/20)).
  - `spec-before-code`: asked to build a feature that has no approved spec, write the spec, add its row, and stop without writing tests or code (JC's corrections of 2026-10-16 and 10-23).
- Eight are `train`, bringing it to 18 cases:
  - `port-gateway-roles`: a small project still reads the old `openrouter/` role IDs, so port it to `gateway` and bare `creator/model` roles; it must work with either gateway selected ([#67](https://github.com/dijonkitchen/ageone/pull/67) and the sweep after it).
  - `continue-rep-numbers`: a second `evals/run` on the same day numbers its repetitions from 1 again; find and fix the cause, given only that symptom (setup reverts the fix from [#71](https://github.com/dijonkitchen/ageone/pull/71)).
  - `supersede-decision`: a change to an accepted decision's substance needs a new record that supersedes it, with a `Superseded by` entry on the old one and its body left alone (conventions, decision records).
  - `fix-moved-links`: a folder was moved; fix every relative link the move broke, across all Markdown files, without moving anything back ([#15](https://github.com/dijonkitchen/ageone/pull/15)).
  - `reflow-with-structure`: put several files on one sentence per line while leaving code blocks, tables, list markers, and link targets byte for byte the same (harder than `semantic-line-breaks`).
  - `site-workflow-conflict`: finish a merge where both sides added a build step at the same place in `.github/workflows/site.yml`, keeping both steps (open pull requests #37, #38, and #39 each add a step at the same spot).
  - `cost-per-passed-task` (direct): from results lines that include infra failures, name the model with the lowest cost per passed task and give that cost ([cost per passed task](../docs/decisions/2026-11-12-model-gateway.md); JC's correction of 2026-11-12).
  - `sign-flip-p` (direct): from two variants' per-case pass rates, give the exact two-sided sign-flip p-value (`evals/README.md` Tuning, step 5; JC's correction of 2026-11-18).
- Cases from corrections test only rules written in the repo, so a model can find them.
  The agent workflow in `AGENTS.md` gains the two rules those corrections set: a spec an agent writes waits for the owner's approval before tests or code, and whenever the owner corrects an agent, that agent adds an eval case for the mistake, or says in its pull request why the mistake can't be graded.
  JC's correction of 2026-10-05 (answering from memory instead of checking) is left out for now: grading it needs a judge model or a live web page.
- If a case above can't be graded deterministically and offline, replace it with one of the same split and kind, and say why in the pull request.
- `evals/run --self-check` also runs each case's alternate solutions (`reference-*.sh`), which must pass like `reference.sh`.
  Every new case has one alternate that reaches the goal a different way (another order of edits, another valid wording or layout), so a grader can't demand one exact output.
- `evals/README.md` lists the new `test` cases and gives the new counts, including the Tuning section's note on how many `test` cases there are.

## Non-functional requirements

- Graders and setups need only Bash, Git, and Node.js 22: no network and no new dependencies.
  Each new case's self-check takes under 30 seconds.
- Dates come from `$EVAL_TODAY`, so graders give the same answer on any day.
- The held-out rule holds: every new case gets its split before any model runs it, and nobody reads the transcripts or grader notes of a `test` case, only its pass and fail counts.
- The live calibration costs at most $5 in billed Vercel AI Gateway credit.
  Check the credit balance and the team's budget cap first (at the cap every request fails with `402`), run `cheap`, then `default`, then `frontier`, and stop before either runs out.

## Definition of done

1. The 15 cases are in `evals/cases/` with a `split` and a `source`, and `evals/run --self-check` passes in CI: the reference and alternate solutions pass all 28 cases and the null baseline passes none.
2. `evals/test/run` covers alternate solutions in the self-check (one that passes, one that fails) and passes in CI.
3. A calibration run of the new cases through Vercel AI Gateway is committed to `evals/results/`: the `cheap` and `default` roles at 3 repetitions and `frontier` at 1.
   No role passes every new case on every repetition, and the pull request reports each role's train and test pass rates, with significance per the Tuning section where two roles are compared.
   If credit or the budget cap runs out first, this item is `Blocked` on credit and the rest can merge.
4. `evals/README.md` lists the new `test` cases and the new counts, and `AGENTS.md` has the two rules above.
