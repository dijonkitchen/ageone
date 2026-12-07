# Freehand crossover

## Question

On which models and efforts does [Freehand](https://github.com/microsoft/FreeHand) beat pi on this repo's own tasks, on cost per passed task without losing pass rate?
Freehand gives the model a short descriptive prompt, one bash tool whose timeout the model sets, a transcript the model can prune, and a meter of its own context and cost; its paper reports gains over pi on frontier models at high effort and losses with lower-tier models.
[SPEC-2026-12-06-freehand-crossover](../../specs/SPEC-2026-12-06-freehand-crossover.md) searches the ladder of models and efforts for where that turns over on our cases, to inform the [Vendor-Neutral AI Harness](../../docs/decisions/2026-09-26-vendor-neutral-ai-harness.md) record.

## Setup

Both harnesses run the 13 agent cases that came with the harder cases, three times each, at the same commit, in the same Harbor image and snapshot, through Vercel with zero data retention.
pi runs as in every eval, with its four tools, the web search extension, and `AGENTS.md` loaded by pi itself.
Freehand 0.1.2 runs through its own Harbor adapter, with `AGENTS.md` put in front of the task as its command line does, the case's turn limit, and the gateway's list prices ([harness](../../harness/README.md#add-a-harness)).
pi's cost is what Vercel billed; Freehand's is its own count at list price plus Vercel's fee per request (`list+zdr`), checked against the drop in Vercel's balance.

Each rung, a model at an effort, is one probe, judged by `evals/report --compare pi freehand --gate`:
`freehand` when the gate passes, `pi` when pi passes significantly more often or Freehand costs significantly more per pass without passing more, and `tie` otherwise.

```sh
experiments/run freehand-crossover --model default --concurrency 4 --yes
```

## Conclusion

pi, on every rung: Freehand never beat it on our cases, so no role changes harness.

| Rung | pi pass rate | Freehand pass rate | Cases that differ | Cost per pass, pi / Freehand | Ratio [95% CI] | Verdict |
|---|---|---|---|---|---|---|
| Luna medium (`cheap` at medium) | 51% (20 of 39) | 49% (19 of 39) | 5 | $0.0140 / $0.0127 | 0.91 [0.65, 1.18] | tie |
| Terra medium (`default`) | 85% (33 of 39) | 87% (34 of 39) | 1 | $0.0455 / $0.0442 | 0.97 [0.87, 1.07] | tie |
| Astra medium (`frontier` at medium) | 92% (24 of 26) | 85% (22 of 26) | 2 | $0.195 / $0.211 | 1.08 [0.98, 1.23] | tie |
| Astra high (one repetition) | 92% (12 of 13) | 92% (12 of 13) | 0 | $0.305 / $0.314 | 1.03 [0.80, 1.21] | tie |

Run 2026-12-06 and 2026-12-07 on the same 13 cases, three repetitions a rung (two on Astra medium, one on Astra high, as the balance allowed), 249 runs for $22.70 recorded.
A tie counts as pi when choosing the next rung, so the search went up from Terra medium to Astra medium and Astra high; Luna medium at the other end also tied, so the verdicts never change direction and there is no crossover on our cases.
The rung above, Astra xhigh, can't be run as a harness comparison: Freehand's configuration takes low, medium, or high, and pi sends xhigh to GPT models as high.
The Claude search didn't run, since the spec runs it only if a GPT rung shows Freehand winning.
Every probe's recorded cost matched the drop in Vercel's balance to the cent, except Luna medium, where $0.065 of $0.571 went unrecorded: most likely pi's two runs there that timed out, whose last calls Harbor stopped before they were saved (their reruns matched to the cent).

- **Why the cost ties although Freehand reads fewer tokens.**
  At every rung Freehand took fewer turns (5.0 to 8.6 a task against pi's 6.9 to 9.8) and sent 11% to 33% fewer input tokens, but every turn re-sends the conversation so far, and what is re-sent is a cache read, priced at 5% of fresh input on Terra and Astra and 10% on Luna.
  Fewer turns therefore cut only the cheap part, and fresh input, which Freehand reads in bigger pieces through its one bash tool, came out about the same or higher (9% less than pi's on Luna, 13% to 19% more on Terra and Astra).
  On Terra medium, for example, pi's extra 41,000 cache reads a task cost about $0.002, and Freehand's extra 2,100 fresh tokens cost the same; both came to $0.0385 a run.
- **Its main idea never fired.** In none of Freehand's 117 runs was a call's prompt shorter than the one before, so it never pruned its transcript, as its paper also found for short tasks; our cases take 5 to 10 turns.
  What was measured is its short prompt and single tool, not context editing.
- **pi's effort didn't reach GPT models until this experiment.** pi sends models outside its own list (every GPT model) a thinking budget, and Vercel runs a budget at medium effort on OpenAI models whatever its size: on a test prompt, budgets from 6% to 80% of the output limit all took 3,600 to 7,200 output tokens on Luna, against 1,000 to 1,400 at low effort and 12,000 to 14,000 at high when the effort is sent by name.
  The first Astra high run therefore compared Freehand at high with pi at medium, and Freehand looked 1.57 times as costly per pass [1.18, 2.08]; that run is kept in `results/superseded/`.
  [`harness/config.mjs`](../../harness/config.mjs) now sets pi's Vercel provider to adaptive thinking, which sends the effort by name (Luna through pi: 978 output tokens at low, 17,763 at high), and the Astra high row above reran pi that way, at the fixed commit; Freehand's run was at the commit before, which changed nothing the cases use.
  No earlier committed result ran a GPT model through pi at an effort other than medium, so none is affected.
- **High effort buys nothing on these cases.** On Astra, high cost about 1.5 times as much per pass as medium in both harnesses (pi $0.305 against $0.195, Freehand $0.314 against $0.211) and passed the same 12 of 13.
- **Prompt caching works through Freehand's Harbor adapter.** The adapter turns off OpenAI's `prompt_cache_key` for benchmark runs, but on Vercel every later call read the whole previous prompt from the cache.
- **`AGENTS.md` up front helped Freehand a little.** Against the scratch probe without it on 2026-12-06, Freehand's cost per run on Terra fell from $0.043 to $0.039 and its turns from 7.3 to 6.2.

A pass-rate verdict needs at least 6 of the 13 cases to come out differently, nearly all the same way: a gap of at least 15 points and usually far more, against the 3.9 points the paper found over pi pooled across its benchmarks.
So these cases can rule out a large pass-rate gap at each rung, not a small one; the cost intervals are tighter, ruling out a gap of more than about 20% either way on Terra and both Astra rungs (Luna's is wider, 0.65 to 1.18).

`evals/run --harness freehand` also ran every one of the 23 agent cases once on `cheap` (GPT-6 Luna at Freehand's default high effort): 17 passed, $0.1612 recorded, matching the balance drop to within $0.00001 (`evals/results/2026-12-06-spec-check-freehand-*`).

## Not measured

Claude models: Freehand's Claude provider needs the `anthropic` SDK in the image, which comes only if a GPT rung shows Freehand winning, and none did.
Terra at low, high, and xhigh, and Astra at xhigh: the search didn't need them, and xhigh isn't reachable in either harness.
The 10 older agent cases, which nearly every role passes, and single-call cases, which use no harness.
Interactive use, long sessions where Freehand's transcript pruning would matter (our cases take 5 to 10 turns on average), and its desktop and web apps.

## When to rerun

Rerunning these 13 cases with nothing changed would only repeat the tie, so rerun on an event, not on a schedule:

- A new model takes the `default` or `frontier` role: rerun its rung with the effort named, such as `experiments/run freehand-crossover --model <id>:medium`, since Freehand's own default is high (Terra medium at three repetitions cost $3.00 for both harnesses, Astra medium at two $9.31).
- Longer cases exist, such as the 40 frontier code cases that [spec PR #93](https://github.com/dijonkitchen/ageone/pull/93) proposes: those are where transcript pruning could matter, so run them with both harnesses on the frontier role.
- Freehand or pi ships a release that changes its prompt, tools, or context handling: bump the pin in [`harness/models.json`](../../harness/models.json) and rerun the `default` rung.
