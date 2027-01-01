from adapters import arcgis_lanes

URL = "https://gis.example.org/0/query"
LINE = {"type": "LineString", "coordinates": [[1, 1], [2, 2]]}


def fetch(monkeypatch, layer, properties):
    asked = []

    def query(url, where):
        asked.append((url, where))
        return [{"properties": properties, "geometry": LINE}]

    monkeypatch.setattr(arcgis_lanes, "query_geojson", query)
    features, _ = arcgis_lanes.fetch({}, {"layers": [{"url": URL, "kind": "street", "details": {}, **layer}]}, None)
    return asked, features[0]["properties"]


def test_a_layer_can_ask_for_only_some_records_and_have_no_names(monkeypatch):
    asked, lane = fetch(monkeypatch, {"where": "TYPE = 'Bike Lane'"}, {"TYPE": "Bike Lane"})
    assert asked == [(URL, "TYPE = 'Bike Lane'")]
    assert lane == {"name": None, "kind": "street", "details": []}


def test_a_layer_without_a_filter_asks_for_every_record(monkeypatch):
    asked, lane = fetch(monkeypatch, {"nameField": "NAME", "details": {"WIDTH": "{} feet wide"}}, {"NAME": "Oak", "WIDTH": 10})
    assert asked == [(URL, "1=1")]
    assert lane == {"name": "Oak", "kind": "street", "details": ["10 feet wide"]}
