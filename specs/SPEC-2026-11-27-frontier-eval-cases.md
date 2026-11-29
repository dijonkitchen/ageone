# SPEC-2026-11-27-frontier-eval-cases: Frontier Eval Cases

Makes [`evals/`](../evals/README.md) able to tell the `default` and `frontier` roles apart when they really differ, and to say how large a gap it rules out when they don't.
On the 15 harder cases from [SPEC-2026-11-22-harder-eval-cases](SPEC-2026-11-22-harder-eval-cases.md), `default` (GPT-6.1 Terra) passes 93%, `frontier` (GPT-6.2 Astra) 87%, and Opus 5.5 at xhigh 100%, and `default` and `frontier` each fail only 2 cases ([#92](https://github.com/dijonkitchen/ageone/pull/92)).

The sign-flip test in the Tuning section of `evals/README.md` counts cases, not repetitions: it needs at least 6 cases where one model's pass rate beats the other's, and more repetitions only make each case's pass rate more exact.
With 2 failed cases each, no number of repetitions gets there.
A case tells two models apart only when its difficulty sits between them, so that the weaker one fails it some of the time.
Today's cases test following the repo's written rules over 1 to 25 turns, which every top model mostly does.
Even Grok 4.7, which outside benchmarks put well below both roles (32.3% on FrontierCode 2.0 at xhigh, 35 on the Artificial Analysis Intelligence Index v5.0.2), passed all 9 of these cases it ran, the 7 `test` cases among them (#92).
Top models differ on longer work in code, where outside benchmarks put them near half (FrontierCode 2.0: Opus 5.5 at xhigh 48.8%, GPT-6.2 Astra at xhigh 48.5%, checked 2026-11-23), the band where cases separate them.

How many such cases it takes comes from a scratch simulation: case difficulty spread around the two models, models that disagree on some cases beyond their overall gap, 3 repetitions per case, and the exact sign-flip test at p < 0.05.
The chance of a significant result, for a true gap in pass rate near 50%, with the lower figure for models that disagree case by case the most:

| True gap | 15 cases | 20 cases | 40 cases | 60 cases |
|----------|----------|----------|----------|----------|
| 10 points | 7–11% | 10–15% | 22–30% | 32–43% |
| 15 points | 16–21% | 23–29% | 46–58% | 63–78% |
| 20 points | 27–35% | 38–49% | 72–82% | 90–95% |
| 25 points | 42–52% | 58–68% | 90–95% | 99–100% |

So the goal is power, not a particular answer: 40 cases in that band catch a 20-point gap about three times in four.
A gap under about 10 points, such as the 0.3 points between Opus 5.5 and Astra on FrontierCode 2.0, is beyond any suite this repo can afford, so Opus is not a target here.
If the roles really are close, the honest result is a narrow interval around zero, which still answers whether `frontier` earns its higher cost per passed task.

## Functional requirements

- Add 40 agent cases built from this repo's own code and history, each citing in `source` the pull request, commit, or spec section it comes from, in three kinds:
  - 15 `train` cases building a feature from its spec: setup removes a merged feature's code and the tests that cover it, the prompt gives the spec or README text that describes it, and the grader runs that feature's own tests plus the edge cases its spec states.
    Candidates: `evals/report --compare` and `--gate` ([#85](https://github.com/dijonkitchen/ageone/pull/85)), `<route>:<model>` IDs, `--gateway`, and the gateway options extension ([#67](https://github.com/dijonkitchen/ageone/pull/67)), the failures view ([#35](https://github.com/dijonkitchen/ageone/pull/35)), Claude Code's billed cost from its stream's response IDs, the OTLP receiver and telemetry redaction ([#77](https://github.com/dijonkitchen/ageone/pull/77)), `site/build`'s experiment pages ([#80](https://github.com/dijonkitchen/ageone/pull/80)), and `projects/changed` and `projects/new` ([#23](https://github.com/dijonkitchen/ageone/pull/23)).
  - 13 `test` cases fixing a bug from its symptom: setup puts back a bug this repo shipped and later fixed, or a plausible one in code that has tests, the prompt gives only the symptom as JC would report it, and the grader runs the fix's regression test and the module's other tests, so a fix that breaks something else fails.
    Candidates: gateway errors counted as model failures ([#69](https://github.com/dijonkitchen/ageone/pull/69)), pi's project package folder failing agent cases ([#70](https://github.com/dijonkitchen/ageone/pull/70)), graders failing a model for committing its own work (8f25bb9 in [#78](https://github.com/dijonkitchen/ageone/pull/78)), `projects/changed` failing when a pull request changes no project ([#30](https://github.com/dijonkitchen/ageone/pull/30)), and planted bugs such as the sign-flip test counting cases with no difference, the bootstrap resampling the two sides' cases apart, an effort suffix (`:xhigh`) read as a route, or report rows mixing splits.
  - 12 `train` cases making one change across code, tests, docs, and specs at once, such as adding a harness adapter from its documented interface, moving a config key along with every reader and doc that names it, or finishing a merge where both branches changed the same module and its tests.
  - If a candidate can't be graded offline and deterministically, replace it with another of the same kind, and say why in the pull request.
- At most 4 cases come from one module or pull request: the test treats cases as independent, so one blind spot shouldn't move many cases at once.
- Each prompt names the interface the grader uses (commands, flags, exported functions, output format) and never how to build it.
  Graders check behavior, never an internal name or layout the prompt doesn't give.
  Each case has `reference.sh` (the code as merged, or the fix as shipped) and `reference-2.sh`, a different implementation or fix that passes too.
- Cases aim at the band where `default` passes about half the time: the reference spans several files or many steps, and the tests include edge cases the spec or README states, never requirements it leaves out.
- The case set is frozen before `default` or `frontier` runs any new case.
  Before the freeze, `cheap` runs each candidate 3 times, and a candidate `cheap` passes every time is made harder or replaced.
  Screening on the roles being compared would keep the cases where one of them happened to fail and tilt the result against it.
- The comparison is fixed in advance: after the freeze, `default` and `frontier` each run the 40 cases 3 times with `--variant frontier-cases`, and the verdict is `evals/report --compare default frontier --variant frontier-cases` over every repetition.
  The runs don't stop early because a result looks significant; a stop for credit is reported as incomplete.
  If fewer than 15 cases come out with different pass rates for the two roles, a further batch is written, frozen, and run the same way, and the verdict covers both batches.
- `evals/report --compare` also prints a 95% case-bootstrap interval for the pass-rate difference beside its p-value, so a result that isn't significant says which gaps the cases rule out.
- Opus 5.5 at xhigh runs only if JC opts in after the comparison, once over the 40 cases, for its cost per passed task.
- Grok 4.7 (`spacexai/grok-4.7`) runs once over the 40 cases if JC opts in, as a validity check fixed in advance: outside benchmarks put it well below both roles, so a set that measures the coding ability they measure ranks it below `default` and `frontier`.
  If its pass rate comes out at or above `default`'s, the pull request says the set fails that check.
  `cheap` can't serve as this check, since screening drops the cases it passes every time.
- `evals/README.md` gives the new counts (68 cases, 23 of them `test`), lists the new `test` cases, and carries the power table above.

## Non-functional requirements

- Setups, graders, and hidden tests need only what devenv already has (Bash, Git, Node.js 22, Bun, and Python 3.12's standard library): no network and no package installs, in the sandbox or the grader.
  Each case's self-check takes under 60 seconds.
- Hidden tests live in the case folder, which the sandbox never copies, and setup removes any repo test that would give them away.
- Dates come from `$EVAL_TODAY`, so graders give the same answer on any day.
- `maxTurns` and `timeoutSec` leave room, up to 80 turns and 30 minutes, so running out reflects the model and not the limit.
- The held-out rule holds for the 13 new `test` cases: their split is set before any model runs them, and nobody reads their transcripts or grader notes, only their pass and fail counts.
- On #92's longest case, `continue-rep-numbers` (14 to 24 turns), a run billed about $0.02 for `cheap`, $0.13 for `default`, $0.47 for `frontier`, and $0.56 for Opus 5.5 at xhigh.
  At those rates the screen costs about $3 and the comparison about $72 ($16 for `default`, $56 for `frontier`), give or take half; Opus would add about $22, and Grok 4.7 (about 1.5 times `frontier`'s cost per run on the 9 cases it ran) about $28.
  Check the Vercel credit balance and the team's budget cap before each role, run `default` before `frontier`, and stop once the screen and comparison together have billed $90, unless JC raises that.

## Definition of done

1. The 40 cases are in `evals/cases/` with a `split` and a `source`, and `evals/run --self-check` passes in CI: the reference and alternate solutions pass all 68 cases and the null baseline passes none.
2. `evals/test/run` covers the pass-rate difference interval and passes in CI.
3. The screening run (`cheap`, 3 repetitions, `--variant frontier-cases-screen`) is committed to `evals/results/`, and the pull request lists the candidates it made harder or replaced.
4. The comparison is committed to `evals/results/`: `default` and `frontier` at 3 repetitions on the frozen cases, `--variant frontier-cases`.
   The pull request reports each role's train and test pass rates, how many cases' pass rates differ, the sign-flip p-value, the pass-rate difference with its 95% interval, and the ratio of cost per passed task with its interval.
   This item is met whether or not the gap is significant; if credit runs out first, it is `Blocked` on credit and the rest can merge.
5. `evals/README.md` has the new counts, the new `test` cases, and the power table.
