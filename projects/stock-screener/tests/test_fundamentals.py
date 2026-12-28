"""The roi project's Company Facts fixtures and expected figures, now read by the screener's pipeline.

roi had its own small SEC parser; these are its tests' inputs, unchanged, so one pipeline has to give the answers
both projects relied on. Where the two differed on purpose, the test says so.
"""

import copy

import pytest

from screener import pipeline, store
from screener.company import company_report


def as_filed(facts):
    """The fixture as the SEC would send it: with total assets, and the filing behind each fact.

    roi's parser needed neither; OpenBB skips a balance sheet that has no total.
    """
    out = copy.deepcopy(facts)
    gaap = out["facts"]["us-gaap"]
    equity = gaap["StockholdersEquity"]["units"]["USD"]
    gaap["Assets"] = {"units": {"USD": [{**fact, "val": 2 * fact["val"]} for fact in equity]}}
    for concepts in out["facts"].values():
        for concept in concepts.values():
            for rows in concept["units"].values():
                for fact in rows:
                    year = int(fact["end"][:4])
                    fact.update(accn=f"0000000001-{year}-{fact['form']}", fy=year, filed=fact.get("filed", f"{year}-11-01"))
    return out


def load(facts):
    facts = as_filed(facts)
    con = store.connect(":memory:")
    pipeline.load_company(con, 1, {"cik": 1, "entityName": "Example Co", **facts}, {"ticker": "X"}, pit_mode=False)
    return con


def _usd_annual(val):
    return {
        "units": {
            "USD": [
                {
                    "start": "2022-10-01",
                    "end": "2023-09-30",
                    "val": val,
                    "form": "10-K",
                    "fp": "FY",
                }
            ]
        }
    }


def _usd_instant(val):
    return {
        "units": {
            "USD": [{"end": "2023-09-30", "val": val, "form": "10-K", "fp": "FY"}]
        }
    }


COMPANY_FACTS = {
    "cik": 320193,
    "entityName": "Example Co",
    "facts": {
        "dei": {
            "EntityCommonStockSharesOutstanding": {
                "units": {
                    "shares": [
                        {
                            "end": "2023-09-30",
                            "val": 15_000_000_000,
                            "form": "10-K",
                            "fp": "FY",
                        }
                    ]
                }
            }
        },
        "us-gaap": {
            "Revenues": {
                "units": {
                    "USD": [
                        {
                            "start": "2022-10-01",
                            "end": "2023-09-30",
                            "val": 383_000_000_000,
                            "form": "10-K",
                            "fp": "FY",
                        },
                        # a quarterly point that must be ignored in favor of the annual one
                        {
                            "start": "2023-07-01",
                            "end": "2023-09-30",
                            "val": 90_000_000_000,
                            "form": "10-Q",
                            "fp": "Q4",
                        },
                    ]
                }
            },
            "NetIncomeLoss": _usd_annual(97_000_000_000),
            "NetCashProvidedByUsedInOperatingActivities": _usd_annual(110_000_000_000),
            "PaymentsToAcquirePropertyPlantAndEquipment": _usd_annual(11_000_000_000),
            "CashAndCashEquivalentsAtCarryingValue": _usd_instant(30_000_000_000),
            "StockholdersEquity": _usd_instant(62_000_000_000),
            "LongTermDebt": _usd_instant(95_000_000_000),
            "DebtCurrent": _usd_instant(15_000_000_000),
        },
    },
}


def _flow(year, val):
    return {
        "start": f"{year}-01-01",
        "end": f"{year}-12-31",
        "val": val,
        "form": "10-K",
        "fp": "FY",
        "filed": f"{year + 1}-02-15",
    }


def _instant(year, val):
    return {
        "end": f"{year}-12-31",
        "val": val,
        "form": "10-K",
        "fp": "FY",
        "filed": f"{year + 1}-02-15",
    }


def _flows(unit, by_year):
    return {"units": {unit: [_flow(y, v) for y, v in by_year.items()]}}


def _instants(by_year):
    return {"units": {"USD": [_instant(y, v) for y, v in by_year.items()]}}


# 10% per-year growth in revenue, net income, OCF; flat 10 diluted shares.
MULTI_YEAR_FACTS = {
    "facts": {
        "us-gaap": {
            "Revenues": _flows("USD", {2021: 1000, 2022: 1100, 2023: 1210}),
            "NetIncomeLoss": _flows("USD", {2021: 100, 2022: 110, 2023: 121}),
            "NetCashProvidedByUsedInOperatingActivities": _flows(
                "USD", {2021: 150, 2022: 165, 2023: 181.5}
            ),
            "PaymentsToAcquirePropertyPlantAndEquipment": _flows(
                "USD", {2021: 50, 2022: 55, 2023: 60.5}
            ),
            "WeightedAverageNumberOfDilutedSharesOutstanding": _flows(
                "shares", {2021: 10, 2022: 10, 2023: 10}
            ),
            "StockholdersEquity": _instants({2021: 500, 2022: 550, 2023: 605}),
            "CashAndCashEquivalentsAtCarryingValue": _instants(
                {2021: 80, 2022: 80, 2023: 80}
            ),
            "LongTermDebt": _instants({2021: 200, 2022: 200, 2023: 200}),
        }
    }
}


@pytest.mark.criteria("FUN-1")
def test_latest_annual_figures_not_quarterly_ones():
    latest = company_report(load(COMPANY_FACTS), 1).series.loc[2023]
    shares = latest["shares"]
    assert shares == 15_000_000_000
    assert latest["net_margin"] == pytest.approx(97 / 383)  # the annual 383 billion, not the quarter's 90
    assert latest["fcf"] == 99_000_000_000  # 110 - 11
    assert latest["debt_ps"] * shares == pytest.approx(110_000_000_000)  # 95 long + 15 current
    assert (latest["debt_ps"] - latest["cash_ps"]) * shares == pytest.approx(80_000_000_000)  # 110 - 30


@pytest.mark.criteria("FUN-7")
def test_one_value_per_fiscal_year():
    series = company_report(load(MULTI_YEAR_FACTS), 1).series
    assert series.index.tolist() == [2021, 2022, 2023]
    assert series["revenue_ps"].tolist() == pytest.approx([100.0, 110.0, 121.0])  # over 10 diluted shares
    assert series.loc[2023, "fcf"] == pytest.approx(121.0)  # 181.5 - 60.5


@pytest.mark.criteria("FUN-6")
def test_yearly_and_median_growth():
    con = load(MULTI_YEAR_FACTS)
    growth = company_report(con, 1).growth
    assert growth["revenue_ps"].isna().tolist() == [True, False, False]
    assert growth["revenue_ps"].dropna().tolist() == pytest.approx([0.1, 0.1])
    stats = con.execute("select stat, value from stats where metric = 'revenue_ps' and \"window\" = '10'").fetchall()
    assert dict(stats)["growth_median"] == pytest.approx(0.1) and dict(stats)["cagr"] == pytest.approx(0.1)
