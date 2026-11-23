"""CaMeL-style defenses for programs that feed untrusted text to models.

See SKILL.md for how to design with them and what they don't protect against.
"""

from prompt_injection_prevention.grounding import Allow, Confirm, Grounding, canonical, grounded
from prompt_injection_prevention.policy import (
    Denied,
    Policy,
    Rule,
    no_untrusted,
    readers_include,
    trusted_only,
)
from prompt_injection_prevention.quarantine import (
    Bool,
    Choice,
    Int,
    Model,
    QuarantineError,
    Schema,
    Text,
    build_prompt,
    extract,
    parse_reply,
)
from prompt_injection_prevention.tools import Kind, Role, Tools, ToolSpec, derive_tools
from prompt_injection_prevention.values import (
    EVERYONE,
    USER,
    Readers,
    Source,
    Value,
    trusted,
    untrusted,
)
from prompt_injection_prevention.warnings import injection_warnings

__all__ = [
    "EVERYONE",
    "USER",
    "Allow",
    "Bool",
    "Choice",
    "Confirm",
    "Denied",
    "Grounding",
    "Int",
    "Kind",
    "Model",
    "Policy",
    "QuarantineError",
    "Readers",
    "Role",
    "Rule",
    "Schema",
    "Source",
    "Text",
    "ToolSpec",
    "Tools",
    "Value",
    "build_prompt",
    "canonical",
    "derive_tools",
    "extract",
    "grounded",
    "injection_warnings",
    "no_untrusted",
    "parse_reply",
    "readers_include",
    "trusted",
    "trusted_only",
    "untrusted",
]
