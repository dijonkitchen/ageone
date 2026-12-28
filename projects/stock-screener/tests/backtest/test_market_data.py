import json
from datetime import datetime

import pandas as pd
import pytest

from screener.backtest.domain import Security
from screener.backtest.market_data import InMemoryMarketData, bars_from_history
from screener.backtest.screening import MinAvgVolume, Snapshot
from screener.cli import main


def history(rows):
    frame = pd.DataFrame(rows, columns=["ticker", "date", "close", "volume"])
    return frame.assign(date=pd.to_datetime(frame["date"]))


@pytest.mark.criteria("DATA-1")
def test_history_becomes_bars_in_order_on_shared_days() -> None:
    bars = bars_from_history(
        history(
            [
                ("AAA", "2024-01-03", 11.5, 2_000),
                ("AAA", "2024-01-02", 10.5, 1_000),
                ("AAA", "2024-01-04", 12.0, 1_000),
                ("BBB", "2024-01-02", 5.0, None),
                ("BBB", "2024-01-03", 6.0, None),
            ]
        ),
        ["aaa", "BBB"],
    )
    a, b = bars[Security("AAA")], bars[Security("BBB")]
    assert [x.ts for x in a] == [datetime(2024, 1, 2), datetime(2024, 1, 3)]
    assert [x.ts for x in b] == [x.ts for x in a]  # BBB has no 4 January
    assert a[0].close == 10.5 and a[0].volume == 1_000
    assert b[0].volume is None and b[0].open is None  # unknown, not zero


def test_missing_history_is_named() -> None:
    rows = history([("AAA", "2024-01-02", 1.0, 1), ("BBB", "2024-01-03", 1.0, 1)])
    with pytest.raises(ValueError, match="CCC"):
        bars_from_history(rows, ["AAA", "CCC"])
    with pytest.raises(ValueError, match="no day when all"):
        bars_from_history(rows, ["AAA", "BBB"])


@pytest.mark.criteria("SCR-1")
def test_unknown_volume_raises_instead_of_failing_the_filter() -> None:
    bars = bars_from_history(history([("AAA", "2024-01-02", 1.0, None)]), ["AAA"])
    snap = Snapshot(Security("AAA"), bars[Security("AAA")])
    with pytest.raises(ValueError, match="no recorded volume"):
        MinAvgVolume(1, window=1)(snap)


def test_in_memory_limit_and_latest() -> None:
    rows = history([("AAA", f"2024-01-0{d}", float(d), 1) for d in range(1, 6)])
    market = InMemoryMarketData(bars_from_history(rows, ["AAA"]))
    assert [b.close for b in market.history(Security("AAA"), limit=2)] == [4.0, 5.0]
    assert market.latest(Security("AAA")).close == 5.0


@pytest.mark.criteria("ARCH-3")
def test_backtest_command_uses_the_screeners_prices(
    db_path, prices_dir, tmp_path, capsys
) -> None:
    common = ["--prices-db", str(tmp_path / "p.duckdb"), "--prices-dir"]
    command = [*common, str(prices_dir), "backtest", "FAST,SLOW", "BLK", "--years"]
    main([*command, "10", "--format", "json"])
    first = json.loads(capsys.readouterr().out)
    assert first["tickers"] == ["FAST", "SLOW", "BLK"] and first["days"] > 1_000
    assert first["report"]["n_trades"] > 0
    assert len(first["report"]["equity_curve"]) == first["days"]
    main([*command, "10", "--format", "json"])
    assert json.loads(capsys.readouterr().out) == first
    with pytest.raises(SystemExit, match="NOPE"):
        main([*common, str(prices_dir), "backtest", "NOPE"])
