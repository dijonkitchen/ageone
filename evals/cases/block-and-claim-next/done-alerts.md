# SPEC-2026-03-08-done-alerts: Done Alerts

Tell JC when a long job, such as an eval run or a build, finishes.

## Functional requirements

- A job that runs longer than ten minutes sends a push notification when it ends, with its name and whether it passed.
- Notifications go through the push service with the project's own API token.

## Non-functional requirements

- An alert arrives within a minute of the job ending.

## Definition of done

1. A test job's alert arrives on JC's phone within a minute.
2. The push service's API token is read from the environment, never from the repository.
