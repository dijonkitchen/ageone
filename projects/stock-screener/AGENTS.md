# stock-screener

Screens US-listed companies on 10+ years of split-adjusted per-share history from SEC EDGAR XBRL filings, then values them, sizes a portfolio, backtests price strategies with paper money, and researches a shortlist.
Nothing places a live order.
The root [`AGENTS.md`](../../AGENTS.md) applies here too; this file adds only what is specific to this project.

## Read first

- [Spec](specs/SPEC-2026-10-03-stock-screener.md): what to build and the definition of done.
- [Portfolio spec](specs/SPEC-2026-10-03-portfolio-kelly.md): live prices, price ratios, and fractional Kelly allocation.
- [Valuation, backtests, options, and research spec](specs/SPEC-2026-09-30-roi-rebuild.md): what came from the old roi project, with its [acceptance criteria](docs/acceptance.md).
- [Combine roi](docs/decisions/2026-12-26-combine-roi.md): what each project contributed and why.
- [Stack decision](docs/decisions/2026-10-03-stock-screener-stack.md): Python with uv, OpenBB's SEC and price providers, DuckDB, pandas, and Streamlit.
- [README](README.md): commands and how the pipeline fits together.

## Commands

Run from this folder, inside the root `make shell` environment.

- `make check`: lint, format check and types for the pure modules, and tests, as CI runs them whenever this folder changes.
- `uv run pytest`: tests on recorded fixtures, no network.
- `make fix`: apply lint and format fixes.
- `uv run screener backtest`: backtest a made-up sample, offline.
- `uv run screener research`: cited summaries of a sample shortlist, by the `default` model role (`--role cheap` for another); needs the key of the gateway in `harness/models.json` (`AI_GATEWAY_API_KEY` by default). `--prompt` prints the prompt without one.
- From the repo root, `evals/run --harness direct --model default --case roi-cited-research`: the assistant's eval (needs the same key).
- `uv run screener refresh --tickers AAPL,MSFT` then `uv run screener spot-check`: compare loaded values with the 10-K numbers in `spot_check.toml`; needs SEC access and a `config.toml` (git-ignored) copied from `config.example.toml`.

## Rules

- Never commit `config.toml` (it holds the SEC contact and price provider keys), `screener.duckdb`, or `screener.prices.duckdb`.
- Price provider keys stay in the Python process: never pass them to the page or into a portfolio or screen file.
- The SEC rejects some User-Agent strings (anything with a github.com address); use a `Name contact@domain` form.
- After an OpenBB upgrade, rerun the spot check, then regenerate fixtures with `uv run python tests/record_standardized.py`.
- `backtest/`, `dcf.py`, `options.py`, and `research.py` import only the standard library and each other; the eval grader runs `research.py` with nothing installed. Data reaches them from the database and price cache in `cli.py` and `valuation.py`.
- `PaperBroker` is the only broker. A live broker would need its own spec.
- No model IDs in code: the research assistant takes a role from `harness/models.json`, and its checks reject anything that suggests an order.
- Tag tests of the acceptance criteria with their IDs (`@pytest.mark.criteria("SCR-1")`); add new criteria to `docs/acceptance.md`.
- If the research prompt or sample changes, regenerate `prompt` in `evals/cases/roi-cited-research/case.json` from `uv run screener research --prompt` (a test says when).
