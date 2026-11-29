"""The daily feedback loop, a replay of it over history, and a comparison of feature sets.

Each morning (`as_of`), when demand is known through the end of yesterday:

1. Forecast every hour of tomorrow with the champion, next to the naive forecast.
2. Score the champion against naive over the last MONITOR_DAYS forecasted days whose actuals are in.
3. Retrain when the champion has fallen behind naive, or when its training is RETRAIN_DAYS old, at
   most once every COOLDOWN_DAYS. Promote the challenger only through the gate in `model.promote`.

Forecasts go to DuckDB one row per hour, and monitoring one row per day, each tagged with the feature
set that made them; training runs and the registry go to MLflow. Replaying years of days makes the
loop's feedback a minute instead of years.
"""

from dataclasses import dataclass
from datetime import date, timedelta

import duckdb
import numpy as np
import pandas as pd

from mle_lab import features, model
from mle_lab.config import CHAMPION, DEFAULT, FEATURE_SETS, TARGET, FeatureSet, Paths

MONITOR_DAYS = 14
RETRAIN_DAYS = 28
COOLDOWN_DAYS = 7

TABLES = """
CREATE TABLE IF NOT EXISTS forecasts (
    feature_set VARCHAR, utc_end TIMESTAMP, date DATE, made_on DATE, model_version VARCHAR,
    forecast DOUBLE, naive DOUBLE, PRIMARY KEY (feature_set, utc_end)
);
CREATE TABLE IF NOT EXISTS monitoring (
    feature_set VARCHAR, as_of DATE, model_version VARCHAR, labeled_days BIGINT,
    model_mape DOUBLE, naive_mape DOUBLE, model_bias DOUBLE, naive_bias DOUBLE, operator_bias DOUBLE,
    alert VARCHAR, retrained BOOLEAN, promoted BOOLEAN, PRIMARY KEY (feature_set, as_of)
);
"""

# Forecasted hours whose actuals are known on the morning of $as_of, over the last $days such days.
SCORED_SQL = f"""
SELECT avg(abs(f.forecast - x.{TARGET}) / x.{TARGET}) AS model_mape,
       avg(abs(f.naive - x.{TARGET}) / x.{TARGET}) AS naive_mape,
       avg((f.forecast - x.{TARGET}) / x.{TARGET}) AS model_bias,
       avg((f.naive - x.{TARGET}) / x.{TARGET}) AS naive_bias,
       avg((x.operator_forecast - x.{TARGET}) / x.{TARGET}) AS operator_bias,
       count(DISTINCT f.date) AS days
FROM forecasts f JOIN features x USING (utc_end)
WHERE f.feature_set = $fs AND f.date BETWEEN $as_of - $days::INT AND $as_of - 1 AND x.{TARGET} IS NOT NULL
"""


def ensure_tables(con: duckdb.DuckDBPyConnection) -> None:
    """Create the loop's tables; tables from before feature sets existed are dropped, since a replay rebuilds them."""
    old = con.execute(
        "SELECT count(*) FROM duckdb_tables() t WHERE table_name = 'forecasts' AND NOT EXISTS "
        "(SELECT 1 FROM duckdb_columns() c WHERE c.table_name = 'forecasts' AND c.column_name = 'feature_set')"
    ).fetchone()
    if old is not None and old[0]:
        con.execute("DROP TABLE IF EXISTS forecasts; DROP TABLE IF EXISTS monitoring")
    con.execute(TABLES)


@dataclass
class Step:
    as_of: date
    target: date
    model_version: str
    hours: int
    peak: float | None
    model_mape: float | None
    naive_mape: float | None
    model_bias: float | None
    alert: str | None
    decision: model.Decision | None


def _last_attempt(con: duckdb.DuckDBPyConnection, fs: FeatureSet) -> date | None:
    row = con.execute("SELECT max(as_of) FROM monitoring WHERE retrained AND feature_set = $fs", {"fs": fs.name})
    found = row.fetchone()
    return None if found is None else found[0]


def step(paths: Paths, as_of: date, fs: FeatureSet = DEFAULT) -> Step:
    """Run the loop for the morning of `as_of`."""
    s, con = _step(paths, as_of, duckdb.connect(str(paths.warehouse)), fs)
    con.close()
    return s


def _step(
    paths: Paths, as_of: date, con: duckdb.DuckDBPyConnection, fs: FeatureSet
) -> tuple[Step, duckdb.DuckDBPyConnection]:
    """One morning on an open connection, returning the connection to keep using.

    Training and promotion open the warehouse themselves, so the connection is closed around a
    retrain and a new one returned.
    """
    champion = model.version_for(CHAMPION, fs)
    if champion is None:
        raise SystemExit(f"no champion for --weather {fs.name}: run `mle bootstrap` first")
    try:
        ensure_tables(con)
        target = as_of + timedelta(days=1)
        hours = features.day(con, target)
        peak = None
        if len(hours):
            hours["forecast"] = model.predict(champion, hours, fs)
            hours["made_on"] = as_of
            hours["model_version"] = champion
            hours["feature_set"] = fs.name
            con.register("new_forecasts", hours)
            con.execute(
                "INSERT OR REPLACE INTO forecasts SELECT feature_set, utc_end, date, made_on, model_version, "
                "forecast, naive_forecast FROM new_forecasts"
            )
            con.unregister("new_forecasts")
            peak = float(hours["forecast"].max())

        scored = con.execute(SCORED_SQL, {"as_of": as_of, "days": MONITOR_DAYS, "fs": fs.name}).fetchone()
        assert scored is not None
        model_m, naive_m, model_b, naive_b, operator_b, days = scored
        alert = None
        if days < MONITOR_DAYS:
            model_m = naive_m = model_b = naive_b = operator_b = None
        elif model_m > naive_m:
            alert = f"champion behind naive over {MONITOR_DAYS} days: MAPE {model_m:.2%} > {naive_m:.2%}"
        age = model.age(champion, as_of, fs).days
        if alert is None and age >= RETRAIN_DAYS:
            alert = f"champion trained {age} days ago"
        last = _last_attempt(con, fs)
        cooling = last is not None and (as_of - last).days < COOLDOWN_DAYS

        decision = None
        if alert and not cooling:
            con.close()
            model.train(paths, as_of, fs)
            decision = model.promote(paths, as_of, fs)
            con = duckdb.connect(str(paths.warehouse))
        con.execute(
            "INSERT OR REPLACE INTO monitoring VALUES ($fs, $as_of, $v, $n, $mm, $nm, $mb, $nb, $ob, $alert, $r, $p)",
            {
                "fs": fs.name,
                "as_of": as_of,
                "v": champion,
                "n": days,
                "mm": model_m,
                "nm": naive_m,
                "mb": model_b,
                "nb": naive_b,
                "ob": operator_b,
                "alert": alert,
                "r": decision is not None,
                "p": decision is not None and decision.promoted,
            },
        )
    except BaseException:
        con.close()
        raise
    return Step(as_of, target, champion, len(hours), peak, model_m, naive_m, model_b, alert, decision), con


def bootstrap(paths: Paths, as_of: date, fs: FeatureSet = DEFAULT) -> model.Decision:
    """Train and promote the first champion as of `as_of`."""
    model.train(paths, as_of, fs)
    return model.promote(paths, as_of, fs)


def last_morning(paths: Paths) -> date:
    """The latest morning the data supports: the day after the last day with any demand."""
    with duckdb.connect(str(paths.warehouse), read_only=True) as con:
        row = con.execute(f"SELECT max(date) FROM features WHERE {TARGET} IS NOT NULL").fetchone()
    assert row is not None and row[0] is not None, "no labeled features: run `mle build`"
    return row[0] + timedelta(days=1)  # type: ignore[no-any-return]


def replay(
    paths: Paths, start: date, end: date | None = None, fs: FeatureSet = DEFAULT
) -> tuple[list[model.Decision], list[Step]]:
    """Bootstrap a champion on the morning of `start`, then run the loop every morning through `end`.

    No model ships until one beats naive, so a rejected bootstrap is tried again COOLDOWN_DAYS later.
    Only this feature set's earlier forecasts and monitoring are replaced.
    """
    end = end or last_morning(paths)
    with duckdb.connect(str(paths.warehouse)) as con:
        ensure_tables(con)
        con.execute("DELETE FROM forecasts WHERE feature_set = $fs", {"fs": fs.name})
        con.execute("DELETE FROM monitoring WHERE feature_set = $fs", {"fs": fs.name})
    as_of = start
    attempts = [bootstrap(paths, as_of, fs)]
    while not attempts[-1].promoted:
        as_of += timedelta(days=COOLDOWN_DAYS)
        if as_of > end:
            return attempts, []
        attempts.append(bootstrap(paths, as_of, fs))
    steps = []
    con = duckdb.connect(str(paths.warehouse))
    try:
        while as_of <= end:
            s, con = _step(paths, as_of, con, fs)
            steps.append(s)
            as_of += timedelta(days=1)
    finally:
        con.close()
    return attempts, steps


SUMMARY_SQL = f"""
SELECT
    strftime(f.date, '%Y-%m') AS month,
    count(DISTINCT f.date) AS days,
    round(avg(x.{TARGET})) AS mean_mw,
    round(100 * avg(abs(f.forecast - x.{TARGET}) / x.{TARGET}), 2) AS model_mape,
    round(100 * avg(abs(f.naive - x.{TARGET}) / x.{TARGET}), 2) AS naive_mape,
    round(100 * avg(abs(x.operator_forecast - x.{TARGET}) / x.{TARGET}), 2) AS operator_mape,
    round(100 * avg((f.forecast - x.{TARGET}) / x.{TARGET}), 2) AS model_bias,
    round(100 * avg((x.operator_forecast - x.{TARGET}) / x.{TARGET}), 2) AS operator_bias,
    count(DISTINCT f.model_version) AS versions
FROM forecasts f JOIN features x USING (utc_end)
WHERE x.{TARGET} IS NOT NULL AND f.feature_set = $fs
GROUP BY ROLLUP (month) ORDER BY month NULLS LAST
"""

BOOTSTRAP_DRAWS = 5000


@dataclass
class Comparison:
    """The last replay of each feature set, on the hours they all forecast."""

    days: int
    overall: pd.DataFrame  # One row per forecast: MAPE and bias in percent.
    monthly: pd.DataFrame  # MAPE in percent by month, one column per forecast.
    pairs: pd.DataFrame  # For each pair of feature sets: weeks the first won, and its gain with a 95% interval.


def compare(con: duckdb.DuckDBPyConnection) -> Comparison | None:
    """Compare every replayed feature set on common hours, next to naive and the operator.

    The interval resamples whole weeks (a weekly block bootstrap), because one day's error says a
    lot about the next day's.
    """
    ensure_tables(con)
    sets = [r[0] for r in con.execute("SELECT DISTINCT feature_set FROM forecasts").fetchall()]
    sets = [s for s in FEATURE_SETS if s in sets]
    if not sets:
        return None
    wide = con.execute(
        f"""
        PIVOT (SELECT f.feature_set, f.utc_end, x.date, x.{TARGET} AS actual, x.naive_forecast AS naive,
                      x.operator_forecast AS operator, f.forecast
               FROM forecasts f JOIN features x USING (utc_end) WHERE x.{TARGET} IS NOT NULL)
        ON feature_set USING first(forecast) GROUP BY utc_end, date, actual, naive, operator
        """
    ).df()
    wide = wide.dropna(subset=[*sets, "operator"]).sort_values("utc_end")
    forecasts = [*sets, "naive", "operator"]
    pct = {c: (wide[c] - wide["actual"]) / wide["actual"] for c in forecasts}
    overall = pd.DataFrame(
        {
            "forecast": forecasts,
            "mape": [round(100 * pct[c].abs().mean(), 2) for c in forecasts],
            "bias": [round(100 * pct[c].mean(), 2) for c in forecasts],
        }
    )
    month = pd.to_datetime(wide["date"]).dt.strftime("%Y-%m")
    monthly = pd.DataFrame({c: pct[c].abs() for c in forecasts}).groupby(month.to_numpy()).mean().mul(100).round(2)

    days = pd.DatetimeIndex(pd.to_datetime(wide["date"]))
    daily = pd.DataFrame({c: pct[c].abs() for c in sets}).groupby(days).mean()
    week = pd.DatetimeIndex(daily.index).to_period("W")
    rng = np.random.default_rng(0)
    rows = []
    for i, a in enumerate(sets):
        for b in sets[i + 1 :]:
            gain = (daily[b] - daily[a]).groupby(week).mean()  # Positive when the first is better.
            draws = gain.to_numpy()[rng.integers(0, len(gain), size=(BOOTSTRAP_DRAWS, len(gain)))].mean(axis=1)
            low, high = np.percentile(draws, [2.5, 97.5])
            rows.append(
                {
                    "first": a,
                    "second": b,
                    "weeks_first_won": int((gain > 0).sum()),
                    "weeks": len(gain),
                    "gain_points": round(100 * gain.mean(), 2),
                    "low": round(100 * low, 2),
                    "high": round(100 * high, 2),
                }
            )
    return Comparison(int(wide["date"].nunique()), overall, monthly, pd.DataFrame(rows))
