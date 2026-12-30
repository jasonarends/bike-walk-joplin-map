import json
from pathlib import Path

import pytest

import data_file
from adapters import missouri_crashes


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


def test_write_json_refuses_numbers_browsers_cannot_read(tmp_path):
    with pytest.raises(ValueError):
        data_file.write_json(tmp_path / "out.geojson", {"v": float("nan")})
    assert not list(tmp_path.iterdir())


class Answer:
    def __init__(self, body):
        self.body = body

    def raise_for_status(self):
        pass

    def json(self):
        return self.body


@pytest.mark.parametrize("body, message", [
    ({"error": {"message": "bad field"}}, "bad field"),
    ({"features": [{}], "exceededTransferLimit": True}, "only part"),
    ({"features": [{}], "properties": {"exceededTransferLimit": True}}, "only part"),
])
def test_query_rejects_errors_and_partial_lists(monkeypatch, body, message):
    monkeypatch.setattr(data_file.requests, "get", lambda *args, **kwargs: Answer(body))
    with pytest.raises(data_file.requests.HTTPError, match=message):
        data_file.query_geojson("https://example.org/query", "1=1")


def test_requests_identify_the_project_and_not_a_person(monkeypatch):
    sent = {}
    monkeypatch.setattr(data_file.requests, "get", lambda url, **kwargs: sent.update(kwargs) or Answer({"features": []}))
    data_file.query_geojson("https://example.org/query", "1=1")
    assert sent["headers"]["User-Agent"] == missouri_crashes.HEADERS["User-Agent"] == data_file.USER_AGENT
    assert "@" not in data_file.USER_AGENT
