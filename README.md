# Bike Walk Joplin — Community Safety Map

Community-powered bike and pedestrian safety map for Joplin, MO. Built with Leaflet.js + OpenStreetMap, live data from JATSO/ArcGIS, hosted on GitHub Pages.

## Pages

| File | Description |
|---|---|
| `index.html` | Interactive community safety map |
| `dashboard.html` | 10-year crash data dashboard (5 tabs: Overview, When, Where, Who & How, Risk & Equity) |

The dashboard reads `data/crashes.geojson` directly — re-run `scripts/fetch_crashes.py` to refresh it, and the dashboard updates automatically on next page load.

`data/crashes.geojson` holds every pedestrian and bicycle crash in Jasper County plus every crash in the city of Joplin, including the part of Joplin in Newton County. Crashes without GPS coordinates stay in the file with `null` geometry, so code that reads the file must handle a missing point. The dashboard reports the city of Joplin (both counties) and shows the Jasper County total on the Overview tab.

### Tests

```bash
pip install pytest requests && python3 -m pytest
node --test tests/*.test.js
```

### Automated refresh (cron)

On an always-on machine:

```bash
git clone git@github.com:jasonarends/bike-walk-joplin-map.git ~/repos/bike-walk-joplin-map
cd ~/repos/bike-walk-joplin-map
git config user.name  "BWJ Data Bot"
git config user.email "your-bot@example.com"
pip3 install --user requests
```

Add to `crontab -e` (twice weekly):

```cron
15 4 * * 1,4  cd ~/repos/bike-walk-joplin-map && scripts/update_crashes.sh >> ~/bwj-update.log 2>&1
```

`scripts/update_crashes.sh` runs `git pull → fetch → commit-if-changed → push`.

By default the fetch is a **rolling 10-year window**. For a fixed start date, pass `--since`:

```cron
15 4 * * 1,4  cd ~/repos/bike-walk-joplin-map && scripts/update_crashes.sh --since 2018-01-01 >> ~/bwj-update.log 2>&1
```

## Features

- Live JATSO data (point reports, route suggestions, existing bike facilities) via ArcGIS REST API
- Community reports: people place a pin, line, or area, and each report is reviewed before it appears
- Schools layer with 1-mile walkable zone circles (OpenStreetMap / Overpass API)
- Toggleable layers with live stat counters
- Fully responsive — mobile slide-up panel, desktop slide-in panel

## Setup

### 1. Confirm ArcGIS bike infrastructure URL

The `bikeInfra` URL in `DATA_SOURCES` may need its org ID updated. To find it:
- Open the [JATSO reporter app](https://craftontull.maps.arcgis.com/apps/instant/reporter/index.html?appid=f3c3efd9a9a245c7a1979e85354b0586)
- Open browser devtools → Network tab
- Filter by "FeatureServer" — copy the correct URL for JATSO_Bike_Paths layer 4

### 2. Deploy to GitHub Pages

```bash
git init
git add .
git commit -m "init: BWJ community safety map"
gh repo create bike-walk-joplin-map --public --source=. --push
```

Then in the GitHub repo: **Settings → Pages → Deploy from branch → main / root**

The site will be live at `https://[your-username].github.io/bike-walk-joplin-map/`

### 3. Embed in Squarespace

In Squarespace, add a **Code Block** or **Embed Block**:

```html
<iframe
  src="https://[your-username].github.io/bike-walk-joplin-map/"
  width="100%"
  height="600"
  style="border:none; border-radius:8px;"
  loading="lazy"
  title="Bike Walk Joplin Community Safety Map">
</iframe>
```

## Community reports

Reports live in a Cloudflare D1 database behind the Worker in `worker/`. The map reads and sends reports through `reports.js`.

- `GET /reports` returns approved reports only, never a name or email, and the number of reports waiting for review, up to 100.
- `POST /reports` checks the report and its Turnstile token, then stores it as pending.

You need Node.js 22.19 or later. Run these commands in `worker/`:

| Task | Command |
|---|---|
| Install | `npm ci` |
| Run the tests | `npm test` |
| List pending reports, including contact details | `npm run moderate -- list` |
| Approve or reject a report | `npm run moderate -- approve ID` or `npm run moderate -- reject ID` |
| Apply database changes | `npm run migrate` |
| Deploy | `npm run deploy` |

Every three hours, the `Report alert` workflow checks for waiting reports. It opens an issue assigned to the repository owner when there are any, and closes the issue when none are left. The issue never shows what a report says or who sent it.

The Worker needs one secret, `TURNSTILE_SECRET`. To set it, run `npx wrangler secret put TURNSTILE_SECRET`.

## Data sharing

JATSO data remains accessible directly via the ArcGIS REST endpoints documented in `app.js`.
