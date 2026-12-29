const assert = require('node:assert/strict');
const test = require('node:test');
const { BODY, updateAlert } = require('../scripts/alert-pending-reports.js');

function fakeGh(openIssues) {
  const calls = [];
  const run = (...args) => {
    calls.push(args);
    return args[1] === 'list' ? JSON.stringify(openIssues) : '';
  };
  return { calls, run };
}

test('opens one assigned issue', () => {
  const { calls, run } = fakeGh([]);
  assert.equal(updateAlert(2, 'owner', run), 'opened');
  const create = calls.find(args => args[0] === 'issue' && args[1] === 'create');
  assert.equal(create[create.indexOf('--title') + 1], 'Community reports are waiting for review');
  assert.equal(create[create.indexOf('--assignee') + 1], 'owner');
});

test('leaves an open issue alone while reports are still waiting', () => {
  const { calls, run } = fakeGh([{ number: 7, body: BODY }]);
  assert.equal(updateAlert(3, 'owner', run), 'unchanged');
  assert.equal(calls.length, 1);
});

test('closes the issue when nothing is waiting', () => {
  const { calls, run } = fakeGh([{ number: 7, body: BODY }]);
  assert.equal(updateAlert(0, 'owner', run), 'closed');
  assert.deepEqual(calls[1].slice(0, 3), ['issue', 'close', '7']);
});

test('does nothing when nothing is waiting and no issue is open', () => {
  const { calls, run } = fakeGh([]);
  assert.equal(updateAlert(0, 'owner', run), 'unchanged');
  assert.equal(calls.length, 1);
});

test('fails instead of closing the issue when the count is missing', () => {
  const { calls, run } = fakeGh([{ number: 7, body: BODY }]);
  assert.throws(() => updateAlert(undefined, 'owner', run), /Deploy the Worker/);
  assert.equal(calls.length, 0);
});
