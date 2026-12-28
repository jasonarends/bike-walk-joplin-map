const test = require('node:test');
const assert = require('node:assert/strict');
const S = require('../crash-stats.js');

function crash(props, coords) {
  return {
    type: 'Feature',
    geometry: coords === null ? null : { type: 'Point', coordinates: coords || [-94.5, 37.08] },
    properties: { CITY: 'JOPLIN', COUNTY: 'JASPER', ACC_TYPE: 'Pedestrian', SEVERITY: 'Personal Injury',
      ACC_DATE: '2024-03-02', KILLED: 0, INJURED: 1, ...props },
  };
}

const fixture = [
  crash({}),
  crash({ SEVERITY: 'Fatal', KILLED: 1, INJURED: 0, ACC_DATE: '2023-06-01' }),
  crash({ COUNTY: 'NEWTON', ACC_TYPE: 'Pedalcycle', ACC_DATE: '2024-07-04' }),
  crash({ SEVERITY: 'Property Damage', INJURED: 0, ACC_DATE: '2023-01-10' }, null),
  crash({ CITY: 'CARTHAGE', ACC_DATE: '2022-05-05' }),
  crash({ CITY: 'CARTHAGE', COUNTY: 'NEWTON', ACC_DATE: '2022-05-06' }),
];

test('scopes separates the city of Joplin in both counties from Jasper County', () => {
  const { city, jasper } = S.scopes(fixture);
  assert.equal(city.length, 4);
  assert.equal(jasper.length, 4);
  assert.ok(city.some(f => f.properties.COUNTY === 'NEWTON'));
  assert.ok(!jasper.some(f => f.properties.COUNTY === 'NEWTON'));
});

test('summarize counts every crash including those without GPS', () => {
  const s = S.summarize(S.scopes(fixture).city);
  assert.equal(s.crashes, 4);
  assert.equal(s.unplaced, 1);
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
  const r = S.injuryFatalByYear(S.scopes(fixture).city);
  assert.deepEqual(r.years, ['2023', '2024']);
  assert.deepEqual(r.fatal, [1, 0]);
  assert.deepEqual(r.injury, [0, 2]);
});

test('injuryFatalByYear returns empty arrays for no data', () => {
  assert.deepEqual(S.injuryFatalByYear([]), { years: [], fatal: [], injury: [] });
});

test('injuryFatalByMonth ignores property damage and bad dates', () => {
  const r = S.injuryFatalByMonth([...fixture, crash({ ACC_DATE: undefined })]);
  assert.equal(r.injury[2], 1);
  assert.equal(r.injury[6], 1);
  assert.equal(r.fatal[5], 1);
  assert.equal(r.injury[0], 0);
  assert.equal(r.injury.reduce((a, b) => a + b, 0) + r.fatal.reduce((a, b) => a + b, 0), 5);
});

test('modeByYear counts injury and fatal crashes by mode', () => {
  const r = S.modeByYear(S.scopes(fixture).city);
  assert.deepEqual(r.years, ['2023', '2024']);
  assert.deepEqual(r.pedestrian, [1, 1]);
  assert.deepEqual(r.bicycle, [0, 1]);
});

test('fatalShareByMode uses injury and fatal crashes as the base', () => {
  const r = S.fatalShareByMode(S.scopes(fixture).city);
  assert.equal(r.pedestrian.total, 2);
  assert.equal(r.pedestrian.fatal, 1);
  assert.equal(r.pedestrian.pct, 50);
  assert.equal(r.bicycle.pct, 0);
});

test('facilityGap measures only Joplin crashes with GPS of the requested types', () => {
  const rows = [
    crash({ ACC_TYPE: 'Pedalcycle' }, [-94.5, 37.08]),
    crash({ ACC_TYPE: 'Pedalcycle' }, [-94.6, 37.1]),
    crash({ ACC_TYPE: 'Pedalcycle' }, null),
    crash({ ACC_TYPE: 'Pedestrian' }, [-94.7, 37.2]),
    crash({ ACC_TYPE: 'Pedalcycle', CITY: 'CARTHAGE' }, [-94.3, 37.18]),
  ];
  const near = (lat, lon) => lon === -94.5;
  const r = S.facilityGap(rows, near, ['Pedalcycle']);
  assert.deepEqual(r, { measured: 2, noFacility: 1, pct: 50 });
  assert.equal(S.facilityGap(rows, near, ['Pedestrian', 'Pedalcycle']).measured, 3);
});

test('facilityGap returns a null percentage when nothing is measurable', () => {
  assert.deepEqual(S.facilityGap([], () => false, ['Pedalcycle']), { measured: 0, noFacility: 0, pct: null });
});

test('corridorCounts counts crashes without GPS and skips blank streets', () => {
  const rows = [
    crash({ ON_STREET: 'CST MAIN ST' }, null),
    crash({ ON_STREET: 'CST MAIN ST' }),
    crash({ ON_STREET: 'CST 7TH ST' }),
    crash({ ON_STREET: undefined }),
  ];
  const r = S.corridorCounts(rows, s => (s || '').replace('CST ', ''));
  assert.deepEqual(r, [['MAIN ST', 2], ['7TH ST', 1]]);
});

test('yearRange handles missing dates', () => {
  assert.deepEqual(S.yearRange([]), { first: null, last: null });
  assert.deepEqual(S.yearRange(fixture), { first: '2022', last: '2024' });
});
