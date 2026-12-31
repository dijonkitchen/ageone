# `make check` is what CI runs for this project (see the root .github/workflows/projects.yml).
# It runs the checks of each toolchain the project uses: Bun when package.json exists, uv when pyproject.toml does.
# Run inside the root `make shell` environment, which provides Bun, Python, and uv.

.DEFAULT_GOAL := check
# Each project's own venv, even where the environment points uv at a shared one.
export UV_PROJECT_ENVIRONMENT := $(CURDIR)/.venv
# These targets are all for development; a deployment sets AIPROFILE_SECRET_KEY instead.
export AIPROFILE_DEBUG ?= 1
.PHONY: check fix run

BUN := $(wildcard package.json)
UV := $(wildcard pyproject.toml)

check: ## Lint, format check, typecheck, and tests.
	$(if $(BUN)$(UV),,$(error no package.json or pyproject.toml: nothing to check))
ifneq ($(BUN),)
	bun install --frozen-lockfile
	bun run biome ci .
	bun run tsc --noEmit
	bun test
endif
ifneq ($(UV),)
	uv sync --locked
	uv run ruff check .
	uv run ruff format --check .
	uv run mypy
	uv run pytest
endif

fix: ## Apply lint and format fixes.
ifneq ($(BUN),)
	bun run biome check --write .
endif
ifneq ($(UV),)
	uv run ruff check --fix .
	uv run ruff format .
endif

run: ## Run the app, its SQLite database, and its job worker locally (needs GITHUB_CLIENT_ID/SECRET to sign in, the gateway's key, AI_GATEWAY_API_KEY by default, for patches).
	uv sync --locked
	uv run python manage.py migrate
	uv run python manage.py runworker & worker=$$!; \
	trap "kill $$worker 2>/dev/null" EXIT; trap "exit 130" INT; trap "exit 143" TERM; \
	uv run python manage.py runserver
