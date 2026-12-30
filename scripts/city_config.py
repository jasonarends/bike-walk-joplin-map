"""Loads the city files in cities/."""

from __future__ import annotations

import json
from pathlib import Path

CITIES_DIR = Path(__file__).resolve().parent.parent / "cities"
REQUIRED = ("id", "name", "state", "counties", "comparisonCounty", "center", "bounds", "sources")


class InvalidCity(Exception):
    """Signals a city file that can't be used."""


def parse_city(city: dict, file_id: str) -> dict:
    """Return city if it's complete, or raise InvalidCity saying what to fix."""
    missing = [key for key in REQUIRED if not city.get(key)]
    if missing:
        raise InvalidCity(f"cities/{file_id}.json needs: {', '.join(missing)}")
    if city["id"] != file_id:
        raise InvalidCity(f"cities/{file_id}.json has id {city['id']!r}. Make it match the file name.")
    if city["comparisonCounty"] not in city["counties"]:
        raise InvalidCity(f"cities/{file_id}.json: add comparisonCounty to counties")
    if "crashes" not in city["sources"]:
        raise InvalidCity(f"cities/{file_id}.json needs a crashes source")
    if city["comparisonCounty"].upper() not in city["sources"]["crashes"].get("wholeCounties", []):
        raise InvalidCity(
            f"cities/{file_id}.json: add {city['comparisonCounty'].upper()} to the crash source's wholeCounties,"
            " so the county total includes every crash there"
        )
    lat, lon = city["center"]
    if not is_inside(city["bounds"], lat, lon):
        raise InvalidCity(f"cities/{file_id}.json: center is outside bounds")
    return city


def is_inside(bounds: dict, lat: float, lon: float) -> bool:
    """Return True if the point is inside bounds."""
    return bounds["south"] <= lat <= bounds["north"] and bounds["west"] <= lon <= bounds["east"]


def load_city(city_id: str) -> dict:
    """Return the city with this ID."""
    return parse_city(json.loads((CITIES_DIR / f"{city_id}.json").read_text()), city_id)


def city_ids() -> list[str]:
    """Return the ID of every city."""
    return sorted(path.stem for path in CITIES_DIR.glob("*.json"))
