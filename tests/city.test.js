const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const City = require('../city.js');

const CITIES = path.join(__dirname, '..', 'cities');
const readCity = id => JSON.parse(fs.readFileSync(path.join(CITIES, `${id}.json`), 'utf8'));

test('countiesLabel reads naturally for one, two or more counties', () => {
  assert.equal(City.countiesLabel({ counties: ['Boone'] }), 'Boone County');
  assert.equal(City.countiesLabel({ counties: ['Jasper', 'Newton'] }), 'Jasper and Newton counties');
  assert.equal(City.countiesLabel({ counties: ['Cass', 'Clay', 'Jackson'] }), 'Cass, Clay, and Jackson counties');
});

test('loadData reads the city’s own file and rejects an empty one', async t => {
  let features = [{}];
  const fetched = t.mock.method(globalThis, 'fetch', async () => ({ ok: true, json: async () => ({ features }) }));
  assert.equal((await City.loadData({ id: 'columbia' }, 'schools')).features.length, 1);
  assert.equal(fetched.mock.calls[0].arguments[0], 'data/columbia/schools.geojson');
  features = [];
  await assert.rejects(City.loadData({ id: 'columbia' }, 'schools'), /has no features/);
});

test('every city file can be chosen in the browser', () => {
  const files = fs.readdirSync(CITIES).map(file => path.basename(file, '.json'));
  assert.deepEqual(Object.keys(City.NAMES).sort(), files.sort(), 'Add each city file’s ID and name to NAMES in city.js');
  for (const [id, name] of Object.entries(City.NAMES)) assert.equal(name, readCity(id).name);
});

test('requestedId takes a city we have from the page address, and Joplin otherwise', () => {
  for (const search of ['?city=springfield', '?city=Springfield']) assert.equal(City.requestedId(search), 'springfield');
  for (const search of ['', '?city=', '?city=atlantis', '?city=../data/joplin', '?city=constructor']) {
    assert.equal(City.requestedId(search), 'joplin');
  }
});

test('the text in the pages matches the Joplin settings, so it doesn’t change as they load', () => {
  const words = City.words(readCity('joplin'));
  for (const file of ['index.html', 'dashboard.html', 'methodology.html']) {
    const html = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
    const spans = [...html.matchAll(/data-city="(\w+)">([^<]*)</g)];
    assert.ok(spans.length > 0);
    for (const [, key, text] of spans) assert.equal(text, words[key], `${file}: ${key}`);
  }
});

test('every city has text for each word', () => {
  for (const id of Object.keys(City.NAMES)) {
    for (const [key, text] of Object.entries(City.words(readCity(id)))) {
      assert.ok(text && !/undefined|NaN/.test(text), `${id}: ${key} is ${text}`);
    }
  }
});

test('words describes a city in one county', () => {
  const words = City.words(readCity('springfield'));
  assert.equal(words.anyCounty, 'Greene County');
  assert.match(words.damageDrop, /Greene County drop from 3,421 .* to 978 in 2024/);
});
