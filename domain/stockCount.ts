/**
 * Stock-count compare-and-set (client side).
 *
 * `expectedFrom` must be the quantity the owner saw when the edit form (or
 * the +/- / quick-restock control) opened, never a value re-read at save time.
 * The server compares it with the stored quantity and returns 409
 * `shonchoy/stock-conflict` if a sale or another change landed in between.
 */

export type StockCountPlan =
  | { send: false }
  | { send: true; expectedFrom: number; quantity: number };

function wholeNonNegative(value: unknown): number | undefined {
  const n = Number(value);
  if (value === undefined || value === null || value === '' || !Number.isFinite(n)) {
    return undefined;
  }
  return Math.min(10_000_000, Math.max(0, Math.trunc(n)));
}

export function planStockCount(input: {
  /** Quantity shown when the form/control opened. */
  openedQuantity: number | undefined;
  /** Quantity the owner wants to save. */
  countedQuantity: number;
}): StockCountPlan {
  const expectedFrom = wholeNonNegative(input.openedQuantity);
  if (expectedFrom === undefined) {
    // Fail closed: guessing the expected value would defeat the check.
    throw Object.assign(
      new Error(
        'Stock count is missing the quantity shown when it was opened. Close and reopen the item, then count again.'
      ),
      { code: 'shonchoy/stock-count-missing-opened', status: 400 }
    );
  }
  const quantity = wholeNonNegative(input.countedQuantity) ?? 0;
  // The owner did not change the shown quantity (e.g. a metadata-only edit):
  // nothing to count, so a sale made in between is left alone.
  if (quantity === expectedFrom) return { send: false };
  // Always send the quantity the form opened with, so a sale in between
  // makes the server return 409 instead of being overwritten.
  return { send: true, expectedFrom, quantity };
}
