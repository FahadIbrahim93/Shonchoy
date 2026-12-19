import test from 'node:test';
import assert from 'node:assert/strict';
import { restoreLedger, RestoreConflict } from '../server/restoreLedger.ts';

function backup(itemCount) {
  return {
    version: 2,
    businessProfile: { uid: 'owner-a' },
    exportedAt: '2026-01-01T00:00:00.000Z',
    items: Array.from({ length: itemCount }, (_, index) => ({
      id: `itm-${index}`,
      name: `Item ${index}`,
      sku: `SKU-${index}`,
      category: 'General',
      quantity: 1,
      price: 100,
      lowStockThreshold: 1,
      updatedAt: '2026-01-01T00:00:00.000Z',
    })),
    customers: [],
    invoices: [],
    payments: [],
    creditNotes: [],
  };
}

test('restore refuses a backup that would exceed the 500-write transaction limit', async () => {
  let touched = false;
  const db = {
    doc: () => {
      touched = true;
      throw new Error('db.doc must not be called for an oversized restore');
    },
    runTransaction: () => {
      touched = true;
      throw new Error('runTransaction must not be called for an oversized restore');
    },
  };

  await assert.rejects(
    restoreLedger(db, 'owner-a', backup(250)),
    (error) =>
      error instanceof RestoreConflict &&
      /500-write transaction limit/.test(error.message)
  );
  assert.equal(touched, false);
});

// Each item costs two writes (the item and its opening movement) and the
// counter one, plus the restore receipt and the restore audit event.
// 248 items = 496 + 1 + 2 = 499 writes; 249 items = 498 + 1 + 2 = 501.
test('restore at the limit still reaches the Firestore transaction', async () => {
  const db = {
    doc: () => ({}),
    runTransaction: () => {
      throw new Error('REACHED_TRANSACTION');
    },
  };

  await assert.rejects(
    restoreLedger(db, 'owner-a', backup(248)),
    /REACHED_TRANSACTION/
  );
});

test('restore counts the audit event toward the 500-write transaction limit', async () => {
  let touched = false;
  const db = {
    doc: () => {
      touched = true;
      throw new Error('db.doc must not be called for an oversized restore');
    },
    runTransaction: () => {
      touched = true;
      throw new Error('runTransaction must not be called for an oversized restore');
    },
  };

  await assert.rejects(
    restoreLedger(db, 'owner-a', backup(249)),
    (error) =>
      error instanceof RestoreConflict &&
      /needs 501 writes, above Firestore's 500-write transaction limit/.test(error.message)
  );
  assert.equal(touched, false);
});


function validFinancialBackup() {
  const date = '2026-12-11T00:00:00.000Z';
  return {
    version: 2,
    businessProfile: { uid: 'owner-a' },
    exportedAt: date,
    items: [{
      id: 'itm-1', name: 'Rice', sku: 'RICE', category: 'Grocery',
      quantity: 5, price: 100, lowStockThreshold: 1, updatedAt: date,
    }],
    customers: [{
      id: 'cus-1', name: 'Buyer', phone: '', currentAddress: '',
      addressHistory: [], createdAt: date, updatedAt: date,
    }],
    invoices: [{
      id: 'inv-1', invoiceNumber: 'INV-2026-1001', customerId: 'cus-1',
      customerName: 'Buyer', customerPhone: '', customerAddress: '',
      items: [{ itemId: 'itm-1', name: 'Rice', sku: 'RICE', quantity: 2, price: 100 }],
      subtotal: 200, vatRate: 0, vat: 0, total: 200,
      paid: true, amountPaid: 200, paymentMethod: 'cash', createdAt: date,
    }],
    payments: [{
      id: 'pay-1', invoiceId: 'inv-1', invoiceNumber: 'INV-2026-1001',
      customerName: 'Buyer', method: 'cash', transactionId: 'PAY-1',
      amount: 200, status: 'completed', createdAt: date,
    }],
    creditNotes: [],
  };
}

async function assertRejectedBeforeFirestore(raw, pattern) {
  let touched = false;
  const db = {
    doc() { touched = true; throw new Error('Firestore must not be touched for an invalid backup'); },
    runTransaction() { touched = true; throw new Error('Firestore must not be touched for an invalid backup'); },
  };
  await assert.rejects(
    restoreLedger(db, 'owner-a', raw),
    (error) => error instanceof RestoreConflict && pattern.test(error.message)
  );
  assert.equal(touched, false, 'validation must finish before any Firestore access');
}

test('restore rejects invoice totals that do not recompute from line items', async () => {
  const raw = validFinancialBackup();
  raw.invoices[0].total = 201;
  await assertRejectedBeforeFirestore(raw, /totals do not match/);
});

test('restore rejects a completed-receipt sum that differs from amountPaid', async () => {
  const raw = validFinancialBackup();
  raw.invoices[0].amountPaid = 150;
  await assertRejectedBeforeFirestore(raw, /completed receipts exceed its recorded collected amount/);
});

test('restore rejects orphan inventory and customer references', async () => {
  const missingItem = validFinancialBackup();
  missingItem.invoices[0].items[0].itemId = 'missing-item';
  await assertRejectedBeforeFirestore(missingItem, /missing inventory item/);

  const missingCustomer = validFinancialBackup();
  missingCustomer.invoices[0].customerId = 'missing-customer';
  await assertRejectedBeforeFirestore(missingCustomer, /missing customer/);
});

test('restore rejects duplicate invoice business numbers', async () => {
  const raw = validFinancialBackup();
  raw.invoices.push({
    ...structuredClone(raw.invoices[0]),
    id: 'inv-2',
    paid: false,
    amountPaid: 0,
  });
  raw.payments = raw.payments.map((payment) => payment);
  await assertRejectedBeforeFirestore(raw, /duplicate or empty invoice numbers/);
});

test('restore rejects credit notes that do not match a cancelled invoice', async () => {
  const raw = validFinancialBackup();
  raw.invoices[0].cancelled = true;
  raw.invoices[0].creditNoteNumber = 'CN-1001';
  raw.creditNotes.push({
    id: 'cn-1',
    number: 'CN-1001',
    invoiceId: 'inv-1',
    invoiceNumber: 'INV-2026-1001',
    customerName: 'Buyer',
    total: 200,
    collected: 150,
    refundMethod: 'cash',
    createdAt: raw.exportedAt,
  });
  await assertRejectedBeforeFirestore(raw, /amounts do not match its invoice/);
});


test('restore rejects a legacy paid flag that conflicts with partial receipt history before Firestore writes', async () => {
  const raw = validFinancialBackup();
  delete raw.invoices[0].amountPaid;
  raw.invoices[0].paid = true;
  raw.payments[0].amount = 50;
  await assertRejectedBeforeFirestore(raw, /paid status does not match its receipts/);
});
