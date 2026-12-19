import test from 'node:test';
import assert from 'node:assert/strict';
import { planStockCount } from '../domain/stockCount.ts';
import { errorMessage } from '../services/ledgerErrors.ts';

test('stock count plan sends the quantity captured when the form opened', () => {
  assert.deepEqual(planStockCount({ openedQuantity: 10, countedQuantity: 12 }), {
    send: true,
    expectedFrom: 10,
    quantity: 12,
  });
});

test('stock count plan skips when the owner did not change the shown quantity', () => {
  assert.deepEqual(planStockCount({ openedQuantity: 10, countedQuantity: 10 }), { send: false });
  assert.deepEqual(planStockCount({ openedQuantity: 0, countedQuantity: 0 }), { send: false });
});

test('stock count plan refuses to guess when the opened quantity is missing', () => {
  for (const openedQuantity of [undefined, NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(
      () => planStockCount({ openedQuantity, countedQuantity: 5 }),
      (err) => err.code === 'shonchoy/stock-count-missing-opened'
    );
  }
});

test('stock count plan clamps to whole non-negative quantities like the store', () => {
  assert.deepEqual(planStockCount({ openedQuantity: 3.7, countedQuantity: -2 }), {
    send: true,
    expectedFrom: 3,
    quantity: 0,
  });
});

test('stock conflict message asks the owner to recount, in English and Bangla', () => {
  const err = Object.assign(new Error('Stock changed since this count (expected 10, found 7).'), {
    code: 'shonchoy/stock-conflict',
    status: 409,
  });
  assert.match(errorMessage(err, 'en'), /count again/i);
  assert.match(errorMessage(err, 'en'), /Nothing was changed/);
  assert.match(errorMessage(err, 'bn'), /আবার গণনা/);
  const missing = Object.assign(new Error('x'), { code: 'shonchoy/stock-count-missing-opened' });
  assert.match(errorMessage(missing, 'bn'), /আবার গণনা/);
});
