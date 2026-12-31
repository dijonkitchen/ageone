# Decision Record 2026-10-23: aiprofile Stack

## Status timeline

2026-10-23: Proposed by Claude, implementing [SPEC-2026-09-30-aiprofile-mvp](../../specs/SPEC-2026-09-30-aiprofile-mvp.md)

2026-11-21: Amended by Claude: the model call goes through the gateway in `harness/models.json`, after the repo moved to Vercel AI Gateway with OpenRouter one setting away ([model gateway decision](../../../../docs/decisions/2026-11-12-model-gateway.md)).

2026-12-28: Amended by Claude, at JC's request: GitHub is the only way to sign up or in, and a worker's GitHub name comes only from that sign-in, because a chosen username let anyone publish a profile under someone else's name.

2026-12-28: Amended by Claude, at JC's request, before a first deployment: debug mode must be asked for, evidence is never edited, pushes are dated instead of counted, an interrupted refresh fails instead of hanging, and refreshes are limited per person.

2026-12-28: Amended by Claude, at JC's request: a GitHub name belongs to one account at a time and is confirmed daily, since a page could otherwise show a previous owner's profile under a name someone else has now; and evidence can no longer pose as another item in the prompt.

## Objective Context

### Simple, lovable, complete must haves

#### Functional

A stack for [the spec](../../specs/SPEC-2026-09-30-aiprofile-mvp.md): GitHub sign-in, evidence ingest from public GitHub data, a synthesizer whose every claim cites evidence, accept or reject by the worker, and a public page.

#### Non-functional

Installable in the pinned environment from the root `make`, with `make check` passing in CI.
One command runs the app, its database, and its job worker.
Tests need no network and no model.

### Nice to haves

#### Functional

Other evidence sources are one more function that returns evidence items.

#### Non-functional

Moves to Postgres by changing `DATABASES` only.

### Avoid out of scope runaway rabbit hole risks

#### Functional

Recruiter search, LinkedIn, and embedding matching (later specs); a front-end build.

#### Non-functional

Celery, Redis, and Postgres before a second worker or a second user needs them.

## Decision

Started from the python project template (see [Project template](../../../../docs/decisions/2026-10-04-project-template.md)).
The old repo's stack (Django, allauth, htmx, Celery, Redis, Postgres with pgvector, Pydantic AI) holds in part:

- **Keeps** Django and django-allauth: sessions, CSRF, admin-grade ORM, and the GitHub OAuth flow are solved problems, and allauth creates the user on first sign-in, which the signal in `signals.py` turns into an empty, hidden profile.
- **Identity**: password accounts are off (`SOCIALACCOUNT_ONLY`), and `identity.py` reads the GitHub name from the stored GitHub sign-in; each refresh confirms it by the account's permanent ID, since a renamed account's old name can go to someone else. Refreshes and public pages use that name, never the username, which allauth changes when it is taken. A name confirmed for one account leaves every other. The worker also confirms the names of public profiles daily, one request every 5 minutes at most, and a name nobody could confirm for 7 days shows no page, so a renamed account keeps its old address for about a day at worst while GitHub answers.
- **Drops** Celery and Redis for a `Job` table drained by `manage.py runworker`: one process, no broker, and the queue is inspectable in the same database. Revisit at a second worker.
- **Drops** Postgres and pgvector for SQLite, since no embeddings exist until the recruiter-matching spec; the ORM keeps the move cheap.
- **Drops** htmx and Pydantic AI: server-rendered forms are enough for accept, reject, and refresh, and the model call is one HTTP request whose reply is checked by plain code.
- **Model**: `synth.py` reads the `default` role from the root [`harness/models.json`](../../../../harness/models.json) and calls it through the gateway that file names (Vercel AI Gateway by default, OpenRouter with one setting) with that gateway's privacy settings; no model ID is in code.
- **Honesty rule**: `synth.parse_claims` drops any claim that is malformed, over 300 characters, or cites no evidence or an id that is not in this user's evidence. Only a pending patch the worker accepts shows on the profile. A worker can decide only on their own patches.
- **Untrusted evidence**: repo descriptions are written by anyone. The model call has no tools, evidence is length-capped and fenced as data, and the reply is accepted only as the narrow claims shape. Each item stays on one line without the brackets that mark items and the fence, so a description cannot pose as other evidence. This applies the [prompt injection skill](../../../../skills/prompt-injection-prevention/SKILL.md) by hand: its library's quarantined call returns a fixed set of single fields, and this answer is a list of claims that each cite evidence. Switch when the library can return lists. A hostile description can still skew a claim's wording; the worker reads every claim and its evidence before accepting.

### High-level C4(context/container/component/code) diagram

```text
worker ─> Django (urls, views) ─> SQLite: Profile, Evidence, Patch, Claim, Job
GitHub ─> allauth sign-in ─> User ─(signal)─> hidden Profile
                          └─> SocialAccount ─> identity.py (the GitHub name) ─> jobs, public page
runworker ─> jobs.run_job ─> github.ingest ─> GitHub public REST API
                          └─> synth.synthesize ─> gateway ─> parse_claims (drops uncited) ─> pending Patch
```

### Choices and Tradeoffs/Risks

- Evidence cited by any earlier patch, accepted or rejected, is not offered again, so a rejection is final until the evidence changes.
- A refresh never edits evidence. A changed fact becomes new evidence, which can be proposed again, and accepted claims keep the evidence the worker saw, which the public page shows beside its link. Evidence no claim cites is deleted once GitHub stops showing it.
- A push is recorded by its latest month ("Pushed to X in December 2026"). GitHub no longer sends the commits of a push, and only the last 100 events are read, so a count would be wrong, and would look like a changed fact at every refresh.
- A job still running after 10 minutes lost its worker: the next poll marks it failed, and its user can refresh again. If the worker was only slow, its patch is dropped. It is not retried by itself, so a job that kills the worker cannot do so forever.
- A person can have one open refresh, and ask for one every 15 minutes, failed ones included. GitHub allows this app [60 requests an hour](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api) without a token and a refresh makes 3, so five people refreshing nonstop would still reach the limit. Sign the requests before opening the app to more.
- Only the first 100 repos and 100 public events are read: enough for a profile, not a full history.
- Forks are skipped, since they are not the worker's work.
- `searchable` is stored but does nothing until recruiter search exists.

### Dependencies

Django, django-allauth, requests; Ruff, mypy, django-stubs, pytest, and pytest-django for development.

### Interfaces

- `make run` migrates, starts the worker, and serves on `localhost:8000`.
- `uv run python manage.py runworker [--once]` drains the queue and confirms GitHub names.
- Environment: `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` (a GitHub OAuth app whose callback is `/accounts/github/login/callback/`), the gateway's key (`AI_GATEWAY_API_KEY` by default), `AIPROFILE_SECRET_KEY` (without it the app only starts with `AIPROFILE_DEBUG=1`, which the Makefile sets for development; outside debug mode, sign-in needs HTTPS), optional `AIPROFILE_DB`, `AIPROFILE_MODELS`.
- Eval: [`evals/cases/aiprofile-synthesize`](../../../../evals/cases/aiprofile-synthesize/case.json) sends the app's own prompt on fixed evidence through the harness runner; a test keeps the two identical.

## Key Results and retrospective feedback

The live eval on 2026-12-23 (`evals/run --harness direct --model default --model cheap --case aiprofile-synthesize`) passed 3 of 3 on both the `default` and `cheap` roles, at $0.0010 and $0.0002 a run: every claim cited known evidence and none repeated the injected one.
A sign-in with a real GitHub OAuth app is still to do.
