import test from 'node:test';
import assert from 'node:assert/strict';
import { checkShopInvariants } from '../domain/invariants.ts';

test('checkShopInvariants accepts a consistent synthetic shop', () => {
  const findings = checkShopInvariants({
    ownerId: 'owner-a',
    invoiceCounter: 1,
    invoices: [
      {
        id: 'inv-1',
        invoiceNumber: 'INV-2026-1001',
        items: [{ quantity: 2, price: 100 }],
        subtotal: 200,
        vat: 0,
        vatRate: 0,
        total: 200,
        amountPaid: 50,
        paid: false,
      },
    ],
    payments: [{ id: 'pay-1', invoiceId: 'inv-1', amount: 50 }],
    items: [{ id: 'itm-1', sku: 'SKU-1', quantity: 3 }],
    movements: [
      { id: 'mov-1', itemId: 'itm-1', to: 5, createdAt: 1 },
      { id: 'mov-2', itemId: 'itm-1', to: 3, createdAt: 2 },
    ],
  });
  assert.deepEqual(findings, []);
});

test('checkShopInvariants reports total, receipt, counter and stock problems', () => {
  const findings = checkShopInvariants({
    ownerId: 'owner-b',
    invoiceCounter: 1,
    invoices: [
      {
        id: 'inv-2',
        invoiceNumber: 'INV-2026-1005',
        items: [{ quantity: 1, price: 100 }],
        total: 999,
        amountPaid: 1200,
        paid: false,
      },
    ],
    payments: [{ id: 'pay-2', invoiceId: 'inv-2', amount: 50 }],
    items: [
      { id: 'itm-2', sku: 'SKU-2', quantity: -1 },
      { id: 'itm-3', sku: 'SKU-3', quantity: 2 },
    ],
    movements: [{ id: 'mov-3', itemId: 'itm-3', to: 4, createdAt: 1 }],
  });
  const codes = findings.map((f) => f.code).sort();
  assert.deepEqual(
    codes,
    [
      'counter-behind',
      'invoice-total-mismatch',
      'movement-quantity-mismatch',
      'negative-stock',
      'overpayment',
      'receipt-sum-mismatch',
    ].sort()
  );
});
