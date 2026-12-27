# Sonal

Paste a YouTube video URL; get the comments' sentiment split, main themes with example comments, and a short summary citing comments.

```sh
export YOUTUBE_API_KEY=...      # YouTube Data API v3
export AI_GATEWAY_API_KEY=...   # the key for the gateway in harness/models.json
bun run src/cli.ts --serve      # http://localhost:3000
bun run src/cli.ts <url>        # the analysis as JSON
bun run src/eval.ts --append    # classifier accuracy vs the old word list
```

Results are cached per video in `.cache/`.
The page is served on this machine only, and analyzes only for its own page, since each analysis spends your YouTube quota and model credit.
From the repo root, `evals/run --harness direct --model default --case sonal-classify` runs the classifier's eval through the harness runner.
See the [stack decision](docs/decisions/2026-10-23-sonal-stack.md).
