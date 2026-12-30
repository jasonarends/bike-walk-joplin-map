"""Shared helpers for downloading and saving data files."""

from __future__ import annotations

import json
from pathlib import Path

import requests

USER_AGENT = "BikeWalkJoplin/1.0"


def query_geojson(url: str, where: str) -> list[dict]:
    """Return the matching features from an ArcGIS layer, or raise if it reports an error or a cut-off list."""
    response = requests.get(
        url,
        headers={"User-Agent": USER_AGENT},
        params={"where": where, "outFields": "*", "outSR": "4326", "f": "geojson"},
        timeout=60,
    )
    response.raise_for_status()
    answer = response.json()
    if "error" in answer:
        raise requests.HTTPError(f"{url} refused the query: {answer['error'].get('message')}")
    if answer.get("exceededTransferLimit") or answer.get("properties", {}).get("exceededTransferLimit"):
        raise requests.HTTPError(f"{url} returned only part of the list. Add paging to query_geojson.")
    return answer["features"]


def write_json(path: Path, data: dict) -> None:
    """Write data to path as JSON, leaving any existing file untouched if writing fails."""
    path.parent.mkdir(parents=True, exist_ok=True)
    partial = path.with_suffix(".partial")
    try:
        partial.write_text(json.dumps(data, allow_nan=False))
        partial.replace(path)
    finally:
        partial.unlink(missing_ok=True)
