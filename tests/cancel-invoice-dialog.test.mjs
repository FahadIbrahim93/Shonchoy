import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';

// Stub the ledger API and Firebase so cancelInvoiceAtomic can run its server
// path here and we can read the exact body it would POST.
registerHooks({
  resolve(spec, ctx, next) {
    if (['firebase/firestore', 'firebase/auth', './firebase'].includes(spec))
      return { url: new URL('./store-fixture.mjs', import.meta.url).href, shortCircuit: true };
    if (spec === './ledgerApi.ts' && /invoiceWrites\.ts$/.test(ctx.parentURL || ''))
      return { url: 'shonchoy-test:ledger-api-stub', shortCircuit: true };
    return next(spec, ctx);
  },
  load(url, ctx, next) {
    if (url === 'shonchoy-test:ledger-api-stub')
      return {
        format: 'module',
        shortCircuit: true,
        source:
          'export const ledgerApi = { cancelInvoice: async (invoiceId, body) => { globalThis.__cancelCalls.push({ invoiceId, body }); return { invoiceId, creditNoteId: "cn-test", creditNoteNumber: "CN-1001", replayed: false }; } };',
      };
    return next(url, ctx);
  },
});
import {
  buildCancelRequestBody,
  collectedOnInvoice,
  isRetryableCancelError,
  needsRefundMethod,
  validateCancelDialog,
} from '../services/cancelInvoiceDialog.ts';

const read = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const dialogSource = read('../components/CancelInvoiceDialog.tsx');
const invoicesSource = read('../components/InvoicesView.tsx');
const appSource = read('../App.tsx');
const storeSource = read('../services/invoiceWrites.ts');

test('cancel dialog: a reason of at least 3 characters is required', () => {
  for (const reason of ['', '  ', 'ab', ' ab ']) {
    assert.deepEqual(validateCancelDialog({ reason, refundMethod: 'cash', collected: 90 }), {
      ok: false,
      issue: 'reason-short',
    });
  }
  const ok = validateCancelDialog({ reason: '  Customer returned the rice ', refundMethod: 'bkash', collected: 90 });
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.body, { reason: 'Customer returned the rice', refundMethod: 'bkash' });
});

test('cancel dialog: a refund method must be chosen when money was collected', () => {
  assert.deepEqual(validateCancelDialog({ reason: 'Wrong item', refundMethod: '', collected: 90 }), {
    ok: false,
    issue: 'refund-method-required',
  });
  // Nothing collected: no refund to record, so no method is required or sent.
  const unpaid = validateCancelDialog({ reason: 'Duplicate invoice', refundMethod: '', collected: 0 });
  assert.equal(unpaid.ok, true);
  assert.deepEqual(unpaid.body, { reason: 'Duplicate invoice' });
  assert.equal(needsRefundMethod(0), false);
  assert.equal(needsRefundMethod(0.01), true);
});

test('cancel dialog: collected amount mirrors the server and counts recorded payments', () => {
  const invoice = { id: 'inv-1', total: 200, paid: false };
  assert.equal(collectedOnInvoice(invoice, []), 0);
  assert.equal(collectedOnInvoice({ ...invoice, amountPaid: 50 }, []), 50);
  assert.equal(collectedOnInvoice({ ...invoice, paid: true }, []), 200);
  assert.equal(collectedOnInvoice(invoice, [{ invoiceId: 'inv-1', amount: 40 }]), 40);
  assert.equal(collectedOnInvoice(invoice, [{ invoiceId: 'other', amount: 40 }]), 0);
});

test('cancel request body: reason, refund method and the dialog request id reach the server body', () => {
  assert.deepEqual(
    buildCancelRequestBody({ requestId: 'req-1', reason: 'Customer returned the rice', refundMethod: 'nagad' }),
    { requestId: 'req-1', reason: 'Customer returned the rice', refundMethod: 'nagad' }
  );
  assert.deepEqual(buildCancelRequestBody({ requestId: 'req-2', reason: '   ' }), { requestId: 'req-2' });
  assert.deepEqual(buildCancelRequestBody({ requestId: 'req-3', reason: 'x'.repeat(400) }).reason.length, 300);
  // The store sends only this body: the auto-picked refund method is gone.
  assert.match(storeSource, /buildCancelRequestBody\(/);
  assert.doesNotMatch(storeSource, /payments\.find\(\(p\) => p\.invoiceId === invoice\.id\)\?\.method/);
});

test('cancel dialog: opening the Ban button only opens the dialog; nothing is cancelled on that click', () => {
  assert.match(invoicesSource, /onClick=\{\(\) => onCancelInvoice\(inv\)\}/);
  assert.match(invoicesSource, /aria-label=\{`\$\{locale === 'bn' \? 'ইনভয়েস বাতিল করুন' : 'Cancel invoice'\} \$\{inv\.invoiceNumber\}`\}/);
  assert.match(appSource, /onCancelInvoice=\{setCancellingInvoice\}/);
  assert.match(appSource, /\{cancellingInvoice && \(\s*<CancelInvoiceDialog/);
  // The server cancel call is only reachable from the dialog's confirm.
  assert.match(appSource, /onConfirm=\{handleCancelInvoice\}/);
  const calls = appSource.match(/cancelInvoiceAtomic\(/g) ?? [];
  assert.equal(calls.length, 1);
});

test('cancel dialog: the credit note is issued only by the explicit confirm submit', () => {
  assert.match(dialogSource, /<form onSubmit=\{submit\}/);
  assert.match(dialogSource, /<button\s+type="submit"/);
  // "Keep invoice" and the X are plain buttons that close without confirming.
  assert.equal((dialogSource.match(/type="button"\s+onClick=\{dismiss\}/g) ?? []).length, 2);
  // One request id per dialog session, reused on Retry.
  assert.match(dialogSource, /const \[requestId\] = useState\(\(\) => crypto\.randomUUID\(\)\)/);
  assert.match(dialogSource, /onConfirm\(\{ \.\.\.result\.body, requestId \}\)/);
});

test('cancel dialog: accessible native modal (focus in, Escape closes without cancelling)', () => {
  assert.match(dialogSource, /<dialog/);
  assert.match(dialogSource, /element\.showModal\(\)/);
  assert.match(dialogSource, /reasonInput\.current\?\.focus\(\)/);
  assert.match(dialogSource, /aria-labelledby=\{titleId\}/);
  assert.match(dialogSource, /onCancel=\{\(event\) => \{\s*event\.preventDefault\(\);\s*dismiss\(\);/);
  assert.match(dialogSource, /role="alert"/);
});

test('cancel dialog: Bangla and English copy, with the approved Bangla cash label ক্যাশ', () => {
  assert.match(dialogSource, /methods: \{ cash: 'Cash', bkash: 'bKash', nagad: 'Nagad' \}/);
  assert.match(dialogSource, /methods: \{ cash: 'ক্যাশ', bkash: 'বিকাশ', nagad: 'নগদ' \}/);
  assert.doesNotMatch(dialogSource, /নগদ টাকা/);
  for (const key of ['title', 'reason', 'confirm', 'keep', 'retry']) {
    assert.equal((dialogSource.match(new RegExp(`\\n    ${key}: '`, 'g')) ?? []).length, 2, key);
  }
});

test('cancel dialog: only a connection failure offers Retry', () => {
  assert.equal(isRetryableCancelError({ code: 'shonchoy/server-unavailable', status: 503 }), true);
  assert.equal(isRetryableCancelError({ code: 'shonchoy/invoice-cancelled', status: 409 }), false);
});

test('cancel write: the chosen reason, refund method and dialog request id reach the server body', async () => {
  const previous = process.env.SHONCHOY_CLIENT_LEDGER;
  delete process.env.SHONCHOY_CLIENT_LEDGER; // server ledger path, as in the browser
  globalThis.__cancelCalls = [];
  try {
    const { cancelInvoiceAtomic } = await import('../services/invoiceWrites.ts');
    // The invoice was paid in cash at sale time; the owner refunded by Nagad.
    const invoice = {
      id: 'inv-syn-1', invoiceNumber: 'INV-2026-0001', customerName: 'Synthetic Buyer',
      total: 321, paid: true, amountPaid: 321, paymentMethod: 'cash',
    };
    const dialogRequestId = 'dialog-req-0001';
    await cancelInvoiceAtomic(invoice, [], {
      requestId: dialogRequestId,
      reason: 'Customer returned the rice',
      refundMethod: 'nagad',
    });
    assert.equal(globalThis.__cancelCalls.length, 1);
    assert.equal(globalThis.__cancelCalls[0].invoiceId, 'inv-syn-1');
    assert.deepEqual(globalThis.__cancelCalls[0].body, {
      requestId: dialogRequestId,
      reason: 'Customer returned the rice',
      refundMethod: 'nagad',
    });

    // Retry of the same dialog reuses the same request id.
    await cancelInvoiceAtomic(invoice, [], { requestId: dialogRequestId, reason: 'Customer returned the rice', refundMethod: 'nagad' });
    assert.equal(globalThis.__cancelCalls[1].body.requestId, dialogRequestId);

    // No refund method chosen: nothing is auto-picked from the invoice's payment method.
    await cancelInvoiceAtomic(invoice, [{ invoiceId: 'inv-syn-1', amount: 321, method: 'cash' }], {
      requestId: 'dialog-req-0002',
      reason: 'Duplicate invoice',
    });
    assert.deepEqual(globalThis.__cancelCalls[2].body, { requestId: 'dialog-req-0002', reason: 'Duplicate invoice' });
  } finally {
    if (previous === undefined) delete process.env.SHONCHOY_CLIENT_LEDGER;
    else process.env.SHONCHOY_CLIENT_LEDGER = previous;
  }
});
