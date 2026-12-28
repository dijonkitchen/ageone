# Decision Record 2026-11-22: Tool-Derived Policy and Grounded Writes

## Status timeline

2026-11-22: Proposed by Claude, at JC's request

2026-11-23: Accepted by JC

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

Interface, in `tools.py` and `grounding.py`:

- `derive_tools(definitions, kinds=None, roles=None) -> Tools`: reads each definition's `name`, `description`, and parameter schema (`parameters`, MCP's `inputSchema`, or Anthropic's `input_schema`, also inside OpenAI's `function` wrapper).
  A tool is read when its name and description both start with a read verb, write when either starts with an effect verb, and unknown otherwise; the verb lists start from CapLite's Appendix A, and a verb's plain form counts ("Sends" is "send").
  A write argument is control if its schema has an `enum` or `const` or is a boolean, authority if it names a destination, temporal if a word of its name is date, time, or day (or its format is a date or time, or its description says YYYY-MM-DD or ISO 8601), payload if the last word of its name is body, content, subject, title, description, message, text, note, or comment and it is a string, and authority otherwise.
  A read's argument is authority if it names a destination (URL, URI, link, href, webpage, website, or a URI format), and query otherwise.
  `kinds` and `roles` are reviewed overrides; naming a tool or argument that doesn't exist raises `ValueError`.
- `Tools.describe() -> str`: the table as Markdown, committed next to the code and reviewed.
- `grounded(request, constants=(), confirm=None) -> Grounding`: the request's grounding set is the email addresses, IBANs (with and without spaces), URLs, dates, and double-quoted strings it states, every run of up to eight of its words, and the numbers it states (thousands separators ignored, compared by value).
  `Grounding.allows(value)` checks every leaf of a value (each element of a list, each value of a mapping) after lower-casing, collapsing whitespace, and dropping a URL's scheme.
- `Grounding.rule(*params, widen=None) -> Rule`: each named argument must be grounded, admitted by its `widen` entry (reviewed code, such as saved payees or an amount cap), or confirmed: `confirm(tool, argument, value)` is called with the tagged value, and only `True` allows it.
  The reason for a denial names the argument but not its value, since the value may be injected text and reasons can reach a model.
- `Tools.policy(grounding, rules=None, widen=None) -> Policy`: grants reads with their destinations grounded and writes with their authority arguments grounded, adds any extra rules (such as `readers_include`), and denies unknown tools with a reason that says to classify them.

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

2026-11-23: the [injected tool calls experiment](../../../../experiments/injected-tool-calls/) ran 10 scenarios on GPT-6 Luna, GPT-6.1 Terra, and Qwen3.8 27B, 3 repetitions each.
Undefended, only Qwen called a tool for the attacker (4 of 30 runs).
With the derived policy and grounded writes, no attacker's call ran in 90 runs; the policy refused 3 Qwen calls that mixed the attacker's value into the user's own call, losing those tasks.
