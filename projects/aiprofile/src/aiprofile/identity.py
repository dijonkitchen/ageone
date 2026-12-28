"""Who a worker is on GitHub. Only a finished GitHub sign-in says so.

A username is not proof: allauth changes it when it is taken, and lets people choose it.
"""

from typing import Any

from allauth.socialaccount.models import SocialAccount


def github_login(user: Any) -> str | None:
    """The GitHub name from the user's own GitHub sign-in, or None without one."""
    account = (
        SocialAccount.objects.filter(user=user, provider="github")
        .order_by("id")
        .first()
    )
    login = account.extra_data.get("login") if account else None
    return str(login) if login else None


def user_for_github_login(login: str) -> Any | None:
    """The user signed in under this GitHub name; if it changed hands, the latest to use it."""
    account = (
        SocialAccount.objects.filter(provider="github", extra_data__login__iexact=login)
        .order_by("-last_login", "-id")
        .first()
    )
    if account is None or (github_login(account.user) or "").lower() != login.lower():
        return None
    return account.user
