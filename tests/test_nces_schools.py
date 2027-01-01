import pytest

from adapters import nces_schools


def test_excluded_schools_are_left_out(monkeypatch):
    found = [{"properties": {"NAME": name}, "geometry": None} for name in ("OAK ELEM.", "ONLINE SCHOOL")]
    monkeypatch.setattr(nces_schools, "query_geojson", lambda url, where: found)
    for exclude, names in (({}, ["OAK ELEM.", "ONLINE SCHOOL"]), ({"exclude": ["ONLINE SCHOOL"]}, ["OAK ELEM."])):
        schools, _ = nces_schools.fetch({"state": "MO"}, {"city": "TOWN", **exclude}, None)
        assert [school["properties"]["name"] for school in schools] == names


def test_an_excluded_name_that_matches_no_school_is_reported(monkeypatch):
    monkeypatch.setattr(nces_schools, "query_geojson", lambda url, where: [])
    with pytest.raises(ValueError, match="no school is named ONLINE SCHOOL"):
        nces_schools.fetch({"state": "MO"}, {"city": "TOWN", "exclude": ["ONLINE SCHOOL"]}, None)
