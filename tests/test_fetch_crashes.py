import datetime as dt

import fetch_crashes as fc


def raw(coords, **props):
    geometry = None if coords is None else {"type": "Point", "coordinates": coords}
    return {"type": "Feature", "geometry": geometry, "properties": props}


def test_where_covers_jasper_county_and_joplin_in_any_county():
    where = fc.build_where(10, dt.date(2016, 12, 30), None, ped_bike=True)
    assert "(COUNTY='JASPER' OR CITY='JOPLIN')" in where
    assert "ACC_DATE >= DATE '2016-12-30'" in where
    assert "ACC_TYPE IN ('Pedestrian','Pedalcycle')" in where


def test_where_all_types_and_city_filter():
    where = fc.build_where(10, dt.date(2020, 1, 1), "joplin", ped_bike=False)
    assert "ACC_TYPE" not in where
    assert "CITY='JOPLIN'" in where.split(" AND ")


def test_normalize_keeps_valid_point():
    f = fc.normalize_feature(raw([-94.5, 37.08], ACC_DATE=1483142400000, CITY="JOPLIN"))
    assert f["geometry"] == {"type": "Point", "coordinates": [-94.5, 37.08]}
    assert f["properties"]["ACC_DATE"] == "2016-12-31"


def test_normalize_keeps_crash_with_missing_geometry_as_null():
    f = fc.normalize_feature(raw(None, CITY="JOPLIN", KILLED=1))
    assert f["geometry"] is None
    assert f["properties"] == {"CITY": "JOPLIN", "KILLED": 1}


def test_normalize_treats_placeholder_coordinates_as_missing():
    assert fc.normalize_feature(raw([5.68e-14, 5.68e-14]))["geometry"] is None
    assert fc.normalize_feature(raw([0, 0]))["geometry"] is None
    assert fc.normalize_feature(raw([]))["geometry"] is None
    assert fc.normalize_feature(raw([None, None]))["geometry"] is None


def test_normalize_trims_empty_properties():
    f = fc.normalize_feature(raw([-94.5, 37.08], A=None, B="", C=" ", D=0))
    assert f["properties"] == {"D": 0}


def test_metadata_counts_every_crash_and_those_without_geometry():
    features = [
        fc.normalize_feature(raw([-94.5, 37.08])),
        fc.normalize_feature(raw(None)),
        fc.normalize_feature(raw([0, 0])),
    ]
    meta = fc.build_metadata("W", 3, features, "2026-12-28T00:00:00+00:00")
    assert meta["total_returned"] == 3
    assert meta["kept"] == 3
    assert meta["without_geometry"] == 2
    assert meta["where"] == "W"


def run_main(monkeypatch, output, total, pages):
    remaining = iter(pages)
    monkeypatch.setattr(fc, "query_count", lambda where: total)
    monkeypatch.setattr(fc, "query_page", lambda where, offset: {"features": next(remaining, [])})
    monkeypatch.setattr("sys.argv", ["fetch_crashes.py", "--output", str(output)])
    return fc.main()


def test_incomplete_download_keeps_existing_file(monkeypatch, tmp_path):
    output = tmp_path / "crashes.geojson"
    output.write_text("previous")
    assert run_main(monkeypatch, output, 3, [[raw([-94.5, 37.08])]]) == 1
    assert output.read_text() == "previous"


def test_complete_download_replaces_file(monkeypatch, tmp_path):
    output = tmp_path / "crashes.geojson"
    output.write_text("previous")
    assert run_main(monkeypatch, output, 2, [[raw([-94.5, 37.08])], [raw(None)]]) == 0
    assert '"kept": 2' in output.read_text()


def test_paging_order_breaks_ties_between_crashes_on_the_same_date(monkeypatch):
    sent = {}

    class Response:
        def raise_for_status(self):
            pass

        def json(self):
            return {"features": []}

    def post(url, headers, data, timeout):
        sent.update(data)
        return Response()

    monkeypatch.setattr(fc.requests, "post", post)
    fc.query_page("W", 0)
    assert sent["orderByFields"] == "ACC_DATE ASC, ACCIDENT ASC"
