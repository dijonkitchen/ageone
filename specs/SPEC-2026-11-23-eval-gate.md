# SPEC-2026-11-23-eval-gate: Significance Check and Gate for Role Changes

Adds `evals/report --compare`, so comparing two models (or a prompt or harness change before and after) runs the per-case significance test from [Tuning](../evals/README.md#tuning) instead of a script kept outside the repo.
It carries over the promotion gate from [mle-lab](../projects/mle-lab/specs/SPEC-2026-10-16-mle-lab.md), where a challenger ships only when it beats the champion: here a role in [`harness/models.json`](../harness/models.json) changes only when the evals say the new model is no worse and better or cheaper.
Why this and not MLflow's own comparison: [Eval Results Stay in Git](../docs/decisions/2026-11-23-eval-results-and-mlflow.md).

## Functional requirements

- `evals/report --compare <A> <B>` takes two models as `evals/run --model` does (a role, a `creator/model` ID, or a `<route>:<model>` ID), with optional `--harness` and `--variant` to narrow either side.
  It reads the committed results lines, graded runs only (never `.infra.jsonl`), one route per model unless `--pool-routes`.
- It pairs A and B by case over the cases both have results for, and lists any case only one side ran, excluded from the statistics.
- It names the paired cases whose runs carry different `case_hash` values, and counts those with runs from before hashes were recorded; neither changes the verdict or the gate (amended 2026-12-27).
- For pass rate, it prints each side's mean of per-case pass rates, the mean per-case difference (B minus A), and the two-sided p-value of a sign-flip test over the per-case differences: exact over every sign assignment of the non-zero differences up to 20 of them, and a seeded Monte Carlo of 100,000 flips above that.
- For cost, it prints each side's cost per passed task (total cost over passes) and the ratio B over A with a 95% bootstrap interval of 10,000 case resamples, each case drawn for both sides together, with a fixed seed.
- It prints the numbers for `train`, `test`, and all cases, and a plain verdict for each: B better, A better, or no significant difference at p < 0.05 for pass rate; B cheaper, A cheaper, or no significant difference for cost (the interval excludes 1 or doesn't).
- With fewer than 6 paired cases with non-zero differences it says no pass-rate result can reach p < 0.05, instead of printing a verdict.
- `--gate` treats A as the current model and B as the candidate, and exits 0 only when B's pass rate is not significantly worse and B is either significantly better on pass rate or significantly cheaper per passed task, on all cases; otherwise it exits 1 and names the condition that failed.
  All cases suit a model change, since nobody tuned the model on them.
  A prompt or harness change tuned on `train` cases is judged on the `test` row instead, as [Eval Hill-Climbing](../docs/decisions/2026-10-05-eval-hillclimbing.md) decided.
- [`harness/README.md`](../harness/README.md) "Change a model" says to run the gate and put its output in the pull request.
  A role may still change without passing it only when the pull request says why, as for `frontier` and `judge` today, which follow outside benchmarks when our cases tie.
- [`evals/README.md`](../evals/README.md) Tuning step 5 points to the command instead of "compute them from the results lines".

## Non-functional requirements

- Same method as the Tuning section and the hand analysis behind [PR #71](https://github.com/dijonkitchen/ageone/pull/71), so past conclusions don't shift.
- Deterministic: the same results files print the same numbers.
- No new dependencies; Node, like the rest of `evals/`.
- Runs in seconds on every committed result.

## Definition of done

1. `evals/test/run` covers `--compare` on fixture results lines: 6 cases all one way gives p = 0.03125 and 5 gives 0.0625; a clear cost gap gives an interval excluding 1; unpaired cases are listed and excluded; fewer than 6 non-zero differences prints the warning instead of a verdict; and `--gate` exits 0 and 1 in the cases above.
   It passes in CI.
2. On the committed results, the command reproduces the hand analysis behind PR #71's role changes, shown in the pull request:
   `--compare google/gemini-3.8-flash openai/gpt-6-luna --gate` (`cheap`) passes with GPT-6 Luna better at p = 0.008 and cheaper;
   `--compare anthropic/claude-sonnet-5 openai/gpt-6.1-terra --gate` (`default`) passes on cost alone, with pass rate not significant (p = 0.063) and a cost ratio near 0.36 whose interval excludes 1.
3. `harness/README.md` and `evals/README.md` describe the command and the gate as above.
