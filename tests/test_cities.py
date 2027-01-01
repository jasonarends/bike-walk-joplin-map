import json

import pytest

import city_config
import formats
import refresh
from adapters import ADAPTERS

CITY = {
    "id": "town", "name": "Town", "state": "MO", "counties": ["Boone"], "comparisonCounty": "Boone",
    "center": [1.0, 1.0], "bounds": {"south": 0, "west": 0, "north": 2, "east": 2}, "sources": {"crashes": {"wholeCounties": ["BOONE"]}},
    "laneSource": {"name": "Town GIS", "url": "https://gis.example.org/", "edition": "2027 inventory", "note": "All lanes."},
    "propertyDamageDrop": {"asOf": "May 2027", "in2023": 2, "in2024": 0}, "placesChecked": "May 2027",
}


@pytest.mark.parametrize("city_id", city_config.city_ids())
def test_every_city_file_is_complete_and_its_data_matches_the_common_format(city_id):
    city = city_config.load_city(city_id)
    for kind, source in city["sources"].items():
        assert source["adapter"] in ADAPTERS
        saved = json.loads((refresh.DATA_DIR / city_id / f"{kind}.geojson").read_text())
        formats.CHECKS[kind](saved["features"], city)
        assert saved["metadata"]["count"] == len(saved["features"])


@pytest.mark.parametrize("url", [
    "http://gis.example.org/query", "https://192.168.1.4/query", "https://localhost/query", "https://nas/query",
    "https://nas.local/query", "https://gis.example.org:8443/query", "https://user@nas.lan/query", "file:///etc/hosts",
])
def test_city_files_cannot_point_at_private_addresses(url):
    sources = {**CITY["sources"], "bike_lanes": {"layers": [{"url": url}]}}
    with pytest.raises(city_config.InvalidCity, match="public domain name"):
        city_config.parse_city({**CITY, "sources": sources}, "town")


@pytest.mark.parametrize("change, message", [
    ({"center": None}, "needs: center"),
    ({"laneSource": None}, "needs: laneSource"),
    ({"laneSource": {**CITY["laneSource"], "note": ""}}, "needs: laneSource.note"),
    ({"laneSource": {**CITY["laneSource"], "url": "https://gis.example.org/rest/services/x"}}, "a page people can read"),
    ({"propertyDamageDrop": {"asOf": "May 2027", "in2023": 2}}, "needs: propertyDamageDrop.in2024"),
    ({"id": "other"}, "Make it match"),
    ({"comparisonCounty": "Cole"}, "add comparisonCounty"),
    ({"center": [5, 5]}, "outside bounds"),
    ({"sources": {"schools": {}}}, "needs a crashes source"),
    ({"sources": {"crashes": {}}}, "add BOONE to the crash source's wholeCounties"),
    ({"counties": ["Boone", "Cole"], "comparisonCounty": "Cole"}, "add COLE"),
])
def test_incomplete_city_files_say_what_to_fix(change, message):
    with pytest.raises(city_config.InvalidCity, match=message):
        city_config.parse_city({**CITY, **change}, "town")
