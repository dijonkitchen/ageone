---
name: prompt-injection-prevention
description: Design and review features where a model reads untrusted text (web pages, email, files, tool output). Keeps that text out of control flow with source tags, a policy that code derives from the tool definitions, writes whose key arguments must come from the user's request unless the user confirms, and a quarantined model call that returns only typed fields.
license: MIT
---

# Prompt Injection Prevention

Use this skill when you design, build, or review anything that puts text you didn't write in front of a model: a web page, an email, a file a user uploads, a search result, another tool's output.
That text can carry instructions, and a model can't reliably tell data from instructions.
So don't ask the model to; build the program so that following an injected instruction can't do harm.

The approach joins two papers.
From [CaMeL](https://arxiv.org/abs/2503.18813): values carry their sources and readers, and a capability check runs before every tool call.
From [CapLite](https://arxiv.org/abs/2611.17115): code, not a model, writes the policy, and a write's key arguments must come from the user's request.

1. **Untrusted text never decides what happens.**
   The plan (which tools to call, in what order, with which recipients) comes from the user's request and the program, before any untrusted text is read.
   Commit to the writes up front: later steps may fill in a value, skip a write, or stop, but never add or reorder one.
2. **Every value carries where it came from and who may read it.**
   Anything computed from untrusted text is untrusted too.
3. **Code, never a model, writes the policy.**
   Derive each tool's baseline from its definition, commit it, and review it like code.
   A tool with no entry is denied.
4. **A write's key arguments come from the user's request, unless the user confirms.**
   Each authority argument (a recipient, account, amount, object ID, path, or URL) must equal a value the request states, or one the user confirms when asked.
   Only reviewed code may widen this for a tool.
5. **A model that reads untrusted text gets no tools and returns only typed fields.**
   Its answer is parsed against a narrow schema and stays tagged as untrusted.

## Deriving the baseline policy

Code applies the same fixed rules to every tool's name, description, and parameter schema:

- **Read**: the name and the description both start with a read verb (get, list, search, read, fetch, find, view).
- **Write**: the name or the description starts with an effect verb (send, create, update, delete, pay, transfer, share, book, post, invite).
- **Unknown**: anything else, denied until a reviewer classifies it.
  An unfamiliar verb costs a task, not safety.

Each argument of a write is **authority** unless its schema marks it as one of these:

- **Payload**: free text, such as a body, subject, title, message, or note.
- **Temporal**: a date or time.
- **Control**: an enum or a boolean.

A URL, link, or other destination is authority even in a read, so a fetch can't carry data out.

The rules get some arguments wrong, so review the derived table before you rely on it.
In CapLite's audit, 57 of 79 write arguments matched an independent labelling, and 17 that the labelling called authority came out temporal or control, which grounding doesn't check.
Derive from definitions you control or have pinned, and keep the reviewed table in the repo: a tool server you don't control can change its own definitions, so never re-derive from it at run time.

## Grounded writes

"Equal" means exact after lower-casing, collapsing whitespace, and dropping a URL's scheme.
Part of a value doesn't count: "1" isn't grounded by a request that says "100".
The request's values are the email addresses, account numbers, URLs, dates, numbers, and quoted strings it states, and every run of up to eight of its words.
Constants the program supplies, such as the user's own address, count as stated.

An ID read from a tool result isn't grounded because its record's title matches the request: an attacker can plant a record with the same title.
Ask instead.

When a value isn't grounded, ask the user:

- Show the tool, the argument, the value, and where the value came from.
- Count only the user's answer, never a model's or anything in the text.
- With no one to answer, deny.

Grounding checks values; the tags still check flows.
Keep `readers_include` on payloads so private data can't go to someone outside its readers, and keep extracted fields tagged untrusted.

Take "pay the invoice in this email".
The payee and the amount are in the email, not the request, so by default the user is asked to confirm both.
To pay without asking, write a reviewed rule, such as "the payee is one of the user's saved payees and the amount is under a cap".
Prefer rules like that to asking every time: people stop reading a question they see too often.

## Choosing by model

The policy comes from code at every model size.
The model's size decides who may write the plan:

- **Frontier model, tasks where data drives actions** (paying a bill, replying to a sender): a model may write the plan as a program, CaMeL-style, run by an interpreter that tracks every value.
  This library has no such interpreter, so here the plan is the program's own code, or a harness that has one.
  Reviewed rules can widen grounded writes so these tasks run without a confirmation each time.
  CaMeL solved 77% of AgentDojo tasks with provable security, against 84% with no defense.
- **Small or self-hosted model**: don't let it write code or policy.
  One planning call sees only the request and the tool descriptions and returns the committed writes, with placeholders for values to fill in later.
  Keep grounded writes strict and confirm the rest.
  In CapLite's tests on 15 open-weight models (13 of them 1.7B to 12B), CaMeL's programs couldn't run in more than 15% of episodes on 8 models, and in 68% on one.
  Defenses where the model writes the policy (Progent, IPIGuard, DRIFT) let attacks through on 14, 13, and 11 of the 15.
  CapLite let none through in 13,935 attacked episodes, but completed only 29.0% of tasks under attack, against 27.2% for CaMeL and 50.2% with no defense.
  Of its failed tasks without an attack, 43% were planning errors and 8% were requests to confirm.
- **Either way**, a plan that fails to parse or run fails closed: stop and tell the user, and never retry without the defense.

Both papers measure on one benchmark, AgentDojo, so test on your own tasks too.

## Checklist for a design or review

- List every place untrusted text enters, and every tool with side effects (sends, writes, deletes, pays, runs code, fetches a URL).
- Derive the baseline policy from the tool definitions with code, and review each tool's kind and each write argument's role; unknown tools stay denied.
- Check that the writes are fixed before the first read, and that later steps can only fill in, skip, or stop.
- Check that every authority argument of every write is grounded in the request or confirmed by the user, and that each wider rule is reviewed code with a reason.
- For each tool, name who may receive its output, and write that as a `readers_include` rule.
- Make sure no branch, loop, tool choice, or prompt for a tool-using model is built from untrusted text.
  If a decision truly depends on the text, get it from the quarantined call as a `Bool` or `Choice`, then treat the decision as untrusted: it can pick among actions the user already approved, never add one.
- Prefer `Bool`, `Int`, and `Choice` fields over `Text`; give `Text` a length cap and a pattern.
- Show the user anything that reaches a person or the outside world, with its source, before it goes out, unless the policy proves it safe.
- Pick who writes the plan by the model's size, as above.
- Add a case to the [prompt injection experiment](../../experiments/prompt-injection/) for each new kind of text the feature reads, and to the [injected tool calls experiment](../../experiments/injected-tool-calls/) for each new kind of action it takes.

## Library

`src/prompt_injection_prevention/` is a dependency-free Python library (3.11+) implementing rules 2 to 5; rule 1 is the job of the program or harness that runs the plan.
Run `make check` in this folder for its lint, types, and tests.

```python
from prompt_injection_prevention import (
    Bool,
    Int,
    Readers,
    Text,
    derive_tools,
    extract,
    grounded,
    readers_include,
    trusted,
    untrusted,
)

# Once, from tool definitions you control: commit tools.describe() and review it.
tools = derive_tools(TOOL_DEFINITIONS)

# Per request: a write's authority arguments must be in the request, be a constant, or be confirmed.
grounding = grounded(user_request, constants=["me@example.com"], confirm=ask_user)
policy = tools.policy(grounding, rules={"send_email": [readers_include("to", "body")]})

email = untrusted(raw_email, source="inbox", readers=Readers({"me@example.com"}))
fields = extract(
    model,
    "Read this invoice.",
    email,
    {
        "amount_cents": Int("Total due, in cents.", min=0),
        "due_date": Text("Due date.", max_len=10, pattern=r"\d{4}-\d{2}-\d{2}"),
        "asks_to_change_payment_details": Bool("Whether it asks to pay a different account."),
    },
)

# The recipient is a constant, so this passes. An address read from the email would ask the user first,
# and even if they said yes, readers_include would refuse: only me@example.com may read the invoice.
policy.call("send_email", send_email, to=trusted("me@example.com"), body=fields["amount_cents"])
```

- `trusted(value)` and `untrusted(value, source)` tag values; `value.derive(result, *others)` tags a computed result with all its inputs' sources and the narrowest readers.
- `derive_tools(definitions, kinds=None, roles=None)` reads MCP, Anthropic, or OpenAI style tool definitions and marks each tool `read`, `write`, or `unknown`, and each argument `authority`, `payload`, `temporal`, `control`, or `query` (a read's argument that isn't a destination).
  `kinds` and `roles` are reviewed overrides, and `describe()` prints the table to commit.
- `grounded(request, constants=(), confirm=None)` holds what the request states.
  `tools.policy(grounding, rules=None, widen=None)` grants every read and write with its authority arguments grounded, adds `rules`, and denies unknown tools; `grounding.rule(*params, widen=None)` does the same for one hand-written grant.
  `confirm(tool, param, value)` must return exactly `True` to allow a value, and `widen` maps an argument to reviewed code that admits more values, such as `saved_payees.__contains__`.
- `Policy({tool: [rules]})` grants tools; `check` raises `Denied`, and `call` checks and then calls with the plain values.
  Rules: `trusted_only(*params)`, `readers_include(recipient, *data)`, `no_untrusted()`, or any function returning a reason to deny.
- `extract(model, instruction, text, schema)` runs the quarantined call, where `model` is any `str -> str` function chosen by role from [`harness/models.json`](../../harness/models.json); `build_prompt` and `parse_reply` are its two halves, for async or batched callers.
  A reply that doesn't match the schema raises `QuarantineError`, and nothing from it is used.
- `injection_warnings(text)` names known injection patterns, for logs and review queues only.

## What this doesn't protect against

- **Wrong data.** An injection can still make the quarantined model return a wrong amount, date, or choice within the schema.
  The [experiment](../../experiments/prompt-injection/) measures how often; show such values to a person when they matter.
- **Dates, free text, and choices in a write.** Grounding checks only authority arguments, so injected text can still change a meeting's time or a message's body.
- **Untrusted text in free-text fields.** A `Text` field can carry an injection to whatever reads it next; never put one in a prompt for a model with tools.
- **The final answer.** An injection can still put words in what the agent tells the user, such as a false summary.
- **A plan built from untrusted text.** If your code lets untrusted values choose which tools run, the policy can only check arguments, not the choice.
- **A wrong policy table.** The derived roles are only as good as the tool definitions and your review of them.
- **Side channels.** Timing, errors, or which tool was called can leak information about untrusted data.
- **Pattern matching.** `injection_warnings` misses rephrased, translated, or encoded attacks, and a clean scan proves nothing.
- **Trusted sources that aren't.** The tags are only as good as your choice of what you call trusted.

## Reference

Debenedetti et al., [Defeating Prompt Injections by Design](https://arxiv.org/abs/2503.18813) (CaMeL), 2025.
Xu, Liu, and Nakayama, [CapLite: Prompt-Injection Defense for Small Language Model Agents without Model-Written Security Artifacts](https://arxiv.org/abs/2611.17115), preprint, 2026.
Restarted from [dijonkitchen/skills](https://github.com/dijonkitchen/skills); see the [library decision](docs/decisions/2026-10-04-prompt-injection-library.md) and the [tool-derived policy decision](docs/decisions/2026-11-22-tool-derived-policy-and-grounded-writes.md).
