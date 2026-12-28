import io
from datetime import date
from pathlib import Path

import duckdb
import pandas as pd
import pytest

from mle_lab import data, features
from mle_lab.config import FEATURE_SETS, STATIONS, Paths

FIXTURE = Path(__file__).parent / "data"


def test_fetch_downloads_past_halves_once_and_the_current_one_every_time(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    urls: list[str] = []

    def fake_urlopen(request: object, timeout: int) -> io.BytesIO:
        urls.append(request.full_url)  # type: ignore[attr-defined]
        return io.BytesIO(b"Balancing Authority\nERCO\n")

    monkeypatch.setattr("urllib.request.urlopen", fake_urlopen)
    paths = Paths(tmp_path)
    data.fetch(paths, first_year=2024, today=date(2025, 8, 1))
    assert sorted(p.name for p in paths.raw.iterdir()) == [
        "EIA930_BALANCE_2024_Jan_Jun.csv",
        "EIA930_BALANCE_2024_Jul_Dec.csv",
        "EIA930_BALANCE_2025_Jan_Jun.csv",
        "EIA930_BALANCE_2025_Jul_Dec.csv",
    ]
    assert all(u.startswith("https://www.eia.gov/electricity/gridmonitor/sixMonthFiles/") for u in urls)
    urls.clear()
    data.fetch(paths, first_year=2024, today=date(2025, 8, 2))
    assert [u.rsplit("/", 1)[1] for u in urls] == ["EIA930_BALANCE_2025_Jul_Dec.csv"]


def test_load_keeps_one_region_one_row_per_hour(lab: Paths) -> None:
    with duckdb.connect(str(lab.warehouse), read_only=True) as con:
        demand = con.execute("SELECT * FROM demand").df()
    assert len(demand) == 11664
    assert demand["utc_end"].is_unique
    assert demand["demand"].between(30_000, 90_000).all()


def row(con: duckdb.DuckDBPyConnection, utc_end: str) -> pd.Series:
    return con.execute("SELECT * FROM features WHERE utc_end = $t::TIMESTAMP", {"t": utc_end}).df().iloc[0]


def demand_at(con: duckdb.DuckDBPyConnection, utc_end: str) -> float:
    found = con.execute("SELECT demand FROM demand WHERE utc_end = $t::TIMESTAMP", {"t": utc_end}).fetchone()
    assert found is not None
    return float(found[0])


def test_features_follow_local_time_and_use_lagged_demand(lab: Paths) -> None:
    with duckdb.connect(str(lab.warehouse), read_only=True) as con:
        # The hour ending 18:00 UTC on Thursday 2024-07-04 is 12:00-13:00 in Texas (UTC-5 in summer).
        r = row(con, "2024-07-04 18:00")
        assert (r.date.date(), r.hour, r.dow, r.holiday) == (date(2024, 7, 4), 12, 4, 1)
        assert r.lag_2d == demand_at(con, "2024-07-02 18:00")
        assert r.lag_7d == r.naive_forecast == demand_at(con, "2024-06-27 18:00")
        # D-2 is 2024-07-02 local: hours ending 06:00 UTC on the 2nd through 05:00 UTC on the 3rd.
        day = con.execute(
            "SELECT avg(demand), min(demand), max(demand) FROM demand "
            "WHERE utc_end BETWEEN '2024-07-02 06:00' AND '2024-07-03 05:00'"
        ).fetchone()
        assert day is not None
        assert (r.prev_mean, r.prev_min, r.prev_max) == pytest.approx(day)
        # Winter is UTC-6; the spring-forward day has 23 hours.
        assert row(con, "2025-01-15 18:00").hour == 11
        assert con.execute("SELECT count(*) FROM features WHERE date = '2024-03-10'").fetchone() == (23,)


def test_features_never_see_past_the_cutoff(lab: Paths) -> None:
    """Changing demand from the morning of D-1 on changes none of D's features, only its label."""
    with duckdb.connect(str(lab.warehouse)) as con:
        query = "SELECT * FROM features WHERE date = '2024-08-15' ORDER BY utc_end"
        before = con.execute(query).df()
        # 2024-08-14 starts at 05:00 UTC in Texas; scramble everything from then on.
        con.execute("UPDATE demand SET demand = demand * 1.5 + 1000 WHERE utc_end > '2024-08-14 05:00'")
        features.build(con)
        after = con.execute(query).df()
    assert len(before) == 24
    labels = ["demand", "operator_forecast"]
    pd.testing.assert_frame_equal(before.drop(columns=labels), after.drop(columns=labels))
    assert (after["demand"] > before["demand"]).all()


def test_quality_checks_pass_on_real_data_and_catch_bad_data(lab: Paths) -> None:
    with duckdb.connect(str(lab.warehouse)) as con:
        assert features.check(con) == []
        con.execute("UPDATE demand SET demand = 999999 WHERE utc_end = '2024-07-04 18:00'")
        con.execute("DELETE FROM demand WHERE utc_end BETWEEN '2024-09-01' AND '2024-09-02'")
        assert features.check(con) == [
            "implausible demand (under a third or over triple the median)",
            "missing hours in the data",
        ]
        con.execute("DELETE FROM demand WHERE utc_end < '2024-06-01'")
        assert "under a year of hours" in features.check(con)


def test_labeled_holds_only_days_known_by_the_morning(lab: Paths) -> None:
    with duckdb.connect(str(lab.warehouse), read_only=True) as con:
        known = features.labeled(con, date(2024, 9, 1))
        tomorrow = features.day(con, date(2024, 9, 2))
    assert known["date"].max() == pd.Timestamp("2024-08-31")
    assert len(tomorrow) == 24


def test_fetch_weather_goes_one_request_at_a_time_and_downloads_past_years_once(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    events: list[str] = []

    def fake_urlopen(request: object, timeout: int) -> io.BytesIO:
        url = request.full_url  # type: ignore[attr-defined]
        events.append(url)
        return io.BytesIO(b"runtime,ftime\n" if "mos.py" in url else b"station,valid\n")

    monkeypatch.setattr("urllib.request.urlopen", fake_urlopen)
    monkeypatch.setattr("time.sleep", lambda seconds: events.append(f"sleep {seconds}"))
    paths = Paths(tmp_path)
    data.fetch_weather(paths, first_year=2024, today=date(2025, 8, 1))
    names = sorted(p.name for p in paths.raw.iterdir())
    assert len(names) == len(STATIONS) * 2 * 2  # Two kinds, two years.
    assert "MOS_GFS_KDFW_2024.csv" in names and "ASOS_KMAF_2025.csv" in names
    requests = [e for e in events if not e.startswith("sleep")]
    assert all(e.startswith("https://mesonet.agron.iastate.edu/cgi-bin/request/") for e in requests)
    assert "station=DFW&" in "".join(requests)  # ASOS takes the identifier without the K.
    # A pause before every request but the first.
    assert events[0] in requests and all(events[i].startswith("sleep") for i in range(1, len(events), 2))
    events.clear()
    data.fetch_weather(paths, first_year=2024, today=date(2025, 8, 2))
    requests = [e for e in events if not e.startswith("sleep")]
    assert len(requests) == len(STATIONS) * 2 and all("sts=2025-01-01" in e for e in requests)


def test_fetch_weather_refuses_a_response_that_is_not_data(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("urllib.request.urlopen", lambda request, timeout: io.BytesIO(b"Too many requests"))
    paths = Paths(tmp_path)
    with pytest.raises(SystemExit, match="unexpected response"):
        data.fetch_weather(paths, first_year=2025, today=date(2025, 8, 1))
    assert list(paths.raw.iterdir()) == []


def test_weather_loads_two_runs_a_day_and_one_observation_per_hour(lab: Paths) -> None:
    with duckdb.connect(str(lab.warehouse), read_only=True) as con:
        runs = con.execute("SELECT DISTINCT hour(run) AS h, station FROM weather_forecasts").df()
        assert set(runs["h"]) == {0, 18} and set(runs["station"]) == set(STATIONS)
        # The routine report at 17:53 UTC belongs to the hour ending 18:00.
        observed = con.execute(
            "SELECT temp FROM weather_observed WHERE station = 'KDFW' AND utc_end = '2024-07-04 18:00'"
        ).fetchone()
    assert observed == (pytest.approx(raw_observation("DFW", "2024-07-04 17:53")),)


def raw_observation(station: str, valid: str) -> float:
    found = duckdb.execute(
        "SELECT tmpf::DOUBLE FROM read_csv($f, all_varchar = true) WHERE station = $s AND valid = $v",
        {"f": str(FIXTURE / "ASOS_TX_2023-12_2025-05.csv.gz"), "s": station, "v": valid},
    ).fetchone()
    assert found is not None
    return float(found[0])


def forecast_at(con: duckdb.DuckDBPyConnection, station: str, run: str, valid: str) -> float:
    found = con.execute(
        "SELECT temp FROM weather_forecasts WHERE station = $s AND run = $r::TIMESTAMP AND valid = $v::TIMESTAMP",
        {"s": station, "r": run, "v": valid},
    ).fetchone()
    assert found is not None
    return float(found[0])


def test_weather_features_interpolate_the_00_utc_run_of_d_minus_1(lab: Paths) -> None:
    with duckdb.connect(str(lab.warehouse), read_only=True) as con:
        # The hour ending 18:00 UTC on 2024-08-15 has its middle at 17:30, between the run's 15:00 and 18:00 values.
        r = row(con, "2024-08-15 18:00")
        t15 = forecast_at(con, "KDFW", "2024-08-14 00:00", "2024-08-15 15:00")
        t18 = forecast_at(con, "KDFW", "2024-08-14 00:00", "2024-08-15 18:00")
        assert r.temp_dfw == pytest.approx(t15 + (t18 - t15) * 2.5 / 3)
        day = con.execute("SELECT max(temp_dfw), min(temp_dfw) FROM features WHERE date = '2024-08-15'").fetchone()
        assert day is not None
        assert (r.high_dfw, r.low_dfw) == pytest.approx(day)
        assert r.obs_temp_dfw == pytest.approx(raw_observation("DFW", "2024-08-15 17:53"))


def test_weather_falls_back_to_the_18_utc_run_of_d_minus_2_and_never_later(lab: Paths) -> None:
    with duckdb.connect(str(lab.warehouse)) as con:
        con.execute("DELETE FROM weather_forecasts WHERE station = 'KDFW' AND run = '2024-08-14 00:00'")
        features.build(con)
        t15 = forecast_at(con, "KDFW", "2024-08-13 18:00", "2024-08-15 15:00")
        t18 = forecast_at(con, "KDFW", "2024-08-13 18:00", "2024-08-15 18:00")
        assert row(con, "2024-08-15 18:00").temp_dfw == pytest.approx(t15 + (t18 - t15) * 2.5 / 3)
        con.execute("DELETE FROM weather_forecasts WHERE station = 'KDFW' AND run = '2024-08-13 18:00'")
        features.build(con)
        r = row(con, "2024-08-15 18:00")
        assert pd.isna(r.temp_dfw) and not pd.isna(r.temp_iah)  # The 18 UTC run of D-1 is too late to use.


def test_weather_features_never_see_past_the_cutoff(lab: Paths) -> None:
    """Changing every run after 00 UTC on D-1 and all observations changes none of D's forecast features."""
    forecast_cols = ["utc_end", *FEATURE_SETS["forecast"].columns]
    with duckdb.connect(str(lab.warehouse)) as con:
        query = "SELECT * FROM features WHERE date = '2024-08-15' ORDER BY utc_end"
        before = con.execute(query).df()
        con.execute("UPDATE weather_forecasts SET temp = temp + 20, dew = dew - 20 WHERE run > '2024-08-14 00:00'")
        con.execute("UPDATE weather_observed SET temp = temp + 20")
        features.build(con)
        after = con.execute(query).df()
    pd.testing.assert_frame_equal(before[forecast_cols], after[forecast_cols])
    assert (after["obs_temp_dfw"] == before["obs_temp_dfw"] + 20).all()


def test_observed_weather_is_only_in_the_observed_feature_set() -> None:
    for name in ("forecast", "none"):
        assert not [c for c in FEATURE_SETS[name].columns if c.startswith("obs_")]
    assert FEATURE_SETS["observed"].weather == tuple(f"obs_{c}" for c in FEATURE_SETS["forecast"].weather)
    assert FEATURE_SETS["none"].weather == ()


def test_weather_quality_checks_catch_missing_and_implausible_weather(lab: Paths) -> None:
    with duckdb.connect(str(lab.warehouse)) as con:
        con.execute(
            "DELETE FROM weather_forecasts WHERE station = 'KMAF' AND run BETWEEN '2024-08-01' AND '2024-08-15'"
        )
        con.execute("UPDATE weather_observed SET temp = 200 WHERE station = 'KIAH' AND utc_end = '2024-07-04 18:00'")
        features.build(con)
        assert features.check(con) == [
            "over 1% of days missing a station's weather forecast",
            "implausible weather (outside -30 to 130 °F)",
        ]
