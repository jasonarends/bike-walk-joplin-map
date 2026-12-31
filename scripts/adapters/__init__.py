"""Adapters that turn one kind of data source into the common format.

Each adapter has fetch(city, source, since), which returns the features and extra metadata.
"""

from adapters import arcgis_lanes, missouri_crashes, nces_schools

ADAPTERS = {
    "arcgis_lanes": arcgis_lanes.fetch,
    "missouri_crashes": missouri_crashes.fetch,
    "nces_schools": nces_schools.fetch,
}
