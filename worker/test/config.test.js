import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('no placeholder is left in the deployed settings', () => {
  for (const path of ['../wrangler.jsonc', '../../reports.js']) {
    const text = readFileSync(new URL(path, import.meta.url), 'utf8');
    assert.ok(!text.includes('PENDING'), `Replace PENDING in ${path} with the value from the Cloudflare account`);
  }
});
