// VAT default 0% (A1): a new shop's Quick Sale and detailed invoice form send
// the shown total as expectedTotal; the stored server total equals it, and a
// stale total (e.g. the old 5% quote) is refused with 409 and writes nothing.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openInvoiceForm } from '../services/invoiceRequestId.ts';
import {
  computeInvoiceTotals,
  DEFAULT_VAT_RATE,
  SERVER_SALE_VAT_RATE,
} from '../domain/invoiceMath.ts';
import { defaultUserProfileFields } from '../services/storeProfile.ts';
import { createAdminLedger, seedOwnerProfile, seedItem } from './admin-ledger-harness.mjs';
import { isLedgerError } from '../server/ledger/errors.ts';

const host = process.env.FIRESTORE_EMULATOR_HOST;
assert.match(host ?? '', /^127\.0\.0\.1:\d+$/, 'A disposable loopback emulator is required.');

const isTotalChanged = (err) =>
  isLedgerError(err) && err.code === 'shonchoy/quick-sale-total-changed' && err.status === 409;

test('VAT default 0%: Quick Sale and invoice form totals match the stored server total; stale totals are refused', async () => {
  const admin = createAdminLedger('vat-default');
  try {
    // A new shop, as created by ensureUserProfile: profile defaults only.
    const newShop = 'vatnew' + crypto.randomUUID();
    await seedOwnerProfile(admin.db, newShop);
    await admin.db.doc(`users/${newShop}`).set(defaultUserProfileFields(`${newShop}@example.test`), { merge: true });
    assert.equal((await admin.db.doc(`users/${newShop}`).get()).data().defaultVatRate, 0);
    const rice = await seedItem(admin.db, newShop, {
      name: 'Rice', sku: 'RICE', quantity: 50, price: 100.25, lowStockThreshold: 1,
    });

    const invoiceDoc = async (id) => (await admin.db.doc(`invoices/${id}`).get()).data();
    const countOwned = async (group, uid) =>
      (await admin.db.collection(group).where('ownerId', '==', uid).get()).size;

    // Quick Sale at 0%: the dialog quotes with the shared math at the server rate.
    const quickCart = [{ itemId: rice.id, quantity: 3, price: rice.price }];
    const quickQuote = computeInvoiceTotals(quickCart, SERVER_SALE_VAT_RATE);
    assert.equal(quickQuote.vat, 0);
    const quick = await admin.store.createSale(newShop, {
      customerName: 'Walk-in cash sale (Quick Sale)',
      items: quickCart.map(({ itemId, quantity }) => ({ itemId, quantity })),
      paid: true,
      paymentMethod: 'cash',
      requestId: openInvoiceForm().requestId,
      expectedTotal: quickQuote.total,
    });
    assert.equal(quick.total, quickQuote.total, 'Quick Sale at 0% must succeed with the shown total');
    const quickStored = await invoiceDoc(quick.invoiceId);
    assert.equal(quickStored.vatRate, 0);
    assert.equal(quickStored.vat, 0);
    assert.equal(quickStored.total, quickQuote.total);

    // Detailed invoice form at 0%: the form sends its shown total as expectedTotal.
    const formLines = [{ itemId: rice.id, quantity: 2, price: rice.price }];
    const formQuote = computeInvoiceTotals(formLines, SERVER_SALE_VAT_RATE);
    const form = await admin.store.createSale(newShop, {
      customerName: 'Form Buyer',
      items: formLines.map(({ itemId, quantity }) => ({ itemId, quantity })),
      paid: false,
      requestId: openInvoiceForm().requestId,
      expectedTotal: formQuote.total,
    });
    const formStored = await invoiceDoc(form.invoiceId);
    assert.equal(formStored.total, formQuote.total, 'invoice form total must equal the stored server total');
    assert.equal(formStored.subtotal, formQuote.subtotal);
    assert.equal(formStored.vatRate, DEFAULT_VAT_RATE);
    assert.equal(formStored.vat, 0);

    // A stale total (for example the old 5% quote) is refused and writes nothing.
    const invoicesBefore = await countOwned('invoices', newShop);
    const staleFivePercent = computeInvoiceTotals(formLines, 5).total;
    assert.notEqual(staleFivePercent, formQuote.total);
    await assert.rejects(
      () => admin.store.createSale(newShop, {
        customerName: 'Stale Buyer',
        items: formLines.map(({ itemId, quantity }) => ({ itemId, quantity })),
        paid: false,
        requestId: openInvoiceForm().requestId,
        expectedTotal: staleFivePercent,
      }),
      isTotalChanged,
    );
    assert.equal(await countOwned('invoices', newShop), invoicesBefore, 'a refused total check must write nothing');

    // An existing shop that saved 5% in Settings keeps that saved value, and the
    // server still stores VAT 0 at launch, so the form's 0% quote succeeds.
    const oldShop = 'vatfive' + crypto.randomUUID();
    await seedOwnerProfile(admin.db, oldShop);
    await admin.db.doc(`users/${oldShop}`).update({ defaultVatRate: 5 });
    const oil = await seedItem(admin.db, oldShop, {
      name: 'Oil', sku: 'OIL', quantity: 10, price: 250.5, lowStockThreshold: 1,
    });
    const oldLines = [{ itemId: oil.id, quantity: 1, price: oil.price }];
    const oldQuote = computeInvoiceTotals(oldLines, SERVER_SALE_VAT_RATE);
    const oldSale = await admin.store.createSale(oldShop, {
      customerName: 'Existing Shop Buyer',
      items: oldLines.map(({ itemId, quantity }) => ({ itemId, quantity })),
      paid: false,
      requestId: openInvoiceForm().requestId,
      expectedTotal: oldQuote.total,
    });
    const oldStored = await invoiceDoc(oldSale.invoiceId);
    assert.equal(oldStored.vatRate, 0);
    assert.equal(oldStored.total, oldQuote.total);
    assert.equal((await admin.db.doc(`users/${oldShop}`).get()).data().defaultVatRate, 5, 'saved Settings rate is kept');
    await assert.rejects(
      () => admin.store.createSale(oldShop, {
        customerName: 'Existing Shop Stale Buyer',
        items: oldLines.map(({ itemId, quantity }) => ({ itemId, quantity })),
        paid: false,
        requestId: openInvoiceForm().requestId,
        expectedTotal: computeInvoiceTotals(oldLines, 5).total,
      }),
      isTotalChanged,
    );
    assert.equal(await countOwned('invoices', oldShop), 1);
  } finally {
    await admin.dispose();
  }
});
