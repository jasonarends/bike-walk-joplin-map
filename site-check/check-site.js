const { chromium } = require('playwright-core');
const City = require('../city.js');

const LIVE_URL = 'https://jasonarends.github.io/bike-walk-joplin-map/';
const DEFAULT_WAIT_MS = 30000;
const MAX_DATA_AGE_DAYS = 10;
const MAX_PROBLEM_CHARS = 500;
const MAX_PROBLEMS = 50;
const DATA_FILES = ['crashes', 'bike_lanes', 'schools'];
const LAYER_LABELS = {
  points: 'JATSO reports', lines: 'route suggestions', infra: 'bike facilities', schools: 'schools', crashes: 'crashes',
};
const TABS = ['overview', 'when', 'where', 'who', 'risk'];

/** Returns text as one short line without control characters. */
function toLine(text) {
  return text.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').slice(0, MAX_PROBLEM_CHARS);
}

/** Opens Chrome: the one at CHROME_PATH, or the installed one. */
function openBrowser() {
  const { CHROME_PATH } = process.env;
  return chromium.launch({
    ...(CHROME_PATH ? { executablePath: CHROME_PATH } : { channel: 'chrome', chromiumSandbox: true }),
    args: ['--enable-unsafe-swiftshader'],
  });
}

function recordBasemaps() {
  let library;
  window.basemaps = [];
  Object.defineProperty(window, 'maplibregl', {
    configurable: true,
    get: () => library,
    set: value => {
      library = {
        ...value,
        Map: class extends value.Map {
          constructor(...args) {
            super(...args);
            window.basemaps.push(this);
          }
        },
      };
    },
  });
}

function areBasemapsDrawn(count) {
  return window.basemaps.length === count
    && window.basemaps.every(map => map.loaded() && map.queryRenderedFeatures().length > 0);
}

/** Returns the address of a page that shows this city. */
function pageUrl(siteUrl, file, city) {
  const url = new URL(file, siteUrl);
  if (city.id !== City.DEFAULT_ID) url.searchParams.set('city', city.id);
  return url.href;
}

async function openPage(browser, pageName, { city, prepare, waitMs }) {
  const name = city.id === City.DEFAULT_ID ? pageName : `${city.name} ${pageName}`;
  const page = await browser.newPage({ viewport: { width: 1300, height: 900 } });
  page.setDefaultTimeout(waitMs);
  const problems = [];
  const report = text => problems.push(`${name}: ${text}`);
  const expect = async (text, condition, arg) => {
    await page.waitForFunction(condition, arg).catch(() => report(text));
  };
  page.on('pageerror', error => report(`script error: ${error.message}`));
  page.on('console', message => {
    if (message.type() === 'error' && message.text().includes('integrity')) report(message.text());
  });
  page.on('response', response => {
    if (response.status() >= 400) report(`HTTP ${response.status()} from ${response.url()}`);
  });
  page.on('requestfailed', request => {
    const reason = request.failure().errorText;
    if (reason !== 'net::ERR_ABORTED') report(`${reason} from ${request.url()}`);
  });
  await page.addInitScript(recordBasemaps);
  await prepare(page);
  return { page, problems, report, expect };
}

async function checkMap(browser, siteUrl, options) {
  const { page, problems, report, expect } = await openPage(browser, 'Map', options);
  try {
    await page.goto(pageUrl(siteUrl, './', options.city));
    await expect('the loading screen stays up', () => {
      const loading = document.getElementById('map-loading');
      return !loading || !loading.checkVisibility({ opacityProperty: true });
    });
    await expect('the crash layer isn’t offered', () => document.getElementById('crashes-layer-item').checkVisibility());
    await page.evaluate(() => ['toggle-schools', 'toggle-crashes'].forEach(id => {
      const toggle = document.getElementById(id);
      if (!toggle.checked) toggle.click();
    }));
    const layers = Object.entries(LAYER_LABELS).filter(([key]) => options.city.communityInput || !['points', 'lines'].includes(key));
    await Promise.all(layers.map(([key, label]) => expect(
      `the ${label} layer is missing or empty`,
      layer => layerGroups[layer]?.getLayers().length > 0 && map.hasLayer(layerGroups[layer]),
      key,
    )));
    if (options.city.communityReports) {
      await expect('the community reports layer is missing', () => layerState.bwj === 'ready' && map.hasLayer(layerGroups.bwj));
      await expect('the report button is hidden', () => document.getElementById('add-btn').checkVisibility());
    }
    await expect('the street map didn’t draw', areBasemapsDrawn, 1);
  } catch (error) {
    report(`the check stopped: ${error.message.split('\n')[0]}`);
  } finally {
    await page.close();
  }
  return problems;
}

async function checkDashboard(browser, siteUrl, options) {
  const { page, problems, report, expect } = await openPage(browser, 'Dashboard', options);
  try {
    await page.goto(pageUrl(siteUrl, 'dashboard.html', options.city));
    await expect('the crash total is missing', () => /^[1-9]/.test(document.getElementById('stat-total').textContent));
    for (const tab of TABS) await page.click(`[data-tab="${tab}"]`);
    await expect('the list of places is missing', () => document.querySelectorAll('#places-list button').length > 0
      || document.getElementById('places-note').textContent.startsWith('No places'));
    const charts = await page.locator('canvas[id^="chart-"]').evaluateAll(all => all.map(canvas => canvas.id));
    if (!charts.length) report('there are no charts');
    await Promise.all(charts.map(id => expect(
      `${id} is missing or empty`,
      chartId => Chart.getChart(chartId)?.data.datasets.some(set => set.data.some(value => value > 0)),
      id,
    )));
    await page.click('[data-tab="where"]');
    await expect('the crash map has no crashes', () => document.querySelectorAll('#map-where .leaflet-marker-icon').length > 0);
    await expect('the street maps didn’t draw', areBasemapsDrawn, 2);
  } catch (error) {
    report(`the check stopped: ${error.message.split('\n')[0]}`);
  } finally {
    await page.close();
  }
  return problems;
}

async function checkMethodology(browser, siteUrl, options) {
  const { page, problems, report, expect } = await openPage(browser, 'About the data', options);
  try {
    await page.goto(pageUrl(siteUrl, 'methodology.html', options.city));
    await expect('the current numbers are missing', () => [...document.querySelectorAll('[id^="fact-"]')]
      .every(el => /\d/.test(el.textContent) && !/Invalid|NaN|undefined/.test(el.textContent)));
  } catch (error) {
    report(`the check stopped: ${error.message.split('\n')[0]}`);
  } finally {
    await page.close();
  }
  return problems;
}

async function checkDataAge(siteUrl, { city, now, waitMs }) {
  const problems = await Promise.all(DATA_FILES.map(async name => {
    const file = `data/${city.id}/${name}.geojson`;
    try {
      const response = await fetch(new URL(file, siteUrl), { signal: AbortSignal.timeout(waitMs) });
      if (!response.ok) return `Data: HTTP ${response.status} from ${file}`;
      const { metadata } = await response.json();
      const days = (now - Date.parse(metadata?.fetched)) / 86400000;
      if (days <= MAX_DATA_AGE_DAYS) return null;
      return Number.isNaN(days)
        ? `Data: ${file} has no fetch date`
        : `Data: ${file} is ${Math.floor(days)} days old. Check the scheduled data refresh.`;
    } catch (error) {
      return `Data: ${file} couldn’t be read: ${error.message}`;
    }
  }));
  return problems.filter(Boolean);
}

/**
 * Checks every page and the age of the data for each city. Returns a list of problems, empty when the site works.
 * prepare runs on each page before it loads.
 */
async function checkSite(browser, siteUrl, {
  cityIds = Object.keys(City.NAMES), prepare = async () => {}, now = Date.now(), waitMs = DEFAULT_WAIT_MS,
} = {}) {
  const results = [];
  for (const id of cityIds) {
    const options = { city: require(`../cities/${id}.json`), prepare, now, waitMs };
    results.push(...await Promise.all([
      checkMap(browser, siteUrl, options),
      checkDashboard(browser, siteUrl, options),
      checkMethodology(browser, siteUrl, options),
      checkDataAge(siteUrl, options),
    ]));
  }
  return [...new Set(results.flat().map(toLine))].slice(0, MAX_PROBLEMS);
}

/** Checks the site up to attempts times, and returns the last list of problems. */
async function checkSiteWithRetries(browser, siteUrl, { attempts = 3, pauseMs = 30000, ...options } = {}) {
  const problems = await checkSite(browser, siteUrl, options);
  if (!problems.length || attempts <= 1) return problems;
  await new Promise(resolve => setTimeout(resolve, pauseMs));
  return checkSiteWithRetries(browser, siteUrl, { attempts: attempts - 1, pauseMs, ...options });
}

module.exports = { LIVE_URL, checkSite, checkSiteWithRetries, openBrowser };
