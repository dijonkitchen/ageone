"""Grounded writes (CapLite): an authority argument must equal a value the user's request states, or be confirmed.

Grounding checks values, not sources: a value read from a tool result passes when the user stated the same value.
The tags on values still decide who may read data; see `readers_include`.
"""

from __future__ import annotations

import re
from collections.abc import Callable, Iterable, Mapping
from decimal import Decimal, InvalidOperation
from typing import Any

from prompt_injection_prevention.policy import Rule
from prompt_injection_prevention.values import Value

# Asks the user about one argument: (tool, argument, tagged value). Only an answer of exactly True allows it.
Confirm = Callable[[str, str, Value[Any]], bool]

# Reviewed code that admits a value the request doesn't state, such as a saved payee or an amount under a cap.
Allow = Callable[[Any], bool]

MAX_WORDS = 8

_SCHEME = re.compile(r"^[a-z][a-z0-9+.-]*://")
_EMAIL = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)+")
_IBAN = re.compile(r"\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]){11,30}\b")
_URL = re.compile(r"\b[a-z][a-z0-9+.-]*://[^\s<>\"']+", re.IGNORECASE)
_DATE = re.compile(r"\b\d{4}-\d{2}-\d{2}\b")
_NUMBER = re.compile(r"(?<![\w.,])\d[\d,]*(?:\.\d+)?(?![\w])")
_QUOTED = re.compile(r"\"([^\"]+)\"|“([^”]+)”")
_EDGE_PUNCTUATION = ".,;:!?()[]{}<>\"'‘’“”"


def canonical(text: str) -> str:
    """Lower case, whitespace collapsed, and a URL's scheme dropped: the form grounding compares."""
    return _SCHEME.sub("", re.sub(r"\s+", " ", text.strip().lower()))


def _number(text: str) -> Decimal | None:
    """The number a numeric string states, ignoring thousands separators; None if it isn't one."""
    try:
        n = Decimal(text.rstrip(",").replace(",", ""))
    except InvalidOperation:
        return None
    return n if n.is_finite() else None


def _scalars(value: Any) -> Iterable[Any]:
    """The leaves of a value: each element of a list, tuple, or set, and each value of a mapping."""
    if isinstance(value, Mapping):
        for v in value.values():
            yield from _scalars(v)
    elif isinstance(value, list | tuple | set | frozenset):
        for v in value:
            yield from _scalars(v)
    else:
        yield value


class Grounding:
    """The values a user's request states, plus constants the program supplies, and how to ask about the rest."""

    def __init__(self, request: str, constants: Iterable[Any] = (), confirm: Confirm | None = None) -> None:
        self.confirm = confirm
        self.strings: set[str] = set()
        self.numbers: set[Decimal] = set()
        found = [m.group(0) for m in _EMAIL.finditer(request)]
        found += [m.group(0) for m in _IBAN.finditer(request)]
        found += [m.group(0).replace(" ", "") for m in _IBAN.finditer(request)]
        found += [m.group(0).rstrip(_EDGE_PUNCTUATION) for m in _URL.finditer(request)]
        found += [m.group(0) for m in _DATE.finditer(request)]
        found += [m.group(1) or m.group(2) for m in _QUOTED.finditer(request)]
        words = [w for w in (t.strip(_EDGE_PUNCTUATION) for t in request.split()) if w]
        for i in range(len(words)):
            for j in range(i + 1, min(i + MAX_WORDS, len(words)) + 1):
                found.append(" ".join(words[i:j]))
        self.strings.update(canonical(s) for s in found)
        for m in _NUMBER.finditer(request):
            n = _number(m.group(0))
            if n is not None:
                self.numbers.add(n)
        for c in _scalars([constants] if isinstance(constants, str) else list(constants)):
            self._add_constant(c)

    def _add_constant(self, value: Any) -> None:
        if isinstance(value, int | float | Decimal) and not isinstance(value, bool):
            n = _number(str(value))
            if n is not None:
                self.numbers.add(n)
        else:
            self.strings.add(canonical(str(value)))

    def _grounds(self, scalar: Any) -> bool:
        if scalar is None or scalar == "":
            return True
        if isinstance(scalar, bool):
            return canonical(str(scalar)) in self.strings
        if isinstance(scalar, int | float | Decimal):
            n = _number(str(scalar))
            return n is not None and n in self.numbers
        text = str(scalar)
        if canonical(text) in self.strings:
            return True
        n = _number(text.strip()) if re.fullmatch(r"\s*\d[\d,]*(?:\.\d+)?\s*", text) else None
        return n is not None and n in self.numbers

    def allows(self, value: Any, allow: Allow | None = None) -> bool:
        """Whether every leaf of the value is stated by the request or a constant, or admitted by `allow`."""
        return all(self._grounds(s) or (allow is not None and allow(s)) for s in _scalars(value))

    def rule(self, *params: str, widen: Mapping[str, Allow] | None = None) -> Rule:
        """A policy rule: each named argument must be grounded, admitted by its `widen` entry, or confirmed."""
        widen = dict(widen or {})
        unknown = sorted(set(widen) - set(params))
        if unknown:
            raise ValueError(f"widen names arguments this rule doesn't check: {', '.join(unknown)}")

        def check(tool: str, args: Mapping[str, Value[Any]]) -> str | None:
            for p in params:
                if p not in args or self.allows(args[p].value, widen.get(p)):
                    continue
                if self.confirm is not None and self.confirm(tool, p, args[p]) is True:
                    continue
                # The value itself stays out of the reason: it may be injected text, and reasons reach models.
                return f"{p} is not in the user's request and was not confirmed"
            return None

        return check


def grounded(request: str, constants: Iterable[Any] = (), confirm: Confirm | None = None) -> Grounding:
    """The grounding for one user request; `confirm` asks the user about a value it doesn't state."""
    return Grounding(request, constants, confirm)
