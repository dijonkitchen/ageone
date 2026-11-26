"""Rebuild a scratch MLflow store from the eval and experiment results committed in git.

One MLflow experiment for `evals` and one per experiment folder (`experiments/<id>`), and one run per results
file, named after the file. The store under `.mlflow/` is deleted and rebuilt every time, so it always matches
git and never holds anything worth keeping. Results files are only read.
See specs/SPEC-2026-11-23-mlflow-eval-viewer.md and evals/README.md#mlflow.

    uv run --project evals/mlflow python evals/mlflow/import_results.py [--root <repo>] [--store <dir>]
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

# Before importing MLflow: no usage telemetry leaves the machine, and no hint for coding agents on import.
os.environ.setdefault("MLFLOW_DISABLE_TELEMETRY", "true")
os.environ.setdefault("MLFLOW_DISABLE_AGENT_HINT", "1")

from mlflow.entities import Metric, Param  # noqa: E402
from mlflow.tracking import MlflowClient  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
DATED = re.compile(r"^(\d{4}-\d{2}-\d{2})-")
PARAMS = ("model", "route", "role", "effort", "harness", "harness_version", "experiment", "variant")
PER_CASE = {"pass": "pass", "cost_usd": "cost_usd", "tokens_in": "tokens_in", "tokens_out": "tokens_out", "turns": "turns"}
BATCH = 1000


def read_lines(path: Path) -> list[dict[str, Any]]:
    return [json.loads(line) for line in path.read_text().splitlines() if line.strip()]


def case_splits(root: Path) -> dict[str, str]:
    """Each eval case's current split, which lines from before splits existed take, as in evals/report."""
    out = {}
    for f in (root / "evals" / "cases").glob("*/case.json"):
        case = json.loads(f.read_text())
        out[case.get("id", f.parent.name)] = case.get("split") or "train"
    return out


def results_files(root: Path) -> list[tuple[str, Path]]:
    """Every graded results file with the MLflow experiment it belongs to, in a stable order."""
    files = [("evals", f) for f in sorted((root / "evals" / "results").glob("*.jsonl"))]
    for folder in sorted((root / "experiments").glob("*/results")):
        files += [(f"experiments/{folder.parent.name}", f) for f in sorted(folder.glob("*.jsonl"))]
    return [(exp, f) for exp, f in files if not f.name.endswith(".infra.jsonl")]


def mean(xs: list[float]) -> float | None:
    return sum(xs) / len(xs) if xs else None


def summary(records: list[dict[str, Any]], infra: int) -> dict[str, float]:
    """Run-level metrics, defined as evals/report defines them, so the two agree on the same lines."""
    passes = sum(1 for r in records if r.get("pass"))
    costs = [r["cost_usd"] for r in records if isinstance(r.get("cost_usd"), (int, float))]
    out: dict[str, float | None] = {
        "runs": len(records),
        "cases": len({r["case"] for r in records}),
        "infra_runs": infra,
        "pass_rate": passes / len(records) if records else None,
        "cost_total": sum(costs) if costs else None,
        # Like evals/report: only when every run has a cost and at least one passed.
        "cost_per_pass": sum(costs) / passes if passes and len(costs) == len(records) else None,
        "tokens_in_mean": mean([r["tokens_in"] for r in records if isinstance(r.get("tokens_in"), (int, float))]),
        "tokens_out_mean": mean([r["tokens_out"] for r in records if isinstance(r.get("tokens_out"), (int, float))]),
        "turns_mean": mean([r["turns"] for r in records if isinstance(r.get("turns"), (int, float))]),
        "wall_s_mean": mean([r["wall_ms"] / 1000 for r in records if isinstance(r.get("wall_ms"), (int, float))]),
    }
    for split in ("train", "test"):
        xs = [r for r in records if r["split"] == split]
        out[f"{split}_pass_rate"] = sum(1 for r in xs if r.get("pass")) / len(xs) if xs else None
    return {k: float(v) for k, v in out.items() if v is not None}


def params(records: list[dict[str, Any]], path: Path, root: Path) -> dict[str, str]:
    first = records[0]
    out = {k: str(first[k]) for k in PARAMS if first.get(k) is not None}
    commits = Counter(r.get("commit") for r in records if r.get("commit"))
    if commits:
        out["commit"] = commits.most_common(1)[0][0]
        out["commits"] = str(len(commits))
    out["file"] = str(path.relative_to(root))
    return out


def case_metrics(records: list[dict[str, Any]], timestamp: int) -> list[Metric]:
    """Each case's pass, cost, tokens, turns, and wall time, with its repetition as the step."""
    out = []
    for r in records:
        step = int(r["rep"]) if isinstance(r.get("rep"), int) else 0
        for field, name in PER_CASE.items():
            v = r.get(field)
            if isinstance(v, bool):
                v = float(v)
            if isinstance(v, (int, float)):
                out.append(Metric(f"case/{r['case']}/{name}", float(v), timestamp, step))
        if isinstance(r.get("wall_ms"), (int, float)):
            out.append(Metric(f"case/{r['case']}/wall_s", r["wall_ms"] / 1000, timestamp, step))
    return out


def rebuild(root: Path, store: Path) -> dict[str, int]:
    """Build the store in a new folder beside it, then swap it in, so an interrupted import leaves the old one."""
    building = store.with_name(f"{store.name}.building-{os.getpid()}-{time.time_ns()}")
    building.mkdir(parents=True)
    try:
        counts = build(root, building, artifacts=store / "artifacts")
    except BaseException:
        shutil.rmtree(building, ignore_errors=True)
        raise
    if store.exists():
        shutil.rmtree(store)
    building.rename(store)
    return counts


def build(root: Path, store: Path, artifacts: Path) -> dict[str, int]:
    # A new path each time: MLflow caches a database connection per tracking URI for the life of the process.
    client = MlflowClient(tracking_uri=f"sqlite:///{store / 'mlflow.db'}")
    experiments: dict[str, str] = {}
    splits = case_splits(root)
    runs = 0
    for exp, path in results_files(root):
        records = [{**r, "split": r.get("split") or splits.get(r["case"], "train")} for r in read_lines(path)]
        if not records:
            continue
        if exp not in experiments:
            experiments[exp] = client.create_experiment(exp, artifact_location=(artifacts / exp).as_uri())
        infra_path = path.with_name(path.name.replace(".jsonl", ".infra.jsonl"))
        infra = len(read_lines(infra_path)) if infra_path.exists() else 0
        dated = DATED.match(path.name)
        day = datetime.strptime(dated.group(1), "%Y-%m-%d").replace(tzinfo=timezone.utc) if dated else None
        start = int(day.timestamp() * 1000) if day else int(time.time() * 1000)
        run = client.create_run(experiments[exp], start_time=start, run_name=path.stem)
        rid = run.info.run_id
        metrics = [Metric(k, v, start, 0) for k, v in summary(records, infra).items()] + case_metrics(records, start)
        client.log_batch(rid, params=[Param(k, v) for k, v in params(records, path, root).items()])
        for i in range(0, len(metrics), BATCH):
            client.log_batch(rid, metrics=metrics[i : i + BATCH])
        client.set_terminated(rid, end_time=start)
        runs += 1
    return {"experiments": len(experiments), "runs": runs}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--root", type=Path, default=ROOT, help="repo root holding evals/ and experiments/")
    parser.add_argument("--store", type=Path, help="store folder, deleted and rebuilt (default: <root>/.mlflow)")
    args = parser.parse_args()
    root = args.root.resolve()
    store = (args.store or root / ".mlflow").resolve()
    started = time.monotonic()
    counts = rebuild(root, store)
    size = (store / "mlflow.db").stat().st_size / 1e6
    print(f"rebuilt {store} from committed results: {counts['runs']} runs in {counts['experiments']} experiments, "
          f"{size:.1f} MB, {time.monotonic() - started:.1f} s")


if __name__ == "__main__":
    main()
