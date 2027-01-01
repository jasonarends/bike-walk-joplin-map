# Bike Walk Joplin community safety map

A map and a dashboard that show where people walking and biking in Joplin and Springfield, Missouri, have been hurt and where each city has bike lanes. For Joplin, they also show where residents say streets feel unsafe, and anyone can add a report to the map. A person reviews each report before it appears.

The project is a static website with no build step. A scheduled script keeps the crash data current. A small Cloudflare service collects community reports. Automated checks watch the third-party code, the report queue, and the live site.

- **Map:** <https://jasonarends.github.io/bike-walk-joplin-map/>
- **Dashboard:** <https://jasonarends.github.io/bike-walk-joplin-map/dashboard.html>

The links open Joplin, the default. To see Springfield, add `?city=springfield` to the address of the map, the dashboard, or the [About the data page](https://jasonarends.github.io/bike-walk-joplin-map/methodology.html). For example, open the [Springfield map](https://jasonarends.github.io/bike-walk-joplin-map/?city=springfield). The site has no city picker yet ([issue #34](https://github.com/jasonarends/bike-walk-joplin-map/issues/34)).

| Map | Dashboard |
|---|---|
| [![Map of Joplin with crashes, bike lanes, and community reports](docs/map.png)](https://jasonarends.github.io/bike-walk-joplin-map/) | [![Dashboard overview with crash, death, and injury totals](docs/dashboard.png)](https://jasonarends.github.io/bike-walk-joplin-map/dashboard.html) |

## What each page shows

### Map (`index.html`)

The map has layers that you can turn on and off. A bar at the top counts the first four that the city has:

- **Problem Reports** and **Route Suggestions:** community input from JATSO, loaded from its ArcGIS service. Joplin only.
- **Bike Lanes & Trails:** the city's own GIS data. For Joplin, it's the 2024 inventory. For Springfield, it's marked bike lanes and open greenway trails, not signed bike routes or streets with shared-lane markings.
- **BWJ Reports:** pins, routes, and areas that people submit on this site. Joplin only.
- **Schools:** the city's public K-12 schools with a 1-mile walk zone.
- **Crash Hotspots:** pedestrian and bicycle crashes in the city and its county (Jasper County for Joplin, Greene County for Springfield). This layer starts off for Joplin and on for Springfield.

If a layer fails to load, the map says so instead of failing silently.

### Dashboard (`dashboard.html`)

The dashboard covers pedestrian and bicycle crashes in the city you choose. For Joplin, that includes the part in Newton County. It has five tabs:

| Tab | What it shows |
|---|---|
| Overview | Totals for crashes, deaths, and injuries; days since the last death; injury and fatal crashes by year; the county total. |
| When | Crashes by time of day, day of week, lighting condition, and month; pedestrian and bicycle crashes year over year. |
| Where | A map of crashes with coordinates, ranked intersections, and ranked corridors. |
| Who & How | Pedestrian versus bicycle crashes, outcomes by mode, and contributing factors. |
| Risk & Equity | Up to 12 places with several bicycle crashes, mostly away from a mapped bike lane or trail, and the schools with the most crashes nearby. |

### About the data (`methodology.html`)

This page explains where the numbers come from, how each figure is counted, and what the data leaves out. The map and dashboard link to it.

## How it works

```mermaid
flowchart LR
    subgraph Sources
        MSHP[MSHP STARS crashes]
        CITY[City GIS]
        NCES[NCES schools]
        JATSO[JATSO ArcGIS]
    end
    BOX[Always-on machine<br/>Python refresh, twice weekly]
    REPO[(GitHub repo<br/>data/CITY/*.geojson)]
    PAGES[GitHub Pages<br/>static site]
    WORKER[Cloudflare Worker + D1<br/>Turnstile check]
    GHA[GitHub Actions]

    MSHP --> BOX
    CITY --> BOX
    NCES --> BOX
    BOX -->|commits data| REPO
    REPO --> PAGES
    JATSO --> PAGES
    PAGES <-->|reports| WORKER
    GHA -.->|alerts and checks| REPO
    GHA -.->|checks| PAGES
    GHA -.->|counts pending reports| WORKER
```

- **Static site, no build step.** `index.html` and `dashboard.html` load plain JavaScript and CSS. GitHub Pages serves the files from the `main` branch.
- **Data refresh.** On an always-on machine, `scripts/update_crashes.sh` runs twice weekly. It pulls the repo, runs `scripts/refresh.py`, and commits and pushes new or changed `data/CITY/*.geojson` files.
- **Community reports.** A Cloudflare Worker in `worker/` stores reports in a D1 database. Cloudflare Turnstile checks each submission for spam. Reports stay pending until the owner approves them.
- **Pinned third-party code.** Every library loaded from a CDN uses an exact version and a `sha384` integrity hash. The `Check CDN pins` workflow runs `scripts/check_cdn_pins.py` on every pull request and push to `main`. The Turnstile script is the one exception, because Cloudflare updates it in place.
- **Report alert.** Every three hours, the `Report alert` workflow opens a GitHub issue when reports are waiting for review. It closes the issue when none are left.
- **Site check.** Each day, the `Site check` workflow loads the live site in a browser, checks every city, and opens an issue when something breaks. On pull requests, it checks the branch and confirms that the check notices broken pages.

## Data sources and limits

| Data | Source | Adapter |
|---|---|---|
| Crashes | [Missouri State Highway Patrol STARS](https://www.mshp.dps.missouri.gov/TR15Map/Search), through its public ArcGIS service | `scripts/adapters/missouri_crashes.py` |
| Bike lanes and trails | City of Joplin GIS (2024 inventory) and City of Springfield GIS | `scripts/adapters/arcgis_lanes.py` |
| Schools | NCES EDGE 2023-24 school locations | `scripts/adapters/nces_schools.py` |
| Community input | JATSO ArcGIS feature services, Joplin only, set in `cities/joplin.json` | Loaded in the browser by `app.js` |

Each adapter turns its source into one common format, which `scripts/formats.py` checks. The files are `data/CITY/crashes.geojson`, `bike_lanes.geojson`, and `schools.geojson`.

Keep these limits in mind when you read the numbers:

- **Police-reported crashes only.** A crash that no officer reported isn't in the data. Near misses and unreported injuries don't appear.
- **Pedestrian and bicycle crashes only.** The crash adapter keeps crashes with the type `Pedestrian` or `Pedalcycle`. It covers a rolling 10-year window.
- **Some crashes have no coordinates.** The refresh keeps them in `data/CITY/crashes.geojson` with `null` geometry so totals stay complete. The maps, the list of places, and the school counts leave them out. The dashboard states how many each view omits. Code that reads the file must handle a missing point.
- **Geography.** Each city file asks for every crash in one county and every crash in the city in any county. That county is Jasper for Joplin and Greene for Springfield. The dashboard reports the city and shows the county total on the **Overview** tab.
- **Property-damage crashes aren't charted by year.** State records for recent years look incomplete, and the cause isn't confirmed. The dashboard explains this under the yearly chart.
- **The list of places isn't a danger ranking.** Groups this small can form by chance, and no data here counts riders. The **Risk & Equity** tab says so under the list, which shows at most 12 places, starting with the most crashes.
- **Bike lane data covers only what each city has mapped.** Joplin's is a 2024 snapshot. For Springfield, signed bike routes and streets with shared-lane markings aren't counted as lanes.

## Run it locally

You need Python 3 and Node.js 22.19 or later.

1. Serve the site from the repository root. The pages fetch `data/CITY/*.geojson`, so opening the files directly doesn't work:

   ```bash
   python3 -m http.server 8000
   ```

2. Open `http://localhost:8000/` for the map or `http://localhost:8000/dashboard.html` for the dashboard.

A local copy shows the approved community reports, but it can't send new ones, because the Worker accepts reports only from the live site's address.

## Tests

To run the Python and dashboard tests from the repository root:

```bash
pip install -r tests/requirements.txt
python3 -m pytest
node --test tests/*.test.js
```

To run the CDN pin check tests and the check itself:

```bash
python3 -m unittest discover -s scripts -p 'test_check_cdn_pins.py'
python3 scripts/check_cdn_pins.py
```

To run the Worker tests:

```bash
cd worker
npm ci --ignore-scripts && npm test
```

To run the site check tests, you need Chrome. If Chrome isn't installed, set `CHROME_PATH` to a Chromium binary:

```bash
cd site-check
npm ci --ignore-scripts && npm test
```

## Refresh the data

To refresh every source for every city in `cities/`, run these commands from the repository root:

```bash
pip install requests
python3 scripts/refresh.py
```

`refresh.py` accepts these options:

| Option | Effect |
|---|---|
| `--city ID` | Refreshes only this city. |
| `--since YYYY-MM-DD` | Starts crashes at a fixed date. The default is 10 years ago. |

If a source fails, or its records don't match the common format, `refresh.py` keeps that source's old file, refreshes the others, and exits with a non-zero code.

### Schedule the refresh

On an always-on machine, clone the repository and set a commit identity for the bot:

```bash
git clone git@github.com:jasonarends/bike-walk-joplin-map.git ~/repos/bike-walk-joplin-map
cd ~/repos/bike-walk-joplin-map
git config user.name  "BWJ Data Bot"
git config user.email "BOT_EMAIL"
pip3 install --user requests
```

Replace `BOT_EMAIL` with the address the bot commits under.

Add this line with `crontab -e` to run the refresh at 04:15 on Mondays and Thursdays:

```cron
15 4 * * 1,4  cd ~/repos/bike-walk-joplin-map && scripts/update_crashes.sh >> ~/bwj-update.log 2>&1
```

The script runs `git pull --ff-only`, runs `scripts/refresh.py`, and commits and pushes new or changed files under `data/`. Arguments pass through to `refresh.py`. For example, `scripts/update_crashes.sh --since 2018-01-01` uses a fixed start date.

## Add a city

Each city is one file in `cities/`, and the pages show the city that `?city=ID` names. Without a known ID, they show Joplin. The crash adapter reads Missouri records only.

To add a city:

1. Create `cities/ID.json`, where `ID` is a short lowercase name for the city and matches the `id` key in the file. Copy `cities/springfield.json` as a starting point.
2. For each source, set an `adapter` from `scripts/adapters/` and its settings.
3. Set the [keys that the pages need](#keys-that-the-pages-need). Check the values yourself for the new city. Don't copy them from another city.
4. Add the ID and name to `NAMES` in `city.js`.
5. Run `python3 scripts/refresh.py --city ID`.
6. Run `python3 -m pytest` and `node --test tests/*.test.js`.

If a source is a new kind, write an adapter that returns the common format and register it in `scripts/adapters/__init__.py`.

### Keys that the pages need

Every city file needs these keys:

| Key | What to set |
|---|---|
| `laneSource` | The `name`, `url`, `edition`, and `note` of the lane data. The pages show them. In `note`, say what counts as a lane. `url` must be a page people can read, not a data service. |
| `propertyDamageDrop` | `asOf` (month and year), `in2023`, and `in2024`: the county's property-damage crashes of all types in state records. |
| `placesChecked` | The month and year when you checked how the city's places with several bicycle crashes compare with chance. |

`propertyDamageDrop` and `placesChecked` record manual checks, and the site states them as fact. Before you publish a city, confirm each of these statements:

- The county's state records show the `in2023` and `in2024` totals, and no property-damage crashes in 2025. The dashboard's sentence always says "none in 2025".
- The city's latest pedestrian or bicycle crash with only property damage is from before January 2024. The **About the data** page says so for every city.
- The city's bicycle crashes form about as many groups as random picks from all its pedestrian and bicycle crash locations. The **About the data** page says so, with the `placesChecked` date.

If a statement isn't true for the city, change the page text before you publish.

### Optional settings

| Setting | Effect |
|---|---|
| `communityInput` | The `points` and `lines` query addresses for community input. Without it, the map has no input layers. The labels name JATSO, so change them before you use another source. |
| `communityReports` | If `true`, the map shows community reports and lets people send them. Otherwise, it doesn't, and the crash layer starts on. The Worker accepts only locations in the Joplin area (`worker/src/report.js`), so another city needs Worker changes first. |
| `where` on a lane layer | An ArcGIS query that picks the records to keep, such as `STATUS = 'Open'`. Default: all records. |
| `nameField` on a lane layer | The source field that holds the lane's name. If you omit it, lanes from that layer have no name. |
| `exclude` on the schools source | School names to leave out, such as the office of an online school. |

## Community reports

Reports live in a Cloudflare D1 database behind the Worker in `worker/`. The map reads and sends reports through `reports.js`.

- `GET /reports` returns approved reports only, never a name or email, and the number of reports waiting for review, up to 100.
- `POST /reports` checks the report and its Turnstile token, then stores it as pending.

You need Node.js 22.19 or later. Run these commands in `worker/`:

| Task | Command |
|---|---|
| Install | `npm ci` |
| Run the tests | `npm test` |
| Run the Worker locally | `npm run dev` |
| List pending reports, including contact details | `npm run moderate -- list` |
| Approve or reject a report | `npm run moderate -- approve ID` or `npm run moderate -- reject ID` |
| Apply database changes | `npm run migrate` |
| Deploy | `npm run deploy` |

In the table, `ID` is a report's ID from the `list` output. Add `--local` to use the local database.

Every three hours, the `Report alert` workflow checks for waiting reports. It opens an issue assigned to the repository owner when there are any, and closes the issue when none are left. The issue never shows what a report says or who sent it.

The Worker needs one secret, `TURNSTILE_SECRET`. To set it, run `npx wrangler secret put TURNSTILE_SECRET`.

## Embed the map

To embed the map in another site, such as Squarespace, add an embed block with this iframe:

```html
<iframe
  src="https://jasonarends.github.io/bike-walk-joplin-map/"
  width="100%"
  height="600"
  style="border:none; border-radius:8px;"
  loading="lazy"
  title="Bike Walk Joplin Community Safety Map">
</iframe>
```

## License

The code is available under the [MIT License](LICENSE).

The license doesn't cover the Bike Walk Joplin logo (`logo.svg`) or the source data. The data belongs to MSHP, the City of Joplin, the City of Springfield, NCES, and JATSO, and each provider sets its own terms.
