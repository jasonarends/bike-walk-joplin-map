"""Checks the common format that every adapter must produce."""

from __future__ import annotations

import datetime as dt
import math

from city_config import is_inside

YES_NO = {"yes", "no", "unknown"}
LIGHT = {
    "daylight", "dawn_or_dusk", "dark_with_street_lights", "dark_without_street_lights", "dark", "other", "unknown",
}
WEEKDAYS = {"Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun", None}
MAX_OUTSIDE_SHARE = 0.05

CRASH_FIELDS = {
    "id": str,
    "date": str,
    "time": (str, type(None)),
    "weekday": WEEKDAYS,
    "mode": {"pedestrian", "bicycle"},
    "severity": {"fatal", "injury", "property_damage"},
    "killed": int,
    "injured": int,
    "inCity": bool,
    "city": (str, type(None)),
    "county": str,
    "street": (str, type(None)),
    "crossStreet": (str, type(None)),
    "light": LIGHT,
    "driverAlcohol": YES_NO,
    "driverDrugs": YES_NO,
    "speeding": YES_NO,
    "phone": YES_NO,
    "texting": YES_NO,
}
LANE_FIELDS = {"name": (str, type(None)), "kind": {"trail", "sidewalk", "street"}, "details": list}
SCHOOL_FIELDS = {"name": str, "address": (str, type(None))}


class InvalidData(Exception):
    """Signals records that don't match the common format."""


def check_fields(properties: dict, fields: dict, label: str) -> None:
    """Raise InvalidData unless properties has exactly these fields with allowed values."""
    if properties.keys() != fields.keys():
        raise InvalidData(f"{label}: fields differ: {sorted(properties.keys() ^ fields.keys())}")
    for name, allowed in fields.items():
        value = properties[name]
        is_allowed = value in allowed if isinstance(allowed, set) else isinstance(value, allowed)
        if not is_allowed:
            raise InvalidData(f"{label}: {name} can't be {value!r}")


def is_point(geometry: dict | None) -> bool:
    """Return True if geometry is a point with usable coordinates."""
    if not geometry or geometry.get("type") != "Point":
        return False
    coordinates = geometry.get("coordinates") or []
    return len(coordinates) == 2 and all(isinstance(n, (int, float)) and math.isfinite(n) for n in coordinates)


def check_crashes(features: list[dict], city: dict) -> None:
    """Raise InvalidData unless every crash is valid and nearly all city crashes are inside its bounds."""
    seen = set()
    for feature in features:
        properties = feature["properties"]
        label = f"crash {properties.get('id')}"
        check_fields(properties, CRASH_FIELDS, label)
        if properties["id"] in seen:
            raise InvalidData(f"{label}: listed twice")
        seen.add(properties["id"])
        try:
            dt.date.fromisoformat(properties["date"])
        except ValueError as error:
            raise InvalidData(f"{label}: {error}") from error
        if feature["geometry"] is not None and not is_point(feature["geometry"]):
            raise InvalidData(f"{label}: geometry must be a point or null")
        if (properties["killed"] > 0) != (properties["severity"] == "fatal"):
            raise InvalidData(f"{label}: severity {properties['severity']} with {properties['killed']} killed")

    in_city = [f for f in features if f["properties"]["inCity"]]
    if not in_city:
        raise InvalidData(f"no crashes in {city['name']}")
    placed = [f["geometry"]["coordinates"] for f in in_city if f["geometry"]]
    outside = [point for point in placed if not is_inside(city["bounds"], point[1], point[0])]
    if len(outside) > MAX_OUTSIDE_SHARE * len(placed):
        raise InvalidData(f"{len(outside)} of {len(placed)} {city['name']} crashes are outside its bounds")


def check_lanes(features: list[dict], city: dict) -> None:
    """Raise InvalidData unless there are lanes and each one is a named or unnamed line."""
    if not features:
        raise InvalidData(f"no bike lanes in {city['name']}")
    for feature in features:
        check_fields(feature["properties"], LANE_FIELDS, "bike lane")
        if (feature["geometry"] or {}).get("type") not in ("LineString", "MultiLineString"):
            raise InvalidData(f"bike lane {feature['properties']['name']}: geometry must be a line")


def check_schools(features: list[dict], city: dict) -> None:
    """Raise InvalidData unless there are schools and each one has a point."""
    if not features:
        raise InvalidData(f"no schools in {city['name']}")
    for feature in features:
        check_fields(feature["properties"], SCHOOL_FIELDS, "school")
        if not is_point(feature["geometry"]):
            raise InvalidData(f"school {feature['properties']['name']}: geometry must be a point")


CHECKS = {"crashes": check_crashes, "bike_lanes": check_lanes, "schools": check_schools}
