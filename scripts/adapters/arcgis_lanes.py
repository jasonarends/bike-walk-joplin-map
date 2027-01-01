"""Bike lanes and trails from a city's ArcGIS server."""

from __future__ import annotations

import datetime as dt

from data_file import query_geojson


def read_lane(feature: dict, layer: dict) -> dict:
    """Return one source record in the common lane format."""
    raw = feature["properties"]
    name = raw.get(layer.get("nameField"))
    is_trail = layer["kind"] == "sidewalk" and "trail" in (name or "").lower()
    return {
        "type": "Feature",
        "geometry": feature["geometry"],
        "properties": {
            "name": name or None,
            "kind": "trail" if is_trail else layer["kind"],
            "details": [text.format(raw[field]) for field, text in layer["details"].items() if raw.get(field)],
        },
    }


def fetch(city: dict, source: dict, since: dt.date) -> tuple[list[dict], dict]:
    """Return the lanes in every layer."""
    features = [
        read_lane(feature, layer)
        for layer in source["layers"]
        for feature in query_geojson(layer["url"], layer.get("where", "1=1"))
    ]
    return features, {"source": [layer["url"] for layer in source["layers"]]}
