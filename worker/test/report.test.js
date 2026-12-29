import assert from 'node:assert/strict';
import test from 'node:test';
import { InvalidReport, parseReport } from '../src/report.js';

const valid = (changes = {}) => ({
  geojson: { type: 'Point', coordinates: [-94.51, 37.08] },
  submission_type: 'problem',
  mode: 'pedestrian',
  ...changes,
});
const rejects = (changes, pattern) => assert.throws(
  () => parseReport(valid(changes)),
  err => err instanceof InvalidReport && pattern.test(err.message),
);

test('keeps known fields and drops the rest', () => {
  const report = parseReport(valid({ status: 'approved', id: 7, created_at: 'x', description: '  Fast cars ', followup: true }));
  assert.deepEqual(report, {
    geojson: '{"type":"Point","coordinates":[-94.51,37.08]}',
    submission_type: 'problem', mode: 'pedestrian', issues: '[]', description: 'Fast cars',
    frequency: null, severity: null, name: null, email: null, followup: 1,
  });
});

test('accepts lines and single-ring polygons', () => {
  const ring = [[-94.5, 37], [-94.4, 37], [-94.4, 37.1], [-94.5, 37]];
  assert.match(parseReport(valid({ geojson: { type: 'LineString', coordinates: ring.slice(0, 2) } })).geojson, /LineString/);
  assert.match(parseReport(valid({ geojson: { type: 'Polygon', coordinates: [ring] } })).geojson, /Polygon/);
});

test('rejects bad locations', () => {
  const at = (type, coordinates) => ({ geojson: { type, coordinates } });
  rejects({ geojson: null }, /location/);
  rejects(at('Point'), /location/);
  rejects(at('Point', ['-94.5', '37']), /location/);
  rejects(at('Point', [-94.5]), /location/);
  rejects(at('Point', [-90, 38]), /Joplin area/);
  rejects(at('LineString', [[-94.5, 37]]), /location/);
  rejects(at('Polygon', [[], []]), /location/);
  rejects(at('MultiPolygon', []), /location/);
  rejects(at('LineString', Array(501).fill([-94.5, 37])), /simpler/);
});

test('rejects unknown choices, long text, and bad emails', () => {
  rejects({ submission_type: undefined }, /submission type/);
  rejects({ mode: 'car' }, /mode/);
  rejects({ severity: 'extreme' }, /severity/);
  rejects({ issues: ['made-up'] }, /issues/);
  rejects({ issues: 'speeding' }, /issues/);
  rejects({ issues: Array(10).fill('speeding') }, /issues/);
  rejects({ description: 'x'.repeat(2001) }, /2000/);
  rejects({ description: { a: 1 } }, /text/);
  rejects({ email: 'nope' }, /email/);
  for (const input of [null, [], 'text']) assert.throws(() => parseReport(input), InvalidReport);
});

test('removes control and text-direction characters but keeps line breaks', () => {
  assert.equal(parseReport(valid({ description: 'a\u001b[2J\u0007\u009b\u202eb\nc' })).description, 'a[2Jb\nc');
});
