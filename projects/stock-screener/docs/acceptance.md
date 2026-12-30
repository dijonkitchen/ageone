# Acceptance criteria

The criteria for the parts that came from the roi project ([spec](../specs/SPEC-2026-09-30-roi-rebuild.md)): backtests, options, discounted cash flow, and the research assistant, plus the figures they rest on.
They began as the old repo's specs 0001 to 0005 and were reworded where the screener's own pipeline now does the job ([decision](decisions/2026-12-26-combine-roi.md)).
Each has an ID; every test that checks one says so with `@pytest.mark.criteria("<ID>")`, and `tests/test_acceptance.py` fails if a criterion here has no test or a test cites an unknown one.

## Architecture

- **ARCH-1**: the pure modules (`backtest/`, `dcf`, `options`, `research`) import only the standard library and each other.
- **ARCH-2**: the full test suite runs with no network access.
- **ARCH-3**: `uv run screener backtest` screens a sample universe offline and prints an evaluation report; with tickers, it does the same on the screener's price history.

## Safety

- **SAFE-1**: no code path can place a live order: the only `Broker` in the package is `PaperBroker`, and nothing imports a broker SDK.
- **SAFE-2**: code hidden in a cache file can't run: `diskcache`, which runs it on read, is not installed, and OpenBB's SEC cache reads nothing without it.

## Screening

- **SCR-1**: a snapshot with fewer bars than a requested window raises `ValueError` rather than returning a misleading metric, and so does a volume filter on days with no recorded volume.
- **SCR-2**: `all_of()` with no filters passes everything; `any_of()` with no filters passes nothing.
- **SCR-3**: `Screener` returns only snapshots passing every filter.
- **SCR-4**: with a `score`, results are sorted descending and ties keep input order (stable sort).
- **SCR-5**: filters are pure: calling one never changes the snapshot.

## Trading and evaluation

- **TRD-1**: `PaperBroker` conserves value: cash plus position market value only changes through fills.
- **TRD-2**: each risk limit raises its own exception and leaves state unchanged.
- **TRD-3**: `backtest` is deterministic: the same inputs give an identical `EvalReport`.
- **TRD-4**: `max_drawdown` is non-negative, and `0.0` for a rising equity curve.

## Fundamentals, valuation, and allocation

- **FUN-1**: figures come from the latest annual filing, never a quarterly one, and include debt reported only as one current total.
- **FUN-2**: the DCF (discounted cash flow) matches a hand-computed example, rejects a discount rate at or below terminal growth, and ranks companies from the database by upside over the price.
- **FUN-3**: price ratios are empty, not a crash or a misleading number, when what they divide by is zero or negative.
- **FUN-4**: Kelly allocations are long only, never exceed the total or a holding's cap, stay optimal when the total binds, and count correlated holdings as the shared bet they are.
- **FUN-5**: loading filings does no network I/O in tests.
- **FUN-6**: each per-share metric has growth over the year before and a median growth; growth is missing when the prior value is not positive or the prior year is missing.
- **FUN-7**: each metric has one value per fiscal year, adjusted for stock splits, and a year missing a figure keeps the metrics that don't need it.

## Options and stock price consistency

- **OPT-1**: Black-Scholes matches a known at-the-money value and satisfies put-call parity.
- **OPT-2**: implied volatility round-trips a model price and returns `None` when the price can't be reached.
- **OPT-3**: `parity_scan` flags only misaligned pairs and ignores unpaired contracts.
- **OPT-4**: `OptionQuote` rejects a security that isn't an option.

## Market data

- **DATA-1**: the pure modules load without OpenBB, DuckDB, pandas, or any other installed package, and the price provider's daily history maps to bars without a network in tests.

## Research assistant

- **RES-1**: the model is chosen by role from `harness/models.json`; no model ID appears in the code.
- **RES-2**: every company on the shortlist gets a summary, every sentence cites at least one source, and every citation is one of that company's sources; an answer that fails is rejected.
- **RES-3**: the assistant never places or suggests orders: it has no broker, its prompt forbids advice and treats sources as untrusted, and an answer that suggests an order, position, or price target is rejected.
- **RES-4**: an eval of it (`evals/cases/roi-cited-research`) runs through the harness runner, with the same prompt and checks as the code.
