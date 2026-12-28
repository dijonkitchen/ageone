"""The database-backed job queue: a refresh pulls evidence, then proposes a patch."""

from collections.abc import Callable
from datetime import timedelta
from typing import Any

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone

from . import github, synth
from .identity import confirm_login, github_account
from .models import Claim, Evidence, Job, JobStatus, Patch, Profile

ChatFactory = Callable[[], synth.Chat]

# GitHub allows 60 unsigned requests an hour for the whole app, and a refresh makes 3.
REFRESH_EVERY = timedelta(minutes=15)
# Far longer than a refresh takes, so a job still running after this lost its worker.
ABANDONED_AFTER = timedelta(minutes=10)


def request_refresh(user: Any) -> bool:
    """Queue a refresh, unless the user has one open or asked for one too recently."""
    recent = Q(created_at__gt=timezone.now() - REFRESH_EVERY)
    unfinished = Q(status__in=[JobStatus.QUEUED, JobStatus.RUNNING])
    if Job.objects.filter(recent | unfinished, user=user).exists():
        return False
    try:
        with transaction.atomic():
            Job.objects.create(user=user)
    except IntegrityError:  # another request got in between
        return False
    return True


def run_job(
    job: Job,
    fetch: github.Fetch = github.fetch_json,
    chat: ChatFactory = synth.gateway_chat,
) -> None:
    job.status, job.started_at = JobStatus.RUNNING, timezone.now()
    job.save(update_fields=["status", "started_at"])
    status, error = JobStatus.DONE, ""
    try:
        account = github_account(job.user)
        if account is None:
            raise PermissionError("sign in with GitHub to refresh")
        github.ingest(job.user, confirm_login(account, fetch), fetch)
        propose_patch(job.user.profile, chat())
    except Exception as problem:  # noqa: BLE001 - recorded on the job for the worker to see
        status, error = JobStatus.FAILED, str(problem)
    # Only while it is still ours: a job given up as abandoned stays failed.
    Job.objects.filter(pk=job.pk, status=JobStatus.RUNNING).update(
        status=status, error=error
    )
    job.refresh_from_db()


def propose_patch(profile: Profile, chat: synth.Chat) -> Patch | None:
    """Store a pending patch of claims that cite this user's evidence, or None if none survive.

    Evidence already cited by an earlier patch is not offered again.
    """
    cited = Claim.objects.filter(patch__profile=profile).values_list(
        "evidence", flat=True
    )
    fresh = Evidence.objects.filter(user=profile.user).exclude(id__in=cited)
    items = [synth.EvidenceItem(e.id, e.text) for e in fresh]
    claims = synth.synthesize(items, chat)
    if not claims:
        return None
    with transaction.atomic():
        patch = Patch.objects.create(profile=profile)
        for proposed in claims:
            claim = Claim.objects.create(patch=patch, text=proposed.text)
            claim.evidence.set(proposed.evidence)
    return patch


def fail_abandoned() -> None:
    """Give up on jobs whose worker stopped halfway, so their users can refresh again."""
    Job.objects.filter(
        Q(started_at=None) | Q(started_at__lt=timezone.now() - ABANDONED_AFTER),
        status=JobStatus.RUNNING,
    ).update(status=JobStatus.FAILED, error="interrupted; refresh again")


def next_job() -> Job | None:
    """Claim the oldest queued job.

    One conditional update claims it, so two workers never share a job, and SQLite never has
    to turn a read lock into a write lock, which fails at once when the app is writing.
    """
    fail_abandoned()
    queued = Job.objects.filter(status=JobStatus.QUEUED).order_by("id")
    while job := queued.first():
        claimed = Job.objects.filter(pk=job.pk, status=JobStatus.QUEUED).update(
            status=JobStatus.RUNNING, started_at=timezone.now()
        )
        if claimed:
            job.refresh_from_db()
            return job
    return None
