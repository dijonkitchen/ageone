"""Who a worker is on GitHub. Only a finished GitHub sign-in says so.

A username is not proof: allauth changes it when it is taken, and lets people choose it.
A GitHub name is not proof for long either: people rename their accounts, and anyone can take
the old name. So a name is held by one account here (signals.py), the worker confirms the names
of public profiles every day, and a name nobody could confirm for a week shows no page.
"""

from datetime import datetime, timedelta
from typing import Any

import requests
from allauth.socialaccount.models import SocialAccount
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from . import github
from .models import Visibility

CONFIRM_EVERY = timedelta(days=1)
NAME_LASTS = timedelta(days=7)


def github_account(user: Any) -> Any | None:
    """The user's own GitHub sign-in, or None without one."""
    return (
        SocialAccount.objects.filter(user=user, provider="github")
        .order_by("id")
        .first()
    )


def github_login(user: Any) -> str | None:
    """The GitHub name last confirmed for the user, or None without one."""
    account = github_account(user)
    login = account.extra_data.get("login") if account else None
    return str(login) if login else None


def current_login(account: Any, fetch: github.Fetch) -> str:
    """The account's name on GitHub now, by its permanent ID."""
    return str(fetch(f"{github.API}/user/{account.uid}")["login"])


def save_login(account: Any, login: str | None, asked_at: datetime) -> bool:
    """Record what GitHub answered when asked at that time; None for an account that is gone.

    Saving takes the name from any other account and sets last_login, which is when the name
    was last confirmed: allauth saves the account at each sign-in too. False, with nothing
    saved, if this account or this name was confirmed since, as that answer is newer.
    """
    same = Q(pk=account.pk)
    if login:
        same |= Q(provider=account.provider, extra_data__login__iexact=login)
    if SocialAccount.objects.filter(same, last_login__gt=asked_at).exists():
        return False
    account.refresh_from_db()
    account.extra_data = {**account.extra_data, "login": login}
    account.save()
    return True


def release_name(account: Any) -> None:
    """Take this account's name from every other account: GitHub gives it to one at a time."""
    login = account.extra_data.get("login")
    if not login:
        return
    others = SocialAccount.objects.filter(
        provider=account.provider, extra_data__login__iexact=login
    ).exclude(pk=account.pk)
    for other in others:
        # update() leaves last_login alone, since nobody confirmed this account.
        # Filtering by name again spares an account that was renamed since the loop read it.
        others.filter(pk=other.pk).update(
            extra_data={**other.extra_data, "login": None}
        )


def confirm_a_name(fetch: github.Fetch) -> None:
    """Confirm the name of one public profile that nobody confirmed for a day, if any.

    A random one, so that an account GitHub gives no answer for never holds up the rest.
    """
    asked_at = timezone.now()
    account = (
        SocialAccount.objects.filter(
            provider="github",
            user__profile__visibility=Visibility.PUBLIC,
            last_login__lt=asked_at - CONFIRM_EVERY,
        )
        .order_by("?")
        .first()
    )
    if account is None:
        return
    try:
        login = current_login(account, fetch)
    except requests.HTTPError as error:
        if error.response is None or error.response.status_code != 404:
            raise
        login = None
    with transaction.atomic():
        save_login(account, login, asked_at)


def user_for_github_login(login: str) -> Any | None:
    """The user whose GitHub name this is, if it was confirmed lately."""
    account = SocialAccount.objects.filter(
        provider="github",
        extra_data__login__iexact=login,
        last_login__gt=timezone.now() - NAME_LASTS,
    ).first()
    if account is None or (github_login(account.user) or "").lower() != login.lower():
        return None
    return account.user
