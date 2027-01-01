const LOAD_TIMEOUT_MS = 15000;

const LAYER_UI = {
  points:  { stat: 'stat-jatso',  toggle: 'toggle-points' },
  lines:   { stat: 'stat-routes', toggle: 'toggle-lines' },
  infra:   { stat: 'stat-infra',  toggle: 'toggle-infra' },
  bwj:     { stat: 'stat-bwj',    toggle: 'toggle-bwj' },
  schools: { toggle: 'toggle-schools', retryable: true },
  crashes: { toggle: 'toggle-crashes', retryable: true },
};

const layerState = {};

// ---- Map ----
let city;
let map, crashCanvas, ICONS = {}, layerGroups = {};
let pendingLayer = null;   // the drawn layer waiting for metadata
let formState   = { type: null, mode: null, severity: null };

function initMap() {
  ICONS = createIcons();
  crashCanvas = L.canvas({ padding: 0.5 });
  map = L.map('map', { center: city.center, zoom: 13, zoomControl: false });

  addBasemap(map);

  L.control.zoom({ position: 'bottomright' }).addTo(map);

  if (canDraw()) {
    map.pm.setGlobalOptions({ snappable: true, snapDistance: 12 });
    map.on('pm:create', onDrawComplete);
  }

  loadAllLayers();
  if (city.communityReports) loadBwjReports();
}

/** Returns true if the drawing library loaded. */
function canDraw() {
  return Boolean(map?.pm);
}

/** Replaces the loading screen with a message, for when the map library didn't load. */
function showMapUnavailable() {
  const screen = document.getElementById('map-loading');
  const message = document.createElement('p');
  message.setAttribute('role', 'alert');
  message.textContent = 'The map couldn’t load. Check your connection, turn off any ad blocker for this site, then reload the page. You can still see the crash numbers on the dashboard.';
  const reload = document.createElement('button');
  reload.className = 'btn-primary';
  reload.textContent = 'Reload the page';
  reload.addEventListener('click', () => location.reload());
  screen.replaceChildren(message, reload);
  screen.classList.add('is-unavailable');
  document.getElementById('layer-panel').style.display = 'none';
  Object.keys(LAYER_UI).forEach(key => setLayerState(key, 'unavailable'));
  updateSourceStatus();
}

// ---- Markers / styles ----
function pinIcon(fill, label) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 38" width="28" height="38">
    <path d="M14 0C8.48 0 4 4.48 4 10c0 7.5 10 18 10 18S24 17.5 24 10C24 4.48 19.52 0 14 0z"
          fill="${fill}" stroke="rgba(0,0,0,0.2)" stroke-width="1"/>
    <text x="14" y="13" text-anchor="middle" dominant-baseline="middle"
          font-size="12" fill="white" font-family="system-ui" font-weight="bold">${label}</text>
  </svg>`;
  return L.divIcon({ html: svg, className: '', iconSize: [28,38], iconAnchor: [14,38], popupAnchor: [0,-40] });
}

function dotIcon(fill) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 18 18" width="18" height="18">
    <circle cx="9" cy="9" r="7" fill="${fill}" stroke="white" stroke-width="1.5" opacity="0.9"/>
  </svg>`;
  return L.divIcon({ html: svg, className: '', iconSize: [18,18], iconAnchor: [9,9], popupAnchor: [0,-11] });
}

const createIcons = () => ({
  jatso:   dotIcon('#8b6fb3'),
  problem: pinIcon('#e8453c', '!'),
  route:   pinIcon('#3b82f6', '→'),
  good:    pinIcon('#1cc760', '✓'),
  bwj:     pinIcon('#f5a623', '★'),
});

function bwjStyle(submissionType) {
  const colors = { problem: '#e8453c', route: '#3b82f6', good: '#1cc760' };
  const c = colors[submissionType] || '#f5a623';
  return { color: c, weight: 3, opacity: 0.85, fillColor: c, fillOpacity: 0.15 };
}

// ---- Popup ----
function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => (
    { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[c]
  ));
}

function makePopup(typeLabel, typeClass, body, badges = []) {
  const b = badges.filter(Boolean).map(x => `<span class="popup-badge">${escapeHtml(x)}</span>`).join('');
  const comment = body === undefined ? '' : `<div class="popup-comment">${body ? escapeHtml(body) : 'No description provided.'}</div>`;
  return `<div class="popup-inner">
    <div class="popup-type ${typeClass}">${escapeHtml(typeLabel)}</div>
    ${comment}
    ${b ? `<div class="popup-meta">${b}</div>` : ''}
  </div>`;
}

// ---- Load JATSO layers ----
function trackLayer(key, label, loader) {
  setLayerState(key, 'loading');
  return loader().then(
    count => { setLayerState(key, 'ready', count); },
    err => {
      console.warn(`Failed to load ${label}:`, err);
      setLayerState(key, 'unavailable');
    },
  ).then(updateSourceStatus);
}

async function loadAllLayers() {
  const loads = [trackLayer('infra', 'city bike lanes', loadCityBikeLanes)];
  if (city.communityInput) {
    loads.push(
      trackLayer('points', 'JATSO reports', loadJatsoPoints),
      trackLayer('lines', 'JATSO routes', loadJatsoLines),
    );
  }
  await Promise.race(loads);
  hideLoading();
}

function isLayerWanted(key) {
  return document.getElementById(LAYER_UI[key].toggle)?.checked ?? true;
}

function showLayer(key, group) {
  layerGroups[key] = group;
  if (isLayerWanted(key)) group.addTo(map);
}

async function loadJatsoPoints() {
  const data = await fetchGeoJSON(city.communityInput.points);
  const group = L.featureGroup();
  data.features.forEach(f => {
    if (!f.geometry?.coordinates) return;
    const [lng, lat] = f.geometry.coordinates;
    const comment = f.properties?.Comment || f.properties?.comment || '';
    L.marker([lat, lng], { icon: ICONS.jatso })
      .bindPopup(makePopup('JATSO Community Report', 'type-jatso', comment, ['Official input']), { maxWidth: 280 })
      .addTo(group);
  });
  showLayer('points', group);
  return group.getLayers().length;
}

async function loadJatsoLines() {
  const data = await fetchGeoJSON(city.communityInput.lines);
  const group = L.featureGroup();
  data.features.forEach(f => {
    if (!f.geometry) return;
    const comment = f.properties?.Comment || f.properties?.comment || '';
    const coords = geoJsonCoordsToLatLng(f.geometry);
    if (!coords) return;
    L.polyline(coords, { color: '#7c5cbf', weight: 3, opacity: 0.75, dashArray: '7 4' })
      .bindPopup(makePopup('JATSO Route Suggestion', 'type-jatso', comment, ['Route input']), { maxWidth: 280 })
      .addTo(group);
  });
  showLayer('lines', group);
  return group.getLayers().length;
}

const LANE_KINDS = {
  trail:    { title: 'Off-street Trail',    badge: 'Off-street trail', style: { color: '#16a34a' } },
  sidewalk: { title: 'Sidewalk Bike Lane',  badge: 'Sidewalk lane',    style: { color: '#14b8a6', dashArray: '6 4' } },
  street:   { title: 'On-street Bike Lane', badge: 'On-street lane',   style: { color: '#0d9488' } },
};

async function loadCityBikeLanes() {
  const { features } = await City.loadData(city, 'bike_lanes');
  const group = L.featureGroup();
  features.forEach(f => {
    const { name, kind, details } = f.properties;
    const { title, badge, style } = LANE_KINDS[kind];
    L.polyline(geoJsonCoordsToLatLng(f.geometry), { ...style, weight: 4, opacity: 0.9 })
      .bindPopup(makePopup(title, 'type-infra', name ?? undefined, [badge, ...details]), { maxWidth: 280 })
      .addTo(group);
  });
  showLayer('infra', group);
  return group.getLayers().length;
}

// ---- Load BWJ community reports ----
async function loadBwjReports() {
  setReportingState('checking');
  await trackLayer('bwj', 'BWJ reports', async () => {
    const reports = await Reports.fetchApproved(AbortSignal.timeout(LOAD_TIMEOUT_MS));
    const group = L.featureGroup();
    reports.forEach(row => tryRenderBwjReport(row, group));
    showLayer('bwj', group);
    return group.getLayers().length;
  });
  setReportingState(layerState.bwj === 'ready' && canDraw() ? 'ready' : 'unavailable');
}

/** Draws a saved report, or logs and skips it when it is malformed. */
function tryRenderBwjReport(row, group) {
  try {
    renderBwjReport(row, group);
  } catch (err) {
    console.warn(`Skipped malformed report ${row.id}:`, err);
  }
}

function renderBwjReport(row, group) {
  const geom = row.geojson;
  if (!geom) throw new Error('Report has no geometry');

  const typeLabel = { problem:'Problem Report', route:'Route Suggestion', good:'Good Example' }[row.submission_type] || 'BWJ Report';
  const popupHtml = makePopup(typeLabel, 'type-bwj',
    row.description,
    [row.submission_type, row.mode, row.severity ? `severity: ${row.severity}` : null].filter(Boolean)
  );

  const style = bwjStyle(row.submission_type);

  if (geom.type === 'Point') {
    const icon = ICONS[row.submission_type] || ICONS.bwj;
    L.marker([geom.coordinates[1], geom.coordinates[0]], { icon })
      .bindPopup(popupHtml, { maxWidth: 280 })
      .addTo(group);

  } else if (geom.type === 'LineString') {
    const coords = geom.coordinates.map(c => [c[1], c[0]]);
    L.polyline(coords, { ...style, dashArray: '8 4' })
      .bindPopup(popupHtml, { maxWidth: 280 })
      .addTo(group);

  } else if (geom.type === 'Polygon' || geom.type === 'MultiPolygon') {
    L.geoJSON({ type: 'Feature', geometry: geom }, {
      style: () => style,
    }).bindPopup(popupHtml, { maxWidth: 280 }).addTo(group);

  } else {
    throw new Error(`Unsupported geometry type ${geom.type}`);
  }
}

// ---- Draw toolbar ----
function initDrawToolbar() {
  const addBtn     = document.getElementById('add-btn');
  const toolbar    = document.getElementById('draw-toolbar');
  const cancelBtn  = document.getElementById('draw-cancel');

  const tools = [
    { id: 'draw-marker',    shape: 'Marker',    icon: '📍', label: 'Point placed' },
    { id: 'draw-line',      shape: 'Line',       icon: '〰️',  label: 'Route drawn' },
    { id: 'draw-polygon',   shape: 'Polygon',    icon: '⬡',  label: 'Area drawn' },
    { id: 'draw-rectangle', shape: 'Rectangle',  icon: '⬜',  label: 'Box drawn' },
  ];

  addBtn.addEventListener('click', () => {
    addBtn.classList.add('hidden');
    toolbar.style.display = 'flex';
  });

  tools.forEach(({ id, shape }) => {
    document.getElementById(id)?.addEventListener('click', () => {
      // Clear any active tool highlight
      document.querySelectorAll('.draw-tool-btn').forEach(b => b.classList.remove('active'));
      document.getElementById(id).classList.add('active');
      document.body.classList.add('drawing-mode');
      map.pm.enableDraw(shape);
    });
  });

  cancelBtn.addEventListener('click', cancelDraw);

  document.addEventListener('keydown', e => {
    const isFormOpen = document.getElementById('meta-panel').classList.contains('open');
    if (e.key === 'Escape' && !isFormOpen) cancelDraw();
  });
}

function cancelDraw() {
  map.pm.disableDraw();
  document.body.classList.remove('drawing-mode');
  document.querySelectorAll('.draw-tool-btn').forEach(b => b.classList.remove('active'));
  document.getElementById('draw-toolbar').style.display = 'none';
  document.getElementById('add-btn').classList.remove('hidden');

  // Remove any layer that was partially drawn but not confirmed
  if (pendingLayer) {
    map.removeLayer(pendingLayer);
    pendingLayer = null;
  }
}

function onDrawComplete(e) {
  document.body.classList.remove('drawing-mode');
  document.querySelectorAll('.draw-tool-btn').forEach(b => b.classList.remove('active'));
  document.getElementById('draw-toolbar').style.display = 'none';

  pendingLayer = e.layer;

  // Style it as a pending BWJ feature
  if (pendingLayer.setStyle) {
    pendingLayer.setStyle({ color: '#f5a623', fillColor: '#f5a623', fillOpacity: 0.12, weight: 2, dashArray: '5 4' });
  }

  // Figure out the shape type for the badge
  const shapeMap = { Marker: ['📍','Point placed'], Line: ['〰️','Route drawn'], Polygon: ['⬡','Area drawn'], Rectangle: ['⬜','Box drawn'] };
  const [icon, label] = shapeMap[e.shape] || ['📍','Feature placed'];
  document.getElementById('drawn-shape-icon').textContent  = icon;
  document.getElementById('drawn-shape-label').textContent = label;

  openMetaPanel();
}

// ---- Metadata panel ----
function initMetaPanel() {
  document.getElementById('meta-close')?.addEventListener('click',  discardDrawing);
  document.getElementById('meta-cancel')?.addEventListener('click', discardDrawing);
  document.getElementById('meta-submit')?.addEventListener('click', saveReport);
  document.getElementById('add-another')?.addEventListener('click', resetMeta);
  document.getElementById('overlay')?.addEventListener('click',     discardDrawing);

  // Type selection
  document.getElementById('submission-type')?.addEventListener('click', e => {
    const btn = e.target.closest('.choice-btn');
    if (!btn) return;
    document.querySelectorAll('#submission-type .choice-btn').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    formState.type = btn.dataset.value;
    updateConditionalFields();
  });

  // Mode selection
  document.getElementById('mode-select')?.addEventListener('click', e => {
    const btn = e.target.closest('.choice-pill');
    if (!btn) return;
    document.querySelectorAll('#mode-select .choice-pill').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    formState.mode = btn.dataset.value;
  });

  // Severity
  document.getElementById('severity-select')?.addEventListener('click', e => {
    const btn = e.target.closest('.severity-btn');
    if (!btn) return;
    document.querySelectorAll('.severity-btn').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    formState.severity = btn.dataset.value;
  });
}

function openMetaPanel() {
  document.getElementById('meta-panel').classList.add('open');
  document.getElementById('meta-panel').removeAttribute('aria-hidden');
  document.getElementById('overlay').classList.add('active');
  document.getElementById('meta-form-fields').style.display = '';
  document.getElementById('meta-success').style.display = 'none';
  document.getElementById('meta-nav').style.display = 'flex';
  showFormError('');
  Reports.startSpamCheck(document.getElementById('spam-check'), showSpamCheckMessage);
  document.querySelector('#submission-type .choice-btn').focus({ preventScroll: true });
}

function showFormError(message) {
  document.getElementById('form-error').textContent = message;
}

let spamCheckMessage = '';

function showSpamCheckMessage(message) {
  const isShowing = document.getElementById('form-error').textContent === spamCheckMessage;
  if (message || isShowing) showFormError(message);
  spamCheckMessage = message;
}

function askForChoice(groupId, message) {
  showFormError(message);
  const firstChoice = document.querySelector(`#${groupId} button`);
  firstChoice.focus({ preventScroll: true });
  firstChoice.closest('.field-group').scrollIntoView({ block: 'center' });
}

function closeMetaPanel() {
  document.getElementById('meta-panel').classList.remove('open');
  document.getElementById('meta-panel').setAttribute('aria-hidden', 'true');
  document.getElementById('overlay').classList.remove('active');
  document.getElementById('add-btn').classList.remove('hidden');
  document.body.classList.remove('mobile-flow');
  Reports.stopSpamCheck();
  document.getElementById('add-btn').focus({ preventScroll: true });
}

function discardDrawing() {
  if (pendingLayer) { map.removeLayer(pendingLayer); pendingLayer = null; }
  closeMetaPanel();
  resetFormFields();
}

function updateConditionalFields() {
  const isProblem = formState.type === 'problem';
  document.getElementById('issue-checks-group').style.display = isProblem ? '' : 'none';
  document.getElementById('problem-meta-row').style.display   = isProblem ? '' : 'none';
}

function readReport(layer) {
  return {
    geojson:         layer.toGeoJSON().geometry,
    submission_type: formState.type,
    mode:            formState.mode,
    issues:          [...document.querySelectorAll('#issue-checks input:checked')].map(i => i.value),
    description:     document.getElementById('description').value || null,
    frequency:       document.getElementById('frequency').value || null,
    severity:        formState.severity || null,
    name:            document.getElementById('name-input').value || null,
    email:           document.getElementById('email-input').value || null,
    followup:        document.getElementById('followup-check').checked,
  };
}

function showAwaitingReview(layer, report) {
  if (layer.setStyle) layer.setStyle({ ...bwjStyle(report.submission_type), dashArray: '2 6' });
  else layer.setIcon(ICONS[report.submission_type]).setOpacity(0.6);

  const typeLabel = { problem:'Problem Report', route:'Route Suggestion', good:'Good Example' }[report.submission_type];
  layer.bindPopup(makePopup(typeLabel, 'type-bwj',
    report.description,
    [report.submission_type, report.mode, 'Awaiting review (only you see this)']
  ), { maxWidth: 280 });
  layerGroups.bwj.addLayer(layer);
}

function showThanks() {
  document.getElementById('meta-form-fields').style.display = 'none';
  document.getElementById('meta-success').style.display = '';
  document.getElementById('meta-nav').style.display = 'none';
  document.getElementById('meta-success-title').focus();
}

async function saveReport() {
  showFormError('');
  if (!formState.type) { askForChoice('submission-type', 'Choose what you’re reporting.'); return; }
  if (!formState.mode) { askForChoice('mode-select', 'Choose who is affected.'); return; }

  const layer = pendingLayer;
  const report = readReport(layer);
  const isStillOpen = () => pendingLayer === layer;
  const submitBtn = document.getElementById('meta-submit');
  submitBtn.disabled = true;
  submitBtn.textContent = 'Sending…';

  try {
    await Reports.submit(report);
  } catch (err) {
    if (err.cancelled) return;
    console.error('Sending the report failed:', err);
    if (isStillOpen()) showFormError(err.userMessage ?? 'Your report wasn’t sent. Check your connection and try again.');
    else showToast('The report you closed wasn’t sent', 'error');
    return;
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Send Report';
  }

  showAwaitingReview(layer, report);
  if (isStillOpen()) {
    pendingLayer = null;
    showThanks();
  } else {
    showToast('The report you closed was already sent for review', 'success');
  }
}

function resetMeta() {
  resetFormFields();
  closeMetaPanel();
}

function resetFormFields() {
  formState = { type: null, mode: null, severity: null };

  document.querySelectorAll('.choice-btn, .choice-pill, .severity-btn').forEach(b => b.classList.remove('selected'));
  document.querySelectorAll('#issue-checks input').forEach(c => c.checked = false);
  ['description','name-input','email-input'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  document.getElementById('frequency').value = '';
  document.getElementById('followup-check').checked = false;
  updateConditionalFields();
}

// ---- Mobile "Report from My Location" flow ----
function isMobileDevice() {
  return window.matchMedia('(pointer: coarse)').matches || window.innerWidth <= 640;
}

function initMobileReport() {
  const gpsBtn = document.getElementById('gps-report-btn');
  if (!gpsBtn) return;

  gpsBtn.addEventListener('click', () => {
    if (!navigator.geolocation) {
      showToast('Geolocation not supported on this device', 'error');
      return;
    }
    gpsBtn.disabled = true;
    const labelEl = gpsBtn.querySelector('span');
    const original = labelEl.textContent;
    labelEl.textContent = 'Locating…';

    navigator.geolocation.getCurrentPosition(
      pos => {
        gpsBtn.disabled = false;
        labelEl.textContent = original;
        startMobileReportAt(pos.coords.latitude, pos.coords.longitude);
      },
      err => {
        gpsBtn.disabled = false;
        labelEl.textContent = original;
        const msg = err.code === 1
          ? 'Location permission denied. Enable it in your browser settings to drop a pin here.'
          : err.code === 3
          ? 'Location request timed out. Try again outdoors.'
          : 'Could not determine your location.';
        showToast(msg, 'error');
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  });
}

function startMobileReportAt(lat, lng) {
  pendingLayer = L.marker([lat, lng], { icon: ICONS.bwj });
  pendingLayer.addTo(map);
  map.setView([lat, lng], Math.max(map.getZoom(), 17));

  document.body.classList.add('mobile-flow');
  document.getElementById('drawn-shape-icon').textContent  = '📍';
  document.getElementById('drawn-shape-label').textContent = 'Your location';

  openMetaPanel();
}

// ---- Schools layer ----
let schoolsLoad = null;

function loadSchools() {
  if (layerGroups.schools) { layerGroups.schools.addTo(map); layerGroups.schoolZones.addTo(map); return; }
  schoolsLoad ??= fetchSchools().finally(() => { schoolsLoad = null; });
}

async function fetchSchools() {
  setLayerState('schools', 'loading');
  showToast('Loading schools…', 'info');
  try {
    const data = await City.loadData(city, 'schools');
    const group = L.featureGroup();
    const zones = L.featureGroup();

    data.features.forEach(f => {
      const [lon, lat] = f.geometry.coordinates;
      const name = toTitleCase(f.properties.name);
      const address = toTitleCase(f.properties.address ?? '');

      L.circle([lat, lon], {
        radius: 1609, color: '#1370AF', fillColor: '#1370AF',
        fillOpacity: 0.07, weight: 1.5, opacity: 0.3,
      }).addTo(zones);

      L.marker([lat, lon], {
        icon: L.divIcon({
          html: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 22 22" width="22" height="22"><circle cx="11" cy="11" r="9" fill="#1370AF" stroke="white" stroke-width="1.5"/><text x="11" y="15" text-anchor="middle" font-size="11" fill="white">🏫</text></svg>`,
          className: '', iconSize: [22,22], iconAnchor: [11,11], popupAnchor: [0,-13],
        })
      })
        .bindPopup(makePopup('School', 'type-school', name, [address, '1-mile walk zone'].filter(Boolean)), { maxWidth: 260 })
        .addTo(group);
    });

    layerGroups.schoolZones = zones;
    if (isLayerWanted('schools')) zones.addTo(map);
    showLayer('schools', group);
    setLayerState('schools', 'ready');
    showToast(`Loaded ${data.features.length} schools`, 'success');
  } catch (err) {
    console.error('Schools failed:', err);
    showToast('Could not load school data', 'error');
    setLayerState('schools', 'unavailable');
  }
}

function toTitleCase(str) {
  return str.toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
}

function removeSchools() {
  if (layerGroups.schools)    map.removeLayer(layerGroups.schools);
  if (layerGroups.schoolZones) map.removeLayer(layerGroups.schoolZones);
}

// ---- Crash hotspots layer ----
const CRASH_STYLES = {
  fatal:           { color: '#8b0000', radius: 5,   weight: 1.5 },
  injury:          { color: '#e8453c', radius: 4,   weight: 1 },
  property_damage: { color: '#888',    radius: 2.5, weight: 0.5 },
};
const FACTOR_LABELS = {
  driverAlcohol: 'alcohol', driverDrugs: 'drugs', speeding: 'speed', phone: 'phone', texting: 'texting',
};

let crashesLoad = null;

function loadCrashes() {
  if (layerGroups.crashes) { layerGroups.crashes.addTo(map); return; }
  crashesLoad ??= fetchCrashes().finally(() => { crashesLoad = null; });
}

async function fetchCrashes() {
  setLayerState('crashes', 'loading');
  showToast('Loading crash data…', 'info');
  try {
    const { features } = await City.loadData(city, 'crashes');
    const group = L.featureGroup();

    const placed = CrashStats.placed(features);
    const unplaced = CrashStats.unplacedCount(features);

    placed.forEach(f => {
      const p = f.properties;
      const [lng, lat] = f.geometry.coordinates;
      const s = CRASH_STYLES[p.severity];
      const flags = Object.keys(FACTOR_LABELS).filter(key => p[key] === 'yes').map(key => FACTOR_LABELS[key]);

      L.circleMarker([lat, lng], {
        renderer:    crashCanvas,
        radius:      s.radius,
        color:       s.color,
        fillColor:   s.color,
        fillOpacity: 0.65,
        weight:      s.weight,
        opacity:     0.85,
      })
        .bindPopup(makePopup(
          CrashStats.modeLabel(f), 'type-crash',
          CrashStats.placeLabel(f),
          [
            [p.date, p.time].filter(Boolean).join(' '),
            !p.inCity && p.city ? `City: ${p.city}` : null,
            `Severity: ${CrashStats.severityLabel(f)}`,
            p.injured ? `${p.injured} injured` : null,
            p.killed  ? `⚠ ${p.killed} killed` : null,
            flags.length ? `Factors: ${flags.join(', ')}` : null,
            `Light: ${CrashStats.lightLabel(p.light)}`,
          ].filter(Boolean)
        ), { maxWidth: 280 })
        .addTo(group);
    });

    showLayer('crashes', group);
    setLayerState('crashes', 'ready');
    const { first, last } = CrashStats.yearRange(features);
    const missing = unplaced
      ? ` ${unplaced.toLocaleString()} of ${features.length.toLocaleString()} have no GPS and are not shown.`
      : '';
    document.getElementById('crashes-layer-desc').textContent =
      `Pedestrian and bicycle crashes ${first}–${last}, ${city.comparisonCounty} County and ${city.name}.${missing}`;
    const unplacedNote = unplaced ? `; ${unplaced.toLocaleString()} without GPS not shown` : '';
    showToast(`Loaded ${placed.length.toLocaleString()} crashes (ped/bike)${unplacedNote}`, 'success');
  } catch (err) {
    console.error('Crash data failed:', err);
    showToast('Could not load crash data', 'error');
    setLayerState('crashes', 'unavailable');
  }
}

function removeCrashes() {
  if (layerGroups.crashes) map.removeLayer(layerGroups.crashes);
}

// ---- Layer toggles ----
function initLayerToggles() {
  const simple = { 'toggle-points': 'points', 'toggle-lines': 'lines', 'toggle-infra': 'infra', 'toggle-bwj': 'bwj' };
  Object.entries(simple).forEach(([id, key]) => {
    document.getElementById(id)?.addEventListener('change', e => {
      const g = layerGroups[key]; if (!g) return;
      e.target.checked ? g.addTo(map) : map.removeLayer(g);
    });
  });
  document.getElementById('toggle-schools')?.addEventListener('change', e => {
    e.target.checked ? loadSchools() : removeSchools();
  });
  document.getElementById('toggle-crashes')?.addEventListener('change', e => {
    e.target.checked ? loadCrashes() : removeCrashes();
  });
  document.getElementById('layer-panel-toggle')?.addEventListener('click', () => {
    document.getElementById('layer-panel').classList.add('collapsed');
    document.getElementById('layer-panel-open').style.display = 'flex';
  });
  document.getElementById('layer-panel-open')?.addEventListener('click', () => {
    document.getElementById('layer-panel').classList.remove('collapsed');
    document.getElementById('layer-panel-open').style.display = 'none';
  });
}

// ---- Stats ----
function setLayerState(key, state, count = 0) {
  layerState[key] = state;
  const ui = LAYER_UI[key];
  const stat = ui.stat && document.getElementById(ui.stat);
  const valueEl = stat?.querySelector('.stat-value');
  const toggle = document.getElementById(ui.toggle);
  const item = toggle?.closest('.layer-item');

  stat?.classList.toggle('is-unavailable', state === 'unavailable');
  item?.classList.toggle('is-unavailable', state === 'unavailable');
  item?.querySelector('.layer-status')?.remove();

  if (state === 'loading' && valueEl) valueEl.textContent = 'Loading…';
  if (state === 'ready' && ui.stat) countUp(ui.stat, count);
  if (state === 'unavailable') {
    if (valueEl) valueEl.textContent = 'Unavailable';
    if (toggle) { toggle.checked = false; toggle.disabled = !ui.retryable; }
    const status = document.createElement('span');
    status.className = 'layer-status';
    status.textContent = `Unavailable right now. ${ui.retryable ? 'Turn on' : 'Reload'} to retry.`;
    item?.querySelector('.layer-desc')?.after(status);
  }
}

function updateSourceStatus() {
  const states = [layerState.points, layerState.lines];
  const failed = states.filter(s => s === 'unavailable').length;
  const pending = states.some(s => s !== 'ready' && s !== 'unavailable');
  const el = document.getElementById('stat-live');
  if (!el || pending) return;
  el.classList.toggle('is-unavailable', failed > 0);
  el.querySelector('.stat-label').textContent = failed === 0 ? 'Live · JATSO / Crafton Tull'
    : failed === 1 ? 'JATSO feed partly unavailable'
    : 'JATSO feed unavailable';
}

function setReportingState(state) {
  const messages = {
    checking: 'Checking if reports can be sent…',
    unavailable: 'Reporting is unavailable. Reload to try again.',
  };
  ['add-btn', 'gps-report-btn'].forEach(id => {
    const btn = document.getElementById(id);
    if (btn) btn.hidden = state !== 'ready';
  });
  const note = document.getElementById('report-note');
  if (!note) return;
  note.textContent = messages[state] ?? '';
  note.classList.toggle('is-unavailable', state === 'unavailable');
}

function countUp(id, target) {
  const el = document.querySelector(`#${id} .stat-value`);
  if (!el || target === 0) { if (el) el.textContent = '0'; return; }
  let n = 0;
  const step = () => { n = Math.min(n + Math.ceil(target/18), target); el.textContent = n; if (n < target) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
function hideLoading() { document.getElementById('map-loading')?.classList.add('hidden'); }

// ---- Modal ----
function initModal() {
  const modal    = document.getElementById('how-modal');
  const backdrop = document.getElementById('how-modal-backdrop');
  const close    = document.getElementById('how-modal-close');
  const open     = document.getElementById('about-btn');
  open?.addEventListener('click',    () => modal?.classList.add('open'));
  close?.addEventListener('click',   () => modal?.classList.remove('open'));
  backdrop?.addEventListener('click',() => modal?.classList.remove('open'));
}

// ---- Helpers ----
function geoJsonCoordsToLatLng(geometry) {
  if (geometry.type === 'LineString')      return geometry.coordinates.map(c => [c[1], c[0]]);
  if (geometry.type === 'MultiLineString') return geometry.coordinates.map(line => line.map(c => [c[1], c[0]]));
  return null;
}

async function fetchGeoJSON(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(LOAD_TIMEOUT_MS) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  if (!Array.isArray(data.features)) throw new Error(data.error?.message ?? 'Response has no features');
  return data;
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  container.querySelectorAll('.toast-info').forEach(el => el.remove());
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.transition = 'opacity 0.3s, transform 0.3s';
    toast.style.opacity = '0'; toast.style.transform = 'translateY(6px)';
    setTimeout(() => toast.remove(), 320);
  }, type === 'error' ? 8000 : 3000);
}

// ---- Boot ----
document.addEventListener('DOMContentLoaded', async () => {
  initModal();
  if (!window.L) { showMapUnavailable(); return; }
  try {
    city = await City.load();
  } catch (err) {
    console.error('Could not load the city settings:', err);
    showMapUnavailable();
    return;
  }
  City.show(city);
  if (!city.communityReports) document.getElementById('toggle-crashes').checked = true;
  initMap();
  initLayerToggles();
  if (isLayerWanted('schools')) loadSchools();
  if (isLayerWanted('crashes')) loadCrashes();
  if (canDraw() && city.communityReports) {
    initDrawToolbar();
    initMetaPanel();
    initMobileReport();
  }
});
