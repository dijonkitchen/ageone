import time
from typing import Any

from django.core.management.base import BaseCommand, CommandParser

from aiprofile import github, identity, jobs

# One request each time, of the 60 an hour that GitHub allows and refreshes share.
SECONDS_BETWEEN_NAMES = 300


class Command(BaseCommand):
    help = (
        "Run queued refresh jobs, and confirm the GitHub names of public profiles. "
        "With --once, confirm one name if it is due, drain the queue, and exit."
    )

    def add_arguments(self, parser: CommandParser) -> None:
        parser.add_argument("--once", action="store_true")

    def handle(self, *args: Any, **options: Any) -> None:
        next_name = time.monotonic()
        while True:
            if time.monotonic() >= next_name:
                next_name = time.monotonic() + SECONDS_BETWEEN_NAMES
                self.confirm_name()
            job = jobs.next_job()
            if job:
                jobs.run_job(job)
                self.stdout.write(f"job {job.pk}: {job.status}")
            elif options["once"]:
                return
            else:
                time.sleep(2)

    def confirm_name(self) -> None:
        try:
            identity.confirm_oldest_name(github.fetch_json)
        except Exception as error:  # noqa: BLE001 - GitHub may be down; a later try will do
            self.stderr.write(f"could not confirm a GitHub name: {error}")
