const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const S = require('../crash-stats.js');

function crash(props, coords) {
  return {
    type: 'Feature',
    geometry: coords === null ? null : { type: 'Point', coordinates: coords || [-94.5, 37.08] },
    properties: { inCity: true, county: 'Jasper', mode: 'pedestrian', severity: 'injury',
      date: '2024-03-02', killed: 0, injured: 1, ...props },
  };
}

const joplin = { comparisonCounty: 'Jasper' };

const fixture = [
  crash({}),
  crash({ severity: 'fatal', killed: 1, injured: 0, date: '2023-06-01' }),
  crash({ county: 'Newton', mode: 'bicycle', date: '2024-07-04' }),
  crash({ severity: 'property_damage', injured: 0, date: '2023-01-10' }, null),
  crash({ inCity: false, date: '2022-05-05' }),
  crash({ inCity: false, county: 'Newton', date: '2022-05-06' }),
];

test('scopes separates the city of Joplin in both counties from Jasper County', () => {
  const { city, county } = S.scopes(fixture, joplin);
  assert.equal(city.length, 4);
  assert.equal(county.length, 4);
  assert.ok(city.some(f => f.properties.county === 'Newton'));
  assert.ok(!county.some(f => f.properties.county === 'Newton'));
});

test('summarize counts every crash including those without GPS', () => {
  const s = S.summarize(S.scopes(fixture, joplin).city);
  assert.equal(s.crashes, 4);
  assert.equal(s.killed, 1);
  assert.equal(s.injured, 2);
  assert.equal(s.fatalCrashes, 1);
  assert.equal(s.injuryOrFatal, 3);
  assert.equal(s.pedestrian, 3);
  assert.equal(s.bicycle, 1);
});

test('hasPoint and placed reject null geometry and non-numeric coordinates', () => {
  assert.equal(S.hasPoint(crash({}, null)), false);
  assert.equal(S.hasPoint(crash({}, [null, null])), false);
  assert.equal(S.hasPoint(crash({})), true);
  assert.equal(S.placed(fixture).length, 5);
  assert.equal(S.unplacedCount(fixture), 1);
});

test('injuryFatalByYear excludes property-damage crashes and fills empty years', () => {
  const r = S.injuryFatalByYear(S.scopes(fixture, joplin).city);
  assert.deepEqual(r.years, ['2023', '2024']);
  assert.deepEqual(r.fatal, [1, 0]);
  assert.deepEqual(r.injury, [0, 2]);
});

test('injuryFatalByYear returns empty arrays for no data', () => {
  assert.deepEqual(S.injuryFatalByYear([]), { years: [], fatal: [], injury: [] });
});

test('injuryFatalByMonth ignores property damage', () => {
  const r = S.injuryFatalByMonth(fixture);
  assert.equal(r.injury[2], 1);
  assert.equal(r.injury[6], 1);
  assert.equal(r.fatal[5], 1);
  assert.equal(r.injury[0], 0);
  assert.equal(r.injury.reduce((a, b) => a + b, 0) + r.fatal.reduce((a, b) => a + b, 0), 5);
});

test('modeByYear counts injury and fatal crashes by mode', () => {
  const r = S.modeByYear(S.scopes(fixture, joplin).city);
  assert.deepEqual(r.years, ['2023', '2024']);
  assert.deepEqual(r.pedestrian, [1, 1]);
  assert.deepEqual(r.bicycle, [0, 1]);
});

test('fatalShareByMode uses injury and fatal crashes as the base', () => {
  const r = S.fatalShareByMode(S.scopes(fixture, joplin).city);
  assert.equal(r.pedestrian.total, 2);
  assert.equal(r.pedestrian.fatal, 1);
  assert.equal(r.pedestrian.pct, 50);
  assert.equal(r.bicycle.pct, 0);
});

const bikeAt = (meters, props) => crash({ mode: 'bicycle', ...props }, [-94.5, 37 + meters / 111320]);
const GROUPING = { radiusM: 250, minimum: 3 };

test('groupNearby puts each crash in one group, largest first, and leaves out small groups', () => {
  const large = [2000, 2100, 2200, 2300].map(m => bikeAt(m));
  const small = [0, 200, 400].map(m => bikeAt(m));
  const rows = [...small, ...large, bikeAt(9000), bikeAt(9100), crash({ mode: 'bicycle' }, null)];
  const groups = S.groupNearby(rows, GROUPING);
  assert.deepEqual(groups.map(g => g.length), [4, 3]);
  assert.equal(new Set(groups.flat()).size, 7);
  assert.equal(groups[1][0], small[1], 'the crash in the middle comes first');
  assert.deepEqual(S.groupNearby([], GROUPING), []);
});

test('placesToLook ignores pedestrian crashes and places where half or more are near a lane', () => {
  const rows = [0, 100, 200, 220].map(m => bikeAt(m));
  const latOf = m => 37 + m / 111320;
  assert.equal(S.placesToLook(rows, () => false, GROUPING).length, 1);
  assert.equal(S.placesToLook(rows, lat => lat < latOf(50), GROUPING).length, 1);
  assert.equal(S.placesToLook(rows, lat => lat < latOf(150), GROUPING).length, 0);
  assert.equal(S.placesToLook(rows.map(f => crash({}, f.geometry.coordinates)), () => false, GROUPING).length, 0);
});

test('countBy counts crashes without GPS, puts the most common first and skips blanks', () => {
  const rows = [
    crash({ street: '7TH ST' }), crash({ street: 'MAIN ST' }, null), crash({ street: 'MAIN ST' }), crash({ street: null }),
  ];
  assert.deepEqual(S.countBy(rows, 'street'), [['MAIN ST', 2], ['7TH ST', 1]]);
});

test('factorPercent leaves unknown answers out of the base', () => {
  const rows = ['yes', 'no', 'no', 'unknown'].map(speeding => crash({ speeding }));
  assert.equal(S.factorPercent(rows, 'speeding'), 33.3);
  assert.equal(S.factorPercent([crash({ speeding: 'unknown' })], 'speeding'), 0);
});

test('every light value in the data has a label', () => {
  const { features } = JSON.parse(readFileSync(`${__dirname}/../data/joplin/crashes.geojson`));
  features.forEach(f => assert.ok(S.lightLabel(f.properties.light), f.properties.light));
});

test('placeLabel names the streets it knows', () => {
  assert.equal(S.placeLabel(crash({ street: 'MAIN ST', crossStreet: '7TH ST' })), 'MAIN ST @ 7TH ST');
  assert.equal(S.placeLabel(crash({ street: 'MAIN ST', crossStreet: null })), 'MAIN ST');
  assert.equal(S.placeLabel(crash({ street: null, crossStreet: null })), 'Unknown location');
});

test('yearRange returns the first and last year, or nulls without crashes', () => {
  assert.deepEqual(S.yearRange([]), { first: null, last: null });
  assert.deepEqual(S.yearRange(fixture), { first: '2022', last: '2024' });
});
