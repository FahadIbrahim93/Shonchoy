import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore';
import type {
  Customer,
  CustomerAddressEntry,
  InventoryItem,
  Invoice,
  InvoiceLineItem,
  Payment,
  PaymentMethod,
} from '../types';
import { resolveInvoiceCustomer } from './customerMatch.ts';
import { db, handleFirestoreError, OperationType } from './firebase';
import { ledgerApi } from './ledgerApi.ts';
import { invoiceFromRecord } from './ledgerRecords.ts';
import { serverLedgerEnabled } from './ledgerMode.ts';
import {
  customerFromRecord,
  normalizeCustomerEmail,
  safeInt,
  sanitizeInvoicePrefix,
} from './storeProfile.ts';

function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

// Invoice numbers are allocated from a per-shop counter inside the same
// transaction as the invoice write, so two concurrent sales cannot mint the
// same number. A ledger that predates the counter (or a counter left behind the
// ledger) is reconciled against the shop's stored invoices read from the
// server, never against the caller's possibly stale or empty snapshot.
const INVOICE_SEQUENCE_BASE = 1000;
const INVOICE_SEQUENCE_MAX = 10_000_000;

// Highest number present in a list of invoice numbers. Numbers that do not
// parse fall back to the record count, which keeps the next number ahead.
function maxInvoiceSequence(invoiceNumbers: string[]): number {
  let maxSeq = 0;
  for (const value of invoiceNumbers) {
    const match = /(\d+)$/.exec(String(value || ''));
    const parsed = match ? Number(match[1]) : 0;
    if (Number.isFinite(parsed) && parsed > maxSeq) {
      maxSeq = parsed;
    }
  }
  return Math.max(0, (maxSeq || (invoiceNumbers.length ? INVOICE_SEQUENCE_BASE + invoiceNumbers.length : 0)) - INVOICE_SEQUENCE_BASE);
}

// Server read of every invoice number in the shop. Runs inside the invoice
// transaction callback; the counter read in that transaction is what serializes
// concurrent sellers, so a seller that loses the race retries with the counter.
async function storedInvoiceSequence(uid: string): Promise<number> {
  const snap = await getDocsFromServer(
    query(collection(db, 'invoices'), where('ownerId', '==', uid))
  );
  return maxInvoiceSequence(snap.docs.map((d) => String(d.data().invoiceNumber || '')));
}

async function invoiceNumberTaken(uid: string, invoiceNumber: string): Promise<boolean> {
  const snap = await getDocsFromServer(
    query(
      collection(db, 'invoices'),
      where('ownerId', '==', uid),
      where('invoiceNumber', '==', invoiceNumber),
      limit(1)
    )
  );
  return !snap.empty;
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value)
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0')
  ).join('');
}

export async function createInvoiceAtomic(
  uid: string,
  state: {
    items: InventoryItem[];
    customers: Customer[];
    invoices: Invoice[];
    payments: Payment[];
    invoicePrefix?: string;
  },
  body: {
    customerId?: string;
    customerName: string;
    customerPhone?: string;
    customerEmail?: string;
    customerAddress?: string;
    items: InvoiceLineItem[];
    vatRate: number;
    paid: boolean;
    paymentMethod?: PaymentMethod;
    transactionId?: string;
    requestId?: string;
    expectedTotal?: number;
  }
): Promise<Invoice> {
  if (serverLedgerEnabled()) {
    const requestId = (body.requestId || '').trim() || crypto.randomUUID();
    const result = await ledgerApi.createSale({
      requestId,
      customerId: body.customerId,
      customerName: body.customerName,
      customerPhone: body.customerPhone,
      customerEmail: body.customerEmail,
      customerAddress: body.customerAddress,
      items: body.items.map((line) => ({
        itemId: line.itemId,
        quantity: Math.trunc(Number(line.quantity)),
      })),
      paid: body.paid,
      paymentMethod: body.paymentMethod,
      transactionId: body.transactionId,
      expectedTotal: body.expectedTotal,
    });
    const snap = await getDocFromServer(doc(db, 'invoices', result.invoiceId));
    if (!snap.exists()) {
      throw Object.assign(new Error('Sale was recorded but the invoice could not be loaded.'), {
        code: 'shonchoy/server-unavailable',
      });
    }
    return invoiceFromRecord(snap.id, snap.data());
  }

  const cleanName = body.customerName.trim().slice(0, 160);
  if (!cleanName || body.items.length === 0 || body.items.length > 50) {
    throw new Error('Customer name and 1–50 line items are required.');
  }

  const vatRate = Number(body.vatRate);
  if (!Number.isFinite(vatRate) || vatRate < 0 || vatRate > 100) {
    throw new Error('VAT rate must be between 0% and 100%.');
  }

  const requestedTotals = new Map<string, number>();
  for (const line of body.items) {
    const invItem = state.items.find((it) => it.id === line.itemId);
    const qty = Math.trunc(Number(line.quantity));
    if (!invItem || !Number.isFinite(qty) || qty <= 0) {
      throw new Error('Each line item requires a valid item and positive integer quantity.');
    }
    requestedTotals.set(invItem.id, (requestedTotals.get(invItem.id) || 0) + qty);
  }

  const cleanPhone = (body.customerPhone || '').trim().slice(0, 40);
  const cleanEmail = normalizeCustomerEmail(body.customerEmail, true);
  const cleanAddress = (body.customerAddress || '').trim().slice(0, 300);
  const nowIso = new Date().toISOString();
  // A retried submission keeps its invoice instead of consuming a second number.
  const retryKey = body.requestId?.trim()
    ? await sha256Hex(body.requestId.trim().slice(0, 128))
    : '';

  return runTransaction(db, async (tx) => {
    if (retryKey) {
      const marker = await tx.get(doc(db, 'users', uid, 'invoiceKeys', retryKey));
      if (marker.exists()) {
        const prior = await tx.get(
          doc(db, 'invoices', String(marker.data().invoiceId || ''))
        );
        if (!prior.exists()) {
          throw new Error('This invoice request points at a missing invoice.');
        }
        return invoiceFromRecord(prior.id, prior.data());
      }
    }

    const inventory = new Map<string, Pick<InventoryItem, 'id' | 'quantity' | 'name' | 'sku' | 'price'>>();
    for (const [id, requested] of requestedTotals) {
      const snap = await tx.get(doc(db, 'items', id));
      if (!snap.exists()) {
        const error = new Error('Inventory item no longer exists.');
        throw body.expectedTotal === undefined
          ? error
          : Object.assign(error, { code: 'shonchoy/quick-sale-stock-changed' });
      }
      const { quantity, name, sku, price } = snap.data();
      if (quantity < requested) {
        const error = new Error(`Insufficient stock for ${name} (available: ${quantity}).`);
        throw body.expectedTotal === undefined
          ? error
          : Object.assign(error, { code: 'shonchoy/quick-sale-stock-changed' });
      }
      inventory.set(id, { id, quantity, name, sku, price });
    }
    // Customers are matched after stock is confirmed, so a sale that cannot be
    // filled always reports the stock problem first. Match against the shop's
    // stored customers, not the caller's snapshot: a stale or empty snapshot
    // must not hide an existing customer of the same name.
    const book = await getDocsFromServer(
      query(collection(db, 'customers'), where('ownerId', '==', uid))
    );
    const matchedCustomer = resolveInvoiceCustomer(
      book.docs.map((d) => customerFromRecord(d.id, d.data())),
      { customerId: body.customerId, name: cleanName, phone: cleanPhone, email: cleanEmail }
    );
    const counterRef = doc(db, 'users', uid, 'counters', 'invoice');
    const counterSnap = await tx.get(counterRef);

    // Firestore requires every transaction read to precede its first write.
    for (const [id, requested] of requestedTotals) {
      tx.update(doc(db, 'items', id), {
        quantity: inventory.get(id)!.quantity - requested,
        updatedAt: serverTimestamp(),
      });
    }

    // Authoritative unit prices from inventory
    const resolvedLines: InvoiceLineItem[] = body.items.map((line) => {
      const invItem = inventory.get(line.itemId)!;
      return {
        itemId: invItem.id,
        name: invItem.name,
        sku: invItem.sku,
        quantity: Math.trunc(Number(line.quantity)),
        price: invItem.price,
      };
    });

    // 2. Link or create Customer atomically
    let resolvedCustomerId: string;
    let resolvedPhone = cleanPhone;
    let resolvedEmail = cleanEmail;
    let resolvedAddress = cleanAddress;

    if (matchedCustomer) {
      resolvedCustomerId = matchedCustomer.id;
      resolvedPhone = cleanPhone || matchedCustomer.phone;
      resolvedEmail = cleanEmail || normalizeCustomerEmail(matchedCustomer.email, false);
      resolvedAddress = cleanAddress || matchedCustomer.currentAddress;

      const needsAddressUpdate =
        Boolean(cleanAddress) &&
        cleanAddress.toLowerCase() !==
          matchedCustomer.currentAddress.trim().toLowerCase();
      const needsPhoneUpdate = Boolean(cleanPhone) && !matchedCustomer.phone;
      const needsEmailUpdate =
        Boolean(cleanEmail) &&
        cleanEmail.toLowerCase() !== (matchedCustomer.email || '').trim().toLowerCase();

      if (needsAddressUpdate || needsPhoneUpdate || needsEmailUpdate) {
        const nextHistory = [...matchedCustomer.addressHistory];
        if (needsAddressUpdate) {
          nextHistory.push({
            address: cleanAddress,
            recordedAt: nowIso,
            note: 'Updated via invoice',
          });
        }
        tx.update(doc(db, 'customers', matchedCustomer.id), {
          phone: resolvedPhone,
          email: resolvedEmail,
          currentAddress: resolvedAddress,
          addressHistory: nextHistory.slice(-50),
          updatedAt: serverTimestamp(),
        });
      }
    } else {
      resolvedCustomerId = makeId('cust');
      const history: CustomerAddressEntry[] = cleanAddress
        ? [
            {
              address: cleanAddress,
              recordedAt: nowIso,
              note: 'Recorded on first invoice',
            },
          ]
        : [];
      tx.set(doc(db, 'customers', resolvedCustomerId), {
        ownerId: uid,
        name: cleanName,
        phone: cleanPhone,
        email: cleanEmail,
        currentAddress: cleanAddress,
        addressHistory: history,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // 3. Create Invoice
    const subtotal =
      Math.round(
        resolvedLines.reduce((sum, l) => sum + l.quantity * l.price, 0) * 100
      ) / 100;
    const safeVatRate = Math.round(vatRate * 100) / 100;
    const vat = Math.round(subtotal * (safeVatRate / 100) * 100) / 100;
    const total = Math.round((subtotal + vat) * 100) / 100;
    // Quick Sale takes cash against a displayed quote. Validate against
    // live inventory prices before this transaction can commit any writes.
    if (body.expectedTotal !== undefined && (
      !Number.isFinite(body.expectedTotal) || body.expectedTotal <= 0 ||
      body.expectedTotal > 2_000_000_000 ||
      Math.round(body.expectedTotal * 100) !== Math.round(total * 100)
    )) {
      throw Object.assign(new Error('Quick Sale total changed.'), {
        code: 'shonchoy/quick-sale-total-changed',
      });
    }
    const prefix = sanitizeInvoicePrefix(state.invoicePrefix);
    const storedSequence = counterSnap.exists()
      ? safeInt(Number(counterSnap.data().value), 0, INVOICE_SEQUENCE_MAX)
      : 0;
    // Seed a missing (or zero) counter from the stored ledger, then refuse a
    // number that already exists. A counter behind the ledger jumps past it.
    let sequence =
      storedSequence > 0 ? storedSequence + 1 : (await storedInvoiceSequence(uid)) + 1;
    if (await invoiceNumberTaken(uid, `${prefix}-${INVOICE_SEQUENCE_BASE + sequence}`)) {
      sequence = Math.max(sequence, await storedInvoiceSequence(uid)) + 1;
      if (await invoiceNumberTaken(uid, `${prefix}-${INVOICE_SEQUENCE_BASE + sequence}`)) {
        throw new Error('Could not allocate a free invoice number. Please try again.');
      }
    }
    if (sequence > INVOICE_SEQUENCE_MAX) {
      throw new Error('This shop has reached the invoice number limit.');
    }
    const invoiceNumber = `${prefix}-${INVOICE_SEQUENCE_BASE + sequence}`;
    const invoiceId = makeId('inv');

    const isPaid = Boolean(body.paid);
    const paymentMethod: PaymentMethod | '' = isPaid
      ? body.paymentMethod || 'cash'
      : '';

    tx.set(counterRef, { value: sequence, updatedAt: serverTimestamp() });
    tx.set(doc(db, 'invoices', invoiceId), {
      ownerId: uid,
      invoiceNumber,
      customerId: resolvedCustomerId,
      customerName: cleanName,
      customerPhone: resolvedPhone,
      customerAddress: resolvedAddress,
      items: resolvedLines,
      subtotal,
      vatRate: safeVatRate,
      vat,
      total,
      paid: isPaid,
      paymentMethod,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    if (retryKey) {
      tx.set(doc(db, 'users', uid, 'invoiceKeys', retryKey), { invoiceId });
    }

    // 4. Optional immediate Payment
    if (isPaid && paymentMethod) {
      const txnId = body.transactionId?.trim()
        ? body.transactionId.trim().slice(0, 64).toUpperCase()
        : `${paymentMethod.slice(0, 3).toUpperCase()}-${crypto
            .randomUUID()
            .slice(0, 8)
            .toUpperCase()}`;

      if (state.payments.some((p) => p.transactionId === txnId)) {
        throw new Error('A payment with this Transaction ID already exists.');
      }

      tx.set(doc(db, 'payments', makeId('pay')), {
        ownerId: uid,
        invoiceId,
        invoiceNumber,
        customerName: cleanName,
        method: paymentMethod,
        transactionId: txnId,
        amount: total,
        status: 'completed',
        createdAt: serverTimestamp(),
      });
    }

    return {
      id: invoiceId,
      invoiceNumber,
      customerId: resolvedCustomerId,
      customerName: cleanName,
      customerPhone: resolvedPhone || undefined,
      customerEmail: resolvedEmail || undefined,
      customerAddress: resolvedAddress || undefined,
      items: resolvedLines,
      subtotal,
      vatRate: safeVatRate,
      vat,
      total,
      paid: isPaid,
      paymentMethod: paymentMethod || undefined,
      createdAt: nowIso,
    };
  });
}

/**
 * Cancels an invoice through the Admin ledger (numbered credit note + restock).
 * Unit tests with SHONCHOY_CLIENT_LEDGER=1 still fall back to the temporary
 * unpaid delete-and-restock helper from #32.
 */
export async function cancelInvoiceAtomic(
  invoice: Invoice,
  payments: Payment[],
  options?: {
    requestId?: string;
    reason?: string;
    refundMethod?: PaymentMethod;
  }
): Promise<void> {
  if (serverLedgerEnabled()) {
    const collectedPoisha =
      Math.round((invoice.amountPaid ?? 0) * 100) ||
      (invoice.paid ? Math.round(invoice.total * 100) : 0) ||
      (payments
        .filter((p) => p.invoiceId === invoice.id)
        .reduce((sum, p) => sum + Math.round(Number(p.amount || 0) * 100), 0));
    const refundMethod =
      options?.refundMethod ||
      (collectedPoisha > 0
        ? invoice.paymentMethod ||
          payments.find((p) => p.invoiceId === invoice.id)?.method ||
          'cash'
        : undefined);
    await ledgerApi.cancelInvoice(invoice.id, {
      requestId: (options?.requestId || '').trim() || crypto.randomUUID(),
      reason: options?.reason,
      refundMethod,
    });
    return;
  }
  await deleteInvoiceWithoutPayments(invoice, payments);
}

/**
 * Deletes an invoice that has no money recorded against it and restores the
 * stock it decremented, in one transaction. Receipts are permanent: an invoice
 * with any payment (including one paid at sale time) keeps its receipts and
 * cannot be deleted from the browser. The rules enforce the same payment guard.
 * Temporary client-ledger path until B-2 emulator suites call cancelInvoiceAtomic.
 */
export async function deleteInvoiceWithoutPayments(
  invoice: Invoice,
  payments: Payment[]
): Promise<void> {
  if (invoice.paid || (invoice.amountPaid ?? 0) > 0 || payments.some((p) => p.invoiceId === invoice.id)) {
    throw Object.assign(
      new Error('This invoice has a recorded payment, so it cannot be deleted. Receipts are kept for the books.'),
      { code: 'shonchoy/invoice-has-payments' }
    );
  }
  try {
    await runTransaction(db, async (tx) => {
      const invoiceRef = doc(db, 'invoices', invoice.id);
      const snap = await tx.get(invoiceRef);
      if (!snap.exists()) return;

      const data = snap.data();
      if (data.paid || Number(data.amountPaid || 0) > 0) {
        throw Object.assign(
          new Error('This invoice has a recorded payment, so it cannot be deleted. Receipts are kept for the books.'),
          { code: 'shonchoy/invoice-has-payments' }
        );
      }

      const restoreByItem = new Map<string, number>();
      for (const line of Array.isArray(data.items) ? data.items : []) {
        const itemId = String(line?.itemId || '');
        const qty = Math.trunc(Number(line?.quantity));
        if (!itemId || !Number.isFinite(qty) || qty <= 0) {
          throw new Error('This invoice has an incomplete line, so stock cannot be restored safely.');
        }
        restoreByItem.set(itemId, (restoreByItem.get(itemId) || 0) + qty);
      }

      const inventory = new Map<string, number>();
      for (const [itemId, restore] of restoreByItem) {
        const itemSnap = await tx.get(doc(db, 'items', itemId));
        if (!itemSnap.exists()) {
          throw Object.assign(
            new Error('An inventory item from this invoice is missing, so stock cannot be restored.'),
            { code: 'shonchoy/stock-restore-missing-item' }
          );
        }
        const current = Math.trunc(Number(itemSnap.data().quantity));
        if (!Number.isFinite(current) || current < 0) {
          throw new Error('Stock for a restored item is not a valid quantity.');
        }
        inventory.set(itemId, current + restore);
      }

      // Firestore requires every transaction read to precede its first write.
      for (const [itemId, quantity] of inventory) {
        tx.update(doc(db, 'items', itemId), {
          quantity,
          updatedAt: serverTimestamp(),
        });
      }
      tx.delete(invoiceRef);
    });
  } catch (error) {
    if ((error as { code?: string })?.code === 'shonchoy/invoice-has-payments'
      || (error as { code?: string })?.code === 'shonchoy/stock-restore-missing-item') {
      throw error;
    }
    handleFirestoreError(error, OperationType.DELETE, `invoices/${invoice.id}`);
  }
}

export async function recordPaymentAtomic(
  uid: string,
  state: { invoices: Invoice[]; payments: Payment[] },
  body: {
    invoiceId: string;
    method: PaymentMethod;
    transactionId: string;
    amount: number;
  }
): Promise<void> {
  if (serverLedgerEnabled()) {
    await ledgerApi.recordPayment({
      invoiceId: body.invoiceId,
      method: body.method,
      transactionId: body.transactionId,
      amount: body.amount,
    });
    return;
  }

  const cleanTxn = body.transactionId.trim().slice(0, 64).toUpperCase();
  if (!cleanTxn) throw new Error('Transaction ID is required.');
  const amount = Math.round(body.amount * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Enter a positive payment amount.');

  function checkReplay(prior: { invoiceId: string; amount: number; method: string }) {
    if (prior.invoiceId !== body.invoiceId || prior.amount !== amount || prior.method !== body.method) {
      throw new Error('A different payment already uses this Transaction ID.');
    }
  }

  const historic = state.payments.find((payment) => payment.transactionId === cleanTxn);
  if (historic) return checkReplay(historic);

  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(cleanTxn));
  const key = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  const marker = doc(db, 'users', uid, 'paymentKeys', key);
  const invoiceRef = doc(db, 'invoices', body.invoiceId);
  const paymentId = makeId('pay');
  try {
    await runTransaction(db, async (tx) => {
      const prior = await tx.get(marker);
      if (prior.exists()) {
        const receipt = prior.data();
        return checkReplay({ invoiceId: receipt.invoiceId, amount: receipt.amount, method: receipt.method });
      }
      const snap = await tx.get(invoiceRef);
      if (!snap.exists()) throw new Error('Invoice not found.');
      const invoice = snap.data();
      if (invoice.paid) {
        throw Object.assign(new Error('This invoice is already marked as paid.'), {
          code: 'shonchoy/invoice-settled',
        });
      }
      // Work in whole poisha. A receipt may never take the invoice past its total.
      const dueCents = Math.round(invoice.total * 100) - Math.round((invoice.amountPaid ?? 0) * 100);
      if (Math.round(amount * 100) > dueCents) {
        const remaining = Math.max(0, dueCents) / 100;
        throw Object.assign(
          new Error(`The payment is more than the ৳${remaining.toFixed(2)} still due on this invoice.`),
          { code: 'shonchoy/payment-exceeds-due', details: { due: remaining } }
        );
      }
      const amountPaid = (Math.round((invoice.amountPaid ?? 0) * 100) + Math.round(amount * 100)) / 100;
      const paid = Math.round(amountPaid * 100) >= Math.round(invoice.total * 100);
      tx.update(invoiceRef, {
        amountPaid, paid, lastPaymentId: paymentId,
        paymentMethod: paid ? body.method : '', updatedAt: serverTimestamp(),
      });
      const receipt = { invoiceId: body.invoiceId, method: body.method, amount };
      tx.set(marker, { ...receipt, paymentId });
      tx.set(doc(db, 'payments', paymentId), {
        ...receipt, ownerId: uid, invoiceNumber: invoice.invoiceNumber,
        customerName: invoice.customerName, transactionId: cleanTxn,
        status: 'completed', createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    // A concurrent commit can create the marker before this transaction reaches
    // its create-only write. Confirm the winner from the server, not the cache.
    if ((error as { code?: string } | null)?.code !== 'permission-denied') throw error;
    const committed = await getDocFromServer(marker).catch(() => undefined);
    if (!committed?.exists()) throw error;
    const receipt = committed.data();
    checkReplay({ invoiceId: receipt.invoiceId, amount: receipt.amount, method: receipt.method });
  }
}
