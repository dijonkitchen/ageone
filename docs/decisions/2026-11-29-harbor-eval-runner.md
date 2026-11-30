# Decision Record 2026-11-29: Harbor Runs the Evals, and Our Cases, Costs, and Gate Stay Ours

## Status timeline

2026-11-29: Proposed by Claude, at JC's request
2026-11-29: Accepted by JC, who merged it ([#96](https://github.com/dijonkitchen/ageone/pull/96))
2026-11-30: Amended by Claude, while implementing [SPEC-2026-11-29-harbor-eval-runner](../../specs/SPEC-2026-11-29-harbor-eval-runner.md): single-call cases stay on this machine, since they run no tools; `evals/run` builds the images itself and Harbor runs them as prebuilt images; pi and Claude Code run as Harbor's own agents, with pi's privacy extension loaded from its own settings; and other Harbor agents get the gateway's list price when they report no cost.

## Objective Context

JC asked whether open-source tools already compare harnesses, models, and efforts, then chose "a more maintainable framework", as long as runs still record what the gateway actually billed and run this repo's own tasks.

`evals/run` does five jobs: it holds the cases, runs them (sandbox, harness install and invocation, timeouts, turn limits), records billed cost, keeps the results, and tests differences for significance.
Only the first and the last three are specific to this repo.
Running a coding agent in a sandbox is the same work for everyone, and it is where our code meets every harness's CLI flags, output format, and version changes.

### Simple, lovable, complete must haves

#### Functional

A maintained open-source runner runs our cases through pi, Claude Code, and any other harness it supports, at any model and effort, with each case in its own container.
Results lines, billed cost per passed task, `evals/report --compare --gate`, `make mlflow`, and the site work as before.

#### Non-functional

The agent can't read graders, reference solutions, earlier results, or the host's files.
Every request keeps the gateway's privacy settings.
No paid service is required; cloud sessions, CI, and JC's machine all run it.

### Nice to haves

#### Functional

Public benchmarks such as Terminal-Bench run through the same harness settings, for a larger outside check of a role.
Cloud sandboxes (Daytona, Modal, Vercel Sandbox) for large sweeps.

#### Non-functional

### Avoid out of scope runaway rabbit hole risks

#### Functional

Replacing the results format, the significance gate, or the MLflow viewer.
Harbor's hub, leaderboards, or hosted jobs.

#### Non-functional

## Decision

- **[Harbor](https://github.com/harbor-framework/harbor) runs every case** behind `evals/run` ([SPEC-2026-11-29-harbor-eval-runner](../../specs/SPEC-2026-11-29-harbor-eval-runner.md)).
  `evals/run` keeps its options, generates a Harbor task from each case, runs `harbor run`, and writes our results lines from the finished trials.
- **Cases stay in our format.**
  `case.json`, `setup.sh`, `check.sh`, and `reference*.sh` remain the source; the Harbor tasks are build output, never edited or committed.
- **Billed cost stays ours.**
  Harbor keeps each run's pi or Claude Code session, which holds the gateway's generation IDs, and `evals/run` looks them up as it does today; Harbor's own cost figure is the harness's list-price estimate and isn't recorded as billed.
- **Results, the gate, and the viewer don't change**: [Eval Results Stay in Git](2026-11-23-eval-results-and-mlflow.md) still holds.
  This record does take up, at JC's request, the rewrite of the runner around another framework that that record left out of scope.
- **pi stays the default harness** ([Vendor-Neutral AI Harness](2026-09-26-vendor-neutral-ai-harness.md)).

### High-level C4(context/container/component/code) diagram

```
evals/cases/<id>/ ──evals/run builds──> Harbor tasks (git-ignored) ──harbor run──> containers: agent, then grader
                                                                                   │
evals/results/*.jsonl (git) <──evals/run: billed cost by generation ID, statuses ──┘ trial results + sessions
        └──> evals/report [--compare --gate], make mlflow, site/build (unchanged)
```

### Choices and Tradeoffs/Risks

Checked 2026-11-29 against PyPI, npm, each project's README, and the source of Harbor 0.27.0 and agent-eval 3.0.0:

- **Harbor** (Apache-2.0, 0.27.0 on 2026-11-21, from the Terminal-Bench team, about 7,500 GitHub stars): about 50 agent adapters, including pi (`--thinking` off to max), Claude Code (effort), Codex, OpenCode, and Gemini CLI, any OpenAI- or Anthropic-compatible base URL, repeated attempts, and a task-by-agent grid viewer.
  Its task format has a slot for each part of ours: instruction, environment, tests that write a reward, an `oracle` solution, and a `nop` agent.
  Tests are uploaded after the agent finishes, optionally into a separate container.
  Job plugins (`on_job_end`) and custom agents (`--agent-import-path`) are its extension points.
- **[@vercel/agent-eval](https://github.com/vercel-labs/agent-eval)** (3.0.0 on 2026-11-07) runs pi, Claude Code, Codex, and OpenCode through the Vercel gateway and is Node, like our runner.
  Not chosen: the repo declares MIT but ships no license file, `earlyExit` defaults to stopping a case at its first pass, an LLM classifier deletes runs it judges infrastructure failures, and it is a much smaller project.
- **[Inspect](https://inspect.aisi.org.uk/) with [Inspect SWE](https://meridianlabs-ai.github.io/inspect_swe)** (MIT) wraps seven agents but not pi, and its bridge proxies every model call through Inspect's own providers; adopting it means rewriting cases as Inspect tasks.
- **Keeping our runner**: about 675 lines of `evals/run`, `lib/adapters.mjs`, and `lib/sandbox.mjs`, changed in 9 pull requests since October, 2 of them bug fixes ([#51](https://github.com/dijonkitchen/ageone/pull/51), [#69](https://github.com/dijonkitchen/ageone/pull/69)).
  It runs anywhere without containers, but it isn't isolation: the agent shares the host's filesystem, so nothing stops it from reading the real repo's graders by absolute path.
- **What the switch saves is modest with two harnesses and grows with each one added.**
  Billed cost, statuses, rep numbering, and results stay our code; sandboxing, harness installs and flags, timeouts, turn limits, and concurrency move to Harbor.
- **Containers are required.**
  Harbor has no mode that runs on the host.
  Docker works in our cloud sessions once `dockerd` is started (it isn't by default; checked 2026-11-29): an Ubuntu container reached the Vercel gateway and npm through the session proxy with host networking and the proxy's CA bundle.
  GitHub's Ubuntu runners have Docker.
- **The image must carry the tools the cases use** (Node, Git, Python, uv), which devenv pins today; the image pins them too, a second list to keep in step.
- **pi skips project settings in JSON mode unless told to trust the project** ([pi security docs](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/security.md)), and Harbor's pi adapter passes neither `--approve` nor our gateway extension.
  Without our configuration, runs would go out without zero data retention, the open-weight host allowlist, or web search, and nothing would fail.
- **Harbor moves fast**: 228 releases on PyPI since 0.1.0 on 2025-11-02, with nightly builds.
  It is pinned and updated weekly by Dependabot, and our code touches it only through task files, agent options, and its documented extension points.
- Harbor sends usage telemetry to PostHog unless `HARBOR_TELEMETRY=0`.

### Dependencies

Harbor (Python 3.12 or later) in a uv project at `evals/harbor`, locked like `evals/mlflow`; Docker.

### Interfaces

`evals/run` and its options, the results lines, and `evals/report` stay as they are.

## Key Results and retrospective feedback

Measured 2026-11-30 in a cloud session, on `cheap` (GPT-6 Luna through Vercel), at the same commit for both runners:

- **Parity through pi, every case 3 times.**
  Harbor passed 71.4% (60 of 84 runs, no infra errors) at $0.0068 per passed task, in 17m48s with `--concurrency 4`.
  The old runner passed 75.0% (63 of 84) at $0.0061, in 57m12s one run at a time.
  Paired by case, the difference is not significant (p = 0.51), and the cost per pass ratio is 0.90 [0.76, 1.08].
  Each run's billed cost matched the drop in Vercel's balance to the cent ($0.4103 and $0.3862).
  Median input tokens per case are the same; Harbor's mean is higher only because two cases varied widely between runs.
- **Claude Code, every agent case once:** 19 of the 22 graded runs passed, and one timed out.
  21 runs recorded `gateway` and one `gateway+list`, from the IDs in Claude Code's saved sessions.
  The first attempt failed to log in on all 23 cases, because Harbor replaces credentials passed as agent variables with what it resolves from its own `--base-url` and `--api-key-name`, which now carry them.
- **OpenCode 1.19.6, with only its version pinned:** 17 of 23 agent cases passed, against pi's 66.7% on the same cases (not significant, p = 0.55).
  At list price it cost $0.126, against $0.199 billed: Harbor drops the reasoning tokens OpenCode reports apart from its output, and the list has no zero data retention charge, so other agents' cost per pass reads low until they get a billed lookup.
- **Overhead:** about 3 seconds per run for the container, the grader upload, and teardown, so `--self-check` takes 1m27s against 28s before; next to agent runs of 30 seconds or more it is small, and `--concurrency` more than repays it.
- **Retrospective:** the mock model speaks only the OpenAI API, so the offline tests couldn't catch Claude Code's failed login; a one-case live check before each full run caught it for about a cent.
