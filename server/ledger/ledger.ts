import { InvoiceMathError, invoiceTotals } from '../../domain/invoiceMath.ts';
import { fromPoisha, toPoisha, vatRateToBps } from '../../domain/money.ts';
import {
  formatInvoiceNumber,
  INVOICE_SEQUENCE_MAX,
  maxInvoiceSequence,
  sanitizeInvoicePrefix,
} from '../../domain/invoiceNumber.ts';
import { CustomerMatchError, resolveInvoiceCustomer } from '../../services/customerMatch.ts';
import type { Customer, Invoice, InvoiceLineItem, PaymentMethod } from '../../types.ts';
import { LedgerError } from './errors.ts';
import type { Doc, LedgerStore } from './port.ts';
import { paymentRequest, saleRequest, type PaymentRequest, type SaleRequest } from './schemas.ts';
import {
  asMethod, audit, dueOf, fingerprint, moveStock, normalizeTransactionId, owned, parse, paymentKey,
  readKey, readStock, toIso, type StockHead,
} from './shared.ts';

// The server ledger. The browser sends intent; this code reads live prices
// and stock, takes the VAT rate from the owner's saved setting, computes every
// amount in whole poisha, allocates numbers and writes each change in one
// transaction together with its audit event and stock movements.
//
// B-1 is additive: the browser does not call these routes yet and its own
// write path and rules are unchanged. Documents written here keep main's
// shapes (decimal taka amounts, same invoice/payment/customer fields), plus
// server-only fields: items `lastMovementId`/`movementSeq`/`archived`,
// invoices `cancelled`/`cancelledAt`/`creditNoteId`/`creditNoteNumber`.

/** main's profile default (services/firestoreStore.ts defaultUserProfileFields). */
export const DEFAULT_VAT_RATE = 5;

export type LedgerInvoice = Invoice & { cancelled?: boolean; creditNoteNumber?: string };

export function invoiceFromDoc(id: string, data: Doc): LedgerInvoice {
  return {
    id,
    invoiceNumber: String(data.invoiceNumber || ''),
    customerId: data.customerId ? String(data.customerId) : undefined,
    customerName: String(data.customerName || ''),
    customerPhone: data.customerPhone ? String(data.customerPhone) : undefined,
    customerAddress: data.customerAddress ? String(data.customerAddress) : undefined,
    items: Array.isArray(data.items)
      ? (data.items as Doc[]).map((line) => ({
          itemId: String(line.itemId || ''),
          name: String(line.name || ''),
          sku: String(line.sku || ''),
          quantity: Number(line.quantity || 0),
          price: Number(line.price || 0),
        }))
      : [],
    subtotal: Number(data.subtotal || 0),
    vatRate: Number(data.vatRate || 0),
    vat: Number(data.vat || 0),
    total: Number(data.total || 0),
    paid: Boolean(data.paid),
    amountPaid: typeof data.amountPaid === 'number' ? data.amountPaid : undefined,
    paymentMethod: asMethod(data.paymentMethod),
    ...(data.cancelled === true ? { cancelled: true, creditNoteNumber: String(data.creditNoteNumber || '') } : {}),
    createdAt: toIso(data.createdAt),
  };
}

function customerFromDoc(id: string, data: Doc): Customer {
  return {
    id,
    name: String(data.name || ''),
    phone: String(data.phone || ''),
    email: typeof data.email === 'string' && data.email ? data.email : undefined,
    currentAddress: String(data.currentAddress || ''),
    addressHistory: Array.isArray(data.addressHistory) ? (data.addressHistory as Customer['addressHistory']) : [],
    createdAt: toIso(data.createdAt),
    updatedAt: toIso(data.updatedAt),
  };
}

function normalizeEmail(value: string | undefined): string {
  const cleaned = String(value || '').trim().slice(0, 254);
  if (!cleaned) return '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
    throw new LedgerError('shonchoy/invalid-request', 'Enter a valid customer email address.', { path: 'customerEmail' });
  }
  return cleaned;
}

/** The owner's saved VAT rate (C2). Never taken from the request. */
export function savedVatRate(profile: Doc): number {
  const raw = profile.defaultVatRate === undefined ? DEFAULT_VAT_RATE : Number(profile.defaultVatRate);
  try {
    vatRateToBps(raw);
  } catch {
    throw new LedgerError('shonchoy/invalid-request', 'The saved VAT rate in Settings is not valid. Save it again (0 to 100, at most two decimals).', {
      path: 'profile.defaultVatRate',
    });
  }
  return raw;
}

// ---------------------------------------------------------------- sales

export async function createSale(store: LedgerStore, uid: string, input: unknown): Promise<LedgerInvoice> {
  const body: SaleRequest = parse(saleRequest, input);
  const quickSale = body.expectedTotal !== undefined;
  const name = body.customerName.trim().slice(0, 160);
  const phone = (body.customerPhone || '').trim().slice(0, 40);
  const email = normalizeEmail(body.customerEmail);
  const address = (body.customerAddress || '').trim().slice(0, 300);

  const requested = new Map<string, number>();
  for (const line of body.items) requested.set(line.itemId, (requested.get(line.itemId) || 0) + line.quantity);

  const isPaid = body.paid;
  const method: PaymentMethod | '' = isPaid ? body.paymentMethod || 'cash' : '';
  const transactionId = isPaid
    ? normalizeTransactionId(body.transactionId?.trim() || `${method.slice(0, 3)}-${store.newId('t').slice(-8)}`)
    : '';
  const print = fingerprint(body as unknown as Doc);

  return store.runTransaction(async (tx) => {
    // ---- reads (all before the first write)
    let keyPath = '';
    if (body.requestId) {
      const key = await readKey(tx, uid, 'invoiceKeys', body.requestId, print);
      keyPath = key.path;
      if (key.prior) {
        const prior = await tx.get(`invoices/${String(key.prior.invoiceId || '')}`);
        const data = prior.data();
        if (!prior.exists || !data || data.ownerId !== uid) {
          throw new LedgerError('shonchoy/not-found', 'This invoice request points at a missing invoice.');
        }
        return invoiceFromDoc(prior.id, data);
      }
    }
    const profile = (await tx.get(`users/${uid}`)).data() || {};
    const prefix = sanitizeInvoicePrefix(profile.invoicePrefix);
    const vatRate = savedVatRate(profile);
    if (body.vatRate !== undefined && vatRateToBpsSafe(body.vatRate) !== vatRateToBps(vatRate)) {
      throw new LedgerError('shonchoy/vat-rate-changed', `The shop's VAT rate is ${vatRate}%. Refresh and try again.`, { vatRate });
    }

    const stock = new Map<string, StockHead>();
    for (const [itemId, qty] of requested) {
      const head = await readStock(tx, uid, itemId);
      if (!head || head.archived) {
        throw new LedgerError(
          quickSale ? 'shonchoy/quick-sale-stock-changed' : head ? 'shonchoy/item-archived' : 'shonchoy/not-found',
          head ? `${head.name} is archived and can't be sold.` : 'Inventory item no longer exists.',
          { itemId }
        );
      }
      if (head.quantity < qty) {
        throw new LedgerError(
          quickSale ? 'shonchoy/quick-sale-stock-changed' : 'shonchoy/insufficient-stock',
          `Insufficient stock for ${head.name} (available: ${head.quantity}).`,
          { itemId, available: head.quantity }
        );
      }
      stock.set(itemId, head);
    }

    // Customers are matched after stock is confirmed, so a sale that cannot
    // be filled always reports the stock problem first. Archived customers
    // are not matched.
    const rows = (await tx.query('customers', [['ownerId', uid]]))
      .filter((row) => row.data()?.archived !== true);
    let customer: Customer | undefined;
    try {
      customer = resolveInvoiceCustomer(
        rows.map((row) => customerFromDoc(row.id, row.data() || {})),
        { customerId: body.customerId, name, phone, email }
      );
    } catch (error) {
      if (error instanceof CustomerMatchError) {
        throw new LedgerError(error.code, error.message, error.customerId ? { customerId: error.customerId } : undefined);
      }
      throw error;
    }

    // Invoice counter: seeded from the stored ledger when missing, advanced
    // past any number already taken, never moved backwards.
    const counterPath = `users/${uid}/counters/invoice`;
    const stored = Number((await tx.get(counterPath)).data()?.value || 0);
    const storedNumbers = async () =>
      (await tx.query('invoices', [['ownerId', uid]])).map((row) => String(row.data()?.invoiceNumber || ''));
    const taken = async (number: string) =>
      (await tx.query('invoices', [['ownerId', uid], ['invoiceNumber', number]], 1)).length > 0;
    let sequence = Number.isInteger(stored) && stored > 0 ? stored + 1 : maxInvoiceSequence(await storedNumbers()) + 1;
    if (await taken(formatInvoiceNumber(prefix, sequence))) {
      sequence = Math.max(sequence, maxInvoiceSequence(await storedNumbers())) + 1;
      if (await taken(formatInvoiceNumber(prefix, sequence))) {
        throw new LedgerError('shonchoy/invoice-number-exhausted', 'Could not allocate a free invoice number. Please try again.');
      }
    }
    if (sequence > INVOICE_SEQUENCE_MAX) {
      throw new LedgerError('shonchoy/invoice-number-exhausted', 'This shop has reached the invoice number limit.');
    }

    const payKeyPath = transactionId ? `users/${uid}/paymentKeys/${paymentKey(transactionId)}` : '';
    if (payKeyPath) {
      const usedKey = (await tx.get(payKeyPath)).exists;
      const usedLegacy = (await tx.query('payments', [['ownerId', uid], ['transactionId', transactionId]], 1)).length > 0;
      if (usedKey || usedLegacy) {
        throw new LedgerError('shonchoy/payment-conflict', 'A payment with this Transaction ID already exists.');
      }
    }

    // ---- amounts (whole poisha)
    const lines: InvoiceLineItem[] = body.items.map((line) => {
      const item = stock.get(line.itemId)!;
      return { itemId: line.itemId, name: item.name, sku: item.sku, quantity: line.quantity, price: item.price };
    });
    let totals;
    try {
      totals = invoiceTotals(lines, vatRate);
    } catch (error) {
      if (error instanceof InvoiceMathError) throw new LedgerError('shonchoy/invalid-price', error.message);
      throw error;
    }
    if (quickSale && toPoisha(body.expectedTotal!) !== totals.total) {
      throw new LedgerError('shonchoy/quick-sale-total-changed', 'Quick Sale total changed.', { total: fromPoisha(totals.total) });
    }

    // ---- writes
    const invoiceId = store.newId('inv');
    const invoiceNumber = formatInvoiceNumber(prefix, sequence);
    const now = new Date().toISOString();
    const time = store.serverTime();

    for (const [itemId, qty] of requested) {
      const head = stock.get(itemId)!;
      moveStock(store, tx, uid, head, head.quantity - qty, 'sale', invoiceId);
    }

    let customerId: string;
    let resolvedPhone = phone;
    let resolvedEmail = email;
    let resolvedAddress = address;
    if (customer) {
      customerId = customer.id;
      resolvedPhone = phone || customer.phone;
      resolvedEmail = email || customer.email || '';
      resolvedAddress = address || customer.currentAddress;
      const addressChanged = Boolean(address) && address.toLowerCase() !== customer.currentAddress.trim().toLowerCase();
      const phoneAdded = Boolean(phone) && !customer.phone;
      const emailChanged = Boolean(email) && email.toLowerCase() !== (customer.email || '').toLowerCase();
      if (addressChanged || phoneAdded || emailChanged) {
        const history = [...customer.addressHistory];
        if (addressChanged) history.push({ address, recordedAt: now, note: 'Updated via invoice' });
        tx.update(`customers/${customerId}`, {
          phone: resolvedPhone, email: resolvedEmail, currentAddress: resolvedAddress,
          addressHistory: history.slice(-50), updatedAt: time,
        });
      }
    } else {
      customerId = store.newId('cust');
      tx.create(`customers/${customerId}`, {
        ownerId: uid, name, phone, email, currentAddress: address,
        addressHistory: address ? [{ address, recordedAt: now, note: 'Recorded on first invoice' }] : [],
        createdAt: time, updatedAt: time,
      });
    }

    tx.set(counterPath, { value: sequence, updatedAt: time });
    tx.create(`invoices/${invoiceId}`, {
      ownerId: uid, invoiceNumber, customerId, customerName: name,
      customerPhone: resolvedPhone, customerAddress: resolvedAddress,
      items: lines,
      subtotal: fromPoisha(totals.subtotal), vatRate, vat: fromPoisha(totals.vat), total: fromPoisha(totals.total),
      paid: isPaid, paymentMethod: method,
      createdAt: time, updatedAt: time,
    });
    if (keyPath) tx.create(keyPath, { invoiceId, fingerprint: print });

    if (isPaid && method) {
      const paymentId = store.newId('pay');
      tx.create(`payments/${paymentId}`, {
        ownerId: uid, invoiceId, invoiceNumber, customerName: name, method, transactionId,
        amount: fromPoisha(totals.total), status: 'completed', createdAt: time,
      });
      tx.create(payKeyPath, { invoiceId, method, amount: fromPoisha(totals.total), paymentId });
    }
    audit(store, tx, uid, 'sale', invoiceId, {
      invoiceNumber, total: fromPoisha(totals.total), vatRate, paid: isPaid, method, lines: lines.length,
    });

    return {
      id: invoiceId, invoiceNumber, customerId, customerName: name,
      customerPhone: resolvedPhone || undefined, customerEmail: resolvedEmail || undefined,
      customerAddress: resolvedAddress || undefined,
      items: lines, subtotal: fromPoisha(totals.subtotal), vatRate, vat: fromPoisha(totals.vat),
      total: fromPoisha(totals.total), paid: isPaid, paymentMethod: method || undefined,
      createdAt: now,
    };
  });
}

function vatRateToBpsSafe(rate: number): number {
  try {
    return vatRateToBps(rate);
  } catch {
    return Number.NaN;
  }
}

// ---------------------------------------------------------------- payments

export async function recordPayment(
  store: LedgerStore, uid: string, input: unknown
): Promise<{ paymentId: string; replayed: boolean; paid: boolean; due: number }> {
  const body: PaymentRequest = parse(paymentRequest, input);
  const transactionId = normalizeTransactionId(body.transactionId);
  const amount = toPoisha(body.amount);
  const keyPath = `users/${uid}/paymentKeys/${paymentKey(transactionId)}`;

  const replay = (prior: Doc | undefined, paymentId: string) => {
    if (!prior || prior.invoiceId !== body.invoiceId || toPoisha(Number(prior.amount)) !== amount || prior.method !== body.method) {
      throw new LedgerError('shonchoy/payment-conflict', 'A different payment already uses this Transaction ID.');
    }
    return { paymentId, replayed: true };
  };

  return store.runTransaction(async (tx) => {
    const marker = await tx.get(keyPath);
    if (marker.exists) {
      const prior = marker.data();
      const invoice = await owned(tx, `invoices/${body.invoiceId}`, uid, 'Invoice');
      return { ...replay(prior, String(prior?.paymentId || '')), paid: Boolean(invoice.paid), due: fromPoisha(dueOf(invoice)) };
    }
    const legacy = await tx.query('payments', [['ownerId', uid], ['transactionId', transactionId]], 1);
    if (legacy.length) {
      const invoice = await owned(tx, `invoices/${body.invoiceId}`, uid, 'Invoice');
      return { ...replay(legacy[0].data(), legacy[0].id), paid: Boolean(invoice.paid), due: fromPoisha(dueOf(invoice)) };
    }

    const invoice = await owned(tx, `invoices/${body.invoiceId}`, uid, 'Invoice');
    if (invoice.cancelled === true) {
      throw new LedgerError('shonchoy/invoice-cancelled', 'This invoice was cancelled, so it cannot take payments.');
    }
    if (invoice.paid) throw new LedgerError('shonchoy/invoice-settled', 'This invoice is already marked as paid.');
    const total = toPoisha(Number(invoice.total));
    const paidSoFar = toPoisha(Number(invoice.amountPaid ?? 0));
    const due = total - paidSoFar;
    if (amount > due) {
      throw new LedgerError(
        'shonchoy/payment-exceeds-due',
        `This payment is more than the ৳${fromPoisha(Math.max(0, due)).toFixed(2)} still due on this invoice.`,
        { due: fromPoisha(Math.max(0, due)) }
      );
    }
    const settled = paidSoFar + amount >= total;
    const paymentId = store.newId('pay');
    const time = store.serverTime();
    tx.update(`invoices/${body.invoiceId}`, {
      amountPaid: fromPoisha(paidSoFar + amount), paid: settled, lastPaymentId: paymentId,
      paymentMethod: settled ? body.method : '', updatedAt: time,
    });
    tx.create(`payments/${paymentId}`, {
      ownerId: uid, invoiceId: body.invoiceId, invoiceNumber: invoice.invoiceNumber, customerName: invoice.customerName,
      method: body.method, transactionId, amount: fromPoisha(amount), status: 'completed', createdAt: time,
    });
    tx.create(keyPath, { invoiceId: body.invoiceId, method: body.method, amount: fromPoisha(amount), paymentId });
    audit(store, tx, uid, 'payment', paymentId, {
      invoiceId: body.invoiceId, invoiceNumber: invoice.invoiceNumber, amount: fromPoisha(amount), method: body.method,
    });
    return { paymentId, replayed: false, paid: settled, due: fromPoisha(due - amount) };
  });
}
