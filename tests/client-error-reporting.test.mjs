import test from 'node:test';
import assert from 'node:assert/strict';
import { createClientErrorReporter, describeError } from '../services/errorReporting.ts';

test('describeError handles errors, error-like objects and plain values', () => {
  const e = new RangeError('bad');
  assert.equal(describeError(e).name, 'RangeError');
  assert.deepEqual(describeError({ name: 'FirebaseError', message: 'denied' }), {
    name: 'FirebaseError',
    message: 'denied',
    stack: undefined,
  });
  assert.equal(describeError('text').message, 'text');
  assert.equal(describeError(undefined).message, 'Non-error value thrown');
});

test('reports go to the API path, are deduplicated and capped per page', () => {
  const sent = [];
  const report = createClientErrorReporter({
    send: (url, body) => sent.push({ url, body: JSON.parse(body) }),
    path: () => '/invoices',
    max: 3,
  });
  assert.equal(report(new Error('a'), 'react'), true);
  assert.equal(report(new Error('a'), 'react'), false, 'duplicate');
  assert.equal(report(new Error('b')), true);
  assert.equal(report(new Error('c')), true);
  assert.equal(report(new Error('d')), false, 'cap reached');
  assert.equal(sent.length, 3);
  assert.equal(sent[0].url, '/api/v1/client-errors');
  assert.deepEqual(Object.keys(sent[0].body).sort(), ['kind', 'message', 'name', 'release', 'stack', 'url']);
  assert.equal(sent[0].body.kind, 'react');
  assert.equal(sent[0].body.url, '/invoices');
  assert.equal(sent[0].body.release, 'dev');
});

test('long messages and stacks are truncated before sending', () => {
  const sent = [];
  const report = createClientErrorReporter({ send: (_u, b) => sent.push(JSON.parse(b)), path: () => '/' });
  const err = new Error('m'.repeat(2000));
  err.stack = 's'.repeat(10000);
  report(err);
  assert.equal(sent[0].message.length, 500);
  assert.equal(sent[0].stack.length, 4000);
});
