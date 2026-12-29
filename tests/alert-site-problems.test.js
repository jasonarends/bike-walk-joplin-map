const assert = require('node:assert/strict');
const test = require('node:test');
const { readProblems, updateAlert } = require('../scripts/alert-site-problems.js');

const CONTEXT = { owner: 'owner', runUrl: 'https://example.com/run' };

function fakeGh(openIssues) {
  const calls = [];
  const run = (...args) => {
    calls.push(args);
    return args[1] === 'list' ? JSON.stringify(openIssues) : '';
  };
  return { calls, run };
}

const bodyOf = args => args[args.indexOf('--body') + 1];

test('opens one assigned issue that lists the problems', () => {
  const { calls, run } = fakeGh([]);
  assert.equal(updateAlert(['Map: broken', 'Data: old'], CONTEXT, run), 'opened');
  const create = calls.at(-1);
  assert.equal(create[create.indexOf('--assignee') + 1], 'owner');
  assert.match(bodyOf(create), /Map: broken\nData: old/);
});

test('updates the open issue when the problems change', () => {
  const { calls, run } = fakeGh([{ number: 7, body: 'yesterday' }]);
  assert.equal(updateAlert(['Map: broken'], CONTEXT, run), 'updated');
  assert.deepEqual(calls.at(-1).slice(0, 3), ['issue', 'edit', '7']);
});

test('closes the issue when the site works', () => {
  const { calls, run } = fakeGh([{ number: 7, body: 'yesterday' }]);
  assert.equal(updateAlert([], CONTEXT, run), 'closed');
  assert.deepEqual(calls.at(-1).slice(0, 3), ['issue', 'close', '7']);
});

test('text from a broken page can’t leave the code block', () => {
  const { calls, run } = fakeGh([]);
  updateAlert(['Map: ```\n@someone'], CONTEXT, run);
  assert.equal(bodyOf(calls.at(-1)).match(/```/g).length, 2);
});

test('a check that reported nothing counts as a problem', () => {
  assert.equal(readProblems('').length, 1);
  assert.deepEqual(readProblems('[]'), []);
});
