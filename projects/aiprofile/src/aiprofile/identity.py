"""Who a worker is on GitHub. Only a finished GitHub sign-in says so.

A username is not proof: allauth changes it when it is taken, and lets people choose it.
"""

from typing import Any

from allauth.socialaccount.models import SocialAccount

from . import github


def github_account(user: Any) -> Any | None:
    """The user's own GitHub sign-in, or None without one."""
    return (
        SocialAccount.objects.filter(user=user, provider="github")
        .order_by("id")
        .first()
    )


def github_login(user: Any) -> str | None:
    """The GitHub name last confirmed for the user, or None without a GitHub sign-in."""
    account = github_account(user)
    login = account.extra_data.get("login") if account else None
    return str(login) if login else None


def confirm_login(account: Any, fetch: github.Fetch) -> str:
    """The account's name on GitHub now, by its permanent ID, since names change and get reused.

    Saving also moves last_login, which says who held a reused name last.
    """
    login = str(fetch(f"{github.API}/user/{account.uid}")["login"])
    account.extra_data = {**account.extra_data, "login": login}
    account.save()
    return login


def user_for_github_login(login: str) -> Any | None:
    """The user signed in under this GitHub name; if it changed hands, the latest confirmed under it."""
    account = (
        SocialAccount.objects.filter(provider="github", extra_data__login__iexact=login)
        .order_by("-last_login", "-id")
        .first()
    )
    if account is None or (github_login(account.user) or "").lower() != login.lower():
        return None
    return account.user
