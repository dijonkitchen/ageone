"""A small made-up universe, so ``screener backtest`` can show the whole pipeline with no data or network."""

from __future__ import annotations

import math
from datetime import datetime, timedelta

from .domain import Bar, Security


def _series(*, base: float, drift: float, n: int = 80) -> list[Bar]:
    """A deterministic synthetic price series (sine wiggle around a drift)."""
    start = datetime(2024, 1, 1)
    bars = []
    for i in range(n):
        close = base * (1 + drift) ** i + math.sin(i / 3) * base * 0.01
        bars.append(
            Bar(start + timedelta(days=i), close, close, close, close, 1_000_000)
        )
    return bars


def sample_universe() -> dict[Security, list[Bar]]:
    return {
        Security("RISE"): _series(base=100, drift=0.01),
        Security("FLAT"): _series(base=50, drift=0.0),
        Security("FALL"): _series(base=80, drift=-0.01),
    }
