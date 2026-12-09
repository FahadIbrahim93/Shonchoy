import assert from 'node:assert/strict';
import test from 'node:test';
import { errorMessage, isCancelEndState } from '../services/ledgerErrors.ts';

test('a dropped ledger response never claims the write was not saved', () => {
  const en = errorMessage({ code: 'shonchoy/server-unavailable' }, 'en');
  const bn = errorMessage({ code: 'shonchoy/server-unavailable' }, 'bn');
  assert.match(en, /Couldn't confirm the request/);
  assert.match(en, /Retry is safe/);
  assert.doesNotMatch(en, /Nothing was saved/);
  assert.match(bn, /নিশ্চিত করা যায়নি/);
});

test('an already-cancelled invoice ends a retried cancel instead of erroring', () => {
  assert.equal(isCancelEndState({ code: 'shonchoy/invoice-cancelled' }), true);
  assert.equal(isCancelEndState(new Error('boom')), false);
  assert.equal(isCancelEndState({ code: 'shonchoy/key-conflict' }), false);
  assert.equal(isCancelEndState(null), false);
});
