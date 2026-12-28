import os
import shutil
import subprocess
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parent.parent / "scripts" / "update_crashes.sh"


def run_update(tmp_path, crash_exit):
    repo = tmp_path / "repo"
    (repo / "scripts").mkdir(parents=True)
    shutil.copy(SCRIPT, repo / "scripts")
    calls = tmp_path / "calls"
    stubs = tmp_path / "bin"
    stubs.mkdir()
    bodies = {
        "git": "exit 0",
        "python3": f'[[ "$1" == *fetch_crashes.py ]] && exit {crash_exit}; exit 0',
        "curl": "printf 200",
    }
    for name, body in bodies.items():
        stub = stubs / name
        stub.write_text(f'#!/usr/bin/env bash\necho "{name} $1" >> "{calls}"\n{body}\n')
        stub.chmod(0o755)
    result = subprocess.run(
        ["bash", str(repo / "scripts" / SCRIPT.name)],
        env={**os.environ, "PATH": f"{stubs}:{os.environ['PATH']}"},
        capture_output=True,
        text=True,
        timeout=30,
    )
    return result, calls.read_text()


@pytest.mark.parametrize("crash_exit", [0, 1])
def test_later_steps_run_and_crash_fetch_status_is_returned(tmp_path, crash_exit):
    result, calls = run_update(tmp_path, crash_exit)
    assert result.returncode == crash_exit
    assert "python3 scripts/fetch_bike_facilities.py" in calls
    assert "python3 scripts/fetch_schools.py" in calls
    assert "curl " in calls
    assert ("ERROR: crash fetch failed" in result.stdout) == bool(crash_exit)
