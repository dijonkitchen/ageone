"""Architecture and safety checks that read the package itself."""

from __future__ import annotations

import ast
import importlib.util
import pickle
import socket
import sqlite3
import subprocess
import sys
import urllib.request
from pathlib import Path

import pytest

import screener
from screener import cli

PACKAGE = Path(screener.__file__).parent
PURE = [*sorted((PACKAGE / "backtest").glob("*.py")), PACKAGE / "dcf.py", PACKAGE / "options.py", PACKAGE / "research.py"]


def imports_of(path: Path) -> set[str]:
    tree = ast.parse(path.read_text())
    names: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            names.update(a.name for a in node.names)
        elif isinstance(node, ast.ImportFrom):
            names.add("." * node.level + (node.module or ""))
    return names


@pytest.mark.criteria("ARCH-1")
def test_pure_modules_import_only_the_standard_library_and_each_other() -> None:
    siblings = {p.stem for p in PURE} | {"backtest"}
    for path in PURE:
        for name in imports_of(path):
            if name.startswith("."):
                parts = [p for p in name.split(".") if p]
                assert all(p in siblings for p in parts), f"{path.name} imports {name}"
            else:
                assert name.split(".")[0] in sys.stdlib_module_names, f"{path.name} imports {name}"


@pytest.mark.criteria("ARCH-2")
def test_network_is_blocked_in_tests() -> None:
    with pytest.raises(RuntimeError, match="network"):
        socket.create_connection(("example.com", 443))
    with pytest.raises(RuntimeError, match="network"):
        urllib.request.urlopen("https://example.com", timeout=1)


@pytest.mark.criteria("ARCH-3")
def test_backtest_runs_on_the_sample_and_reports(capsys: pytest.CaptureFixture[str]) -> None:
    cli.main(["backtest"])
    out = capsys.readouterr().out
    assert "Made-up sample prices" in out and "RISE" in out and "not investment advice" in out
    # The numbers the roi project's own demo gave before it was combined with the screener.
    assert "RISE   +0.220" in out and "FLAT   +0.002" in out and "FALL" not in out
    assert "final equity : 127,654.56" in out and "total return : +27.65%" in out
    assert "max drawdown : 0.00%" in out and "trades       : 9" in out


@pytest.mark.criteria("SAFE-1")
def test_only_broker_is_the_paper_broker() -> None:
    brokers = []
    for path in PACKAGE.rglob("*.py"):
        for node in ast.walk(ast.parse(path.read_text())):
            if isinstance(node, ast.ClassDef) and any(
                isinstance(item, ast.FunctionDef | ast.AsyncFunctionDef) and item.name == "submit" for item in node.body
            ):
                brokers.append(node.name)
    assert sorted(brokers) == ["Broker", "PaperBroker"]  # the port, and the only thing behind it
    sdks = ("alpaca", "ib_insync", "ibapi", "robin_stocks", "schwab", "tda", "tradier", "ccxt")
    for path in PACKAGE.rglob("*.py"):
        for name in imports_of(path):
            assert name.split(".")[0] not in sdks, f"{path.name} imports broker SDK {name}"


class Planted:
    """Unpickling this creates a file, as an attacker's version would run a command."""

    def __init__(self, ran: Path) -> None:
        self.ran = ran

    def __reduce__(self):
        return open, (str(self.ran), "w")


def plant(cache: Path, key: str, ran: Path) -> None:
    """Write `Planted` as `key` in every shard of a diskcache FanoutCache, in the format diskcache 5.6.4 reads."""
    for shard in range(8):
        (cache / f"{shard:03}").mkdir(parents=True)
        con = sqlite3.connect(cache / f"{shard:03}" / "cache.db")
        con.execute(
            "create table Cache (rowid integer primary key, key blob, raw integer, store_time real, expire_time real, "
            "access_time real, access_count integer default 0, tag blob, size integer default 0, mode integer default 0, "
            "filename text, value blob)"
        )
        con.execute(
            "insert into Cache (key, raw, store_time, access_time, mode, value) values (?, 1, 0, 0, 4, ?)",
            (key, pickle.dumps(Planted(ran))),
        )
        con.commit()
        con.close()


@pytest.mark.criteria("SAFE-2")
def test_a_planted_cache_file_cannot_run_code(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from openbb_sec.utils import cache

    ran = tmp_path / "ran"
    plant(tmp_path / "sec", "GET https://www.sec.gov/x", ran)
    monkeypatch.setenv("OPENBB_SEC_CACHE_DIR", str(tmp_path / "sec"))
    monkeypatch.setattr(cache, "_cache", None)
    assert cache._cache_get("GET https://www.sec.gov/x") is None
    assert not ran.exists(), "a cached pickle ran"
    # Back in the lock file? See exclude-dependencies in pyproject.toml.
    assert importlib.util.find_spec("diskcache") is None


@pytest.mark.criteria("DATA-1")
def test_pure_modules_load_without_installed_packages() -> None:
    code = (
        "import sys, screener.backtest.harness, screener.backtest.market_data, screener.backtest.sample,"
        "screener.backtest.strategy, screener.dcf, screener.options, screener.research;"
        "heavy = {'openbb_core', 'openbb_sec', 'duckdb', 'pandas', 'numpy', 'streamlit', 'requests'};"
        "assert not heavy & {m.split('.')[0] for m in sys.modules}"
    )
    subprocess.run([sys.executable, "-c", code], check=True)
