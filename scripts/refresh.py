#!/usr/bin/env python3
"""Refreshes the data files for each city in cities/.

Writes data/CITY/crashes.geojson, bike_lanes.geojson and schools.geojson. A source that fails, or
returns records that don't match the common format, keeps its existing file.
"""

from __future__ import annotations

import argparse
import datetime as dt
import sys
from pathlib import Path

from adapters import ADAPTERS
from city_config import city_ids, load_city
from data_file import write_json
from formats import CHECKS

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
YEARS = 10


def refresh_source(city: dict, kind: str, since: dt.date, data_dir: Path) -> int:
    """Fetch, check and save one source. Return how many records it has."""
    source = city["sources"][kind]
    features, details = ADAPTERS[source["adapter"]](city, source, since)
    CHECKS[kind](features, city)
    fetched = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
    metadata = {"fetched": fetched, "count": len(features), **details}
    write_json(
        data_dir / city["id"] / f"{kind}.geojson",
        {"type": "FeatureCollection", "metadata": metadata, "features": features},
    )
    return len(features)


def refresh(ids: list[str], since: dt.date, data_dir: Path = DATA_DIR) -> list[str]:
    """Refresh every source of these cities. Return the ones that failed."""
    failed = []
    for city_id in ids:
        city = load_city(city_id)
        for kind in city["sources"]:
            name = f"{city_id}/{kind}"
            try:
                print(f"{name}: {refresh_source(city, kind, since, data_dir)} records")
            except Exception as error:
                print(f"ERROR: {name} failed, so its file wasn't changed: {type(error).__name__}: {error}")
                failed.append(name)
    return failed


def main() -> int:
    parser = argparse.ArgumentParser(description="Refresh the data files for each city.")
    parser.add_argument("--city", choices=city_ids(), action="append", help="refresh only this city")
    parser.add_argument("--since", type=dt.date.fromisoformat, metavar="YYYY-MM-DD",
                        help=f"first crash date (default: {YEARS} years ago)")
    args = parser.parse_args()
    since = args.since or dt.date.today() - dt.timedelta(days=365 * YEARS)
    return 1 if refresh(args.city or city_ids(), since) else 0


if __name__ == "__main__":
    sys.exit(main())
