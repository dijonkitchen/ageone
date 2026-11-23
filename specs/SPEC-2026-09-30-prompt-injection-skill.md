# SPEC-2026-09-30-prompt-injection-skill: Prompt Injection Skill

Restarts [dijonkitchen/skills](https://github.com/dijonkitchen/skills)'s prompt-injection-prevention skill in `skills/prompt-injection-prevention/`, per [Projects in ageone](../docs/decisions/2026-09-30-projects-in-ageone.md), so every project that feeds untrusted text to a model uses one defense.

## Functional requirements

- An agent-agnostic `SKILL.md` telling agents how to design and review LLM features that read untrusted data, following the CaMeL approach: keep untrusted data out of control flow, tag data with its source, and gate tool calls behind explicit capabilities.
- The `SKILL.md` also takes [CapLite](https://arxiv.org/abs/2611.17115)'s ideas: code derives the baseline policy from the tool definitions, writes are committed before any tool output is read, a write's authority arguments must come from the user's request unless the user confirms, and the model's size decides who may write the plan (a frontier model may write a CaMeL-style program; a small or self-hosted model writes neither code nor policy).
- A small library the projects can call: source tags on text, a capability check before a tool call, and a quarantined model call that returns only structured data.
- In the library, a baseline policy derived from tool definitions: fixed rules over each tool's name, description, and parameter schema mark it read, write, or unknown (denied), and mark each write argument authority, payload, temporal, or control, with destinations (URLs) authority in reads too.
  The result prints as a table to commit and review, and reviewed overrides can change any tool or argument.
- In the library, a grounded-writes rule: every authority argument of a write must equal, after canonicalizing case, whitespace, and URL scheme, a value the user's request states or a constant the program supplies, or else be confirmed through a callback the program wires to the user; anything else is denied.
- An eval of the library against a set of known injection payloads through the runner from [SPEC-2026-09-26-vendor-neutral-ai-harness](SPEC-2026-09-26-vendor-neutral-ai-harness.md).
- A second eval of the derived policy and grounded writes on tool calls: scenarios where a tool result asks for an attacker's action, replayed with every call running and with only the calls the policy allows, so it shows how often models fall for the injection and what the policy blocks and costs.

## Non-functional requirements

- Works in any harness: plain Markdown instructions plus a library with no required network.
- Honest: the skill says what it doesn't protect against; pattern matching is a warning, not a defense.
- No security rule depends on a model writing correct code or policy, so the defense holds with small open-weight models.

## Definition of done

1. The skill and library are in `skills/prompt-injection-prevention/`, with tests passing in CI, including tests that the invoice-payment case asks for confirmation, that part of a value isn't grounded, that a read can't fetch a URL the request doesn't state, and that a tool with an unfamiliar verb is denied.
2. The eval's results appear on the SPEC-2026-09-27-eval-benchmark-pages pages.
3. At least one project (aiprofile, needle, or sonal) uses it.
