"""The import on fixture results lines: experiments, runs, params, and metrics, pass rate and cost per passed task
equal to evals/report's on the same lines, results left untouched, and the same store from a second import."""

from __future__ import annotations

import hashlib
import json
import shutil
import subprocess
from pathlib import Path
from typing import Any

import pytest
from mlflow.tracking import MlflowClient

from import_results import ROOT, rebuild

MODEL_A = "vercel:fixture/a"
MODEL_B = "vercel:fixture/b"


def line(model: str, case: str, rep: int, passed: bool, cost: float | None, **extra: Any) -> dict[str, Any]:
    return {
        "date": "2026-01-02",
        "commit": "abc123",
        "case": case,
        "split": "test" if case == "held-out" else "train",
        "harness": "pi",
        "harness_version": "1.5.2",
        "model": model,
        "route": "vercel",
        "role": None,
        "effort": None,
        "rep": rep,
        "status": "ok",
        "pass": passed,
        "cost_usd": cost,
        "tokens_in": 1000 * rep,
        "tokens_out": 10 * rep,
        "turns": 2,
        "wall_ms": 1500 * rep,
        **extra,
    }


def write(path: Path, rows: list[dict[str, Any]]) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text("".join(json.dumps(r) + "\n" for r in rows))
    return path


@pytest.fixture()
def repo(tmp_path: Path) -> Path:
    results = tmp_path / "evals" / "results"
    write(
        results / "2026-01-02-pi-vercel_fixture_a.jsonl",
        [
            line(MODEL_A, "add", 1, True, 0.01),
            line(MODEL_A, "add", 2, False, 0.02),
            line(MODEL_A, "fix", 1, True, 0.03),
            line(MODEL_A, "fix", 2, True, 0.01),
            line(MODEL_A, "held-out", 1, False, 0.05),
        ],
    )
    write(
        results / "2026-01-02-pi-vercel_fixture_b.jsonl",
        [
            line(MODEL_B, "add", 1, True, 0.001),
            line(MODEL_B, "fix", 1, True, 0.002),
            line(MODEL_B, "held-out", 1, True, 0.004, effort="high"),
        ],
    )
    write(
        results / "2026-01-02-pi-vercel_fixture_b.infra.jsonl",
        [
            {**line(MODEL_B, "fix", 2, False, None), "status": "timeout", "pass": None},
        ],
    )
    # A run with a cost missing has no cost per passed task, as in evals/report.
    write(
        results / "2026-01-03-direct-vercel_fixture_a.jsonl",
        [
            {**line(MODEL_A, "add", 1, True, None), "harness": "direct"},
        ],
    )
    exp = tmp_path / "experiments" / "fmt" / "results"
    write(
        exp / "2026-01-04-csv-pi-vercel_fixture_a.jsonl",
        [
            line(MODEL_A, "read", 1, True, 0.01, experiment="fmt", variant="csv"),
            line(MODEL_A, "read", 2, False, 0.01, experiment="fmt", variant="csv"),
        ],
    )
    (tmp_path / "evals" / "cases").mkdir()
    return tmp_path


def report_summaries(files: list[Path]) -> dict[str, dict[str, Any]]:
    """evals/report's own summarize() on each graded file, keyed by run name."""
    script = (
        f"import {{ readRecords, summarize }} from {json.dumps(str(ROOT / 'evals' / 'lib' / 'results.mjs'))};"
        "const out = {};"
        "for (const f of process.argv.slice(1)) {"
        "  const infra = f.replace(/\\.jsonl$/, '.infra.jsonl');"
        "  const [row] = summarize(readRecords([f]), require('node:fs').existsSync(infra) ? readRecords([infra]) : []);"
        "  out[require('node:path').basename(f, '.jsonl')] = row;"
        "}"
        "console.log(JSON.stringify(out));"
    )
    # `require` isn't defined in an ES module, so give it one.
    script = "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" + script
    done = subprocess.run(
        ["node", "--input-type=module", "-e", script, *map(str, files)], capture_output=True, text=True, check=True
    )
    return json.loads(done.stdout)  # type: ignore[no-any-return]


def contents(db: Path, copy: Path) -> dict[str, Any]:
    """Everything the store holds except generated IDs: experiments, runs, params, tags, and metric histories.
    Read from a copy of its own, since MLflow caches a store per tracking URI for the life of the process."""
    shutil.copyfile(db, copy)
    client = MlflowClient(tracking_uri=f"sqlite:///{copy}")
    out: dict[str, Any] = {}
    for exp in client.search_experiments():
        if exp.name == "Default":
            continue
        runs = {}
        for run in client.search_runs([exp.experiment_id], max_results=1000):
            history = {
                k: [(m.step, m.value) for m in client.get_metric_history(run.info.run_id, k)] for k in run.data.metrics
            }
            tags = {k: v for k, v in run.data.tags.items() if not k.startswith("mlflow.") or k == "mlflow.runName"}
            assert run.info.run_name not in runs, f"duplicate run {run.info.run_name}"
            runs[run.info.run_name] = {
                "params": run.data.params,
                "tags": tags,
                "metrics": history,
                "start": run.info.start_time,
            }
        out[exp.name] = runs
    return out


def digest(root: Path) -> dict[str, str]:
    return {str(p.relative_to(root)): hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(root.rglob("*.jsonl"))}


def test_import(repo: Path, tmp_path: Path) -> None:
    before = digest(repo)
    out = rebuild(repo, tmp_path / "store")
    assert digest(repo) == before, "the import changed a results file"
    assert (out["experiments"], out["runs"], out["lines"], out["infra_lines"]) == (2, 4, 11, 1)
    store = contents(out["db"], tmp_path / "read.db")

    assert set(store) == {"evals", "experiments/fmt"}
    assert set(store["evals"]) == {
        "2026-01-02-pi-vercel_fixture_a",
        "2026-01-02-pi-vercel_fixture_b",
        "2026-01-03-direct-vercel_fixture_a",
    }
    assert set(store["experiments/fmt"]) == {"2026-01-04-csv-pi-vercel_fixture_a"}

    a = store["evals"]["2026-01-02-pi-vercel_fixture_a"]
    assert a["params"] == {
        "model": MODEL_A,
        "route": "vercel",
        "harness": "pi",
        "harness_version": "1.5.2",
        "commit": "abc123",
    }
    assert a["tags"]["source"] == "evals/results/2026-01-02-pi-vercel_fixture_a.jsonl"
    assert a["start"] == 1767312000000  # 2026-01-02T00:00:00Z
    # Per case and repetition (the step).
    assert a["metrics"]["case/add/pass"] == [(1, 1.0), (2, 0.0)]
    assert a["metrics"]["case/fix/cost_usd"] == [(1, 0.03), (2, 0.01)]
    assert a["metrics"]["case/fix/wall_s"] == [(1, 1.5), (2, 3.0)]
    assert a["metrics"]["case/add/tokens_in"] == [(1, 1000.0), (2, 2000.0)]
    assert a["metrics"]["train_pass_rate"] == [(0, 0.75)]
    assert a["metrics"]["test_pass_rate"] == [(0, 0.0)]

    # A run's own params, including one that differs by line, and runs that couldn't be graded counted apart.
    b = store["evals"]["2026-01-02-pi-vercel_fixture_b"]
    assert b["params"]["effort"] == "high"
    assert b["metrics"]["infra_runs"] == [(0, 1.0)]
    assert b["metrics"]["runs"] == [(0, 3.0)]
    assert b["metrics"]["pass_rate"] == [(0, 1.0)]
    assert (
        b["tags"]["source"]
        == "evals/results/2026-01-02-pi-vercel_fixture_b.jsonl, evals/results/2026-01-02-pi-vercel_fixture_b.infra.jsonl"
    )

    fmt = store["experiments/fmt"]["2026-01-04-csv-pi-vercel_fixture_a"]
    assert (fmt["params"]["experiment"], fmt["params"]["variant"]) == ("fmt", "csv")

    # Pass rate and cost per passed task are evals/report's on the same lines.
    graded = [p for p in repo.rglob("*.jsonl") if not p.name.endswith(".infra.jsonl")]
    expected = report_summaries(graded)
    for experiment in store.values():
        for name, run in experiment.items():
            want = expected[name]
            assert run["metrics"]["pass_rate"] == [(0, pytest.approx(want["pass_rate"]))], name
            if want["cost_per_completed"] is None:
                assert "cost_per_passed" not in run["metrics"], name
            else:
                assert run["metrics"]["cost_per_passed"] == [(0, pytest.approx(want["cost_per_completed"]))], name
    assert "cost_per_passed" not in store["evals"]["2026-01-03-direct-vercel_fixture_a"]["metrics"]
    assert a["metrics"]["cost_per_passed"] == [(0, pytest.approx(0.12 / 3))]


def test_second_import_is_the_same(repo: Path, tmp_path: Path) -> None:
    first = contents(rebuild(repo, tmp_path / "store")["db"], tmp_path / "first.db")
    second = contents(rebuild(repo, tmp_path / "store")["db"], tmp_path / "second.db")
    assert second == first
    assert sum(len(runs) for runs in second.values()) == 4
