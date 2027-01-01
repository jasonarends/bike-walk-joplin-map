const assert = require('node:assert/strict');
const { readFile } = require('node:fs/promises');
const { createServer } = require('node:http');
const path = require('node:path');
const { after, before, test } = require('node:test');
const { checkSite, checkSiteWithRetries, openBrowser } = require('../check-site.js');

const ROOT = path.join(__dirname, '..', '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.geojson': 'application/geo+json' };
const DAY_MS = 86400000;
let browser;
let server;
let siteUrl;

before(async () => {
  server = createServer(async (request, response) => {
    const name = path.normalize(new URL(request.url, 'http://localhost').pathname);
    try {
      const body = await readFile(path.join(ROOT, name === '/' ? 'index.html' : name));
      response.writeHead(200, { 'Content-Type': TYPES[path.extname(name === '/' ? 'index.html' : name)] ?? 'application/octet-stream' });
      response.end(body);
    } catch {
      response.writeHead(404).end();
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  siteUrl = `http://localhost:${server.address().port}/`;
  browser = await openBrowser();
});

after(async () => {
  await browser?.close();
  server?.close();
});

const block = pattern => page => page.route(pattern, route => route.abort('failed'));
const answer = (pattern, response) => page => page.route(pattern, route => route.fulfill(response));

async function assertProblems(prepare, ...expected) {
  const problems = (await checkSite(browser, siteUrl, { cityIds: ['joplin'], prepare, waitMs: 6000 })).join('\n');
  for (const pattern of expected) assert.match(problems, pattern);
}

test('the site works', async () => {
  assert.deepEqual(await checkSiteWithRetries(browser, siteUrl, { pauseMs: 5000 }), []);
});

test('notices a basemap that answers but draws nothing', () => assertProblems(
  answer('**/tiles.openfreemap.org/styles/*', { json: { version: 8, sources: {}, layers: [] }, headers: { 'Access-Control-Allow-Origin': '*' } }),
  /Map: the street map didn’t draw/, /Dashboard: the street maps didn’t draw/,
));

test('notices an outage of the reports service', () => assertProblems(
  answer('**/*.workers.dev/**', { status: 500, body: '' }),
  /HTTP 500/, /community reports layer is missing/, /report button is hidden/,
));

test('accepts a map without approved reports', async () => {
  const prepare = answer('**/*.workers.dev/**', { json: { reports: [], pending: 0 }, headers: { 'Access-Control-Allow-Origin': '*' } });
  const problems = await checkSite(browser, siteUrl, { cityIds: ['joplin'], prepare });
  assert.deepEqual(problems.filter(problem => problem.includes('report')), []);
});

test('notices a hidden crash layer', () => assertProblems(
  page => page.addInitScript(() => addEventListener('DOMContentLoaded', () => {
    document.head.insertAdjacentHTML('beforeend', '<style>#crashes-layer-item { display: none !important }</style>');
  })),
  /crash layer isn’t offered/,
));

test('keeps each problem on one line without control characters', async () => {
  const prepare = page => page.addInitScript(() => setTimeout(() => { throw new Error('a\0b\n::warning::x'); }));
  const problems = await checkSite(browser, siteUrl, { cityIds: ['joplin'], prepare });
  assert.ok(problems.includes('Map: script error: a b ::warning::x'), problems.join('\n'));
});

test('notices a layer feed that answers with no data', () => assertProblems(
  answer('**/BikePedInput_Line/**', { json: { type: 'FeatureCollection', features: [] }, headers: { 'Access-Control-Allow-Origin': '*' } }),
  /route suggestions layer is missing or empty/,
));

test('notices missing crash data', () => assertProblems(
  answer('**/data/joplin/crashes.geojson', { status: 404, body: '' }),
  /crashes layer is missing/, /crash total is missing/, /current numbers are missing/,
));

test('notices a blocked map library', () => assertProblems(
  block('**/leaflet@*/dist/leaflet.js'),
  /loading screen stays up/,
));

test('notices a library that no longer matches its pinned hash', () => assertProblems(
  answer('**/chart.js@*/**', { body: 'changed', contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' } }),
  /Dashboard: .*integrity/,
));

async function openMap(prepare) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(15000);
  await prepare(page);
  await page.goto(siteUrl);
  return page;
}

test('explains when the map library is blocked', async () => {
  const page = await openMap(block('**/leaflet@*/dist/leaflet.js'));
  await page.getByRole('alert').filter({ hasText: 'The map couldn’t load' }).waitFor();
  const { height } = await page.getByRole('button', { name: 'Reload the page' }).boundingBox();
  assert.ok(height >= 40 && height <= 60, `button is ${height} px tall`);
  assert.equal(await page.getByText('Loading…').count(), 0);
  await page.close();
});

test('explains when the city settings are missing', async () => {
  const page = await openMap(answer('**/cities/joplin.json', { status: 404, body: '' }));
  await page.getByRole('alert').filter({ hasText: 'The map couldn’t load' }).waitFor();
  await page.close();
});

for (const file of ['cities/joplin.json', 'data/joplin/crashes.geojson']) {
  test(`explains on the dashboard when ${file} is missing`, async () => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    page.setDefaultTimeout(15000);
    await answer(`**/${file}`, { status: 404, body: '' })(page);
    await page.goto(new URL('dashboard.html', siteUrl).href);
    await page.getByRole('alert').filter({ hasText: 'The crash numbers couldn’t load' }).waitFor();
    assert.ok(await page.getByRole('button', { name: 'Reload the page' }).isVisible());
    assert.equal(await page.getByText('Loading').filter({ visible: true }).count(), 0);
    assert.equal(await page.locator('#tab-bar').isVisible(), false);
    await page.close();
  });
}

async function holdFile(page, file) {
  let release;
  const released = new Promise(resolve => { release = resolve; });
  await page.route(`**/${file}`, async route => { await released; await route.continue(); });
  return release;
}

test('loads the layers that were turned on before the map was ready', async () => {
  let release;
  const page = await openMap(async target => { release = await holdFile(target, 'cities/joplin.json'); });
  await page.evaluate(() => ['toggle-schools', 'toggle-crashes'].forEach(id => document.getElementById(id).click()));
  release();
  await page.waitForFunction(() => ['schools', 'crashes'].every(key => layerGroups[key] && map.hasLayer(layerGroups[key])));
  await page.close();
});

test('draws the crash map when its tab is clicked before the data arrives', async () => {
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const release = await holdFile(page, 'data/joplin/crashes.geojson');
  await page.goto(new URL('dashboard.html', siteUrl).href);
  await page.click('[data-tab="where"]');
  release();
  await page.waitForFunction(() => /^[1-9]/.test(document.getElementById('stat-total').textContent));
  await page.click('[data-tab="where"]');
  await page.waitForFunction(() => document.querySelectorAll('#map-where .leaflet-marker-icon').length > 0);
  assert.deepEqual(errors, []);
  await page.close();
});

async function openRisk(prepare = async () => {}) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(15000);
  await prepare(page);
  await page.goto(new URL('dashboard.html', siteUrl).href);
  await page.click('[data-tab="risk"]');
  return page;
}

test('choosing a place shows every crash in it, clear of the header, and choosing it again clears it', async () => {
  const page = await openRisk();
  const rings = page.locator('#map-risk path[stroke-width="3"][stroke="#00527A"]');
  const places = page.locator('#places-list button');
  await places.first().waitFor();
  for (let i = 0; i < await places.count(); i++) {
    const place = places.nth(i);
    await place.click();
    const count = parseInt(await place.locator('.place-count').textContent(), 10);
    assert.equal(await rings.count(), count);
    assert.match(await page.getByRole('status').textContent(), new RegExp(`Showing ${count} bicycle crashes`));
    await page.waitForFunction(() => {
      const center = el => { const box = el.getBoundingClientRect(); return [box.x + box.width / 2, box.y + box.height / 2]; };
      const dots = [...document.querySelectorAll('#map-risk .leaflet-marker-icon')].map(center);
      return [...document.querySelectorAll('#map-risk path[stroke-width="3"][stroke="#00527A"]')].map(center)
        .every(([x, y]) => dots.some(([dx, dy]) => Math.hypot(x - dx, y - dy) < 3));
    });
  }
  const mapTop = (await page.locator('#map-risk').boundingBox()).y;
  const tabs = await page.locator('#tab-bar').boundingBox();
  assert.ok(mapTop >= tabs.y + tabs.height, `map starts at ${mapTop}`);
  await page.getByRole('button', { name: 'Back to the list' }).click();
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-pressed')), 'true');
  await places.last().click();
  assert.equal(await rings.count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Back to the list' }).count(), 0);
  await page.close();
});

test('says why the places are missing when the bike lane data is', async () => {
  const page = await openRisk(answer('**/data/joplin/bike_lanes.geojson', { status: 404, body: '' }));
  await page.getByText('needs the bike lane data, which couldn’t load').waitFor();
  await page.close();
});

test('still shows the map when only the drawing library is blocked', async () => {
  const errors = [];
  const page = await openMap(async target => {
    target.on('pageerror', error => errors.push(error.message));
    await block('**/leaflet-geoman.min.js')(target);
  });
  await page.waitForFunction(() => ['points', 'lines', 'infra', 'bwj'].every(key => layerState[key] === 'ready'));
  await page.getByText('Reporting is unavailable. Reload to try again.').waitFor();
  assert.equal(await page.locator('#add-btn').isVisible(), false);
  assert.equal(await page.locator('#gps-report-btn').isVisible(), false);
  await page.keyboard.press('Escape');
  assert.deepEqual(errors, []);
  await page.close();
});

test('marks a failed crash layer, and retries it', async () => {
  const page = await openMap(block('**/data/joplin/crashes.geojson'));
  const isMarked = () => page.waitForFunction(() => document.getElementById('crashes-layer-item').textContent.includes('Unavailable right now. Turn on to retry.'));
  await page.waitForFunction(() => layerState.points);
  await page.evaluate(() => document.getElementById('toggle-crashes').click());
  await isMarked();
  assert.equal(await page.locator('#toggle-crashes').isChecked(), false);
  await page.unroute('**/data/joplin/crashes.geojson');
  await page.evaluate(() => document.getElementById('toggle-crashes').click());
  await page.waitForFunction(() => layerState.crashes === 'ready' && map.hasLayer(layerGroups.crashes));
  await page.close();
});

test('notices old data', async () => {
  const all = await checkSite(browser, siteUrl, { cityIds: ['joplin'], now: Date.now() + 40 * DAY_MS });
  const problems = all.filter(problem => problem.startsWith('Data:'));
  assert.equal(problems.length, 3);
  assert.match(problems[0], /crashes\.geojson is \d+ days old/);
});

test('notices missing crash data in a city other than Joplin', async () => {
  const prepare = answer('**/data/springfield/crashes.geojson', { status: 404, body: '' });
  const problems = (await checkSite(browser, siteUrl, { cityIds: ['springfield'], prepare, waitMs: 6000 })).join('\n');
  assert.match(problems, /Springfield Map: the crashes layer is missing/);
  assert.match(problems, /Springfield Dashboard: the crash total is missing/);
});

const READY = {
  './': () => layerState.crashes === 'ready' && layerState.infra === 'ready',
  'dashboard.html': () => /^[1-9]/.test(document.getElementById('stat-total').textContent),
  'methodology.html': () => /\d/.test(document.getElementById('fact-crashes').textContent),
};

for (const [file, isReady] of Object.entries(READY)) {
  test(`${file} says nothing about Joplin when it shows Springfield`, async () => {
    const page = await browser.newPage();
    page.setDefaultTimeout(15000);
    const requests = [];
    page.on('request', request => requests.push(request.url()));
    await page.goto(new URL(`${file}?city=springfield`, siteUrl).href);
    await page.waitForFunction(isReady);
    if (file === 'dashboard.html') {
      await page.click('[data-tab="risk"]');
      await page.waitForFunction(() => document.querySelectorAll('#places-list button').length === 12);
    }
    const text = await page.evaluate(() => {
      document.getElementById('how-modal')?.remove();
      document.getElementById('meta-panel')?.remove();
      document.querySelectorAll('script, style, noscript').forEach(el => el.remove());
      return document.body.textContent.replaceAll('Bike Walk Joplin', '');
    });
    assert.doesNotMatch(text, /Joplin|Jasper|Newton|JATSO/);
    assert.match(await page.title(), /Springfield/);
    assert.deepEqual(requests.filter(url => /joplin|workers\.dev|BikePedInput/.test(url)), []);
    const links = await page.locator('[data-keep-city]').evaluateAll(all => all.map(link => link.search));
    assert.ok(links.length > 0 && links.every(search => search === '?city=springfield'), links.join());
    await page.close();
  });
}

const FAILURES = {
  'the map library is blocked': ['./', block('**/leaflet@*/dist/leaflet.js'), 'The map couldn’t load'],
  'the map settings are missing': ['./', answer('**/cities/springfield.json', { status: 404, body: '' }), 'The map couldn’t load'],
  'the dashboard settings are missing': ['dashboard.html', answer('**/cities/springfield.json', { status: 404, body: '' }), 'The crash numbers couldn’t load'],
  'the data page settings are missing': ['methodology.html', answer('**/cities/springfield.json', { status: 404, body: '' }), 'The current numbers couldn’t load'],
};

for (const [failure, [file, prepare, message]] of Object.entries(FAILURES)) {
  test(`stays on Springfield when ${failure}`, async () => {
    const page = await browser.newPage();
    page.setDefaultTimeout(15000);
    await prepare(page);
    await page.goto(new URL(`${file}?city=springfield`, siteUrl).href);
    await page.getByRole('alert').filter({ hasText: message }).waitFor();
    assert.doesNotMatch((await page.locator('body').innerText()).replaceAll('Bike Walk Joplin', ''), /Joplin|Jasper|Newton|JATSO/i);
    assert.equal(await page.locator('a[href*="joplingis"]').count(), 0);
    const links = await page.locator('[data-keep-city]').evaluateAll(all => all.map(link => link.search));
    assert.ok(links.length > 0 && links.every(search => search === '?city=springfield'), links.join());
    await page.close();
  });
}

test('names the city on a phone, and leaves out what its data doesn’t have', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(15000);
  await page.goto(new URL('?city=springfield', siteUrl).href);
  await page.waitForFunction(() => layerState.infra === 'ready');
  assert.ok(await page.locator('#app-header').getByText('Springfield').isVisible());
  const popups = await page.evaluate(() => layerGroups.infra.getLayers().map(layer => layer.getPopup().getContent()));
  assert.ok(popups.length > 0 && !popups.some(html => /Unnamed|No description/.test(html)));
  for (const file of ['dashboard.html', 'methodology.html', './']) {
    await page.goto(new URL(`${file}?city=springfield`, siteUrl).href);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0, `${file} is too wide`);
  }
  await page.goto(new URL('dashboard.html?city=springfield', siteUrl).href);
  await page.click('[data-tab="risk"]');
  await page.waitForFunction(() => document.getElementById('legend-off-street').textContent === 'Trails');
  await page.close();
});

test('reports can’t be added to a city that doesn’t take them', async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(15000);
  await page.goto(new URL('?city=springfield', siteUrl).href);
  await page.waitForFunction(() => layerState.infra === 'ready');
  for (const id of ['add-btn', 'gps-report-btn', 'about-btn', 'stat-bwj']) assert.equal(await page.locator(`#${id}`).isVisible(), false);
  await page.close();
});
