"""Tests for import_results.py on fixture results lines (specs/SPEC-2026-11-23-mlflow-eval-viewer.md, item 2)."""

from __future__ import annotations

import json
import re
import sqlite3
import subprocess
from pathlib import Path
from typing import Any

import pytest

from import_results import ROOT, rebuild


def line(case: str, rep: int, passed: bool, cost: float | None, split: str | None = "train", **extra: Any) -> str:
    """One results line; split None leaves the field out, as lines from before splits existed do."""
    return json.dumps({
        "case": case, **({"split": split} if split else {}), "harness": "pi", "harness_version": "1.5.2", "model": "mock:a", "route": "mock",
        "role": None, "effort": None, "rep": rep, "status": "ok", "pass": passed, "score": int(passed),
        "tokens_in": 1000 * rep, "tokens_out": 100, "cost_usd": cost, "turns": 3, "wall_ms": 2500,
        "commit": "abc1234", **extra,
    })


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    evals = tmp_path / "evals" / "results"
    evals.mkdir(parents=True)
    (evals / "2026-01-01-pi-mock_a.jsonl").write_text("\n".join([
        line("alpha", 1, True, 0.010), line("alpha", 2, False, 0.020),
        line("beta", 1, True, 0.030), line("beta", 2, True, 0.040),
        line("gamma", 1, False, 0.005, split="test"), line("gamma", 2, True, 0.015, split="test"),
        # No split: it takes the case's current one, as evals/report does (write-spec is a test case in this repo).
        line("write-spec", 1, True, 0.020, split=None),
    ]) + "\n")
    case = tmp_path / "evals" / "cases" / "write-spec"
    case.mkdir(parents=True)
    (case / "case.json").write_text(json.dumps({"id": "write-spec", "split": "test"}))
    (evals / "2026-01-01-pi-mock_a.infra.jsonl").write_text(json.dumps({"case": "alpha", "rep": 3, "status": "infra_error"}) + "\n")
    exp = tmp_path / "experiments" / "demo" / "results"
    exp.mkdir(parents=True)
    (exp / "2026-01-02-csv-direct-mock_b.jsonl").write_text("\n".join([
        line("read", 1, True, 0.001, model="mock:b", harness="direct", experiment="demo", variant="csv"),
        line("read", 2, True, None, model="mock:b", harness="direct", experiment="demo", variant="csv"),
    ]) + "\n")
    return tmp_path


def contents(store: Path) -> dict[str, Any]:
    """Every experiment's runs, with their params and every metric's full history, read with sqlite3 so no
    MLflow connection cached from an earlier read can hide a rebuild."""
    db = sqlite3.connect(store / "mlflow.db")
    try:
        out: dict[str, Any] = {}
        for exp_id, name in db.execute("SELECT experiment_id, name FROM experiments WHERE name != 'Default'"):
            runs = []
            for run_id, run_name in db.execute("SELECT run_uuid, name FROM runs WHERE experiment_id = ?", (exp_id,)):
                params = sorted(db.execute("SELECT key, value FROM params WHERE run_uuid = ?", (run_id,)))
                history: dict[str, list[tuple[int, float]]] = {}
                for key, step, value in db.execute("SELECT key, step, value FROM metrics WHERE run_uuid = ?", (run_id,)):
                    history.setdefault(key, []).append((step, value))
                runs.append((run_name, params, sorted((k, sorted(v)) for k, v in history.items())))
            out[name] = sorted(runs)
        return out
    finally:
        db.close()


def test_experiments_runs_and_params(repo: Path, tmp_path: Path) -> None:
    store = tmp_path / ".mlflow"
    assert rebuild(repo, store) == {"experiments": 2, "runs": 2}
    got = contents(store)
    assert sorted(got) == ["evals", "experiments/demo"]
    (name, params, _), = got["evals"]
    assert name == "2026-01-01-pi-mock_a"
    assert dict(params) == {
        "model": "mock:a", "route": "mock", "harness": "pi", "harness_version": "1.5.2", "commit": "abc1234",
        "commits": "1", "file": "evals/results/2026-01-01-pi-mock_a.jsonl",
    }
    (name, params, _), = got["experiments/demo"]
    assert dict(params)["variant"] == "csv" and dict(params)["experiment"] == "demo"


def test_metrics(repo: Path, tmp_path: Path) -> None:
    store = tmp_path / ".mlflow"
    rebuild(repo, store)
    (_, _, metrics), = contents(store)["evals"]
    m = {k: v for k, v in metrics}
    assert m["pass_rate"] == [(0, pytest.approx(5 / 7))]
    assert m["train_pass_rate"] == [(0, 0.75)] and m["test_pass_rate"] == [(0, pytest.approx(2 / 3))]
    assert m["cost_per_pass"] == [(0, pytest.approx(0.14 / 5))]
    assert m["infra_runs"] == [(0, 1.0)] and m["cases"] == [(0, 4.0)]
    # Per case, the repetition is the step.
    assert m["case/alpha/pass"] == [(1, 1.0), (2, 0.0)]
    assert m["case/alpha/tokens_in"] == [(1, 1000.0), (2, 2000.0)]
    assert m["case/gamma/wall_s"] == [(1, 2.5), (2, 2.5)]
    # A missing cost leaves cost per pass out, as evals/report shows "-".
    (_, _, demo), = contents(store)["experiments/demo"]
    assert "cost_per_pass" not in dict(demo)


def test_matches_evals_report(repo: Path, tmp_path: Path) -> None:
    store = tmp_path / ".mlflow"
    rebuild(repo, store)
    (_, _, metrics), = contents(store)["evals"]
    m = {k: v[0][1] for k, v in metrics}
    files = [str(f) for f in (repo / "evals" / "results").glob("*.jsonl")]
    table = subprocess.run([str(ROOT / "evals" / "report"), *files], capture_output=True, text=True, check=True).stdout
    row = next(r for r in table.splitlines() if r.startswith("| pi | mock:a"))
    cells = [c.strip() for c in row.split("|")]
    assert cells[4].split(" ")[0] == f"{round(m['pass_rate'] * 100)}%"
    assert cells[5] == f"{round(m['train_pass_rate'] * 100)}%" and cells[6] == f"{round(m['test_pass_rate'] * 100)}%"
    assert re.sub(r" \*$", "", cells[9]) == f"${m['cost_per_pass']:.4f}"


def test_rebuild_is_idempotent(repo: Path, tmp_path: Path) -> None:
    store = tmp_path / ".mlflow"
    rebuild(repo, store)
    first = contents(store)
    rebuild(repo, store)
    assert contents(store) == first
    assert sum(len(runs) for runs in first.values()) == 2
