# Harnesses

## Question

Which harness completes this repo's own tasks best for the cost: pi or Claude Code?
The [Vendor-Neutral AI Harness](../../docs/decisions/2026-09-26-vendor-neutral-ai-harness.md) record chose pi for being small, scriptable, and vendor neutral; this experiment measures what that choice costs or saves on our tasks.

## Setup

Both harnesses run every case in [`evals/cases`](../../evals/cases) with the same models, reached through the same gateway, in the same fresh sandbox per case.
pi runs with its four tools plus the pinned web search extension; Claude Code runs with its own built-in tools.
Direct cases run with tools turned off in both.

## Conclusion

pi, as the [Vendor-Neutral AI Harness](../../docs/decisions/2026-09-26-vendor-neutral-ai-harness.md) record chose: it passes as often as Claude Code and costs 40% as much per passed task.
Run 2026-11-23 on GPT-6 Luna and Claude Haiku 5.5 through Vercel with zero data retention, all 13 cases three times in each harness: 156 runs, $0.78 recorded.

- **Pass rate:** no difference.
  pi passed 97% on Luna and 92% on Haiku 5.5; Claude Code 95% and 87%, with every repetition range overlapping.
  Over the 26 model and case pairs pi did better on 4 and worse on 2 (sign-flip p = 0.54).
  pi's misses were Haiku 5.5 leaving `updated_at` unchanged in `claim-next-spec` every time and Luna once in `amend-conventions`; Claude Code's 7 misses were spread over four cases, three of them in `semantic-line-breaks`, which pi never failed.
- **Cost:** pi cost 0.41 times as much per passed task (95% interval 0.36 to 0.46): $0.0026 against $0.0062 on Luna and $0.0038 against $0.0093 on Haiku 5.5, the same ratio on both models.
  Claude Code reads 3.5 times the input tokens per task (176,000 against 50,000 on average, mostly cache reads: its first call sends about 13,000 tokens of system prompt and tool definitions, against 1,900 for pi), and on Luna takes twice the turns (9.6 against 4.6).
- **Time:** about the same, 29 to 31 seconds a task for pi and 33 to 36 for Claude Code.

Claude Code's cost is what Vercel billed for the responses in its stream, with every call pinned to the requested model; its six web runs add list price for the page summaries WebFetch makes outside the stream (`gateway+list`).
Vercel's balance fell $0.58 during the Claude Code runs against $0.55 recorded, so if anything Claude Code costs slightly more than shown.
Two earlier tries the same day were dropped: the first let agents read `experiments/*/results/` from their sandboxes, and in the second Claude Code sent its Explore subagent to Opus 5.5; the runner now prevents both.

## Not measured

OpenCode, which is next once it has an adapter.
Interactive use, IDE integration, and tasks longer than one prompt.
Claude Code's web search goes through Anthropic's server-side tool, which a gateway may not pass through for every model, so the web case measures each harness's web access as shipped.
