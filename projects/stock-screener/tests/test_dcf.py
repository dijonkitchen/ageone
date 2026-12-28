import json

import pandas as pd
import pytest

from screener.cli import main
from screener.dcf import DCFAssumptions, dcf
from screener.valuation import intrinsic_values


@pytest.mark.criteria("FUN-2")
def test_dcf_hand_computed():
    # fcf0=100, no growth, 1 year, r=10%, no terminal growth, 10 shares.
    result = dcf(100.0, 10.0, 0.0, DCFAssumptions(growth_rate=0.0, years=1, discount_rate=0.10, terminal_growth=0.0))
    assert result.enterprise_value == pytest.approx(1000.0)
    assert result.intrinsic_value_per_share == pytest.approx(100.0)


def test_dcf_subtracts_net_debt():
    assumptions = DCFAssumptions(growth_rate=0.0, years=1, discount_rate=0.10, terminal_growth=0.0)
    result = dcf(100.0, 10.0, net_debt=500.0, assumptions=assumptions)
    assert result.equity_value == pytest.approx(500.0)
    assert result.intrinsic_value_per_share == pytest.approx(50.0)


@pytest.mark.criteria("FUN-2")
def test_dcf_rejects_bad_assumptions():
    with pytest.raises(ValueError):
        DCFAssumptions(discount_rate=0.02, terminal_growth=0.05)
    with pytest.raises(ValueError):
        DCFAssumptions(discount_rate=0.05, terminal_growth=0.05)
    with pytest.raises(ValueError):
        DCFAssumptions(years=0)
    with pytest.raises(ValueError):
        dcf(100.0, 0.0, 0.0)


def quotes(**prices):
    return pd.DataFrame([{"ticker": t, "price": p, "currency": "USD"} for t, p in prices.items()])


@pytest.mark.criteria("FUN-2")
def test_intrinsic_values_rank_companies_by_upside(con):
    frame = intrinsic_values(con, quotes(FAST=50.0, SLOW=1.0, BLK=1000.0))
    assert frame["ticker"].tolist() == ["SLOW", "FAST", "BLK"]  # cheapest for its cash flow first
    values = frame.set_index("ticker")
    # What roi's own SEC parser and DCF gave for the same Company Facts before the projects were combined. BlackRock
    # differs by 0.1% because roi divided by shares on the filing's cover page, weeks after year end.
    assert values.loc["FAST", "intrinsic_value"] == pytest.approx(23.35394, rel=1e-5)
    assert values.loc["BLK", "intrinsic_value"] == pytest.approx(458.9973, rel=2e-3)
    assert values.loc["FAST", "upside"] == pytest.approx(23.35394 / 50 - 1, rel=1e-4)


def test_no_intrinsic_value_where_it_means_nothing(con):
    # A company priced in another currency is flagged, not valued; an unloaded ticker has no row.
    frame = intrinsic_values(con, pd.DataFrame([{"ticker": "FAST", "price": 50.0, "currency": "EUR"},
                                                {"ticker": "NOPE", "price": 1.0, "currency": "USD"}]))
    assert frame["ticker"].tolist() == ["FAST"]
    assert frame["price_flag"].notna().all() and frame["intrinsic_value"].isna().all() and frame["upside"].isna().all()


def test_dcf_command(db_path, prices_dir, tmp_path, capsys):
    common = ["--db", str(db_path), "--prices-db", str(tmp_path / "p.duckdb"), "--prices-dir", str(prices_dir)]
    main([*common, "dcf", "FAST,SLOW", "NOPE", "--discount", "0.12", "--format", "json"])
    captured = capsys.readouterr()
    payload = json.loads(captured.out)
    assert payload["assumptions"]["discount_rate"] == 0.12 and "not investment advice" in payload["disclaimer"]
    assert {r["ticker"] for r in payload["rows"]} == {"FAST", "SLOW"}
    assert "NOPE" in captured.err
    with pytest.raises(SystemExit, match="discount_rate must exceed"):
        main([*common, "dcf", "FAST", "--discount", "0.01"])
