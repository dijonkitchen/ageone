"""Sources of price bars for screening and backtests.

``InMemoryMarketData`` serves whole series. ``ReplayMarketData`` reveals history one bar at a time:
the backtest harness steps its clock with :meth:`~ReplayMarketData.advance`, and ``history`` and
``latest`` only ever return bars up to the current cursor, so a strategy cannot peek at the future.
``bars_from_history`` turns the screener's daily price history into bars for either.
"""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from datetime import datetime
from typing import Any

from .domain import Bar, Security


def _known(value: Any) -> float | None:
    """A price field as a float, or ``None`` where the source recorded none (NaN or missing)."""
    if value is None or math.isnan(value):
        return None
    return float(value)


def bars_from_history(
    history: Any, tickers: Sequence[str]
) -> dict[Security, list[Bar]]:
    """Bars per ticker from a price history table (``screener.prices.HISTORY_COLUMNS``), oldest first.

    Keeps only the days every ticker traded, because a backtest walks one shared timeline.
    """
    wanted = list(dict.fromkeys(t.upper() for t in tickers))
    by_ticker: dict[str, dict[datetime, Bar]] = {t: {} for t in wanted}
    for row in history.itertuples(index=False):
        close = _known(row.close)
        if row.ticker not in by_ticker or close is None:
            continue
        ts = datetime(row.date.year, row.date.month, row.date.day)
        volume = _known(getattr(row, "volume", math.nan))
        by_ticker[row.ticker][ts] = Bar(
            ts,
            _known(getattr(row, "open", math.nan)),
            _known(getattr(row, "high", math.nan)),
            _known(getattr(row, "low", math.nan)),
            close,
            None if volume is None else int(volume),
        )
    missing = [t for t in wanted if not by_ticker[t]]
    if missing:
        raise ValueError(f"no price history for {', '.join(missing)}")
    shared = sorted(set.intersection(*(set(days) for days in by_ticker.values())))
    if not shared:
        raise ValueError(f"no day when all of {', '.join(wanted)} traded")
    return {Security(t): [by_ticker[t][ts] for ts in shared] for t in wanted}


class InMemoryMarketData:
    """Serves pre-loaded bars. Implements ``MarketDataProvider``."""

    def __init__(self, bars: Mapping[Security, Sequence[Bar]]) -> None:
        self._bars: dict[str, list[Bar]] = {}
        self._securities: dict[str, Security] = {}
        for security, series in bars.items():
            if not series:
                raise ValueError(f"{security.symbol} has no bars")
            self._securities[security.symbol] = security
            self._bars[security.symbol] = list(series)

    def universe(self) -> Sequence[Security]:
        return tuple(self._securities.values())

    def history(self, security: Security, *, limit: int | None = None) -> Sequence[Bar]:
        series = self._bars[security.symbol]
        if limit is not None:
            return tuple(series[-limit:])
        return tuple(series)

    def latest(self, security: Security) -> Bar:
        return self._bars[security.symbol][-1]


class ReplayMarketData:
    """Reveals pre-loaded bars one day at a time. Implements ``MarketDataProvider``."""

    def __init__(self, bars: Mapping[Security, Sequence[Bar]]) -> None:
        if not bars:
            raise ValueError("replay needs at least one security")
        self._securities: dict[str, Security] = {}
        self._bars: dict[str, list[Bar]] = {}
        lengths = set()
        for security, series in bars.items():
            if not series:
                raise ValueError(f"{security.symbol} has no bars")
            self._securities[security.symbol] = security
            self._bars[security.symbol] = list(series)
            lengths.add(len(series))
        if len(lengths) != 1:
            raise ValueError("all securities must share one aligned timeline")
        self._length = lengths.pop()
        self._cursor = 0  # number of bars revealed

    @property
    def timeline_length(self) -> int:
        return self._length

    @property
    def cursor(self) -> int:
        return self._cursor

    def advance(self) -> bool:
        """Reveal the next bar. Returns ``False`` once the timeline is spent."""
        if self._cursor >= self._length:
            return False
        self._cursor += 1
        return True

    def universe(self) -> Sequence[Security]:
        return tuple(self._securities.values())

    def history(self, security: Security, *, limit: int | None = None) -> Sequence[Bar]:
        revealed = self._bars[security.symbol][: self._cursor]
        if limit is not None:
            return tuple(revealed[-limit:])
        return tuple(revealed)

    def latest(self, security: Security) -> Bar:
        if self._cursor == 0:
            raise LookupError("no bars revealed yet; call advance() first")
        return self._bars[security.symbol][self._cursor - 1]
