"""Shared helpers for the scripts that fetch the data/*.geojson files."""

from __future__ import annotations

import json
from pathlib import Path

USER_AGENT = "BikeWalkJoplin/1.0"


def write_json(path: Path, data: dict) -> None:
    """Write data to path as JSON, leaving any existing file untouched if writing fails."""
    path.parent.mkdir(parents=True, exist_ok=True)
    partial = path.with_suffix(".partial")
    try:
        partial.write_text(json.dumps(data))
        partial.replace(path)
    finally:
        partial.unlink(missing_ok=True)
