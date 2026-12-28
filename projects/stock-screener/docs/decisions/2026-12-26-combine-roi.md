# Decision Record 2026-12-26: Combine roi into the Stock Screener

## Status timeline

2026-12-26: Proposed by Claude, at JC's request ("Combine them").
Supersedes [roi Stack](2026-10-23-roi-stack.md).

## Objective Context

### Simple, lovable, complete must haves

#### Functional

One project for screening stocks, valuing and sizing them, backtesting strategies, and researching a shortlist, instead of two that both read company filings, computed ratios, screened, sized by Kelly, and downloaded prices.

#### Non-functional

Every number either project's tests relied on stays the same, or the difference is explained here.

### Nice to haves

#### Functional

#### Non-functional

Easy to rename or split again.

### Avoid out of scope runaway rabbit hole risks

#### Functional

New features beyond connecting the parts, such as a live options chain, filing texts for the research assistant, or short positions.

#### Non-functional

## Decision

One project, `projects/stock-screener/`, with one package (`screener`), one command (`screener`), and one lock file.
The screener's pipeline is the only source of filings, ratios, growth, prices, and position sizes; what only roi had sits on top of it:

- `backtest/`: price filters (average, momentum, volume), the momentum strategy, the paper broker with its risk limits, and the backtest harness.
  `screener backtest TICKER...` now runs them on the screener's price history; with no tickers it runs roi's made-up sample.
- `dcf.py`: the discounted cash flow (DCF) model.
  `screener dcf TICKER...` values companies from the database and ranks them by upside over the live price.
- `options.py`: Black-Scholes prices, implied volatility, and the put-call parity check.
  A library only, as in roi, since neither project has a source of option prices.
- `research.py`: the cited research assistant, as `screener research`, with its prompt and checks unchanged.

These four stay pure: standard library only, no network, strictly typed.
`tests/test_architecture.py` checks it, and the eval grader depends on it.

### What both did, and which version stayed

| Job | roi | Stock screener | Kept |
|---|---|---|---|
| Read filings | Its own parser over about 20 tags | OpenBB's standardized statements plus gap fills | Screener, after two fixes below |
| Stock splits | None | Adjusted | Screener: on a company growing 16% a year through two splits, roi reports -0.4% |
| Per-share growth | Yearly, median, and compound growth | Compound growth, streaks, and consistency | Screener, plus roi's yearly and median growth |
| Price ratios | 8 ratios, negative for a loss | 9 ratios, empty where they mean nothing | Screener, plus roi's enterprise value and EV/FCF |
| Kelly sizing | Each stock alone, then scaled to fit | All stocks together, optimized under the limits | Screener: for two stocks that move together (correlation 0.9), roi bets 28% on each and the screener 15% |
| Daily prices | OpenBB, no cache | OpenBB, cached | Screener, now with open, high, low, and volume, which roi's volume filter needs |
| Screening | On recent prices | On filings and price ratios | Both: they answer different questions |

### What the comparison found in the screener

Running both on the same filings showed two gaps in the screener, fixed here:

- **Revenue**: BlackRock's 2023 revenue read $11.0 billion instead of $17.9 billion, because one of its tags covers only part of it, so its revenue per share seemed to grow 43.5% a year instead of 12.7%.
  `standardize.py` now corrects total revenue when operating income plus operating expenses adds up to contract revenue instead.
- **Debt**: a company that reports its current debt as one total (`DebtCurrent`) had that debt left out.
  A gap fill now reads it.

Databases loaded earlier need `screener refresh --full` to pick up both.

### What was dropped on purpose

- **Kelly bets from DCF upside** (`kelly_estimates`): it used the whole gap between value and price as one year's expected return, so a stock 50% below its value counted as earning 50% this year.
  The portfolio file's other return methods, or a typed return, take its place.
- **A core that installs with nothing else**: the project needs OpenBB, DuckDB, pandas, and Streamlit.
  The four pure modules still run without them.
- **A DCF value for a company losing cash**: roi grew the loss into a negative value; now it is empty.
- roi's own fundamentals ports, its SEC and OpenBB adapters, and its `roi` command.

### Results that differ from the originals

- Backtests, option prices, implied volatilities, and the research prompt are identical: checked on 16 backtests of about 1,600 days, 1,000 option prices, and the demo's 27.65% return.
- Of the screener's 782 metric values for the test companies, 3 changed, all from BlackRock's 2023 revenue; the portfolio weights and screen ranks tested are the same.
- DCF values match roi's within 0.2%: roi divided by the share count on the filing's cover page, the screener by the one at year end.

### High-level C4(context/container/component/code) diagram

```text
SEC filings --> screener pipeline --> DuckDB --> screens, ratios, dcf --> portfolio (Kelly)
Price provider --> price cache ------------------^        |
                        \--> backtest/ (price filters --> strategy --> PaperBroker --> report)
shortlist + sources --> research --> model by role --> checks --> cited summaries
```

### Choices and Tradeoffs/Risks

Why combine, from first principles:

1. **Why does two of anything matter?** A filing has one true revenue; two readers can disagree about it, and here they did.
2. **Why did they disagree?** Each had only its own tests, which checked it against itself.
3. **Why didn't anyone notice?** Nothing ran both on the same input until now.
4. **Why does that cost money?** Growth, value, and bet size are all computed from those figures, so an error in revenue or splits becomes a wrong position.
5. **Why keep the screener's side?** It handles the hard cases (splits, restatements, correlated stocks), and roi's simpler versions can't without growing into it.

The strongest case against: roi ran anywhere Python does, with nothing to install, and passed 96 tests.
Tying it to about 150 packages means an OpenBB upgrade can now stop a backtest that never needed OpenBB.
Keeping the four modules pure limits that: they can move to their own project in one folder move plus three files.
I would change my mind if backtests were wanted somewhere the screener's packages can't go, or if the two were going to be dropped separately.

Home and name: `projects/stock-screener/` stays, because it is on `main` with links and open dependency updates pointing at it, while roi's code never was.
The name now undersells the project; renaming is a folder move, a package rename, and link fixes, best done once those updates are merged.

roi's spec keeps its ID and moves here, so `projects/roi/` goes away.
The eval case keeps its ID, `roi-cited-research`, so its recorded results still count: its prompt is byte for byte the same and its checks are the same code.

Only the four pure modules have the project template's format check and strict types.
Extending both to the rest is worth its own change, since it would touch nearly every line.

### Dependencies

mypy joins the development tools; roi's optional `openbb` package goes, since the screener already uses OpenBB's own provider packages.

### Interfaces

- `screener backtest [TICKER...]`, `screener dcf TICKER...`, and `screener research [--role ROLE] [--prompt] [--check FILE]`.
- `bars_from_history(history, tickers)` turns the price cache's table into bars for a backtest, on the days every ticker traded.
- `SCREENER_MODELS_FILE` replaces `ROI_MODELS_FILE`.

## Key Results and retrospective feedback
