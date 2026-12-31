"""The database-backed job queue: a refresh pulls evidence, then proposes a patch."""

from collections.abc import Callable
from datetime import timedelta
from typing import Any

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone

from . import github, synth
from .identity import current_login, github_account, save_login
from .models import Claim, Evidence, Job, JobStatus, Patch, Profile

ChatFactory = Callable[[], synth.Chat]

# GitHub allows 60 unsigned requests an hour for the whole app, and a refresh makes 3.
REFRESH_EVERY = timedelta(minutes=15)
# Far longer than a refresh takes, so a job still running after this lost its worker.
ABANDONED_AFTER = timedelta(minutes=10)
UNFINISHED = [JobStatus.QUEUED, JobStatus.RUNNING]


def request_refresh(user: Any) -> bool:
    """Queue a refresh, unless the user has one open or asked for one too recently."""
    recent = Q(created_at__gt=timezone.now() - REFRESH_EVERY)
    unfinished = Q(status__in=UNFINISHED)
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
    if not start(job):
        return
    try:
        account = github_account(job.user)
        if account is None:
            raise PermissionError("sign in with GitHub to refresh")
        asked_at = timezone.now()
        login = current_login(account, fetch)
        items = github.evidence_items(login, fetch)
        with transaction.atomic():
            if not start(job, [JobStatus.RUNNING]):
                return
            if not save_login(account, login, asked_at):
                raise RuntimeError(
                    "your GitHub sign-in changed meanwhile; refresh again"
                )
            github.store(job.user, items)
        claims = new_claims(job.user.profile, chat())
        with transaction.atomic():
            if finish(job, JobStatus.DONE):
                save_patch(job.user.profile, claims)
    except Exception as problem:  # noqa: BLE001 - recorded on the job for the worker to see
        finish(job, JobStatus.FAILED, str(problem))
    finally:
        job.refresh_from_db()


def start(job: Job, statuses: list[JobStatus] = UNFINISHED) -> bool:
    """Mark a job as running from now; False if it is over, such as given up as abandoned.

    As the first step of a transaction, it also holds off giving up until that ends.
    """
    unfinished = Job.objects.filter(pk=job.pk, status__in=statuses)
    return bool(unfinished.update(status=JobStatus.RUNNING, started_at=timezone.now()))


def finish(job: Job, status: JobStatus, error: str = "") -> bool:
    """End a running job; False if it was already given up as abandoned, which stands."""
    running = Job.objects.filter(pk=job.pk, status=JobStatus.RUNNING)
    return bool(running.update(status=status, error=error))


def propose_patch(profile: Profile, chat: synth.Chat) -> Patch | None:
    """Store a pending patch of claims that cite this user's evidence, or None if none survive."""
    return save_patch(profile, new_claims(profile, chat))


def new_claims(profile: Profile, chat: synth.Chat) -> list[synth.ProposedClaim]:
    """Claims from this user's evidence, less what an earlier patch already cited."""
    cited = Claim.objects.filter(patch__profile=profile).values_list(
        "evidence", flat=True
    )
    fresh = Evidence.objects.filter(user=profile.user).exclude(id__in=cited)
    items = [synth.EvidenceItem(e.id, e.text) for e in fresh]
    return synth.synthesize(items, chat)


def save_patch(profile: Profile, claims: list[synth.ProposedClaim]) -> Patch | None:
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
