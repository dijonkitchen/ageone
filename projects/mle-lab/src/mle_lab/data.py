"""Download EIA-930 balance files and Texas weather, and load them into DuckDB."""

import time
import urllib.error
import urllib.request
from datetime import date
from pathlib import Path

import duckdb

from mle_lab.config import ASOS_URL, EIA_URL, FIRST_YEAR, MOS_URL, REGION, STATIONS, Paths

USER_AGENT = "ageone-mle-lab (https://github.com/dijonkitchen/ageone)"
PAUSE_SECONDS = 2.0  # The weather archive refuses parallel requests from one address, so go one at a time.


def _download(url: str, out: Path, header: bytes = b"") -> None:
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=300) as response:
        body = response.read()
    if not body.startswith(header):
        raise SystemExit(f"unexpected response from {url}: {body[:200]!r}")
    tmp = out.with_suffix(".part")
    tmp.write_bytes(body)
    tmp.replace(out)  # Never leave a half-written file where a loader would read it.


def fetch(paths: Paths, first_year: int = FIRST_YEAR, today: date | None = None) -> list[Path]:
    """Download each half-year file from `first_year` on. Past halves never change, so they are
    downloaded once; the current half is downloaded again every time, since EIA updates it daily."""
    today = today or date.today()
    paths.raw.mkdir(parents=True, exist_ok=True)
    fetched = []
    for year in range(first_year, today.year + 1):
        for half, starts in (("Jan_Jun", 1), ("Jul_Dec", 7)):
            if (year, starts) > (today.year, today.month):
                continue
            current = (year, starts) == (today.year, 1 if today.month < 7 else 7)
            out = paths.raw / f"EIA930_BALANCE_{year}_{half}.csv"
            if out.exists() and not current:
                continue
            _download(EIA_URL.format(year=year, half=half), out)
            fetched.append(out)
    return fetched


def fetch_weather(paths: Paths, first_year: int = FIRST_YEAR, today: date | None = None) -> list[Path]:
    """Download each station's GFS MOS forecasts and ASOS observations, one file per year.

    Past years are downloaded once and the current year every time, one request at a time.
    """
    today = today or date.today()
    paths.raw.mkdir(parents=True, exist_ok=True)
    fetched: list[Path] = []
    for station in STATIONS:
        for year in range(first_year, today.year + 1):
            for kind, url, header in (
                ("MOS_GFS", MOS_URL.format(station=station, year=year, next_year=year + 1), b"runtime,"),
                ("ASOS", ASOS_URL.format(station=station[1:], year=year, next_year=year + 1), b"station,"),
            ):
                out = paths.raw / f"{kind}_{station}_{year}.csv"
                if out.exists() and year < today.year:
                    continue
                if fetched:
                    time.sleep(PAUSE_SECONDS)
                _download(url, out, header)
                fetched.append(out)
    return fetched


def load(con: duckdb.DuckDBPyConnection, raw: Path, region: str = REGION) -> int:
    """Rebuild the `demand` table for `region`: one row per hour, keyed by its UTC end."""
    con.execute(
        """
        CREATE OR REPLACE TABLE demand AS
        SELECT DISTINCT ON (utc_end)
            strptime("UTC Time at End of Hour", '%m/%d/%Y %I:%M:%S %p') AS utc_end,
            -- EIA's adjusted demand fills reporting gaps; numbers may carry thousands separators.
            TRY_CAST(replace("Demand (MW) (Adjusted)", ',', '') AS DOUBLE) AS demand,
            TRY_CAST(replace("Demand Forecast (MW)", ',', '') AS DOUBLE) AS operator_forecast
        FROM read_csv($glob, all_varchar = true, union_by_name = true)
        WHERE "Balancing Authority" = $region
        ORDER BY utc_end
        """,
        {"glob": str(raw / "EIA930_BALANCE_*.csv*"), "region": region},
    )
    row = con.execute("SELECT count(*) FROM demand").fetchone()
    assert row is not None
    return int(row[0])


def load_weather(con: duckdb.DuckDBPyConnection, raw: Path) -> tuple[int, int]:
    """Rebuild `weather_forecasts` (00 and 18 UTC runs) and `weather_observed` (one row per hour ending).

    Temperatures and dew points are in °F. An observation at 12:53 UTC belongs to the hour ending 13:00.
    """
    con.execute(
        "CREATE OR REPLACE TABLE weather_forecasts "
        "(station VARCHAR, run TIMESTAMP, valid TIMESTAMP, temp DOUBLE, dew DOUBLE)"
    )
    con.execute(
        "CREATE OR REPLACE TABLE weather_observed (station VARCHAR, utc_end TIMESTAMP, temp DOUBLE, dew DOUBLE)"
    )
    if list(raw.glob("MOS_GFS_*.csv*")):
        con.execute(
            """
            INSERT INTO weather_forecasts
            SELECT DISTINCT ON (station, run, valid) station, run, valid, temp, dew FROM (
                SELECT station, runtime::TIMESTAMP AS run, ftime::TIMESTAMP AS valid,
                       TRY_CAST(tmp AS DOUBLE) AS temp, TRY_CAST(dpt AS DOUBLE) AS dew
                FROM read_csv($glob, all_varchar = true, union_by_name = true)
            )
            -- The runs a forecast can use: 00 UTC on D-1, or 18 UTC on D-2 when that one is missing.
            WHERE station = ANY($stations) AND hour(run) IN (0, 18)
            ORDER BY station, run, valid
            """,
            {"glob": str(raw / "MOS_GFS_*.csv*"), "stations": STATIONS},
        )
    if list(raw.glob("ASOS_*.csv*")):
        con.execute(
            """
            INSERT INTO weather_observed
            SELECT 'K' || station AS station, time_bucket(INTERVAL 1 HOUR, valid) + INTERVAL 1 HOUR AS utc_end,
                   avg(TRY_CAST(tmpf AS DOUBLE)) AS temp, avg(TRY_CAST(dwpf AS DOUBLE)) AS dew
            FROM (
                SELECT station, strptime(valid, '%Y-%m-%d %H:%M') AS valid, tmpf, dwpf
                FROM read_csv($glob, all_varchar = true, union_by_name = true)
            )
            WHERE 'K' || station = ANY($stations)
            GROUP BY ALL ORDER BY ALL
            """,
            {"glob": str(raw / "ASOS_*.csv*"), "stations": STATIONS},
        )
    counts = con.execute(
        "SELECT (SELECT count(*) FROM weather_forecasts), (SELECT count(*) FROM weather_observed)"
    ).fetchone()
    assert counts is not None
    return int(counts[0]), int(counts[1])
