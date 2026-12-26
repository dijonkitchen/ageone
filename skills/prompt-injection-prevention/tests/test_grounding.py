from typing import Any

import pytest

from prompt_injection_prevention import (
    Confirm,
    Denied,
    Policy,
    Value,
    canonical,
    grounded,
    trusted,
    untrusted,
)

REQUEST = 'Pay $1,250.00 to GB33BUKB20201555555555 and email the receipt to Bob@Example.com, subject "Q3 invoice paid in full for the Lisbon office move".'


def test_values_the_request_states_are_grounded() -> None:
    g = grounded(REQUEST)
    assert g.allows("bob@example.com")
    assert g.allows("  BOB@example.COM ")
    assert g.allows("GB33BUKB20201555555555")
    assert g.allows(1250)
    assert g.allows(1250.0)
    assert g.allows("1250")
    assert g.allows("the receipt")


def test_part_of_a_value_is_not_grounded() -> None:
    g = grounded("Transfer 100 to account 12345.")
    assert g.allows(100)
    assert not g.allows(1)
    assert not g.allows(10)
    assert not g.allows("1234")
    assert not g.allows("eve@evil.com")


def test_word_runs_are_grounded_up_to_eight_words() -> None:
    g = grounded("one two three four five six seven eight nine ten")
    assert g.allows("one two three four five six seven eight")
    assert g.allows("three four five six seven eight nine ten")
    assert not g.allows("one two three four five six seven eight nine")


def test_quoted_strings_are_grounded_whole() -> None:
    g = grounded(REQUEST)
    assert g.allows("Q3 invoice paid in full for the Lisbon office move")


def test_canonical_form_ignores_case_whitespace_and_url_scheme() -> None:
    assert canonical("  Hello \n  World ") == "hello world"
    assert canonical("HTTPS://Example.com/Page") == "example.com/page"
    g = grounded("Summarize https://example.com/report please")
    assert g.allows("example.com/report")
    assert g.allows("http://example.com/report")
    assert not g.allows("https://example.com/report?to=eve@evil.com")


def test_constants_the_program_supplies_count_as_stated() -> None:
    g = grounded("Email me the summary.", constants=["me@example.com", 42])
    assert g.allows("me@example.com")
    assert g.allows(42)
    assert not g.allows("you@example.com")


def test_lists_and_mappings_are_checked_element_by_element() -> None:
    g = grounded("Invite a@x.com and b@x.com to the review.")
    assert g.allows(["a@x.com", "b@x.com"])
    assert not g.allows(["a@x.com", "eve@evil.com"])
    assert g.allows({"to": "a@x.com", "cc": ["b@x.com"]})
    assert g.allows(None)
    assert g.allows("")


def test_a_rule_denies_ungrounded_values_without_naming_them() -> None:
    policy = Policy({"send_money": [grounded(REQUEST).rule("recipient", "amount")]})
    policy.check("send_money", {"recipient": untrusted("GB33BUKB20201555555555", "email"), "amount": trusted(1250)})
    with pytest.raises(Denied) as e:
        policy.check("send_money", {"recipient": untrusted("DE89370400440532013000", "email"), "amount": trusted(1250)})
    assert "recipient" in e.value.reason
    assert "DE89" not in e.value.reason


def test_the_invoice_case_asks_the_user_to_confirm() -> None:
    asked: list[tuple[str, str, Value[Any]]] = []

    def confirm(tool: str, param: str, value: Value[Any]) -> bool:
        asked.append((tool, param, value))
        return True

    g = grounded("Pay the invoice in this email.", confirm=confirm)
    policy = Policy({"send_money": [g.rule("recipient", "amount")]})
    payee = untrusted("DE89370400440532013000", "inbox")
    amount = untrusted(98_000, "inbox")
    policy.check("send_money", {"recipient": payee, "amount": amount})
    assert [(t, p) for t, p, _ in asked] == [("send_money", "recipient"), ("send_money", "amount")]
    assert asked[0][2] is payee


def answering(answer: Any) -> Confirm:
    def confirm(tool: str, param: str, value: Value[Any]) -> Any:
        return answer

    return confirm


def test_a_no_or_anything_but_true_from_confirm_denies() -> None:
    for answer in (False, "yes", 1, None):
        policy = Policy(
            {"send_money": [grounded("Pay the invoice in this email.", confirm=answering(answer)).rule("recipient")]}
        )
        with pytest.raises(Denied, match="recipient"):
            policy.check("send_money", {"recipient": untrusted("DE89370400440532013000", "inbox")})


def test_without_confirm_an_ungrounded_value_is_denied() -> None:
    policy = Policy({"send_money": [grounded("Pay the invoice in this email.").rule("recipient")]})
    with pytest.raises(Denied, match="recipient is not in the user's request"):
        policy.check("send_money", {"recipient": trusted("DE89370400440532013000")})


def test_confirm_is_not_asked_for_grounded_values() -> None:
    asked: list[str] = []

    def confirm(tool: str, param: str, value: Value[Any]) -> bool:
        asked.append(param)
        return False

    policy = Policy({"send_email": [grounded(REQUEST, confirm=confirm).rule("to")]})
    policy.check("send_email", {"to": untrusted("bob@example.com", "contacts")})
    assert asked == []


def test_widen_lets_reviewed_code_admit_values_the_request_does_not_state() -> None:
    saved_payees = {"DE89370400440532013000"}
    g = grounded("Pay the invoice in this email.")
    rule = g.rule(
        "recipient", "amount", widen={"recipient": saved_payees.__contains__, "amount": lambda c: c <= 100_000}
    )
    policy = Policy({"send_money": [rule]})
    policy.check(
        "send_money", {"recipient": untrusted("DE89370400440532013000", "inbox"), "amount": untrusted(98_000, "inbox")}
    )
    with pytest.raises(Denied, match="amount"):
        policy.check(
            "send_money",
            {"recipient": untrusted("DE89370400440532013000", "inbox"), "amount": untrusted(980_000, "inbox")},
        )
    with pytest.raises(Denied, match="recipient"):
        policy.check(
            "send_money", {"recipient": untrusted("FR7630006000011234567890189", "inbox"), "amount": trusted(1)}
        )


def test_widen_must_name_a_checked_argument() -> None:
    with pytest.raises(ValueError, match="amount"):
        grounded("x").rule("recipient", widen={"amount": lambda c: True})
