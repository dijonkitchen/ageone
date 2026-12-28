"""`mle`: forecast tomorrow's hourly grid demand and run its feedback loop."""

import argparse
import os
from collections.abc import Sequence
from datetime import date
from pathlib import Path

# MLflow prints a hint for coding agents on import; this lab doesn't use tracing.
os.environ.setdefault("MLFLOW_DISABLE_AGENT_HINT", "1")

import duckdb

from mle_lab import data, features, loop, model, serve
from mle_lab.config import DEFAULT, FEATURE_SETS, REGION, FeatureSet, Paths

REPLAY_START = date(2024, 1, 1)


def build(paths: Paths) -> None:
    with duckdb.connect(str(paths.warehouse)) as con:
        hours = data.load(con, paths.raw)
        runs, observed = data.load_weather(con, paths.raw)
        rows = features.build(con)
        problems = features.check(con)
        last = con.execute("SELECT max(date) FROM features").fetchone()
    print(f"{REGION} demand: {hours} hours; weather: {runs} forecast values, {observed} observed hours")
    print(f"features: {rows} hours through {last[0] if last else '?'}")
    if problems:
        raise SystemExit("data quality checks failed: " + ", ".join(problems))


def show_decision(d: model.Decision) -> None:
    print(f"  challenger v{d.challenger}: {'promoted' if d.promoted else 'rejected'} ({d.reason})")


def show_step(s: loop.Step) -> None:
    if s.peak is None:
        print(f"{s.as_of}: no features for {s.target} yet")
    else:
        print(f"{s.as_of}: v{s.model_version} forecasts {s.hours} hours of {s.target}, peaking at {s.peak:,.0f} MW")
    if s.model_mape is not None and s.naive_mape is not None and s.model_bias is not None:
        print(
            f"  last {loop.MONITOR_DAYS} days: MAPE {s.model_mape:.2%} vs naive {s.naive_mape:.2%}, "
            f"bias {s.model_bias:+.2%}"
        )
    if s.alert:
        print(f"  alert: {s.alert}")
    if s.decision:
        show_decision(s.decision)


def summary(paths: Paths, fs: FeatureSet) -> None:
    with duckdb.connect(str(paths.warehouse), read_only=True) as con:
        con.sql(loop.SUMMARY_SQL, params={"fs": fs.name}).show(max_rows=1000)
        print(
            con.sql(
                "SELECT count(*) FILTER (retrained) AS retrains, count(*) FILTER (promoted) AS promotions "
                "FROM monitoring WHERE feature_set = $fs",
                params={"fs": fs.name},
            )
        )


def compare(paths: Paths) -> None:
    with duckdb.connect(str(paths.warehouse)) as con:
        result = loop.compare(con)
    if result is None:
        raise SystemExit("nothing to compare: run `mle replay --weather <set>` first")
    print(f"{result.days} days that every replayed feature set forecast; MAPE and bias (mean % error) in percent:")
    print(result.overall.to_string(index=False))
    print("\nMAPE by month:")
    print(result.monthly.to_string())
    if len(result.pairs):
        print("\nWeeks won and the gain in MAPE points, with a 95% weekly block bootstrap interval:")
        print(result.pairs.to_string(index=False))


def main(argv: Sequence[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="mle", description=__doc__)
    parser.add_argument("--data-dir", type=Path, default=Path("data"), help="where data and the warehouse go")
    weather = argparse.ArgumentParser(add_help=False)
    weather.add_argument(
        "--weather",
        choices=list(FEATURE_SETS),
        default=DEFAULT.name,
        help="feature set: forecast weather (the default), none, or observed (a ceiling that can't ship)",
    )
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("fetch", help="download EIA-930 balance files and Texas weather, then build features")
    sub.add_parser("build", help="rebuild demand, weather, and features from the downloaded files")
    bo = sub.add_parser("bootstrap", parents=[weather], help="train and promote the first champion")
    bo.add_argument("--as-of", type=date.fromisoformat)
    st = sub.add_parser(
        "step", parents=[weather], help="one morning of the loop: forecast tomorrow, monitor, retrain if needed"
    )
    st.add_argument("--as-of", type=date.fromisoformat)
    rp = sub.add_parser("replay", parents=[weather], help="bootstrap at --start, then run the loop every morning since")
    rp.add_argument("--start", type=date.fromisoformat, default=REPLAY_START)
    rp.add_argument("--end", type=date.fromisoformat)
    rp.add_argument("--verbose", action="store_true", help="print every day, not only retrains")
    sub.add_parser("summary", parents=[weather], help="forecast error and bias by month: model, naive, and operator")
    sub.add_parser("compare", help="the last replay of each feature set side by side, with weeks won")
    sv = sub.add_parser("serve", help="HTTP server for the champion with forecast weather (mlflow models serve)")
    sv.add_argument("--port", type=int, default=5001)
    args = parser.parse_args(argv)
    paths = Paths(args.data_dir)
    fs = FEATURE_SETS[getattr(args, "weather", DEFAULT.name)]

    match args.command:
        case "fetch":
            data.fetch(paths)
            data.fetch_weather(paths)
            build(paths)
        case "build":
            build(paths)
        case "bootstrap":
            show_decision(loop.bootstrap(paths, args.as_of or loop.last_morning(paths), fs))
        case "step":
            show_step(loop.step(paths, args.as_of or loop.last_morning(paths), fs))
        case "replay":
            attempts, steps = loop.replay(paths, args.start, args.end, fs)
            for d in attempts:
                print(f"bootstrap {model.trained_as_of(d.challenger, fs)}:")
                show_decision(d)
            for s in steps:
                if args.verbose or s.decision:
                    show_step(s)
            summary(paths, fs)
        case "summary":
            summary(paths, fs)
        case "compare":
            compare(paths)
        case "serve":
            serve.http(args.port)
