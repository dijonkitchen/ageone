# `make check` is what CI runs for this project (see the root .github/workflows/projects.yml).
# Started before the project template; it adopts the template's lint and tests everywhere, and its
# format check and strict mypy for the pure modules, but not yet for the data and page modules,
# which predate both. Run inside the root `make shell` environment.

.DEFAULT_GOAL := check
# Each project's own venv, even where the environment points uv at a shared one.
export UV_PROJECT_ENVIRONMENT := $(CURDIR)/.venv
.PHONY: check fix

# Standard library only, formatted, and strictly typed (tests/test_architecture.py checks the first).
PURE := src/screener/backtest src/screener/dcf.py src/screener/options.py src/screener/research.py

check: ## Lint, format check, typecheck, and tests on recorded fixtures, with the network blocked.
	uv sync --locked
	uv run ruff check .
	uv run ruff format --check $(PURE) tests/backtest
	uv run mypy $(PURE)
	uv run pytest

fix: ## Apply lint and format fixes.
	uv run ruff check --fix .
	uv run ruff format $(PURE) tests/backtest
