import { randomUUID } from 'node:crypto';
import {
  FieldValue,
  type DocumentReference,
  type Firestore,
} from 'firebase-admin/firestore';
import { computeInvoiceTotals } from '../../domain/invoiceMath.ts';
import { toPoisha } from '../../domain/money.ts';
import {
  invoiceRequestKey,
  normalizeTransactionId,
  paymentTransactionKey,
} from '../../domain/ledgerKeys.ts';
import { resolveInvoiceCustomer } from '../../services/customerMatch.ts';
import type {
  Customer,
  CustomerAddressEntry,
  PaymentMethod,
} from '../../types.ts';
import { LedgerError } from './errors.ts';
import {
  INVOICE_SEQUENCE_BASE,
  INVOICE_SEQUENCE_MAX,
  customerFromSnap,
  fingerprint,
  makeId,
  maxInvoiceSequence,
  remapCustomerError,
  safeInt,
  sanitizeInvoicePrefix,
} from './recordHelpers.ts';
import {
  checkKeyReplay,
  itemHasMovement,
  requireOwnerDoc,
  seedOpeningIfNeeded,
  writeAudit,
  writeMovement,
} from './txHelpers.ts';
import type { SaleInput, SaleResult } from './types.ts';

export async function createSale(
  db: Firestore,
  uid: string,
  input: SaleInput
): Promise<SaleResult> {
  const cleanName = input.customerName.trim().slice(0, 160);
  if (!cleanName || input.items.length === 0 || input.items.length > 50) {
    throw new LedgerError(
      'shonchoy/invalid-request',
      'Customer name and 1–50 line items are required.',
      400
    );
  }
  const retryKey = invoiceRequestKey(input.requestId);
  const keyRef = db.doc(`users/${uid}/invoiceKeys/${retryKey}`);
  const payloadHash = fingerprint({
    customerId: input.customerId ?? null,
    customerName: cleanName,
    customerPhone: (input.customerPhone || '').trim().slice(0, 40),
    customerEmail: (input.customerEmail || '').trim().toLowerCase().slice(0, 254),
    customerAddress: (input.customerAddress || '').trim().slice(0, 300),
    items: input.items.map((line) => ({
      itemId: line.itemId,
      quantity: line.quantity,
    })),
    // VAT is server-owned (launch: always 0; body vatRate is ignored).
    vatRate: 0,
    paid: Boolean(input.paid),
    paymentMethod: input.paymentMethod ?? null,
    transactionId: input.transactionId
      ? normalizeTransactionId(input.transactionId)
      : null,
    expectedTotal:
      input.expectedTotal === undefined ? null : toPoisha(input.expectedTotal),
  });

  const requestedTotals = new Map<string, number>();
  for (const line of input.items) {
    const qty = line.quantity;
    if (typeof line.itemId !== 'string' || !line.itemId.trim()) {
      throw new LedgerError(
        'shonchoy/invalid-request',
        'Each sale line requires a valid inventory item id.',
        400
      );
    }
    if (!Number.isSafeInteger(qty) || qty <= 0 || qty > 10_000_000) {
      throw new LedgerError(
        'shonchoy/invalid-request',
        'Each line item requires a valid item and supported positive integer quantity.',
        400
      );
    }
    const combined = (requestedTotals.get(line.itemId) || 0) + qty;
    if (!Number.isSafeInteger(combined) || combined > 10_000_000) {
      throw new LedgerError(
        'shonchoy/invalid-request',
        'The combined quantity for an item exceeds the supported limit.',
        400
      );
    }
    requestedTotals.set(line.itemId, combined);
  }

  return db.runTransaction(async (tx) => {
    const marker = await tx.get(keyRef);
    const prior = checkKeyReplay(
      marker,
      payloadHash,
      'shonchoy/key-conflict',
      'This request id was already used for a different sale.'
    );
    if (prior.replay) {
      return {
        invoiceId: String(prior.data.invoiceId),
        invoiceNumber: String(prior.data.invoiceNumber || ''),
        replayed: true,
        total: Number(prior.data.total || 0),
        paid: Boolean(prior.data.paid),
      };
    }

    const profileSnap = await tx.get(db.doc(`users/${uid}`));
    const prefix = sanitizeInvoicePrefix(profileSnap.data()?.invoicePrefix);
    const counterRef = db.doc(`users/${uid}/counters/invoice`);
    const counterSnap = await tx.get(counterRef);

    const inventory = new Map<
      string,
      { id: string; quantity: number; name: string; sku: string; price: number }
    >();
    for (const [itemId, requested] of requestedTotals) {
      const snap = await tx.get(db.collection('items').doc(itemId));
      const data = requireOwnerDoc(snap, uid, 'Inventory item no longer exists.');
      if (data.archived === true) {
        throw new LedgerError(
          'shonchoy/item-archived',
          `Archived item ${data.name} cannot be sold.`,
          409
        );
      }
      const quantity = data.quantity;
      const price = data.price;
      if (
        typeof quantity !== 'number' ||
        !Number.isSafeInteger(quantity) ||
        quantity < 0 ||
        quantity > 10_000_000 ||
        typeof price !== 'number' ||
        !Number.isFinite(price) ||
        price <= 0 ||
        price > 2_000_000_000 ||
        !Number.isSafeInteger(toPoisha(price)) ||
        typeof data.name !== 'string' ||
        !data.name.trim() ||
        (data.sku !== undefined && typeof data.sku !== 'string')
      ) {
        throw new LedgerError(
          'shonchoy/invalid-inventory-state',
          'This inventory item has an invalid quantity, name, SKU, or price. Correct it before selling.',
          409,
          { itemId }
        );
      }
      if (quantity < requested) {
        throw new LedgerError(
          'shonchoy/insufficient-stock',
          `Insufficient stock for ${data.name} (available: ${quantity}).`,
          409,
          { itemId, available: quantity, requested }
        );
      }
      inventory.set(itemId, {
        id: itemId,
        quantity,
        name: data.name,
        sku: typeof data.sku === 'string' ? data.sku : '',
        price,
      });
    }

    const customersSnap = await tx.get(
      db.collection('customers').where('ownerId', '==', uid)
    );
    const customers = customersSnap.docs
      .filter((docSnap) => docSnap.data().archived !== true)
      .map((docSnap) => customerFromSnap(docSnap.id, docSnap.data()));

    let matchedCustomer: Customer | undefined;
    try {
      matchedCustomer = resolveInvoiceCustomer(customers, {
        customerId: input.customerId,
        name: cleanName,
        phone: (input.customerPhone || '').trim(),
        email: (input.customerEmail || '').trim(),
      });
    } catch (error) {
      remapCustomerError(error);
    }

    const invoicesSnap = await tx.get(
      db.collection('invoices').where('ownerId', '==', uid)
    );
    const storedSequence = maxInvoiceSequence(
      invoicesSnap.docs.map((d) => String(d.data().invoiceNumber || ''))
    );

    const cleanPhone = (input.customerPhone || '').trim().slice(0, 40);
    const cleanEmail = (input.customerEmail || '').trim().toLowerCase().slice(0, 254);
    const cleanAddress = (input.customerAddress || '').trim().slice(0, 300);
    const nowIso = new Date().toISOString();

    const resolvedLines = input.items.map((line) => {
      const invItem = inventory.get(line.itemId)!;
      return {
        itemId: invItem.id,
        name: invItem.name,
        sku: invItem.sku,
        quantity: line.quantity,
        price: invItem.price,
      };
    });
    const totals = computeInvoiceTotals(resolvedLines, 0);
    if (
      !Number.isSafeInteger(totals.subtotalPoisha) ||
      !Number.isSafeInteger(totals.vatPoisha) ||
      !Number.isSafeInteger(totals.totalPoisha) ||
      totals.totalPoisha <= 0 ||
      totals.totalPoisha > toPoisha(2_000_000_000)
    ) {
      throw new LedgerError(
        'shonchoy/sale-total-limit',
        'The calculated sale total is outside supported financial limits.',
        400
      );
    }

    if (input.expectedTotal !== undefined) {
      if (
        !Number.isFinite(input.expectedTotal) ||
        input.expectedTotal <= 0 ||
        input.expectedTotal > 2_000_000_000 ||
        toPoisha(input.expectedTotal) !== totals.totalPoisha
      ) {
        throw new LedgerError(
          'shonchoy/quick-sale-total-changed',
          'Quick Sale total changed.',
          409
        );
      }
    }

    const counterValue = counterSnap.exists
      ? safeInt(Number(counterSnap.data()?.value), 0, INVOICE_SEQUENCE_MAX)
      : 0;
    let sequence = Math.max(counterValue, storedSequence) + 1;
    const numberTaken = (n: number) =>
      invoicesSnap.docs.some(
        (d) => d.data().invoiceNumber === `${prefix}-${INVOICE_SEQUENCE_BASE + n}`
      );
    if (numberTaken(sequence)) {
      sequence = Math.max(sequence, storedSequence) + 1;
      if (numberTaken(sequence)) {
        throw new LedgerError(
          'shonchoy/invalid-request',
          'Could not allocate a free invoice number. Please try again.',
          409
        );
      }
    }
    if (sequence > INVOICE_SEQUENCE_MAX) {
      throw new LedgerError(
        'shonchoy/invalid-request',
        'This shop has reached the invoice number limit.',
        409
      );
    }
    const invoiceNumber = `${prefix}-${INVOICE_SEQUENCE_BASE + sequence}`;
    const invoiceId = makeId('inv');
    const isPaid = Boolean(input.paid);
    const paymentMethod: PaymentMethod | '' = isPaid
      ? input.paymentMethod || 'cash'
      : '';

    // All remaining reads (payment key, movement seed) must finish before writes.
    let txnId = '';
    let paymentId = '';
    let payKeyRef: DocumentReference | null = null;
    if (isPaid && paymentMethod) {
      txnId = input.transactionId?.trim()
        ? normalizeTransactionId(input.transactionId)
        : `${paymentMethod.slice(0, 3).toUpperCase()}-${randomUUID()
            .slice(0, 8)
            .toUpperCase()}`;
      paymentId = makeId('pay');
      payKeyRef = db.doc(`users/${uid}/paymentKeys/${paymentTransactionKey(txnId)}`);
      const existingPayKey = await tx.get(payKeyRef);
      if (existingPayKey.exists) {
        throw new LedgerError(
          'shonchoy/payment-conflict',
          'A payment with this Transaction ID already exists.',
          409
        );
      }
    }

    const movementSeeded = new Map<string, boolean>();
    for (const itemId of requestedTotals.keys()) {
      movementSeeded.set(itemId, await itemHasMovement(tx, db, itemId));
    }

    for (const [itemId, requested] of requestedTotals) {
      const current = inventory.get(itemId)!;
      const nextQty = current.quantity - requested;
      seedOpeningIfNeeded(tx, db, {
        ownerId: uid,
        itemId,
        currentQuantity: current.quantity,
        hasMovement: Boolean(movementSeeded.get(itemId)),
      });
      tx.update(db.collection('items').doc(itemId), {
        quantity: nextQty,
        updatedAt: FieldValue.serverTimestamp(),
      });
      writeMovement(tx, db, {
        ownerId: uid,
        itemId,
        kind: 'sale',
        from: current.quantity,
        to: nextQty,
        ref: invoiceId,
        reason: 'sale',
      });
    }

    let resolvedCustomerId: string;
    let resolvedPhone = cleanPhone;
    let resolvedAddress = cleanAddress;

    if (matchedCustomer) {
      resolvedCustomerId = matchedCustomer.id;
      resolvedPhone = cleanPhone || matchedCustomer.phone;
      const resolvedEmail = cleanEmail || (matchedCustomer.email || '');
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
        tx.update(db.collection('customers').doc(matchedCustomer.id), {
          phone: resolvedPhone,
          email: resolvedEmail,
          currentAddress: resolvedAddress,
          addressHistory: nextHistory.slice(-50),
          updatedAt: FieldValue.serverTimestamp(),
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
      tx.set(db.collection('customers').doc(resolvedCustomerId), {
        ownerId: uid,
        name: cleanName,
        phone: cleanPhone,
        email: cleanEmail,
        currentAddress: cleanAddress,
        addressHistory: history,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }

    tx.set(counterRef, { value: sequence, updatedAt: FieldValue.serverTimestamp() });
    const invoiceFields: Record<string, unknown> = {
      ownerId: uid,
      invoiceNumber,
      customerId: resolvedCustomerId,
      customerName: cleanName,
      customerPhone: resolvedPhone,
      customerAddress: resolvedAddress,
      items: resolvedLines,
      subtotal: totals.subtotal,
      vatRate: totals.vatRate,
      vat: totals.vat,
      total: totals.total,
      paid: isPaid,
      amountPaid: isPaid ? totals.total : 0,
      paymentMethod,
      cancelled: false,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };
    if (isPaid && paymentMethod && paymentId) {
      invoiceFields.lastPaymentId = paymentId;
    }
    tx.set(db.collection('invoices').doc(invoiceId), invoiceFields);

    if (isPaid && paymentMethod && payKeyRef && paymentId) {
      tx.set(payKeyRef, {
        invoiceId,
        method: paymentMethod,
        amount: totals.total,
        paymentId,
        payloadHash: fingerprint({
          invoiceId,
          method: paymentMethod,
          amount: totals.totalPoisha,
          transactionId: txnId,
        }),
      });
      tx.set(db.collection('payments').doc(paymentId), {
        ownerId: uid,
        invoiceId,
        invoiceNumber,
        customerName: cleanName,
        method: paymentMethod,
        transactionId: txnId,
        amount: totals.total,
        status: 'completed',
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    tx.set(keyRef, {
      invoiceId,
      invoiceNumber,
      total: totals.total,
      paid: isPaid,
      payloadHash,
    });

    writeAudit(tx, db, {
      ownerId: uid,
      action: 'sale',
      ref: invoiceId,
      summary: `Sale ${invoiceNumber} total ${totals.total}`,
    });

    return {
      invoiceId,
      invoiceNumber,
      replayed: false,
      total: totals.total,
      paid: isPaid,
    };
  });
}
