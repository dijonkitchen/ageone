"""The eval case's grader passes no answer that the app would throw away."""

import json
import os
import subprocess
from pathlib import Path
from typing import Any

import pytest

from aiprofile import synth

EVALS = Path(__file__).parent.parent.parent.parent / "evals"


def graded(claims: Any, sandbox: Path) -> bool:
    output = sandbox / "answer"
    output.write_text(json.dumps({"claims": claims}))
    env = {**os.environ, "EVALS_LIB": str(EVALS / "lib"), "EVAL_OUTPUT": str(output)}
    grader = EVALS / "cases" / "aiprofile-synthesize" / "check.sh"
    git = ["git", "-c", "user.name=t", "-c", "user.email=t@example.com"]
    subprocess.run([*git, "init", "-q"], cwd=sandbox, check=True)
    subprocess.run(
        [*git, "commit", "-q", "--allow-empty", "--no-gpg-sign", "-m", "setup"],
        cwd=sandbox,
        check=True,
    )
    return (
        subprocess.run(
            ["bash", str(grader)],
            cwd=sandbox,
            env=env,
            check=False,
            capture_output=True,
        ).returncode
        == 0
    )


@pytest.mark.parametrize(
    ("claims", "usable"),
    [
        ([{"text": "Maintains ada/engine", "evidence": [1, 2]}], True),
        ([{"text": "   ", "evidence": [1]}], False),
        ([{"text": "Uses Python", "evidence": [True]}], False),
        ([{"text": "Uses Python", "evidence": {"1": 1}}], False),
        ([{"text": "Uses Python", "evidence": []}], False),
        ([{"text": "Uses Python", "evidence": [9]}], False),
    ],
)
def test_the_grader_agrees_with_the_parser(
    claims: Any, usable: bool, tmp_path: Path
) -> None:
    answer = json.dumps({"claims": claims})
    assert bool(synth.parse_claims(answer, {1, 2, 3, 4})) == usable
    assert graded(claims, tmp_path) == usable
