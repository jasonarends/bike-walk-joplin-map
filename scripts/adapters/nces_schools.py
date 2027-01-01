"""Public schools from the National Center for Education Statistics."""

from __future__ import annotations

import datetime as dt

from data_file import query_geojson

ENDPOINT = (
    "https://nces.ed.gov/opengis/rest/services/K12_School_Locations/"
    "EDGE_GEOCODE_PUBLICSCH_2324/MapServer/0/query"
)


def read_school(feature: dict) -> dict:
    """Return one source record in the common school format."""
    raw = feature["properties"]
    return {
        "type": "Feature",
        "geometry": feature["geometry"],
        "properties": {"name": raw["NAME"], "address": raw.get("STREET") or None},
    }


def fetch(city: dict, source: dict, since: dt.date) -> tuple[list[dict], dict]:
    """Return the public schools with an address in the city, without the ones the source excludes by name.

    Raises ValueError when an excluded name isn't in the list, because the school may have been renamed.
    """
    where = f"CITY = '{source['city']}' AND STATE = '{city['state']}'"
    schools = [read_school(feature) for feature in query_geojson(ENDPOINT, where)]
    excluded = source.get("exclude", [])
    missing = set(excluded) - {school["properties"]["name"] for school in schools}
    if missing:
        raise ValueError(f"no school is named {', '.join(sorted(missing))}. Update exclude in the city file.")
    return [school for school in schools if school["properties"]["name"] not in excluded], {"source": ENDPOINT}
