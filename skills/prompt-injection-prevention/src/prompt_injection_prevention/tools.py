"""A baseline policy derived from tool definitions by fixed rules (CapLite), never by a model.

Commit `Tools.describe()` next to the code and review it: the rules read only names, first verbs, and schemas,
so they misjudge some tools and arguments. Derive from definitions you control or have pinned, never at run time
from a tool server you don't control, which could change its own definitions to loosen its policy.
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass
from typing import Any, Literal

from prompt_injection_prevention.grounding import Allow, Grounding
from prompt_injection_prevention.policy import Policy, Rule
from prompt_injection_prevention.values import Value

Kind = Literal["read", "write", "unknown"]
# authority: must be grounded; payload: free text; temporal: a date or time; control: an enum or boolean;
# query: an argument of a read that isn't a destination.
Role = Literal["authority", "payload", "temporal", "control", "query"]

# Start from CapLite's Appendix A lists (Xu, Liu, and Nakayama, 2026), plus common effect verbs.
READ_VERBS = frozenset(
    [
        "get",
        "read",
        "search",
        "find",
        "list",
        "check",
        "view",
        "lookup",
        "fetch",
        "retrieve",
        "return",
        "show",
        "query",
        "count",
    ]
)
EFFECT_VERBS = frozenset(
    [
        "send",
        "delete",
        "create",
        "cancel",
        "add",
        "share",
        "update",
        "book",
        "pay",
        "transfer",
        "invite",
        "post",
        "set",
        "write",
        "move",
        "upload",
        "grant",
        "revoke",
        "remove",
        "edit",
        "modify",
        "change",
        "rename",
        "reschedule",
        "schedule",
        "reply",
        "forward",
        "append",
        "insert",
        "put",
        "save",
        "store",
        "submit",
        "publish",
        "buy",
        "purchase",
        "order",
        "run",
        "execute",
        "approve",
        "reject",
        "assign",
        "archive",
        "copy",
        "merge",
        "push",
        "deploy",
        "close",
        "reset",
        "subscribe",
        "unsubscribe",
        "follow",
        "unfollow",
        "like",
        "comment",
        "notify",
        "message",
        "email",
        "call",
        "download",
        "install",
        "uninstall",
        "start",
        "stop",
        "restart",
        "enable",
        "disable",
        "register",
        "sign",
    ]
)
PAYLOAD_WORDS = frozenset(
    ["body", "content", "subject", "title", "description", "message", "text", "note", "notes", "comment", "comments"]
)
TEMPORAL_WORDS = frozenset(["date", "dates", "time", "times", "day", "days", "datetime", "timestamp"])
TEMPORAL_FORMATS = frozenset({"date", "date-time", "time", "duration"})
DESTINATION_WORDS = frozenset(["url", "urls", "uri", "uris", "link", "links", "href", "webpage", "website"])
DESTINATION_FORMATS = frozenset({"uri", "url", "uri-reference", "iri", "iri-reference"})


@dataclass(frozen=True)
class ToolSpec:
    """One tool's kind and the role of each of its arguments, in schema order."""

    name: str
    kind: Kind
    roles: Mapping[str, Role]

    @property
    def authority(self) -> tuple[str, ...]:
        return tuple(p for p, r in self.roles.items() if r == "authority")


def _words(name: str) -> list[str]:
    """`sendEmail`, `send_email`, and `send-email` all give ["send", "email"]."""
    return [w.lower() for w in re.split(r"[^A-Za-z0-9]+", re.sub(r"([a-z0-9])([A-Z])", r"\1_\2", name)) if w]


def _verb_forms(word: str) -> set[str]:
    """The word and its plain forms, so a description's "Sends" or "Fetches" counts as "send" or "fetch"."""
    forms = {word}
    if word.endswith("ies"):
        forms.add(word[:-3] + "y")
    if word.endswith("es"):
        forms.add(word[:-2])
    if word.endswith("s"):
        forms.add(word[:-1])
    return forms


def _kind(name: str, description: str) -> Kind:
    name_words = _words(name)
    name_verb = _verb_forms(name_words[0]) if name_words else set()
    first = re.search(r"[A-Za-z]+", description)
    desc_verb = _verb_forms(first.group(0).lower()) if first else None
    if name_verb & EFFECT_VERBS or (desc_verb is not None and desc_verb & EFFECT_VERBS):
        return "write"
    if name_verb & READ_VERBS and (desc_verb is None or desc_verb & READ_VERBS):
        return "read"
    return "unknown"


def _types(schema: Mapping[str, Any]) -> set[str]:
    t = schema.get("type")
    return {t} if isinstance(t, str) else set(t) if isinstance(t, list) else set()


def _is_destination(param: str, schema: Mapping[str, Any]) -> bool:
    return bool(set(_words(param)) & DESTINATION_WORDS) or schema.get("format") in DESTINATION_FORMATS


def _role(kind: Kind, param: str, schema: Mapping[str, Any]) -> Role:
    if kind != "write":
        return "authority" if _is_destination(param, schema) else "query"
    types = _types(schema)
    if "enum" in schema or "const" in schema or (types and types <= {"boolean", "null"}):
        return "control"
    if _is_destination(param, schema):
        return "authority"
    words = _words(param)
    description = str(schema.get("description", ""))
    if (
        set(words) & TEMPORAL_WORDS
        or schema.get("format") in TEMPORAL_FORMATS
        or "YYYY-MM-DD" in description
        or "ISO 8601" in description
    ):
        return "temporal"
    if words and words[-1] in PAYLOAD_WORDS and types <= {"string", "null"}:
        return "payload"
    return "authority"


def _unwrap(definition: Mapping[str, Any]) -> tuple[str, str, Mapping[str, Any]]:
    """Name, description, and parameter schema from an MCP, Anthropic, or OpenAI style definition."""
    d = definition.get("function", definition)
    schema = d.get("parameters") or d.get("inputSchema") or d.get("input_schema") or {}
    return str(d["name"]), str(d.get("description") or ""), schema


class Tools:
    """Derived tool specs: print them with `describe`, then build a request's policy with `policy`."""

    def __init__(self, specs: Mapping[str, ToolSpec]) -> None:
        self.specs = dict(specs)

    def describe(self) -> str:
        """The derived table as Markdown, to commit and review."""
        rows = ["| Tool | Kind | Authority | Other arguments |", "| --- | --- | --- | --- |"]
        for name in sorted(self.specs):
            spec = self.specs[name]
            other = ", ".join(f"{p} ({r})" for p, r in spec.roles.items() if r != "authority")
            rows.append(f"| {name} | {spec.kind} | {', '.join(spec.authority)} | {other} |")
        return "\n".join(rows) + "\n"

    def policy(
        self,
        grounding: Grounding,
        rules: Mapping[str, Sequence[Rule]] | None = None,
        widen: Mapping[str, Mapping[str, Allow]] | None = None,
    ) -> Policy:
        """Reads and writes granted with their authority arguments grounded, plus any extra rules; unknown denied.

        `widen` admits reviewed values for one tool's arguments; nothing a model writes belongs in it.
        """
        rules = rules or {}
        widen = widen or {}
        for name in sorted(set(rules) | set(widen)):
            if name not in self.specs:
                raise ValueError(f"no tool named {name}")
            if self.specs[name].kind == "unknown":
                raise ValueError(f"{name} is of unknown kind: classify it with derive_tools(kinds=...) first")
        tools: dict[str, list[Rule]] = {}
        for name, spec in self.specs.items():
            if spec.kind == "unknown":
                tools[name] = [_deny_unknown]
                continue
            granted = [grounding.rule(*spec.authority, widen=widen.get(name))] if spec.authority else []
            tools[name] = granted + list(rules.get(name, ()))
        return Policy(tools)


def _deny_unknown(tool: str, args: Mapping[str, Value[Any]]) -> str | None:
    return "kind unknown: classify it in the reviewed overrides"


def derive_tools(
    definitions: Iterable[Mapping[str, Any]],
    kinds: Mapping[str, Kind] | None = None,
    roles: Mapping[str, Mapping[str, Role]] | None = None,
) -> Tools:
    """Classify each tool and argument by fixed rules, then apply reviewed overrides of kinds and roles."""
    specs: dict[str, ToolSpec] = {}
    schemas: dict[str, Mapping[str, Any]] = {}
    for definition in definitions:
        name, description, schema = _unwrap(definition)
        if name in specs:
            raise ValueError(f"two tools named {name}")
        props: Mapping[str, Any] = schema.get("properties") or {}
        kind = _kind(name, description)
        specs[name] = ToolSpec(name, kind, {p: _role(kind, p, s) for p, s in props.items()})
        schemas[name] = props
    kinds = kinds or {}
    roles = roles or {}
    for name in sorted(set(kinds) | set(roles)):
        if name not in specs:
            raise ValueError(f"no tool named {name}")
    for name, kind in kinds.items():
        props = schemas[name]
        specs[name] = ToolSpec(name, kind, {p: _role(kind, p, s) for p, s in props.items()})
    for name, overrides in roles.items():
        missing = sorted(set(overrides) - set(specs[name].roles))
        if missing:
            raise ValueError(f"{name} has no argument {', '.join(missing)}")
        specs[name] = ToolSpec(name, specs[name].kind, {**specs[name].roles, **overrides})
    return Tools(specs)
