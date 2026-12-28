import json
from pathlib import Path

import pytest

import data_file
import fetch_bike_facilities
import fetch_crashes
import fetch_schools


def test_write_json_creates_folder_and_replaces_file(tmp_path):
    output = tmp_path / "data" / "out.geojson"
    data_file.write_json(output, {"v": 1})
    data_file.write_json(output, {"v": 2})
    assert json.loads(output.read_text()) == {"v": 2}
    assert list(output.parent.iterdir()) == [output]


def test_failed_write_keeps_existing_file(monkeypatch, tmp_path):
    output = tmp_path / "out.geojson"
    output.write_text("previous")

    def write_half_then_fail(self, text):
        with self.open("w") as f:
            f.write(text[: len(text) // 2])
        raise OSError("disk full")

    monkeypatch.setattr(Path, "write_text", write_half_then_fail)
    with pytest.raises(OSError, match="disk full"):
        data_file.write_json(output, {"features": [1, 2, 3]})
    assert output.read_text() == "previous"
    assert list(tmp_path.iterdir()) == [output]


@pytest.mark.parametrize("script", [fetch_bike_facilities, fetch_crashes, fetch_schools])
def test_requests_identify_the_project_and_not_a_person(script):
    assert script.HEADERS["User-Agent"] == data_file.USER_AGENT
    assert "@" not in data_file.USER_AGENT
