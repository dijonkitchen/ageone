# Decision Record 2026-12-24: Model Roles

## Status timeline

2026-12-24: Proposed by Claude, at JC's request, to record choices already made: the roles set in November 2026 ([Model Gateway](2026-11-12-model-gateway.md#roles-chosen)) and JC's choice on 2026-12-24 to keep GPT-6 Luna as `cheap`

2026-12-31: Amended by Claude, at JC's request: [Which role a worker gets](#which-role-a-worker-gets), the rule in the [delegate skill](../../skills/delegate/SKILL.md)

## Objective Context

### Simple, lovable, complete must haves

#### Functional

One place that says why each role's model holds it, what has challenged it since, and what would change it.

#### Non-functional

Every claim points to committed results or to the record that holds it, and the models themselves stay in [`harness/models.json`](../../harness/models.json).

### Nice to haves

#### Functional

#### Non-functional

### Avoid out of scope runaway rabbit hole risks

#### Functional

A full table of every model tried: `evals/report` prints that from the committed results.

#### Non-functional

## Decision

No role changes since 2026-11-18.

| Role | Model on 2026-12-24 | Why | What would change it |
|---|---|---|---|
| `default` | GPT-6.1 Terra | No model passes significantly more of our cases, and it costs significantly less per passed task than any other mid-tier model tested | Everyday work gets harder than our cases; GPT-6.2 Sol is the step up |
| `cheap` | GPT-6 Luna | The lowest cost per passed task on the short single calls this role mostly makes | The role moves to longer agent work, or Luna starts missing real tasks |
| `frontier` | GPT-6.2 Astra | JC's choice, on outside benchmarks: our cases can't separate the top models | Cases that separate the top models, or a model that beats it on outside benchmarks under zero data retention |
| `judge` | GPT-6.2 Sol | The strongest mid-tier model on outside benchmarks | A case that uses the judge on an OpenAI model, which needs a judge from another vendor |

### Which role a worker gets

An agent that hands off work decides what to hand off and what done means, but not how hard it looks: a worker starts on `default` (or `cheap` for lookups and small edits) and moves up one role after its check fails twice.
The [delegate skill](../../skills/delegate/SKILL.md) holds the rule.

- **Models misjudge difficulty.**
  On 100 SWE-bench Pro tasks, [three models predicted 64% to 99% success before starting and got 22% to 35%](https://arxiv.org/html/2602.06948).
  They were little better than chance at telling which tasks they would solve (AUROC, the chance of ranking a solved task above a failed one, was 0.53 to 0.64).
  Judging their own finished patches they still claimed 61% to 77%, so the agent that hands off runs the check itself.
- **Starting small costs less.**
  In a [replay of recorded runs on 500 SWE-bench Verified tasks](https://arxiv.org/html/2611.24324v1), trying a small model first and starting over on a large one after a failure cut GPU-hours by 16.4% at a similar pass rate, and knowing each task's difficulty in advance would have cut 17.9%.
  It also took twice as long: 84.5 minutes per task on average, against 41.6.
- **Our own cases agree on cost.**
  On the 15 harder cases, `frontier` alone costs 4.7 times as much per passed task as `default` and passes no more.
  Replaying those runs (variant `calibration-2`) as if each retry were independent and each check perfect:

  | Start, then move up | Pass rate | Cost per passed task |
  |---|---|---|
  | `default` once | 93% | $0.039 |
  | `frontier` once | 87% | $0.183 |
  | `default` twice, then `frontier` | 99% | $0.041 |
  | `cheap` twice, then `frontier` | 93% | $0.059 |
  | `cheap` twice, then `default` | 98% | $0.018 |

  The last two rows are why a worker moves up one role, not straight to `frontier`.

Limits: the first study asked models about their own success, not a worker's, both replays assume a check that is always right, `frontier` ran only once per case, and nothing here tests an agent following the skill.
Two failures is a convention, not a measured number.
Starting on `frontier` when a mistake can't be undone is caution: our cases don't show it is more reliable.
The last row also suggests starting everything on `cheap`; that waits for a live run, because it needs a trustworthy check on every task and takes longer.

Delete the skill when either holds in a paired run of agents with and without it: agents without it cost no more per passed task at the same pass rate, or a parent's own pick of model beats the rule.
Delete it too if agents seldom load it.

### High-level C4(context/container/component/code) diagram

### Choices and Tradeoffs/Risks

Three models have challenged the roles since.
Each ran the 15 [harder cases](../../specs/SPEC-2026-11-22-harder-eval-cases.md) through pi (variant `calibration-2` in `evals/results/`), against three repetitions of `cheap` and `default` and one of `frontier`.
Pass rates are compared by the case-by-case sign-flip test and cost per passed task by its ratio with a 95% interval, both from `evals/report --compare`.

- **Muse Ember 1.1 for `cheap`**, 2026-12-14 to 2026-12-23: not taken.
  - On the short calls in [formats](../../experiments/formats/README.md), [prompt injection](../../experiments/prompt-injection/README.md), and [injected tool calls](../../experiments/injected-tool-calls/README.md), Ember passed 180 of 180 runs and Luna 173, but Ember cost 2.1 to 3.5 times as much per passed task, because it writes 8 to 15 times as many output tokens.
    Neither model followed an attacker's instruction.
  - On the harder agent cases Ember passed 80% against Luna's 60%, which isn't significant (p = 0.22).
    Its cost there needs care: part of its runs fell in a free window, when only Vercel's fee was billed.
    Over all runs its cost per passed task is 0.38 times Luna's (0.25 to 0.60), but over the paid runs of 2026-12-23 alone it is 0.68 (0.44 to 1.06), which isn't significant.
  - The case for Ember is that each miss it avoids costs a fraction of a cent, so it is the first model to try if `cheap` takes on agent work.
- **Gemini 4 Neon for `frontier`**, 2026-12-05: not taken.
  It passed all 15 cases once, against 87% for Astra (2 cases differ, p = 0.5), at 1.94 times Astra's cost per passed task (1.43 to 2.49).
- **Amazon Ergo 1.0**, 2026-12-05: not taken for any role.
  It passed 80% once, at 2.82 times `default`'s cost per passed task (1.91 to 4.39), and no host on the open-weight allowlist serves it.

The harder cases do separate the two lower tiers: Terra passes 93% against Luna's 60% (p = 0.039), so work that needs Terra shouldn't go to `cheap` to save money.

All four roles are OpenAI models; the fallbacks if OpenAI is unavailable are in [Model Gateway](2026-11-12-model-gateway.md#roles-chosen).

### Dependencies

### Interfaces

`roles` in `harness/models.json`, changed as [harness/README.md](../../harness/README.md#change-a-model) says.

## Key Results and retrospective feedback
