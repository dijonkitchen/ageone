"""`make run` starts a worker in the background; stopping the app must stop it too."""

import os
import signal
import subprocess
import time
from pathlib import Path

PROJECT = Path(__file__).parent.parent
# Stands in for uv: the worker and the server note their process ID and wait, all else returns.
FAKE_UV = """#!/bin/sh
case "$*" in
  *runworker*) echo $$ > "$PIDS/worker"; exec sleep 30 ;;
  *runserver*) echo $$ > "$PIDS/server"; exec sleep 30 ;;
esac
"""


def wait_for(path: Path) -> int:
    for _ in range(100):
        if path.exists() and path.read_text().strip():
            return int(path.read_text())
        time.sleep(0.05)
    raise AssertionError(f"{path.name} never started")


def is_running(pid: int) -> bool:
    """Not counting a process that has ended but that nobody has collected yet."""
    state = subprocess.run(
        ["ps", "-o", "stat=", "-p", str(pid)],
        capture_output=True,
        text=True,
        check=False,
    ).stdout.strip()
    return bool(state) and not state.startswith("Z")


def test_ctrl_c_stops_the_worker_too(tmp_path: Path) -> None:
    fake = tmp_path / "uv"
    fake.write_text(FAKE_UV)
    fake.chmod(0o755)
    env = {
        **os.environ,
        "PATH": f"{tmp_path}:{os.environ['PATH']}",
        "PIDS": str(tmp_path),
    }
    app = subprocess.Popen(
        ["make", "run"],
        cwd=PROJECT,
        env=env,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )
    try:
        worker = wait_for(tmp_path / "worker")
        wait_for(tmp_path / "server")
        os.killpg(app.pid, signal.SIGINT)  # what Ctrl-C sends
        app.wait(timeout=10)
        for _ in range(40):
            if not is_running(worker):
                break
            time.sleep(0.05)
        assert not is_running(worker)
    finally:
        try:
            os.killpg(app.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
