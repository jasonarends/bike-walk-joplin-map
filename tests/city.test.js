const test = require('node:test');
const assert = require('node:assert/strict');
const City = require('../city.js');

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
