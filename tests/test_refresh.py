import datetime as dt
import json

import pytest

import formats
import refresh
from adapters import arcgis_lanes, nces_schools

SINCE = dt.date(2017, 1, 1)
LINE = {"type": "LineString", "coordinates": [[0, 0], [1, 1]]}


def test_lanes_keep_their_kind_and_only_the_details_they_have():
    layer = {"kind": "sidewalk", "nameField": "Road", "details": {"Type": "{}", "Side": "Direction {}"}}
    read = lambda **raw: arcgis_lanes.read_lane({"geometry": LINE, "properties": raw}, layer)["properties"]
    assert read(Road="Main", Type="Shared", Side="N") == {
        "name": "Main", "kind": "sidewalk", "details": ["Shared", "Direction N"],
    }
    assert read(Road="Frisco Trail", Type=None) == {"name": "Frisco Trail", "kind": "trail", "details": []}
    assert read()["name"] is None


@pytest.mark.parametrize("change, message", [
    ({"geometry": {"type": "LineString", "coordinates": [[0, 0], [float("nan"), 1]]}}, "must be a line"),
    ({"geometry": {"type": "MultiLineString", "coordinates": []}}, "must be a line"),
    ({"geometry": None}, "must be a line"),
    ({"properties": {"name": "Main", "kind": "street", "details": [{}]}}, "details must be text"),
])
def test_check_rejects_lanes_the_pages_cannot_draw(change, message):
    lane = {"geometry": LINE, "properties": {"name": "Main", "kind": "street", "details": []}}
    formats.check_lanes([lane], {"name": "Joplin"})
    with pytest.raises(formats.InvalidData, match=message):
        formats.check_lanes([{**lane, **change}], {"name": "Joplin"})


def test_a_failed_or_invalid_source_keeps_its_file_and_the_others_still_refresh(monkeypatch, tmp_path, capsys):
    def refuse(*args):
        raise OSError("offline")

    school = nces_schools.read_school({
        "geometry": {"type": "Point", "coordinates": [0, 0]}, "properties": {"NAME": "HIGH", "STREET": "1 MAIN"},
    })
    monkeypatch.setitem(refresh.ADAPTERS, "missouri_crashes", refuse)
    monkeypatch.setitem(refresh.ADAPTERS, "arcgis_lanes", lambda *args: ([], {}))
    monkeypatch.setitem(refresh.ADAPTERS, "nces_schools", lambda *args: ([school], {"source": "x"}))
    folder = tmp_path / "joplin"
    folder.mkdir()
    (folder / "crashes.geojson").write_text("old")

    assert refresh.refresh(["joplin"], SINCE, tmp_path) == ["joplin/crashes", "joplin/bike_lanes"]
    assert (folder / "crashes.geojson").read_text() == "old"
    assert not (folder / "bike_lanes.geojson").exists()
    saved = json.loads((folder / "schools.geojson").read_text())
    assert saved["metadata"]["count"] == 1
    formats.check_schools(saved["features"], {"name": "Joplin"})
    assert "ERROR: joplin/crashes failed" in capsys.readouterr().out
