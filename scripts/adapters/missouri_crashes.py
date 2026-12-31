"""Pedestrian and bicycle crashes from the Missouri State Highway Patrol's public crash map."""

from __future__ import annotations

import datetime as dt

import requests

from data_file import USER_AGENT

ENDPOINT = (
    "https://www.mshp.dps.missouri.gov/arcgis/rest/services/"
    "STARS_CRASHES/MapServer/0/query"
)
HEADERS = {
    "User-Agent": USER_AGENT,
    "Referer": "https://www.mshp.dps.missouri.gov/TR15Map/Search",
}
PAGE_SIZE = 2000
FIELDS = [
    "ACCIDENT", "ACC_DATE", "ACC_TIME", "DAY_WEEK", "ACC_TYPE", "SEVERITY", "KILLED", "INJURED",
    "CITY", "COUNTY", "ON_STREET", "AT_STREET", "LIGHT_COND",
    "DR_DRINK", "DR_DRUG", "SPEED", "CELL_PHONE", "TEXTING",
]
MODES = {"Pedestrian": "pedestrian", "Pedalcycle": "bicycle"}
SEVERITIES = {"Fatal": "fatal", "Personal Injury": "injury", "Property Damage": "property_damage"}
ANSWERS = {"Y": "yes", "N": "no"}
STREET_PREFIXES = {
    "CST ": "", "PVT ": "", "PP ": "", "MO ": "MO-", "US ": "US-", "IS ": "I-", "RT ": "Route ", "LP ": "Loop ", "BU ": "Business ",
}
LIGHT = {
    "Daylight": "daylight",
    "Dawn/Dusk": "dawn_or_dusk",
    "Dark-Lighted": "dark_with_street_lights",
    "Dark-Unlighted": "dark_without_street_lights",
    "Dark-Unknown Lighting": "dark",
    "Other": "other",
    "Unknown": "unknown",
    None: "unknown",
}
CAPITALS = {"N", "S", "E", "W", "NE", "NW", "SE", "SW", "LP", "IS", "ERM", "RP", "CL", "EJ", "WJ"}
NO_COORDINATE = 1
OUTSIDE_CITIES = "NON-CITY OR UNINCORPORATED"


class UnreadableCrash(Exception):
    """Signals a state record that doesn't fit the common format."""


class IncompleteDownload(Exception):
    """Signals that the source returned fewer crashes than it counted."""


def build_where(source: dict, since: dt.date) -> str:
    """Return the query for the city in any county, plus every crash in the whole counties."""
    places = [f"COUNTY='{county}'" for county in source["wholeCounties"]] + [f"CITY='{source['city']}'"]
    modes = ",".join(f"'{mode}'" for mode in MODES)
    return f"({' OR '.join(places)}) AND ACC_DATE >= DATE '{since.isoformat()}' AND ACC_TYPE IN ({modes})"


def query(params: dict) -> dict:
    """Return the source's answer, or raise if it reports an error."""
    response = requests.post(ENDPOINT, headers=HEADERS, data=params, timeout=60)
    response.raise_for_status()
    answer = response.json()
    if "error" in answer:
        raise requests.HTTPError(f"The crash service refused the query: {answer['error'].get('message')}")
    return answer


def query_count(where: str) -> int:
    """Return how many crashes match."""
    return int(query({"where": where, "returnCountOnly": "true", "f": "json"})["count"])


def query_page(where: str, offset: int) -> list[dict]:
    """Return one page of crashes, in an order that stays the same between pages."""
    return query({
        "where": where,
        "outFields": ",".join(FIELDS),
        "returnGeometry": "true",
        "outSR": "4326",
        "orderByFields": "ACC_DATE ASC, ACCIDENT ASC",
        "resultOffset": str(offset),
        "resultRecordCount": str(PAGE_SIZE),
        "f": "geojson",
    }).get("features", [])


def clean(value: str | None) -> str | None:
    """Return value with single spaces, or None when it's blank."""
    return " ".join((value or "").split()) or None


def capitalize(word: str) -> str:
    """Return a word with its first letter in capitals, and the letter after a leading Mc."""
    if word.startswith("MC") and len(word) > 3:
        return f"Mc{word[2]}{word[3:].lower()}"
    return word[:1] + word[1:].lower()


def title_case(street: str) -> str:
    """Return a street name in title case, keeping route letters, compass points and state codes in capitals."""
    words = street.split(" ")
    return " ".join(
        word if word in CAPITALS or "-" in word or before == "Route" else capitalize(word)
        for before, word in zip(["", *words], words)
    )


def clean_street(value: str | None) -> str | None:
    """Return a readable street name without the state's prefix codes."""
    street = clean(value)
    if not street:
        return None
    if street.startswith("CRD "):
        road = street.removeprefix("CRD ")
        street = f"County Rd {road}" if road[0].isdigit() else road
    for prefix, replacement in STREET_PREFIXES.items():
        if street.startswith(prefix):
            street = replacement + street.removeprefix(prefix)
            break
    return title_case(street.replace(" OF CST ", " OF "))


def read_point(feature: dict) -> dict | None:
    """Return the crash's point, or None when the record has no usable coordinates."""
    coordinates = (feature.get("geometry") or {}).get("coordinates") or []
    is_usable = len(coordinates) >= 2 and all(
        isinstance(n, (int, float)) and abs(n) >= NO_COORDINATE for n in coordinates[:2]
    )
    return {"type": "Point", "coordinates": coordinates[:2]} if is_usable else None


def read_answer(value: str | None) -> str:
    """Return a yes, no or unknown answer from the source's Y, N or U code."""
    return ANSWERS.get(clean(value), "unknown")


def read_crash(feature: dict, city_name: str) -> dict:
    """Return one source record in the common crash format."""
    raw = feature["properties"]
    weekday = (clean(raw.get("DAY_WEEK")) or "")[:3]
    city, county = clean(raw.get("CITY")), clean(raw.get("COUNTY"))
    return {
        "type": "Feature",
        "geometry": read_point(feature),
        "properties": {
            "id": str(raw["ACCIDENT"]).strip(),
            "date": dt.datetime.fromtimestamp(raw["ACC_DATE"] / 1000, tz=dt.timezone.utc).date().isoformat(),
            "time": clean(raw.get("ACC_TIME")),
            "weekday": None if weekday in ("", "Unk") else weekday,
            "mode": MODES[raw["ACC_TYPE"]],
            "severity": SEVERITIES[raw["SEVERITY"]],
            "killed": raw.get("KILLED") or 0,
            "injured": raw.get("INJURED") or 0,
            "inCity": city == city_name,
            "city": city.title() if city and city != OUTSIDE_CITIES else None,
            "county": county.title(),
            "street": clean_street(raw.get("ON_STREET")),
            "crossStreet": clean_street(raw.get("AT_STREET")),
            "light": LIGHT[clean(raw.get("LIGHT_COND"))],
            "driverAlcohol": read_answer(raw.get("DR_DRINK")),
            "driverDrugs": read_answer(raw.get("DR_DRUG")),
            "speeding": read_answer(raw.get("SPEED")),
            "phone": read_answer(raw.get("CELL_PHONE")),
            "texting": read_answer(raw.get("TEXTING")),
        },
    }


def read_page(page: list[dict], city_name: str) -> list[dict]:
    """Return each record in the common format, or raise UnreadableCrash naming the bad one."""
    crashes = []
    for feature in page:
        try:
            crashes.append(read_crash(feature, city_name))
        except (AttributeError, KeyError, TypeError) as error:
            number = feature["properties"].get("ACCIDENT")
            raise UnreadableCrash(f"crash {number}: {type(error).__name__}: {error}") from error
    return crashes


def fetch(city: dict, source: dict, since: dt.date) -> tuple[list[dict], dict]:
    """Return every matching crash since a date, or raise IncompleteDownload."""
    where = build_where(source, since)
    total = query_count(where)
    features: list[dict] = []
    while len(features) < total and (page := query_page(where, len(features))):
        features.extend(read_page(page, source["city"]))
    if len(features) != total:
        raise IncompleteDownload(f"expected {total} crashes, got {len(features)}")
    return features, {"source": ENDPOINT, "where": where}
