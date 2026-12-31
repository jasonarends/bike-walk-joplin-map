import datetime as dt

import pytest

import formats
from adapters import missouri_crashes

CITY = {"name": "Joplin", "bounds": {"south": 36.95, "west": -94.65, "north": 37.2, "east": -94.35}}
SOURCE = {"city": "JOPLIN", "wholeCounties": ["JASPER"]}
SINCE = dt.date(2017, 1, 1)
RAW = {
    "ACCIDENT": 2170004284, "ACC_DATE": 1485820800000, "ACC_TIME": "16:10:00", "DAY_WEEK": "Tue     ",
    "ACC_TYPE": "Pedalcycle", "SEVERITY": "Personal Injury", "KILLED": 0, "INJURED": 1,
    "CITY": "JOPLIN", "COUNTY": "NEWTON", "ON_STREET": "CST MAIN  ST", "AT_STREET": None,
    "LIGHT_COND": "Daylight", "DR_DRINK": "Y ", "DR_DRUG": "U ", "SPEED": "N ", "CELL_PHONE": "N ", "TEXTING": None,
}


def raw_crash(coordinates=(-94.5, 37.08), **changes):
    return {"geometry": {"type": "Point", "coordinates": list(coordinates)}, "properties": {**RAW, **changes}}


def read(**changes):
    return missouri_crashes.read_crash(raw_crash(**changes), "JOPLIN")


def test_reads_a_state_record_into_the_common_format():
    crash = read()
    assert crash["properties"] == {
        "id": "2170004284", "date": "2017-01-31", "time": "16:10:00", "weekday": "Tue",
        "mode": "bicycle", "severity": "injury", "killed": 0, "injured": 1,
        "inCity": True, "city": "Joplin", "county": "Newton", "street": "Main St", "crossStreet": None,
        "light": "daylight", "driverAlcohol": "yes", "driverDrugs": "unknown", "speeding": "no",
        "phone": "no", "texting": "unknown",
    }
    formats.check_crashes([crash], CITY)


@pytest.mark.parametrize("raw, expected", [
    ("Dark-Unlighted", "dark_without_street_lights"), ("Dark-Lighted", "dark_with_street_lights"), (None, "unknown"),
])
def test_reads_light_conditions(raw, expected):
    assert read(LIGHT_COND=raw)["properties"]["light"] == expected


def test_reads_places_outside_the_city_and_unknown_weekdays():
    properties = read(CITY="NON-CITY OR UNINCORPORATED", DAY_WEEK="Unk     ")["properties"]
    assert (properties["inCity"], properties["city"], properties["weekday"]) == (False, None, None)


@pytest.mark.parametrize("raw, expected", [
    ("CST MAIN ST", "Main St"), ("CST E 20TH ST", "E 20th St"), ("WEST OF CST MAIDEN LN", "West Of Maiden Ln"), ("MO 43", "MO-43"), ("IS 44", "I-44"), ("BU 71", "Business 71"), ("RT FF", "Route FF"), ("LP 49", "Loop 49"),
    ("PVT MALL", "Mall"), ("CRD MCCLELLAND BLVD", "McClelland Blvd"), ("WEST OF LP 49", "West Of LP 49"), ("CRD 100", "County Rd 100"), ("CRD NEWMAN RD", "Newman Rd"), ("  ", None), (None, None),
])
def test_cleans_street_names(raw, expected):
    assert missouri_crashes.clean_street(raw) == expected


@pytest.mark.parametrize("coordinates", [(), (0, 0), (0.5, 37.08), ("NaN", "NaN")])
def test_unusable_coordinates_become_no_point(coordinates):
    assert read(coordinates=coordinates)["geometry"] is None


def test_query_covers_the_city_in_any_county_and_whole_counties():
    where = missouri_crashes.build_where(SOURCE, SINCE)
    assert where.startswith("(COUNTY='JASPER' OR CITY='JOPLIN') AND ACC_DATE >= DATE '2017-01-01'")


def test_fetch_reads_every_page(monkeypatch):
    records = [raw_crash(ACCIDENT=n) for n in range(5)]
    monkeypatch.setattr(missouri_crashes, "query_count", lambda where: 5)
    monkeypatch.setattr(missouri_crashes, "query_page", lambda where, offset: records[offset:offset + 2])
    features, _ = missouri_crashes.fetch(CITY, SOURCE, SINCE)
    assert [f["properties"]["id"] for f in features] == ["0", "1", "2", "3", "4"]


def test_fetch_rejects_a_partial_download(monkeypatch):
    monkeypatch.setattr(missouri_crashes, "query_count", lambda where: 5)
    monkeypatch.setattr(missouri_crashes, "query_page", lambda where, offset: [raw_crash()] if offset == 0 else [])
    with pytest.raises(missouri_crashes.IncompleteDownload, match="expected 5 crashes, got 1"):
        missouri_crashes.fetch(CITY, SOURCE, SINCE)


@pytest.mark.parametrize("change", [{"COUNTY": None}, {"SEVERITY": "New value"}, {"LIGHT_COND": "New value"}])
def test_an_unreadable_record_is_named(change):
    with pytest.raises(missouri_crashes.UnreadableCrash, match="crash 2170004284"):
        missouri_crashes.read_page([raw_crash(**change)], "JOPLIN")


@pytest.mark.parametrize("change, message", [
    ({"mode": "car"}, "mode can't be 'car'"),
    ({"severity": "fatal"}, "severity fatal with 0 killed"),
    ({"date": "2017-13-01"}, "month"),
    ({"extra": 1}, "fields differ"),
    ({"time": "99:99"}, "does not match format"),
    ({"injured": -5}, "can't be negative"),
])
def test_check_rejects_records_outside_the_format(change, message):
    crash = read()
    crash["properties"].update(change)
    with pytest.raises(formats.InvalidData, match=message):
        formats.check_crashes([crash], CITY)


def test_check_rejects_duplicates_empty_cities_and_wrong_places():
    with pytest.raises(formats.InvalidData, match="listed twice"):
        formats.check_crashes([read(), read()], CITY)
    with pytest.raises(formats.InvalidData, match="no crashes in Joplin"):
        formats.check_crashes([read(CITY="CARTHAGE")], CITY)
    with pytest.raises(formats.InvalidData, match="1 of 1 Joplin crashes are outside"):
        formats.check_crashes([read(coordinates=(-90.2, 38.6))], CITY)
