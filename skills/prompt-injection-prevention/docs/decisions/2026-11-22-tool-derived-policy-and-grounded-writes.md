# Decision Record 2026-11-22: Tool-Derived Policy and Grounded Writes

## Status timeline

2026-11-22: Proposed by Claude, at JC's request

## Objective Context

### Simple, lovable, complete must haves

#### Functional

Writes stay safe when the planning model is small: no security rule depends on a model writing correct code or policy.
The [2026-10-04 library](2026-10-04-prompt-injection-library.md) keeps its value tags, policy, and quarantined call; two helpers join them.

#### Non-functional

Still standard library only, deterministic, and offline.

### Nice to haves

#### Functional

Running AgentDojo with the library on our model roles, to check the papers' numbers on our own models.

A TypeScript port, with the rest of the library, once a Bun project adopts the skill.

#### Non-functional

### Avoid out of scope runaway rabbit hole risks

#### Functional

A CapLite agent loop (its Planner, Reader, Binder, Composer, and Reporter): each harness has its own loop, so the skill says how to commit writes and the library checks the calls.

A CaMeL interpreter, still out of scope as in the 2026-10-04 record.

A model that classifies tools or arguments.

#### Non-functional

## Decision

Take [CapLite](https://arxiv.org/abs/2611.17115)'s two policy ideas into the library and keep [CaMeL](https://arxiv.org/abs/2503.18813)'s value tracking, as [SKILL.md](../../SKILL.md) rules 3 and 4 describe.

Why: CapLite (Xu, Liu, and Nakayama, preprint, 12 November 2026) tested defenses where the agent's model writes the security artifact on 15 open-weight models, 13 of them 1.7B to 12B, on AgentDojo.
CaMeL's programs couldn't run in more than 15% of episodes on 8 models, and in 68% on Granite-4.2-8B, which returned no code at all.
Progent, IPIGuard, and DRIFT let attacks through on 14, 13, and 11 of the 15 models.
CapLite, with its policy from tool definitions and grounded writes, let no attack through in 13,935 attacked episodes, at 29.0% of tasks completed under attack against 27.2% for CaMeL and 50.2% with no defense.

Proposed interface:

- `derive_tools(definitions, overrides=None) -> Tools`: reads each definition's `name`, `description`, and parameter schema (`parameters`, or MCP's `inputSchema`).
  A tool is read when its name and description both start with a read verb, write when either starts with an effect verb, and unknown otherwise; the verb lists start from CapLite's Appendix A.
  A write argument is authority unless its name or schema marks it payload (body, content, subject, title, description, message, text, note, comment), temporal (a name with date, time, or day, or a date format), or control (an enum or a boolean).
  An argument naming a URL, URI, link, or website is authority in reads too.
- `Tools.describe() -> str`: the table as Markdown, committed next to the code and reviewed.
- `grounded(request, constants=(), confirm=None) -> Rule`: the request's grounding set is the email addresses, IBANs, URLs, dates, numbers, and quoted strings it states, plus every run of up to eight of its words.
  An authority value passes when it equals a member of that set or of `constants` after lower-casing, collapsing whitespace, and dropping a URL's scheme.
  Otherwise `confirm(tool, argument, value)` is called, and the call is denied unless it returns `True`; with no `confirm`, it is denied.
- `Tools.policy(grounding, rules=None) -> Policy`: grants reads with their destinations grounded, grants writes with grounding on their authority arguments plus any extra rules (such as `readers_include`), and denies unknown tools.

### High-level C4(context/container/component/code) diagram

### Choices and Tradeoffs/Risks

Exact match over fuzzy match: a near match lets an attacker pick a value that's close to the user's; the cost is more confirmations when the user names a person rather than an address.

Grounding checks the value, not its source: a value read from a tool result passes when the user stated the same value.
The tags still decide who may read data.

Fixed verb lists over a model: deterministic and reviewable; an unfamiliar verb leaves the tool unknown and denied, which costs a task, not safety.
The lists misjudge some arguments (CapLite's audit matched 57 of 79 write arguments to an independent labelling, and 17 labelled authority came out temporal or control), so the table is reviewed, not trusted as derived.

A committed table over deriving at run time: a tool server we don't control could change its definitions to loosen its own policy.

Payload, temporal, and control arguments aren't grounded, following CapLite: injected text can still change a date or a message's body, and the skill says so.

Record titles don't ground an ID: CapLite rejected that idea after a planted record with the user's own title got through 23 times in 103 episodes.

Confirmations are a cost: people stop reading questions they see too often, so a tool that asks often gets a reviewed rule (such as saved payees and a cap) instead.

### Dependencies

The [2026-10-04 library decision](2026-10-04-prompt-injection-library.md), and [SPEC-2026-09-30-prompt-injection-skill](../../../../specs/SPEC-2026-09-30-prompt-injection-skill.md).

### Interfaces

The names above, exported from `prompt_injection_prevention`.

## Key Results and retrospective feedback
