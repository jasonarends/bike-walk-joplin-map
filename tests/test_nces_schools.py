from adapters import nces_schools


def test_excluded_schools_are_left_out(monkeypatch):
    found = [{"properties": {"NAME": name}, "geometry": None} for name in ("OAK ELEM.", "ONLINE SCHOOL")]
    monkeypatch.setattr(nces_schools, "query_geojson", lambda url, where: found)
    for exclude, names in (({}, ["OAK ELEM.", "ONLINE SCHOOL"]), ({"exclude": ["ONLINE SCHOOL"]}, ["OAK ELEM."])):
        schools, _ = nces_schools.fetch({"state": "MO"}, {"city": "TOWN", **exclude}, None)
        assert [school["properties"]["name"] for school in schools] == names
