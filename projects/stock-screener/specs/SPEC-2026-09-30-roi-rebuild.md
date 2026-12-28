# SPEC-2026-09-30-roi-rebuild: Valuation, Backtests, Options, and Research

Restarts [dijonkitchen/roi](https://github.com/dijonkitchen/roi) as part of the stock screener, per [Projects in ageone](../../../docs/decisions/2026-09-30-projects-in-ageone.md): the old repo is a reference only.
It was first specced as its own project, `projects/roi/`; JC chose to combine the two on 2026-12-26 ([decision](../docs/decisions/2026-12-26-combine-roi.md)).

Tools to value stocks, evaluate strategies with paper money, check option prices, and research a shortlist, built on the [stock screener](SPEC-2026-10-03-stock-screener.md)'s filings and the [portfolio spec](SPEC-2026-10-03-portfolio-kelly.md)'s prices and position sizes.

## Functional requirements

- **One source for each number**: filings, ratios, growth, price history, and Kelly sizing come from the screener; nothing here reads or computes them a second way.
- **Backtests**: composable filters on recent prices (average, momentum, volume), strategies that emit signals, a paper broker enforcing risk limits, and a harness producing an evaluation report (return, maximum drawdown, trades).
  They run on the screener's price history for any tickers, or on a made-up sample with no data or network.
- **Valuation**: a two-stage discounted cash flow value per share from the latest annual filing, and companies ranked by upside over the live price, with the growth, discount rate, and years set by the user.
- **Options**: Black-Scholes prices, implied volatility, and a scan for calls and puts whose prices contradict each other.
- **Research**: a large language model (LLM) assistant that picks its model by role through the model roles config from [SPEC-2026-09-26-vendor-neutral-ai-harness](../../../specs/SPEC-2026-09-26-vendor-neutral-ai-harness.md), never a model ID in code, and summarizes a shortlist's filings and news, each summary citing its sources; it never places or suggests orders.
- The old repo's screening, trading, fundamentals, and options criteria carry over in [`docs/acceptance.md`](../docs/acceptance.md), reworded where the screener now does the job.

## Non-functional requirements

- Safe by default: no code path can place a live order.
- Offline tests: every test in the project runs with the network blocked.
- The backtest, valuation, options, and research modules are pure: they import only the standard library, so they run and can be graded without the project's packages.
- Not financial advice: outputs say so, and a backtest says what it leaves out (fees, spreads, taxes, dividends).

### Out of scope

- Live trading, a live options chain, American option pricing, and backtesting the Kelly allocation.
- Fetching filing texts and news for the research assistant; it reads the shortlist it is given.

## Definition of done

1. A decision record says what was kept from each project, what was dropped, and why.
2. The project is set up by `make`, and its CI job passes on `main`.
3. Screening, backtesting, and paper trading pass tests citing their acceptance criteria.
4. `screener backtest` backtests a sample universe offline, and real tickers on the screener's price history.
5. `screener dcf` ranks companies loaded by the screener.
6. The research assistant produces cited summaries for a sample shortlist, and an eval of it runs through the SPEC-2026-09-26-vendor-neutral-ai-harness runner.
7. Tests show that the combined project gives both originals' results, or the decision record explains the difference.
