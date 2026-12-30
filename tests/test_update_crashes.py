import os
import shutil
import subprocess
from pathlib import Path

SCRIPT = Path(__file__).resolve().parent.parent / "scripts" / "update_crashes.sh"


REFRESH = """
import sys
from pathlib import Path
Path("args").write_text(" ".join(sys.argv[1:]))
Path("data/newtown").mkdir(parents=True, exist_ok=True)
for name in {written!r}:
    Path("data", name).write_text("new")
sys.exit({status})
"""


def git(folder, *args):
    result = subprocess.run(["git", *args], cwd=folder, capture_output=True, text=True, check=True)
    return result.stdout.strip()


def run_update(tmp_path, written, status=0):
    origin, repo = tmp_path / "origin.git", tmp_path / "repo"
    git(tmp_path, "init", "-q", "--bare", "-b", "main", str(origin))
    git(tmp_path, "clone", "-q", str(origin), str(repo))
    git(repo, "checkout", "-q", "-b", "main")
    git(repo, "config", "user.name", "Test")
    git(repo, "config", "user.email", "test@example.org")
    (repo / "scripts").mkdir()
    shutil.copy(SCRIPT, repo / "scripts")
    (repo / "scripts" / "refresh.py").write_text(REFRESH.format(written=written, status=status))
    (repo / "data" / "joplin").mkdir(parents=True)
    (repo / "data" / "joplin" / "crashes.geojson").write_text("old")
    git(repo, "add", ".")
    git(repo, "commit", "-qm", "start")
    git(repo, "push", "-q", "-u", "origin", "main")
    (repo / "data" / "private.json").write_text("not published")
    result = subprocess.run(
        ["bash", str(repo / "scripts" / SCRIPT.name), "--since", "2018-01-01"],
        env={**os.environ, "GIT_CONFIG_GLOBAL": os.devnull}, capture_output=True, text=True, timeout=30,
    )
    pushed = git(origin, "log", "--format=%s", "main").splitlines()
    files = git(origin, "ls-tree", "-r", "--name-only", "main", "data").splitlines()
    return result, repo, pushed, files


def test_pushes_changed_and_new_files_but_nothing_else(tmp_path):
    result, repo, pushed, files = run_update(tmp_path, ["joplin/crashes.geojson", "newtown/crashes.geojson"])
    assert result.returncode == 0, result.stderr
    assert (repo / "args").read_text() == "--since 2018-01-01"
    assert pushed[0].startswith("data: refresh joplin/crashes.geojson newtown/crashes.geojson (")
    assert files == ["data/joplin/crashes.geojson", "data/newtown/crashes.geojson"]


def test_pushes_what_worked_and_reports_the_failure(tmp_path):
    result, _, pushed, _ = run_update(tmp_path, ["joplin/crashes.geojson"], status=1)
    assert result.returncode == 1
    assert len(pushed) == 2


def test_makes_no_commit_without_changes(tmp_path):
    result, _, pushed, _ = run_update(tmp_path, [])
    assert result.returncode == 0, result.stderr
    assert "no data changes" in result.stdout
    assert pushed == ["start"]
