"""Rebuild a scratch MLflow store from the eval and experiment results committed in git.

One MLflow experiment for `evals` and one per experiment folder, one run per results file, named after the file.
Results stay JSONL in git and are only read here; the store under `.mlflow/` is deleted and rebuilt each time.
See specs/SPEC-2026-11-23-mlflow-eval-viewer.md and docs/decisions/2026-11-23-eval-results-and-mlflow.md.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import time
from collections.abc import Iterable, Iterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from mlflow.entities import Metric, Param
from mlflow.tracking import MlflowClient

ROOT = Path(__file__).resolve().parents[2]
PARAMS = ("model", "route", "role", "effort", "harness", "harness_version", "commit", "experiment", "variant")
# Per case and repetition (the step): results line field and metric name.
CASE_METRICS = (
    ("cost_usd", "cost_usd"),
    ("tokens_in", "tokens_in"),
    ("tokens_out", "tokens_out"),
    ("wall_ms", "wall_s"),
)
DATED = re.compile(r"^(\d{4}-\d{2}-\d{2})-")
BATCH = 1000

Record = dict[str, Any]


def read_lines(path: Path) -> list[Record]:
    return [json.loads(line) for line in path.read_text().splitlines() if line.strip()]


def case_splits(root: Path) -> dict[str, str]:
    """Each eval case's split, for results lines from before splits were recorded (as evals/report does)."""
    splits = {}
    for case in sorted((root / "evals" / "cases").glob("*/case.json")):
        definition = json.loads(case.read_text())
        splits[definition.get("id", case.parent.name)] = definition.get("split", "train")
    return splits


def result_files(root: Path) -> dict[str, list[Path]]:
    """Results files by MLflow experiment: `evals`, then `experiments/<id>` for each experiment folder."""
    groups = {"evals": sorted((root / "evals" / "results").glob("*.jsonl"))}
    for results in sorted((root / "experiments").glob("*/results")):
        groups[f"experiments/{results.parent.name}"] = sorted(results.glob("*.jsonl"))
    return {name: files for name, files in groups.items() if files}


def runs_by_file(files: Iterable[Path]) -> dict[str, dict[str, list[Path]]]:
    """Graded and infra files by run name: `<name>.jsonl` and `<name>.infra.jsonl` are one run."""
    runs: dict[str, dict[str, list[Path]]] = {}
    for path in files:
        infra = path.name.endswith(".infra.jsonl")
        name = path.name.removesuffix(".infra.jsonl" if infra else ".jsonl")
        runs.setdefault(name, {"graded": [], "infra": []})["infra" if infra else "graded"].append(path)
    return dict(sorted(runs.items()))


def mean(values: Iterable[float | None]) -> float | None:
    xs = [v for v in values if v is not None]
    return sum(xs) / len(xs) if xs else None


def summary(graded: list[Record], infra: list[Record]) -> dict[str, float]:
    """A run's metrics, computed as evals/report's summarize() does: pass rate over graded runs only, and cost per
    passed task as total cost over passes, only when every graded run has a cost."""
    passes = [r for r in graded if r.get("pass")]
    costs = [r.get("cost_usd") for r in graded]
    known = [c for c in costs if c is not None]
    out: dict[str, float | None] = {
        "runs": len(graded),
        "infra_runs": len(infra),
        "cases": len({r["case"] for r in graded}),
        "pass_rate": len(passes) / len(graded) if graded else None,
        "total_cost": sum(known) if graded and len(known) == len(costs) else None,
        "tokens_in": mean(r.get("tokens_in") for r in graded),
        "tokens_out": mean(r.get("tokens_out") for r in graded),
        "turns": mean(r.get("turns") for r in graded),
        "wall_s": mean(r["wall_ms"] / 1000 if r.get("wall_ms") is not None else None for r in graded),
    }
    total = out["total_cost"]
    out["cost_per_passed"] = total / len(passes) if passes and total is not None else None
    for split in ("train", "test"):
        rs = [r for r in graded if r["split"] == split]
        out[f"{split}_pass_rate"] = sum(1 for r in rs if r.get("pass")) / len(rs) if rs else None
    return {k: float(v) for k, v in out.items() if v is not None}


def params(records: list[Record]) -> dict[str, str]:
    """Each param's distinct values in the file, joined when a file holds more than one (several commits)."""
    out = {}
    for key in PARAMS:
        values = sorted({str(r[key]) for r in records if r.get(key) is not None})
        if values:
            out[key] = ", ".join(values)
    return out


def millis(date: str) -> int:
    return int(datetime.strptime(date, "%Y-%m-%d").replace(tzinfo=UTC).timestamp() * 1000)


def case_metrics(graded: list[Record], start: int) -> Iterator[Metric]:
    """Per case: pass, cost, tokens, and wall time, with the repetition as the step."""
    for r in sorted(graded, key=lambda r: (r["case"], r.get("rep") or 0)):
        step = int(r.get("rep") or 0)
        at = millis(r["date"]) if r.get("date") else start
        yield Metric(f"case/{r['case']}/pass", 1.0 if r.get("pass") else 0.0, at, step)
        for field, name in CASE_METRICS:
            value = r.get(field)
            if value is not None:
                yield Metric(f"case/{r['case']}/{name}", value / 1000 if field == "wall_ms" else float(value), at, step)


def chunks(items: list[Any], size: int = BATCH) -> Iterator[list[Any]]:
    for i in range(0, len(items), size):
        yield items[i : i + size]


def rebuild(root: Path = ROOT, store: Path | None = None) -> dict[str, Any]:
    """Delete `store` (default `<root>/.mlflow`) and import every committed results file into a new one."""
    store = store or root / ".mlflow"
    started = time.monotonic()
    if store.exists():
        shutil.rmtree(store)
    store.mkdir(parents=True)
    db = store / "mlflow.db"
    # Build under a name of its own, then move it into place: MLflow caches a store per tracking URI for the life
    # of the process, so a second rebuild at the same path in one process would write into the deleted database.
    building = store / f"mlflow-{time.time_ns()}.db"
    client = MlflowClient(tracking_uri=f"sqlite:///{building}")
    splits = case_splits(root)
    counts = {"experiments": 0, "runs": 0, "lines": 0, "infra_lines": 0}
    for experiment, files in result_files(root).items():
        experiment_id = client.create_experiment(
            experiment, artifact_location=(store / "artifacts" / experiment).as_uri()
        )
        counts["experiments"] += 1
        for name, parts in runs_by_file(files).items():
            graded = [
                {**r, "split": r.get("split") or splits.get(r["case"], "train")}
                for f in parts["graded"]
                for r in read_lines(f)
            ]
            infra = [r for f in parts["infra"] for r in read_lines(f)]
            dated = DATED.match(name)
            start = millis(dated.group(1)) if dated else 0
            sources = [str(f.relative_to(root)) for f in parts["graded"] + parts["infra"]]
            run = client.create_run(experiment_id, start_time=start, run_name=name, tags={"source": ", ".join(sources)})
            run_id = run.info.run_id
            client.log_batch(run_id, params=[Param(k, v) for k, v in params(graded + infra).items()])
            metrics = [Metric(k, v, start, 0) for k, v in summary(graded, infra).items()]
            metrics += list(case_metrics(graded, start))
            for batch in chunks(metrics):
                client.log_batch(run_id, metrics=batch)
            client.set_terminated(run_id, "FINISHED", end_time=start)
            counts["runs"] += 1
            counts["lines"] += len(graded)
            counts["infra_lines"] += len(infra)
    os.replace(building, db)
    return {**counts, "db": db, "seconds": time.monotonic() - started, "bytes": db.stat().st_size}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--root", type=Path, default=ROOT, help="repository root (default: this checkout)")
    parser.add_argument("--store", type=Path, help="store folder to delete and rebuild (default: <root>/.mlflow)")
    args = parser.parse_args()
    out = rebuild(args.root.resolve(), args.store.resolve() if args.store else None)
    print(
        f"Imported {out['lines']} results lines ({out['infra_lines']} not graded) as {out['runs']} runs in "
        f"{out['experiments']} experiments into {out['db']} in {out['seconds']:.1f} s ({out['bytes'] / 1e6:.1f} MB)."
    )


if __name__ == "__main__":
    main()
