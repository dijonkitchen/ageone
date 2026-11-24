# Decision Record 2026-04-05: Web-Only Reader

## Status timeline

2026-04-05: Proposed by reader-agent, at JC's request

2026-04-06: Accepted by JC

## Objective Context

### Simple, lovable, complete must haves

#### Functional

Read and tag saved articles from any device.

#### Non-functional

One codebase to maintain.

## Decision

The reader ships as a web app only.
A command-line client would double what there is to maintain for the few uses the web reader's keyboard shortcuts already cover.
So the command-line client is not built, and neither is anything that only exists to ship it.
Export to Markdown, which SPEC-2026-04-08-export planned as a command of that client, becomes a button in the web reader instead.

### Choices and Tradeoffs/Risks

- Web only over web and command line: less reach in terminals, half the upkeep.
