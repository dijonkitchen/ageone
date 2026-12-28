"""Features for a day-ahead demand forecast, in DuckDB SQL.

A forecast for day D is made on the morning of D-1, when demand is known through the end of D-2,
the same time the grid operator publishes its own day-ahead forecast. So every feature for D uses
data from D-2 or earlier: calendar fields, demand at the same hour two and seven days before, and
D-2's mean, minimum, and maximum, plus the weather forecast for D from the GFS MOS run issued at
00 UTC on D-1 (evening of D-2 in Texas). Demand features also come divided by D-2's mean, so a model
can learn how D differs from D-2 instead of a megawatt level. Each row also carries the two forecasts
to measure against, the seasonal naive one (same hour last week) and the operator's, and the
weather observed on D, which only the `observed` feature set reads, as a ceiling.
"""

from datetime import date, timedelta

import duckdb
import pandas as pd
from pandas.tseries.holiday import USFederalHolidayCalendar

from mle_lab.config import DEFAULT, STATIONS, TARGET, TIMEZONE, FeatureSet

FEATURES_SQL = """
CREATE OR REPLACE TABLE features AS
WITH hours AS (
    -- Every hour from the first in the data through two days past the last, so tomorrow has rows to forecast.
    SELECT unnest(generate_series(
        (SELECT min(utc_end) FROM demand), (SELECT max(utc_end) FROM demand) + INTERVAL 2 DAY, INTERVAL 1 HOUR
    )) AS utc_end
),
local AS (
    -- Hour-ending timestamps: the hour ending 01:00 local starts at 00:00 on that day.
    SELECT utc_end, timezone($tz, (utc_end - INTERVAL 1 HOUR) AT TIME ZONE 'UTC') AS local_start FROM hours
),
daily AS (
    SELECT l.local_start::DATE AS date, avg(d.demand) AS mean, min(d.demand) AS min, max(d.demand) AS max
    FROM local l JOIN demand d USING (utc_end) GROUP BY ALL
)
SELECT
    l.utc_end,
    l.local_start::DATE AS date,
    hour(l.local_start) AS hour,
    isodow(l.local_start) AS dow,
    dayofyear(l.local_start) AS doy,
    (h.date IS NOT NULL)::INT AS holiday,
    d2.demand AS lag_2d,
    d7.demand AS lag_7d,
    p.mean AS prev_mean,
    p.min AS prev_min,
    p.max AS prev_max,
    d2.demand / p.mean AS lag_2d_ratio,
    d7.demand / p.mean AS lag_7d_ratio,
    p.min / p.mean AS prev_min_ratio,
    p.max / p.mean AS prev_max_ratio,
    d7.demand AS naive_forecast,
    d.operator_forecast,
    d.demand AS {target}
FROM local l
LEFT JOIN demand d USING (utc_end)
LEFT JOIN demand d2 ON d2.utc_end = l.utc_end - INTERVAL 2 DAY
LEFT JOIN demand d7 ON d7.utc_end = l.utc_end - INTERVAL 7 DAY
LEFT JOIN daily p ON p.date = l.local_start::DATE - 2
LEFT JOIN holidays h ON h.date = l.local_start::DATE
WHERE {complete}
ORDER BY l.utc_end
""".format(target=TARGET, complete=" AND ".join(f"{c} IS NOT NULL" for c in ["d2.demand", "d7.demand", "p.mean"]))

# The run each station's forecast for day D comes from: 00 UTC on D-1 (D's midnight UTC less 24 hours),
# out at about 04:15 UTC, before D-2 ends in Texas; or, when that run is missing, 18 UTC on D-2. Never later.
RUNS_SQL = """
CREATE OR REPLACE TABLE weather_runs AS
WITH days AS (SELECT DISTINCT date FROM features),
runs AS (SELECT DISTINCT station, run FROM weather_forecasts)
SELECT d.date, s.station, max(r.run) AS run
FROM days d
CROSS JOIN (SELECT unnest($stations::VARCHAR[]) AS station) s
LEFT JOIN runs r ON r.station = s.station
    AND r.run BETWEEN d.date::TIMESTAMP - INTERVAL 30 HOUR AND d.date::TIMESTAMP - INTERVAL 24 HOUR
GROUP BY ALL
"""

# Each station's forecast at the middle of each hour of D, interpolated linearly between the run's 3-hourly values.
FORECAST_HOURLY_SQL = """
CREATE OR REPLACE TABLE weather_hourly AS
WITH t AS (
    SELECT f.utc_end, f.date, r.station, r.run, f.utc_end - INTERVAL 30 MINUTE AS mid
    FROM features f JOIN weather_runs r USING (date)
),
lo AS (
    SELECT t.*, w.valid AS v0, w.temp AS temp0, w.dew AS dew0
    FROM t ASOF LEFT JOIN weather_forecasts w ON w.station = t.station AND w.run = t.run AND w.valid <= t.mid
),
hi AS (
    SELECT lo.*, w.valid AS v1, w.temp AS temp1, w.dew AS dew1
    FROM lo ASOF LEFT JOIN weather_forecasts w ON w.station = lo.station AND w.run = lo.run AND w.valid >= lo.mid
)
SELECT utc_end, date, station,
    CASE WHEN v1 = v0 THEN temp0 ELSE temp0 + (temp1 - temp0) * epoch(mid - v0) / epoch(v1 - v0) END AS temp,
    CASE WHEN v1 = v0 THEN dew0 ELSE dew0 + (dew1 - dew0) * epoch(mid - v0) / epoch(v1 - v0) END AS dew
FROM hi
UNION ALL
-- The weather observed on D, for the `observed` ceiling only.
SELECT f.utc_end, f.date, 'obs_' || o.station, o.temp, o.dew
FROM features f JOIN weather_observed o USING (utc_end)
"""


def _weather_sql() -> str:
    """Join to each hour one column per station and measure: temperature and dew point at the hour, and D's high and low."""
    hourly, daily = [], []
    for prefix in ("", "obs_"):
        for s in STATIONS:
            name = s[1:].lower()
            hourly += [
                f"max(temp) FILTER (station = '{prefix}{s}') AS {prefix}temp_{name}",
                f"max(dew) FILTER (station = '{prefix}{s}') AS {prefix}dew_{name}",
            ]
            daily += [
                f"max(w.{prefix}temp_{name}) OVER (PARTITION BY f.date) AS {prefix}high_{name}",
                f"min(w.{prefix}temp_{name}) OVER (PARTITION BY f.date) AS {prefix}low_{name}",
            ]
    return f"""
        CREATE OR REPLACE TABLE features AS
        WITH wide AS (SELECT utc_end, {", ".join(hourly)} FROM weather_hourly GROUP BY utc_end)
        SELECT f.*, w.* EXCLUDE (utc_end), {", ".join(daily)}
        FROM features f LEFT JOIN wide w USING (utc_end)
        ORDER BY f.utc_end
    """


def build(con: duckdb.DuckDBPyConnection) -> int:
    span = con.execute(
        "SELECT min(utc_end)::DATE::TIMESTAMP, (max(utc_end)::DATE + 3)::TIMESTAMP FROM demand"
    ).fetchone()
    assert span is not None
    first, last = span
    holidays = USFederalHolidayCalendar().holidays(start=first, end=last)
    con.execute("CREATE OR REPLACE TABLE holidays AS SELECT unnest($d::DATE[]) AS date", {"d": list(holidays.date)})
    con.execute(FEATURES_SQL, {"tz": TIMEZONE})
    con.execute(
        "CREATE TABLE IF NOT EXISTS weather_forecasts "
        "(station VARCHAR, run TIMESTAMP, valid TIMESTAMP, temp DOUBLE, dew DOUBLE)"
    )
    con.execute(
        "CREATE TABLE IF NOT EXISTS weather_observed (station VARCHAR, utc_end TIMESTAMP, temp DOUBLE, dew DOUBLE)"
    )
    con.execute(RUNS_SQL, {"stations": STATIONS})
    con.execute(FORECAST_HOURLY_SQL)
    con.execute(_weather_sql())
    row = con.execute("SELECT count(*) FROM features").fetchone()
    assert row is not None
    return int(row[0])


def check(con: duckdb.DuckDBPyConnection) -> list[str]:
    """Data quality problems; empty when the data is fit to use."""
    checks = {
        "under a year of hours": "SELECT count(*) < 365 * 24 FROM demand",
        "over 1% of hours missing demand": "SELECT avg((demand IS NULL)::INT) > 0.01 FROM demand "
        "WHERE utc_end < (SELECT max(utc_end) - INTERVAL 2 DAY FROM demand)",
        "implausible demand (under a third or over triple the median)": "SELECT count(*) > 0 FROM demand, "
        "(SELECT median(demand) AS m FROM demand) WHERE demand < m / 3 OR demand > m * 3",
        "missing hours in the data": "SELECT max(gap) > INTERVAL 1 HOUR FROM "
        "(SELECT utc_end - lag(utc_end) OVER (ORDER BY utc_end) AS gap FROM demand)",
        "over 1% of days missing a station's weather forecast": "SELECT coalesce(max(missing) > 0.01, true) FROM "
        "(SELECT avg((run IS NULL)::INT) AS missing FROM weather_runs GROUP BY station)",
        "implausible weather (outside -30 to 130 °F)": "SELECT count(*) > 0 FROM ("
        "SELECT temp, dew FROM weather_forecasts UNION ALL SELECT temp, dew FROM weather_observed) "
        "WHERE temp NOT BETWEEN -30 AND 130 OR dew NOT BETWEEN -30 AND 130",
    }
    problems = []
    for name, sql in checks.items():
        row = con.execute(sql).fetchone()
        if row is None or row[0]:
            problems.append(name)
    return problems


def labeled(con: duckdb.DuckDBPyConnection, as_of: date) -> pd.DataFrame:
    """Hours whose actual demand was known on the morning of `as_of`: days through `as_of` - 1.

    Everything that trains, evaluates, or monitors goes through this, so a replay of history only
    ever sees what was known on the day it replays.
    """
    return con.execute(
        f"SELECT * FROM features WHERE date <= $last AND {TARGET} IS NOT NULL ORDER BY utc_end",
        {"last": as_of - timedelta(days=1)},
    ).df()


def day(con: duckdb.DuckDBPyConnection, target: date) -> pd.DataFrame:
    """The hours of `target` to forecast."""
    return con.execute("SELECT * FROM features WHERE date = $d ORDER BY utc_end", {"d": target}).df()


def model_input(frame: pd.DataFrame, fs: FeatureSet = DEFAULT) -> pd.DataFrame:
    return frame[fs.columns].astype("float64")
