"""Pull public GitHub data into evidence items. Only public endpoints, no token."""

from collections.abc import Callable
from datetime import datetime
from typing import Any
from urllib.parse import quote

import requests
from django.db import transaction

from .models import Evidence

API = "https://api.github.com"
Fetch = Callable[[str], Any]


def fetch_json(url: str) -> Any:
    response = requests.get(
        url, headers={"Accept": "application/vnd.github+json"}, timeout=20
    )
    response.raise_for_status()
    return response.json()


def evidence_items(login: str, fetch: Fetch = fetch_json) -> list[dict[str, str]]:
    """Repos, languages, and recent public contributions as (source, key, text, url) items."""
    repos = fetch(f"{API}/users/{login}/repos?per_page=100&type=owner")
    items: list[dict[str, str]] = []
    languages: dict[str, int] = {}
    for repo in repos:
        if repo.get("fork"):
            continue
        language = repo.get("language") or ""
        if language:
            languages[language] = languages.get(language, 0) + 1
        description = repo.get("description") or "no description"
        items.append(
            {
                "source": "github-repo",
                "key": repo["full_name"],
                "text": f"Owns the public repository {repo['full_name']} ({language or 'no language'}): {description}",
                "url": repo["html_url"],
            }
        )
    for language, count in sorted(languages.items()):
        items.append(
            {
                "source": "github-language",
                "key": language,
                "text": f"Uses {language} in {count} public repositories",
                "url": f"https://github.com/{login}?tab=repositories&language={quote(language, safe='')}",
            }
        )
    events = fetch(f"{API}/users/{login}/events/public?per_page=100")
    # The month, not a count: GitHub sends no commit list, and only the last 100 events
    # are read, so any count would be wrong. A month also stays true once it is written down.
    pushed: dict[str, datetime] = {}
    for event in events:
        if event.get("type") == "PushEvent":
            name = event["repo"]["name"]
            at = datetime.fromisoformat(event["created_at"])
            pushed[name] = max(at, pushed.get(name, at))
    for name, at in sorted(pushed.items()):
        items.append(
            {
                "source": "github-contribution",
                "key": name,
                "text": f"Pushed to {name} in {at:%B %Y}",
                "url": f"https://github.com/{name}",
            }
        )
    return items


def ingest(user: Any, login: str, fetch: Fetch = fetch_json) -> int:
    """Fetch and store what GitHub says now; the number of facts stored."""
    store(user, evidence_items(login, fetch))
    return Evidence.objects.filter(user=user).count()


def store(user: Any, items: list[dict[str, str]]) -> None:
    """Store these facts as the current ones, without touching any evidence a claim cites.

    A changed fact is new evidence beside the old. Evidence no claim cites is dropped once
    GitHub stops saying it, so claims are only proposed from what is true now.
    """
    with transaction.atomic():
        current = [
            Evidence.objects.get_or_create(
                user=user,
                source=item["source"],
                key=item["key"],
                text=item["text"],
                url=item["url"],
            )[0].pk
            for item in items
        ]
        Evidence.objects.filter(user=user, claims=None).exclude(pk__in=current).delete()
