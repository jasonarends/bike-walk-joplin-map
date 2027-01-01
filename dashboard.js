// BWJ palette for charts
const CLR = {
  fatal:     '#e8453c',
  injury:    '#f5a623',
  property_damage: '#8EB5DB',
  ped:       '#00527A',
  bike:      '#1370AF',
  teal:      '#00527A',
  blue:      '#1370AF',
  blueLight: '#8EB5DB',
  border:    '#dce3ec',
  muted:     '#5b6b7f',
};

// Global chart defaults
Chart.defaults.font.family = "'Work Sans', system-ui, sans-serif";
Chart.defaults.color = CLR.muted;
Chart.defaults.plugins.legend.labels.boxWidth = 12;
Chart.defaults.plugins.legend.labels.padding = 14;
Chart.defaults.plugins.tooltip.backgroundColor = '#fff';
Chart.defaults.plugins.tooltip.titleColor = '#1a2430';
Chart.defaults.plugins.tooltip.bodyColor = '#4a5568';
Chart.defaults.plugins.tooltip.borderColor = '#dce3ec';
Chart.defaults.plugins.tooltip.borderWidth = 1;
Chart.defaults.plugins.tooltip.padding = 10;
Chart.defaults.plugins.tooltip.cornerRadius = 8;

// =====================================================
// UTILITY
// =====================================================

function fmtNum(n) {
  return n.toLocaleString();
}

function daysSince(dateStr) {
  if (!dateStr) return null;
  const d = new Date(dateStr + 'T12:00:00Z');
  const now = new Date();
  return Math.floor((now - d) / 86400000);
}

function formatDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr + 'T12:00:00Z');
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

// Crash circle icon for Leaflet
function crashCircle(severity) {
  const fill = CLR[severity];
  const r = severity === 'fatal' ? 8 : 6;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${r*2+4}" height="${r*2+4}">
    <circle cx="${r+2}" cy="${r+2}" r="${r}" fill="${fill}" stroke="white" stroke-width="1.5" opacity="0.88"/>
  </svg>`;
  return L.divIcon({
    html: svg, className: '',
    iconSize: [r*2+4, r*2+4], iconAnchor: [r+2, r+2], popupAnchor: [0, -r-4],
  });
}

// =====================================================
// TABS
// =====================================================

let mapsInitialized = { where: false, risk: false };

function initTabs() {
  const btns = document.querySelectorAll('.tab-btn');
  const panels = document.querySelectorAll('.tab-panel');

  btns.forEach(btn => {
    btn.addEventListener('click', () => {
      btns.forEach(b => { b.classList.remove('active'); b.setAttribute('aria-selected', 'false'); });
      panels.forEach(p => { p.classList.remove('active'); p.hidden = true; });

      btn.classList.add('active');
      btn.setAttribute('aria-selected', 'true');
      const panelId = 'tab-' + btn.dataset.tab;
      const panel = document.getElementById(panelId);
      panel.classList.add('active');
      panel.hidden = false;

      // Lazy-init maps when their tab is first shown
      if (btn.dataset.tab === 'where' && !mapsInitialized.where) {
        mapsInitialized.where = true;
        initWhereMap(window._crashes);
      }
      if (btn.dataset.tab === 'risk' && !mapsInitialized.risk) {
        mapsInitialized.risk = true;
        initRiskMap(window._crashes);
      }
    });
  });
}

// =====================================================
// MAIN ENTRY
// =====================================================

let city;

async function main() {
  city = await City.load();
  City.show(city);
  const gj = await City.loadData(city, 'crashes');
  const { city: crashes, county } = CrashStats.scopes(gj.features, city);
  window._crashes = crashes;
  initTabs();

  // Update header data note
  const fetched = gj.metadata?.fetched
    ? new Date(gj.metadata.fetched).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
    : null;
  const dateNote = document.getElementById('data-date-note');
  const noteTail = `${fmtNum(crashes.length)} crashes`;
  dateNote.textContent = fetched ? `Data fetched ${fetched} · ${noteTail}` : noteTail;

  renderOverview(crashes, county);
  renderWhen(crashes);
  renderWho(crashes);
  // Where and Risk tabs init their maps lazily on first tab click
}

// =====================================================
// TAB 1 — OVERVIEW
// =====================================================

function renderOverview(crashes, county) {
  const sum = CrashStats.summarize(crashes);

  document.getElementById('stat-total').textContent   = fmtNum(sum.crashes);
  document.getElementById('stat-fatal').textContent   = fmtNum(sum.killed);
  document.getElementById('stat-injured').textContent = fmtNum(sum.injured);

  const fatalCrashes = crashes
    .filter(f => f.properties.killed > 0)
    .sort((a, b) => a.properties.date > b.properties.date ? 1 : -1);
  if (fatalCrashes.length) {
    const lastDate = fatalCrashes[fatalCrashes.length - 1].properties.date;
    const days = daysSince(lastDate);
    document.getElementById('stat-days-since').textContent = days !== null ? fmtNum(days) : '—';
    document.getElementById('stat-last-fatal-date').textContent = formatDate(lastDate);
  }

  const { first: firstYear, last: lastYear } = CrashStats.yearRange(crashes);
  document.getElementById('stat-years-label').textContent =
    `${firstYear}–${lastYear} · city of ${city.name}`;

  const fatalPct = sum.injuryOrFatal ? ((sum.fatalCrashes / sum.injuryOrFatal) * 100).toFixed(0) : '0';
  document.getElementById('hero-summary').textContent =
    `Between ${firstYear} and ${lastYear}, ${fmtNum(sum.crashes)} crashes involving pedestrians or cyclists ` +
    `were recorded in the city of ${city.name}, which ${city.counties.length > 1 ? 'spans' : 'is in'} ${City.countiesLabel(city)}: ${fmtNum(sum.pedestrian)} involving pedestrians ` +
    `and ${fmtNum(sum.bicycle)} involving bicycle riders. Of those, ${fmtNum(sum.injuryOrFatal)} caused an injury or a death, ` +
    `and ${fmtNum(sum.fatalCrashes)} of the ${fmtNum(sum.injuryOrFatal)} (${fatalPct}%) were fatal.`;
  document.querySelectorAll('.stat-scope').forEach(el => {
    el.textContent = `in ${city.name}, ${firstYear}–${lastYear}`;
  });

  const countySum = CrashStats.summarize(county);
  document.getElementById('county-total-line').textContent =
    `For comparison, all of ${city.comparisonCounty} County (every city, not just ${city.name}) recorded ${fmtNum(countySum.crashes)} ` +
    `pedestrian and bicycle crashes, ${fmtNum(countySum.killed)} people killed and ${fmtNum(countySum.injured)} injured, over the same period.`;

  buildYearChart(crashes);
}

function buildYearChart(crashes) {
  const { years, fatal, injury } = CrashStats.injuryFatalByYear(crashes);

  new Chart(document.getElementById('chart-year'), {
    type: 'bar',
    data: {
      labels: years,
      datasets: [
        { label: 'Fatal',           data: fatal,  backgroundColor: CLR.fatal,  stack: 'sev' },
        { label: 'Injury', data: injury, backgroundColor: CLR.injury, stack: 'sev' },
      ],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom' } },
      scales: {
        x: { stacked: true, grid: { display: false } },
        y: { stacked: true, grid: { color: '#f0f3f6' }, ticks: { precision: 0 } },
      },
    },
  });
}

// =====================================================
// TAB 2 — WHEN
// =====================================================

function renderWhen(crashes) {
  buildTimeHeatmap(crashes);
  buildLightingDonut(crashes);
  buildMonthlyBar(crashes);
  buildYearTypeLine(crashes);
}

function buildTimeHeatmap(crashes) {
  const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  // grid[hour][dayIndex] = count
  const grid = {};
  for (let h = 0; h < 24; h++) {
    grid[h] = [0,0,0,0,0,0,0];
  }

  crashes.forEach(f => {
    const { time, weekday } = f.properties;
    if (!time || !weekday) return;
    const hour = Number(time.slice(0, 2));
    const dayIdx = DAY_LABELS.indexOf(weekday);
    grid[hour][dayIdx]++;
  });

  let maxVal = 0;
  for (let h = 0; h < 24; h++) for (let d = 0; d < 7; d++) maxVal = Math.max(maxVal, grid[h][d]);

  const hourLabels = [
    '12a','1a','2a','3a','4a','5a','6a','7a','8a','9a','10a','11a',
    '12p','1p','2p','3p','4p','5p','6p','7p','8p','9p','10p','11p',
  ];

  let html = '<table class="heatmap-table"><thead><tr><th></th>';
  DAY_LABELS.forEach(d => { html += `<th>${d}</th>`; });
  html += '</tr></thead><tbody>';

  for (let h = 0; h < 24; h++) {
    html += `<tr><td class="heatmap-row-label">${hourLabels[h]}</td>`;
    for (let d = 0; d < 7; d++) {
      const v = grid[h][d];
      const intensity = maxVal > 0 ? v / maxVal : 0;
      const bg = heatColor(intensity);
      const cls = v > 0 ? 'has-value' : '';
      const title = `${DAY_LABELS[d]} ${hourLabels[h]}: ${v} crash${v !== 1 ? 'es' : ''}`;
      html += `<td class="${cls}" style="background:${bg}" title="${title}">${v > 0 ? v : ''}</td>`;
    }
    html += '</tr>';
  }
  html += '</tbody></table>';
  document.getElementById('heatmap-container').innerHTML = html;
}

function heatColor(t) {
  // 0 → light grey, 1 → dark teal
  if (t === 0) return '#f0f3f6';
  const r = Math.round(lerp(238, 0,   t));
  const g = Math.round(lerp(243, 82,  t));
  const b = Math.round(lerp(246, 122, t));
  return `rgb(${r},${g},${b})`;
}
function lerp(a, b, t) { return a + (b - a) * t; }

function buildLightingDonut(crashes) {
  const sorted = CrashStats.countBy(crashes, 'light');
  const palette = [CLR.teal, CLR.blue, CLR.blueLight, CLR.injury, CLR.fatal, '#aab4c0'];

  new Chart(document.getElementById('chart-lighting'), {
    type: 'doughnut',
    data: {
      labels: sorted.map(([light]) => CrashStats.lightLabel(light)),
      datasets: [{ data: sorted.map(([,v]) => v), backgroundColor: sorted.map((_, i) => palette[i % palette.length]), borderWidth: 2, borderColor: '#fff' }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom', labels: { font: { size: 11 } } } },
      cutout: '62%',
    },
  });
}

function buildMonthlyBar(crashes) {
  const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const { fatal, injury } = CrashStats.injuryFatalByMonth(crashes);

  new Chart(document.getElementById('chart-monthly'), {
    type: 'bar',
    data: {
      labels: MONTHS,
      datasets: [
        { label: 'Fatal',           data: fatal,  backgroundColor: CLR.fatal,  stack: 's' },
        { label: 'Injury', data: injury, backgroundColor: CLR.injury, stack: 's' },
      ],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom' } },
      scales: {
        x: { stacked: true, grid: { display: false } },
        y: { stacked: true, grid: { color: '#f0f3f6' }, ticks: { precision: 0 } },
      },
    },
  });
}

function buildYearTypeLine(crashes) {
  const { years, pedestrian: pedData, bicycle: bikeData } = CrashStats.modeByYear(crashes);

  new Chart(document.getElementById('chart-year-type'), {
    type: 'bar',
    data: {
      labels: years,
      datasets: [
        { label: 'Pedestrian', data: pedData,  backgroundColor: CLR.ped,  stack: 't' },
        { label: 'Bicycle',    data: bikeData, backgroundColor: CLR.bike, stack: 't' },
      ],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom' } },
      scales: {
        x: { stacked: true, grid: { display: false } },
        y: { stacked: true, grid: { color: '#f0f3f6' }, ticks: { precision: 0 } },
      },
    },
  });
}

// =====================================================
// TAB 3 — WHERE
// =====================================================

function unplacedNote(all, shown) {
  const n = CrashStats.unplacedCount(all);
  if (!n) return `All ${fmtNum(all.length)} ${city.name} crashes have coordinates.`;
  return `${fmtNum(n)} of ${fmtNum(all.length)} ${city.name} crashes have no GPS coordinates and cannot be placed on the map. ` +
    `${shown}`;
}

function initWhereMap(all) {
  const crashes = CrashStats.placed(all);
  const map = L.map('map-where', { center: city.center, zoom: 13 });
  addBasemap(map);

  document.getElementById('where-unplaced-note').textContent =
    unplacedNote(all, 'They are left out of the location ranking but counted in Top Corridors.');

  const heatPoints = crashes.map(f => {
    const [lon, lat] = f.geometry.coordinates;
    const weight = { fatal: 5, injury: 2, property_damage: 1 }[f.properties.severity];
    return [lat, lon, weight];
  });
  L.heatLayer(heatPoints, { radius: 22, blur: 18, maxZoom: 17, gradient: {
    0.0: 'rgba(0,82,122,0)',
    0.3: 'rgba(0,82,122,0.4)',
    0.6: 'rgba(245,166,35,0.7)',
    1.0: 'rgba(232,69,60,0.9)',
  }}).addTo(map);

  // Severity markers
  crashes.forEach(f => {
    const [lon, lat] = f.geometry.coordinates;
    const p = f.properties;
    const popup = `<div class="crash-popup">
      <div class="crash-popup-type ${p.severity}">${CrashStats.severityLabel(f)}</div>
      <div class="crash-popup-loc">${escHtml(CrashStats.placeLabel(f))}</div>
      <div class="crash-popup-meta">
        ${CrashStats.modeLabel(f)} · ${p.date}<br>
        ${[p.injured && `${p.injured} injured`, p.killed && `${p.killed} killed`].filter(Boolean).join(' · ')}
        <br>${CrashStats.lightLabel(p.light)}
      </div>
    </div>`;
    L.marker([lat, lon], { icon: crashCircle(p.severity) })
      .bindPopup(popup, { maxWidth: 260 })
      .addTo(map);
  });

  buildIntersectionTable(crashes);
  buildCorridorChart(all);
}

// Cluster crashes within ~30m by rounding lat/lon to 4 decimal places (~11m grid)
function buildIntersectionTable(crashes) {
  const clusters = {};
  crashes.forEach(f => {
    const [lon, lat] = f.geometry.coordinates;
    // 3 decimal places = ~111m grid; use 3.5 steps → round to nearest 0.0005 (~55m)
    const key = `${(Math.round(lat / 0.0003) * 0.0003).toFixed(4)},${(Math.round(lon / 0.0003) * 0.0003).toFixed(4)}`;
    if (!clusters[key]) clusters[key] = [];
    clusters[key].push(f);
  });

  const ranked = Object.values(clusters)
    .filter(c => c.length >= 2)
    .map(c => ({
      crashes: c,
      count: c.length,
      fatals: c.filter(f => f.properties.severity === 'fatal').length,
      label: bestLabel(c),
    }))
    .sort((a, b) => b.count - a.count || b.fatals - a.fatals)
    .slice(0, 15);

  const tbody = document.querySelector('#table-intersections tbody');
  ranked.forEach((r, i) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td class="rank-num">${i + 1}</td>
      <td>${escHtml(r.label)}</td>
      <td class="crash-count">${r.count}</td>
      <td class="fatal-count ${r.fatals === 0 ? 'zero' : ''}">${r.fatals || '—'}</td>
    `;
    tbody.appendChild(tr);
  });
}

function bestLabel(crashes) {
  const labels = {};
  crashes.forEach(f => {
    const label = CrashStats.placeLabel(f);
    labels[label] = (labels[label] || 0) + 1;
  });
  return Object.entries(labels).sort((a, b) => b[1] - a[1])[0][0];
}

function buildCorridorChart(crashes) {
  const top = CrashStats.countBy(crashes, 'street').slice(0, 12);

  new Chart(document.getElementById('chart-corridors'), {
    type: 'bar',
    data: {
      labels: top.map(([k]) => k),
      datasets: [{ label: 'Crashes', data: top.map(([,v]) => v), backgroundColor: CLR.teal, borderRadius: 4 }],
    },
    options: {
      indexAxis: 'y',
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { grid: { color: '#f0f3f6' }, ticks: { precision: 0 } },
        y: { grid: { display: false }, ticks: { font: { size: 11 } } },
      },
    },
  });
}

// =====================================================
// TAB 4 — WHO & HOW
// =====================================================

function renderWho(crashes) {
  buildTypeDonut(crashes);
  buildSeverityModeChart(crashes);
  buildFactorChart(crashes);
  buildWeekdayChart(crashes);
}

function buildTypeDonut(crashes) {
  const { pedestrian: ped, bicycle: bike } = CrashStats.summarize(crashes);

  new Chart(document.getElementById('chart-type-donut'), {
    type: 'doughnut',
    data: {
      labels: ['Pedestrian', 'Bicycle'],
      datasets: [{ data: [ped, bike], backgroundColor: [CLR.ped, CLR.bike], borderWidth: 2, borderColor: '#fff' }],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { position: 'bottom' },
        tooltip: {
          callbacks: {
            label: (ctx) => {
              const total = ped + bike;
              return ` ${ctx.label}: ${ctx.raw} (${((ctx.raw / total) * 100).toFixed(1)}%)`;
            },
          },
        },
      },
      cutout: '62%',
    },
  });
}

function buildSeverityModeChart(crashes) {
  const share = CrashStats.fatalShareByMode(crashes);
  const rows = [share.pedestrian, share.bicycle];
  const fatalPct = rows.map(r => parseFloat(r.pct.toFixed(1)));
  const injuryPct = rows.map((r, i) => (r.total ? parseFloat((100 - fatalPct[i]).toFixed(1)) : 0));

  new Chart(document.getElementById('chart-severity-mode'), {
    type: 'bar',
    data: {
      labels: ['Pedestrian', 'Bicycle'],
      datasets: [
        { label: 'Fatal',           data: fatalPct,  backgroundColor: CLR.fatal,  stack: 's' },
        { label: 'Injury', data: injuryPct, backgroundColor: CLR.injury, stack: 's' },
      ],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: {
        legend: { position: 'bottom' },
        tooltip: { callbacks: { label: ctx => ` ${ctx.dataset.label}: ${ctx.raw}% of ${rows[ctx.dataIndex].total} crashes` } },
      },
      scales: {
        x: { stacked: true, grid: { display: false } },
        y: { stacked: true, max: 100, grid: { color: '#f0f3f6' },
             ticks: { callback: v => `${v}%` } },
      },
    },
  });
}

function buildFactorChart(crashes) {
  const FACTORS = [
    { key: 'driverAlcohol', label: 'Driver impaired (alcohol)' },
    { key: 'driverDrugs',   label: 'Driver impaired (drugs)' },
    { key: 'speeding',      label: 'Speeding' },
    { key: 'phone',         label: 'Cell phone' },
    { key: 'texting',       label: 'Texting' },
  ];

  const data = FACTORS.map(factor => CrashStats.factorPercent(crashes, factor.key));

  new Chart(document.getElementById('chart-factors'), {
    type: 'bar',
    data: {
      labels: FACTORS.map(f => f.label),
      datasets: [{ label: '% of crashes', data, backgroundColor: CLR.blue, borderRadius: 4 }],
    },
    options: {
      indexAxis: 'y',
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false },
        tooltip: { callbacks: { label: ctx => ` ${ctx.raw}% of crashes (known reports)` } } },
      scales: {
        x: { grid: { color: '#f0f3f6' }, ticks: { callback: v => `${v}%` } },
        y: { grid: { display: false } },
      },
    },
  });
}

function buildWeekdayChart(crashes) {
  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const countByDay = mode => DAYS.map(
    day => crashes.filter(f => f.properties.weekday === day && f.properties.mode === mode).length,
  );
  const pedData = countByDay('pedestrian');
  const bikeData = countByDay('bicycle');

  new Chart(document.getElementById('chart-weekday'), {
    type: 'bar',
    data: {
      labels: DAYS,
      datasets: [
        { label: 'Pedestrian', data: pedData,  backgroundColor: CLR.ped,  stack: 't' },
        { label: 'Bicycle',    data: bikeData, backgroundColor: CLR.bike, stack: 't' },
      ],
    },
    options: {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom' } },
      scales: {
        x: { stacked: true, grid: { display: false } },
        y: { stacked: true, grid: { color: '#f0f3f6' }, ticks: { precision: 0 } },
      },
    },
  });
}

// =====================================================
// TAB 5 — RISK & EQUITY
// =====================================================

/** Returns a map marker for one crash, with its details in a popup. */
function crashMarker(f) {
  const [lon, lat] = f.geometry.coordinates;
  const { severity, date } = f.properties;
  const popup = `<div class="crash-popup">
    <div class="crash-popup-type ${severity}">${CrashStats.severityLabel(f)}</div>
    <div class="crash-popup-loc">${escHtml(CrashStats.placeLabel(f))}</div>
    <div class="crash-popup-meta">${CrashStats.modeLabel(f)} · ${date}</div>
  </div>`;
  return L.marker([lat, lon], { icon: crashCircle(severity) }).bindPopup(popup, { maxWidth: 240 });
}

const LANE_STYLES = {
  trail:    { color: '#16a34a' },
  sidewalk: { color: '#14b8a6', dashArray: '6 4' },
  street:   { color: '#0d9488' },
};

/** Returns the legend text for the kinds of off-street lanes a city has. */
function offStreetLabel(kinds) {
  if (!kinds.has('sidewalk')) return 'Trails';
  return kinds.has('trail') ? 'Trails and sidewalk lanes' : 'Sidewalk lanes';
}

async function initRiskMap(allCrashes) {
  const crashes = CrashStats.placed(allCrashes);
  const map = L.map('map-risk', { center: city.center, zoom: 12 });
  addBasemap(map);

  const noteEl = document.getElementById('risk-map-note');
  const unplacedEl = document.getElementById('risk-unplaced-note');
  unplacedEl.textContent = unplacedNote(allCrashes, 'They are not on this map, in the list of places or in the school counts.');

  const facilityGrid = new FacilityGrid();
  try {
    const { features: lanes } = await City.loadData(city, 'bike_lanes');
    lanes.forEach(f => {
      const coords = geomToLatLng(f.geometry);
      L.polyline(coords, { ...LANE_STYLES[f.properties.kind], weight: 3, opacity: 0.85 }).addTo(map);
      sampleLinePointsIntoGrid(coords, facilityGrid);
    });

    noteEl.textContent = `${fmtNum(lanes.length)} mapped bike lane and trail segments shown`;
    const kinds = new Set(lanes.map(f => f.properties.kind));
    document.getElementById('legend-off-street').textContent = offStreetLabel(kinds);

    showPlaces(crashes, (lat, lon) => facilityGrid.hasNeighborWithin(lat, lon, NEAR_LANE_M), map);
  } catch (err) {
    console.warn('Bike facility load failed:', err);
    noteEl.textContent = 'Bike facility data unavailable.';
    document.getElementById('places-note').textContent = 'The list of places needs the bike lane data, which couldn’t load. Reload the page to try again.';
  }

  // Plot crash markers
  crashes.filter(CrashStats.isInjuryOrFatal).forEach(f => crashMarker(f).addTo(map));

  // Load schools
  loadSchoolData(crashes, map);
}

// Lat/lon grid bucket — drops O(crashes × points) brute-force into O(1) cell
// lookups per crash. Cell size matches the proximity threshold so we only ever
// need to check the crash's own cell plus the 8 neighbours.
const FACILITY_CELL_M    = 100; // grid cell width in metres
const FACILITY_SAMPLE_M  = 5;
class FacilityGrid {
  constructor() { this.cells = new Map(); this.size = 0; }
  _key(lat, lon) {
    // ~111,320 m per degree lat; lon scaled by cos at our latitude (~37°)
    const cy = Math.floor(lat * 111320 / FACILITY_CELL_M);
    const cx = Math.floor(lon * 111320 * Math.cos(lat * Math.PI / 180) / FACILITY_CELL_M);
    return `${cx},${cy}`;
  }
  add(lat, lon) {
    const k = this._key(lat, lon);
    let bucket = this.cells.get(k);
    if (!bucket) { bucket = []; this.cells.set(k, bucket); }
    bucket.push([lat, lon]);
    this.size++;
  }
  // Returns true if any sampled facility point is within `thresholdM` of (lat, lon).
  hasNeighborWithin(lat, lon, thresholdM) {
    const baseCy = Math.floor(lat * 111320 / FACILITY_CELL_M);
    const baseCx = Math.floor(lon * 111320 * Math.cos(lat * Math.PI / 180) / FACILITY_CELL_M);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const bucket = this.cells.get(`${baseCx + dx},${baseCy + dy}`);
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          if (CrashStats.metersBetween(lat, lon, bucket[i][0], bucket[i][1]) < thresholdM) return true;
        }
      }
    }
    return false;
  }
}

function sampleLinePointsIntoGrid(latlngs, grid) {
  const flat = flattenCoords(latlngs);
  for (let i = 0; i < flat.length - 1; i++) {
    const [lat1, lon1] = flat[i];
    const [lat2, lon2] = flat[i + 1];
    const segLen = CrashStats.metersBetween(lat1, lon1, lat2, lon2);
    const steps  = Math.max(1, Math.ceil(segLen / FACILITY_SAMPLE_M));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      grid.add(lat1 + (lat2 - lat1) * t, lon1 + (lon2 - lon1) * t);
    }
  }
}

function flattenCoords(coords) {
  if (!Array.isArray(coords)) return [];
  if (typeof coords[0] === 'number') return [coords];
  if (Array.isArray(coords[0]) && typeof coords[0][0] === 'number') return coords;
  return coords.flatMap(flattenCoords);
}

function geomToLatLng(geometry) {
  if (!geometry) return null;
  const t = geometry.type;
  if (t === 'LineString') return geometry.coordinates.map(c => [c[1], c[0]]);
  if (t === 'MultiLineString') return geometry.coordinates.map(line => line.map(c => [c[1], c[0]]));
  return null;
}

const NEAR_LANE_M = 50;
const PLACE = { radiusM: 250, minimum: 3 };
const MAX_PLACES = 12;

/** Returns the note above the list of places. */
function placesNote(count, { first, last }) {
  const found = `${PLACE.minimum} or more bicycle crashes of any severity, ${first}–${last}, within ${PLACE.radiusM} meters (about 820 feet) of a crash in the middle`;
  const far = `more than ${NEAR_LANE_M} meters (about 160 feet) from a mapped bike lane or trail`;
  if (!count) return `No places in ${city.name} had ${found} and mostly ${far}.`;
  return `${count} ${count === 1 ? 'place' : 'places'} in ${city.name} had ${found}. In each place, most of those crashes were ${far}. ` +
    (count > MAX_PLACES ? `Only ${MAX_PLACES} are listed, starting with the most crashes. ` : 'The list is in order of the number of crashes. ') +
    'Choose a place to see it on the map.';
}

/** Lists places with several bicycle crashes. Choosing one shows it on the map, and choosing it again clears it. */
function showPlaces(crashes, hasLaneNear, map) {
  const places = CrashStats.placesToLook(crashes, hasLaneNear, PLACE);
  document.getElementById('places-note').textContent = placesNote(places.length, CrashStats.yearRange(crashes));

  const chosen = L.layerGroup().addTo(map);
  const list = document.getElementById('places-list');
  const result = document.getElementById('place-result');
  const back = document.getElementById('places-back');
  back.addEventListener('click', () => list.querySelector('[aria-pressed="true"]').focus());

  const choose = (place, name, button) => {
    const isClearing = button.getAttribute('aria-pressed') === 'true';
    list.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b === button && !isClearing)));
    chosen.clearLayers();
    back.hidden = isClearing;
    if (isClearing) {
      result.textContent = 'No place chosen.';
      return;
    }
    const points = place.map(f => [f.geometry.coordinates[1], f.geometry.coordinates[0]]);
    points.forEach(point => L.circleMarker(point, {
      radius: 13, color: CLR.teal, weight: 3, fill: false, interactive: false,
    }).addTo(chosen));
    place.filter(f => !CrashStats.isInjuryOrFatal(f)).forEach(f => crashMarker(f).addTo(chosen));
    const { fatalCrashes, injuryOrFatal } = CrashStats.summarize(place);
    const outcomes = [
      [fatalCrashes, 'fatal'], [injuryOrFatal - fatalCrashes, 'with injuries'], [place.length - injuryOrFatal, 'without injuries'],
    ].filter(([count]) => count).map(([count, label]) => `${count} ${label}`).join(', ');
    result.textContent = `Showing ${place.length} bicycle crashes: ${name} (${outcomes}). Crashes at the same spot share a ring.`;
    map.fitBounds(L.latLngBounds(points), { padding: [50, 50], maxZoom: 17, animate: false });
    map.getContainer().scrollIntoView({ block: 'nearest' });
  };

  list.replaceChildren(...places.slice(0, MAX_PLACES).map(place => {
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('aria-pressed', 'false');
    const name = bestLabel(place).replace(' @ ', ' near ');
    const nameEl = document.createElement('span');
    nameEl.textContent = name;
    const count = document.createElement('span');
    count.className = 'place-count';
    count.textContent = `${place.length} crashes`;
    button.append(nameEl, count);
    button.addEventListener('click', () => choose(place, name, button));
    const item = document.createElement('li');
    item.append(button);
    return item;
  }));
}

async function loadSchoolData(crashes, map) {
  const loadingEl = document.getElementById('school-loading');
  const chartWrap = document.getElementById('school-chart-wrap');

  try {
    const { features: schools } = await City.loadData(city, 'schools');

    const QUARTER_MILE_M = 402;

    const ranked = schools.map(s => {
      const [slon, slat] = s.geometry.coordinates;
      const name = s.properties.name;
      const nearby = crashes.filter(f => {
        const [clon, clat] = f.geometry.coordinates;
        return CrashStats.metersBetween(slat, slon, clat, clon) <= QUARTER_MILE_M;
      });
      const fatalNearby = nearby.filter(f => f.properties.severity === 'fatal').length;
      return { name, count: nearby.length, fatals: fatalNearby, lat: slat, lon: slon };
    })
    .filter(s => s.count > 0)
    .sort((a, b) => b.count - a.count || b.fatals - a.fatals)
    .slice(0, 12);

    // Add school circles to map
    ranked.forEach(s => {
      L.circle([s.lat, s.lon], {
        radius: QUARTER_MILE_M,
        color: '#1370AF', fillColor: '#1370AF', fillOpacity: 0.07,
        weight: 1.5, dashArray: '5 4',
      }).addTo(map);
      L.circleMarker([s.lat, s.lon], {
        radius: 5, color: '#fff', fillColor: '#1370AF', fillOpacity: 1, weight: 2,
      }).bindPopup(`<div class="crash-popup"><div class="crash-popup-loc">${escHtml(s.name)}</div><div class="crash-popup-meta">${s.count} crashes within ¼ mi${s.fatals ? ` · ${s.fatals} fatal` : ''}</div></div>`, { maxWidth: 220 }).addTo(map);
    });

    loadingEl.style.display = 'none';
    chartWrap.style.display = 'block';

    new Chart(document.getElementById('chart-schools'), {
      type: 'bar',
      data: {
        labels: ranked.map(s => s.name),
        datasets: [
          { label: 'Non-fatal crashes', data: ranked.map(s => s.count - s.fatals), backgroundColor: CLR.teal, stack: 'sc', borderRadius: 3 },
          { label: 'Fatal crashes',  data: ranked.map(s => s.fatals),           backgroundColor: CLR.fatal, stack: 'sc', borderRadius: 3 },
        ],
      },
      options: {
        indexAxis: 'y',
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { position: 'bottom' } },
        scales: {
          x: { stacked: true, grid: { color: '#f0f3f6' }, ticks: { precision: 0 } },
          y: { stacked: true, grid: { display: false }, ticks: { font: { size: 10 } } },
        },
      },
    });
  } catch (err) {
    console.warn('School data load failed:', err);
    loadingEl.textContent = 'School data unavailable.';
  }
}

// =====================================================
// HELPERS
// =====================================================

function escHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => (
    { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]
  ));
}

// =====================================================
// BOOT
// =====================================================
/** Replaces the page with a message, for when the crash data didn't load. */
function showDashboardUnavailable() {
  const message = document.createElement('p');
  message.setAttribute('role', 'alert');
  message.textContent = 'The crash numbers couldn’t load. Check your connection, then reload the page.';
  const reload = document.createElement('button');
  reload.textContent = 'Reload the page';
  reload.addEventListener('click', () => location.reload());
  const main = document.getElementById('dash-main');
  main.replaceChildren(message, reload);
  main.classList.add('is-unavailable');
  document.getElementById('tab-bar').hidden = true;
  document.getElementById('data-date-note').textContent = '';
}

document.addEventListener('DOMContentLoaded', () => main().catch(error => {
  console.error('Could not show the dashboard:', error);
  showDashboardUnavailable();
}));
