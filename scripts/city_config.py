"""Loads the city files in cities/."""

from __future__ import annotations

import json
import re
from pathlib import Path

CITIES_DIR = Path(__file__).resolve().parent.parent / "cities"
REQUIRED = (
    "id", "name", "state", "counties", "comparisonCounty", "center", "bounds", "sources",
    "laneSource", "propertyDamageDrop", "placesChecked",
)
REQUIRED_PARTS = {"laneSource": ("name", "url", "edition", "note"), "propertyDamageDrop": ("asOf", "in2023", "in2024")}

LOCAL_SUFFIXES = "local|localhost|internal|lan|home|arpa|test"
PUBLIC_URL = re.compile(rf"https://(?:[a-z0-9-]+\.)+(?!(?:{LOCAL_SUFFIXES})/)[a-z]{{2,}}/", re.IGNORECASE)


class InvalidCity(Exception):
    """Signals a city file that can't be used."""


def list_urls(value: object) -> list[str]:
    """Return every web address anywhere in a city file."""
    if isinstance(value, dict):
        return [url for item in value.values() for url in list_urls(item)]
    if isinstance(value, list):
        return [url for item in value for url in list_urls(item)]
    return [value] if isinstance(value, str) and "://" in value else []


def parse_city(city: dict, file_id: str) -> dict:
    """Return city if it's complete, or raise InvalidCity saying what to fix."""
    missing = [key for key in REQUIRED if not city.get(key)]
    missing += [
        f"{key}.{part}" for key, parts in REQUIRED_PARTS.items() if city.get(key)
        for part in parts if city[key].get(part) in (None, "")
    ]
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
    if "/rest/services/" in city["laneSource"]["url"]:
        raise InvalidCity(f"cities/{file_id}.json: laneSource.url must be a page people can read, not a data service")
    lat, lon = city["center"]
    if not is_inside(city["bounds"], lat, lon):
        raise InvalidCity(f"cities/{file_id}.json: center is outside bounds")
    for url in list_urls(city):
        if not PUBLIC_URL.match(url):
            raise InvalidCity(f"cities/{file_id}.json: {url} must be an https address at a public domain name")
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
