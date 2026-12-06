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

Not settled across the ladder: the one rung run so far, Terra at medium effort (the `default` role), is a tie, and the search stopped there before the Astra rungs, which need a Vercel top-up.

| Rung | pi pass rate | Freehand pass rate | Cases that differ | Cost per pass, pi / Freehand | Ratio [95% CI] | Verdict |
|---|---|---|---|---|---|---|
| Terra medium (`default`) | 85% (33 of 39) | 87% (34 of 39) | 1 | $0.0455 / $0.0442 | 0.97 [0.87, 1.07] | tie |

Run 2026-12-06 at commit d451bd6, 13 cases three times in each harness: 78 runs, $3.00 recorded, which is the drop in Vercel's balance to the cent ($3.004945 recorded, $3.004944 dropped).
Only `finish-and-claim-next` came out differently (pi 0 of 3, Freehand 1 of 3), far from the 6 differing cases a significant pass-rate result needs, and the cost interval rules out Freehand being more than 13% cheaper or 7% dearer per pass.

- **Why the cost ties although Freehand reads 28% fewer tokens.**
  Freehand took 6.2 turns a task against pi's 7.9 and sent 99,000 input tokens against 138,000, but every turn re-sends the conversation so far, and what is re-sent is a cache read, which Terra prices at 5% of fresh input ($0.05 against $1 per million tokens).
  Fewer turns therefore cut only the cheap part: pi's extra 41,000 cache reads a task cost about $0.002.
  Freehand gives that back on fresh input, which it reads in bigger pieces through its one bash tool (19,100 uncached tokens a task against 16,900; one `fix-moved-links` call read 21,700 new tokens at once), and fresh input plus output make up 82% (pi) to 88% (Freehand) of the bill at list price.
  The $0.002 each way cancels, and both came to $0.0385 a run.
- **Its main idea never fired.** In none of the 39 runs did Freehand prune its own transcript (no call's prompt was shorter than the one before), as its paper also found for short tasks; our cases take 7 to 10 turns.
  So what was measured is its short prompt and single tool, not context editing.
- **Prompt caching works through its Harbor adapter.** The adapter turns off OpenAI's `prompt_cache_key` for benchmark runs, but on Vercel every later call read the whole previous prompt from the cache (0 of 203 missed it).
- **`AGENTS.md` up front helped Freehand a little.** Against the scratch probe without it earlier the same day, Freehand's cost per run fell from $0.043 to $0.039 and its turns from 7.3 to 6.2, since it no longer spends a turn reading the file; pi moved too (79% to 85%), so part of this is day-to-day noise.

The same arithmetic holds on Astra, whose cache reads are also 5% of its input price, so on tasks this short the next rungs are likely to tie on cost too.
A pass-rate verdict needs at least 6 of the 13 cases to come out differently, nearly all the same way: a gap of at least 15 points and usually far more, against the 3.9 points the paper found over pi pooled across its benchmarks.

`evals/run --harness freehand` also ran every one of the 23 agent cases once on `cheap` (GPT-6 Luna at Freehand's default high effort): 17 passed, $0.1612 recorded, matching the balance drop to within $0.00001 (`evals/results/2026-12-06-spec-check-freehand-*`).

## Not measured

Claude models: Freehand's Claude provider needs the `anthropic` SDK in the image, which comes only if a GPT rung shows Freehand winning.
The 10 older agent cases, which nearly every role passes, and single-call cases, which use no harness.
Interactive use, long sessions where Freehand's transcript pruning would matter (our cases take 7 to 10 turns on average, 35 at most), and its desktop and web apps.
