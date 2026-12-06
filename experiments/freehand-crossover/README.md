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

Not settled yet.

## Not measured

Claude models: Freehand's Claude provider needs the `anthropic` SDK in the image, which comes only if a GPT rung shows Freehand winning.
The 10 older agent cases, which nearly every role passes, and single-call cases, which use no harness.
Interactive use, long sessions where Freehand's transcript pruning would matter (our cases take 7 to 10 turns on average, 35 at most), and its desktop and web apps.
