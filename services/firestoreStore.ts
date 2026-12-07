import { IMPORT_ROW_LIMIT, type ImportResult, type ImportSkip, type ImportSkipReason } from './importSummary.ts';
import { updateProfile, type User } from 'firebase/auth';
import { hasRecognizedPaymentFields } from './paymentCollections.ts';
import {
  collection,
  doc,
  getDoc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  BrandAccent,
  BusinessType,
  CreditNote,
  Customer,
  CustomerAddressEntry,
  InventoryItem,
  Invoice,
  InvoiceLineItem,
  InvoiceTemplateStyle,
  Payment,
  PaymentMethod,
  UserBusinessProfile,
} from '../types';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { configureLedgerApi, ledgerPost } from './ledgerApi.ts';

function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
}

function toIsoString(value: unknown, fallbackIso?: string): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'string' && value.trim()) {
    return value;
  }
  return fallbackIso || new Date().toISOString();
}

function sortByIsoDesc<T>(rows: T[], pickIso: (row: T) => string): T[] {
  return [...rows].sort((a, b) => pickIso(b).localeCompare(pickIso(a)));
}

function invoiceFromRecord(id: string, data: Record<string, unknown>): Invoice {
  const method = String(data.paymentMethod || '');
  return {
    id,
    invoiceNumber: String(data.invoiceNumber || ''),
    customerId: data.customerId ? String(data.customerId) : undefined,
    customerName: String(data.customerName || ''),
    customerPhone: data.customerPhone ? String(data.customerPhone) : undefined,
    customerAddress: data.customerAddress ? String(data.customerAddress) : undefined,
    items: Array.isArray(data.items)
      ? (data.items as Record<string, unknown>[]).map((line) => ({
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
    paymentMethod:
      method === 'bkash' || method === 'nagad' || method === 'cash'
        ? method
        : undefined,
    ...(data.cancelled === true
      ? {
          cancelled: true,
          cancelledAt: data.cancelledAt ? toIsoString(data.cancelledAt) : undefined,
          creditNoteId: data.creditNoteId ? String(data.creditNoteId) : undefined,
          creditNoteNumber: String(data.creditNoteNumber || ''),
        }
      : {}),
    createdAt: toIsoString(data.createdAt),
  };
}

function creditNoteFromRecord(id: string, data: Record<string, unknown>): CreditNote {
  const method = String(data.refundMethod || '');
  return {
    id,
    number: String(data.number || ''),
    invoiceId: String(data.invoiceId || ''),
    invoiceNumber: String(data.invoiceNumber || ''),
    total: Number(data.total || 0),
    collected: Number(data.collected || 0),
    refundMethod: method === 'bkash' || method === 'nagad' || method === 'cash' ? method : '',
    customerName: data.customerName ? String(data.customerName) : undefined,
    customerId: data.customerId ? String(data.customerId) : undefined,
    reason: data.reason ? String(data.reason) : undefined,
    ...(Array.isArray(data.lines) ? { lines: (data.lines as Record<string, unknown>[]).map((line) => ({
      itemId: String(line.itemId || ''), name: String(line.name || ''), sku: String(line.sku || ''),
      quantity: Number(line.quantity || 0), price: Number(line.price || 0),
    })) } : {}),
    ...(typeof data.subtotal === 'number' ? { subtotal: data.subtotal } : {}),
    ...(typeof data.vat === 'number' ? { vat: data.vat } : {}),
    createdAt: toIsoString(data.createdAt),
  };
}

function customerFromRecord(id: string, data: Record<string, unknown>): Customer {
  const history: CustomerAddressEntry[] = Array.isArray(data.addressHistory)
    ? data.addressHistory.map((h: Record<string, unknown>) => ({
        address: String(h.address || ''),
        recordedAt: toIsoString(h.recordedAt),
        note: h.note ? String(h.note) : undefined,
      }))
    : [];
  return {
    id,
    name: String(data.name || ''),
    phone: String(data.phone || ''),
    email:
      typeof data.email === 'string' && data.email.trim()
        ? data.email.trim()
        : undefined,
    currentAddress: String(data.currentAddress || ''),
    addressHistory: history,
    ...(data.archived === true ? { archived: true } : {}),
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  };
}

function safeInt(val: number, min: number, max: number): number {
  const n = Math.trunc(Number(val));
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function safeMoney(val: number): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return 0.01;
  return Math.round(n * 100) / 100;
}

const VALID_BUSINESS_TYPES: readonly BusinessType[] = [
  'Retail',
  'Wholesale',
  'Grocery',
  'Distributor',
  'Services',
  'Other',
];

function normalizeBusinessType(value: unknown): BusinessType {
  return VALID_BUSINESS_TYPES.includes(value as BusinessType)
    ? (value as BusinessType)
    : 'Retail';
}

function sanitizeInvoicePrefix(value: unknown): string {
  const cleaned = String(value || '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, 24);
  return cleaned || 'INV-2026';
}

function safeVatRate(value: unknown): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return 5;
  return Math.round(Math.min(100, Math.max(0, num)) * 100) / 100;
}

const VALID_ACCENTS: readonly BrandAccent[] = [
  'emerald',
  'blue',
  'indigo',
  'slate',
  'amber',
];

const VALID_TEMPLATES: readonly InvoiceTemplateStyle[] = [
  'classic',
  'compact',
  'detailed',
];

function normalizeBrandAccent(value: unknown): BrandAccent {
  return VALID_ACCENTS.includes(value as BrandAccent)
    ? (value as BrandAccent)
    : 'emerald';
}

function normalizeInvoiceTemplate(value: unknown): InvoiceTemplateStyle {
  return VALID_TEMPLATES.includes(value as InvoiceTemplateStyle)
    ? (value as InvoiceTemplateStyle)
    : 'classic';
}

function sanitizeTaxLabel(value: unknown): string {
  const cleaned = String(value || '').trim().slice(0, 24);
  return cleaned || 'VAT';
}

function sanitizeGoogleResourceId(value: unknown): string {
  const cleaned = String(value || '').trim().slice(0, 128);
  return /^[a-zA-Z0-9_-]+$/.test(cleaned) ? cleaned : '';
}

function normalizeCustomerEmail(value: unknown, strict = false): string {
  const cleaned = String(value || '').trim().slice(0, 254);
  if (!cleaned) return '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleaned)) {
    if (strict) {
      throw new Error('Enter a valid customer email address.');
    }
    return '';
  }
  return cleaned;
}

function defaultUserProfileFields(userEmail: string) {
  return {
    onboardingCompleted: false,
    businessName: '',
    businessType: 'Retail' as BusinessType,
    businessPhone: '',
    businessEmail: userEmail.slice(0, 254),
    businessAddress: '',
    binOrTin: '',
    invoicePrefix: 'INV-2026',
    defaultVatRate: 5,
    bkashNumber: '',
    nagadNumber: '',
    invoiceFooterNote: 'Thank you for your business!',
    brandAccent: 'emerald' as BrandAccent,
    taxLabel: 'VAT',
    paymentTermsDays: 7,
    invoiceTemplateStyle: 'classic' as InvoiceTemplateStyle,
    showCustomerAddressOnInvoice: true,
    linkedSpreadsheetId: '',
    driveFolderId: '',
  };
}

function mapUserProfileDoc(
  uid: string,
  data: Record<string, unknown>
): UserBusinessProfile {
  const email = String(data.email || '');
  const defaults = defaultUserProfileFields(email);
  return {
    uid,
    email,
    displayName: String(data.displayName || 'Store Owner'),
    role: 'owner',
    onboardingCompleted: Boolean(data.onboardingCompleted),
    businessName: String(data.businessName ?? defaults.businessName),
    businessType: normalizeBusinessType(data.businessType),
    businessPhone: String(data.businessPhone ?? defaults.businessPhone),
    businessEmail: String(data.businessEmail ?? defaults.businessEmail),
    businessAddress: String(data.businessAddress ?? defaults.businessAddress),
    binOrTin: String(data.binOrTin ?? defaults.binOrTin),
    invoicePrefix: sanitizeInvoicePrefix(data.invoicePrefix ?? defaults.invoicePrefix),
    defaultVatRate:
      data.defaultVatRate !== undefined
        ? safeVatRate(data.defaultVatRate)
        : defaults.defaultVatRate,
    bkashNumber: String(data.bkashNumber ?? defaults.bkashNumber),
    nagadNumber: String(data.nagadNumber ?? defaults.nagadNumber),
    invoiceFooterNote: String(data.invoiceFooterNote ?? defaults.invoiceFooterNote),
    brandAccent: normalizeBrandAccent(data.brandAccent),
    taxLabel: sanitizeTaxLabel(data.taxLabel ?? defaults.taxLabel),
    paymentTermsDays:
      data.paymentTermsDays !== undefined
        ? safeInt(Number(data.paymentTermsDays), 0, 365)
        : defaults.paymentTermsDays,
    invoiceTemplateStyle: normalizeInvoiceTemplate(data.invoiceTemplateStyle),
    showCustomerAddressOnInvoice:
      typeof data.showCustomerAddressOnInvoice === 'boolean'
        ? data.showCustomerAddressOnInvoice
        : defaults.showCustomerAddressOnInvoice,
    linkedSpreadsheetId: sanitizeGoogleResourceId(data.linkedSpreadsheetId),
    driveFolderId: sanitizeGoogleResourceId(data.driveFolderId),
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  };
}

export async function ensureUserProfile(user: User): Promise<void> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
  const email = (user.email || 'owner@shonchoy.local').slice(0, 254);
  const authDisplayName = (user.displayName || 'Store Owner').slice(0, 160);
  const defaults = defaultUserProfileFields(email);

  let existingSnap;
  try {
    existingSnap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  if (existingSnap.exists()) {
    const raw = existingSnap.data() as Record<string, unknown>;
    const existingDisplayName =
      typeof raw.displayName === 'string' && raw.displayName.trim()
        ? raw.displayName.trim().slice(0, 160)
        : authDisplayName;

    const normalizedFields = {
      email,
      displayName: existingDisplayName,
      onboardingCompleted:
        typeof raw.onboardingCompleted === 'boolean'
          ? raw.onboardingCompleted
          : defaults.onboardingCompleted,
      businessName:
        typeof raw.businessName === 'string'
          ? raw.businessName.slice(0, 160)
          : defaults.businessName,
      businessType: normalizeBusinessType(raw.businessType),
      businessPhone:
        typeof raw.businessPhone === 'string'
          ? raw.businessPhone.slice(0, 40)
          : defaults.businessPhone,
      businessEmail:
        typeof raw.businessEmail === 'string'
          ? raw.businessEmail.slice(0, 254)
          : defaults.businessEmail,
      businessAddress:
        typeof raw.businessAddress === 'string'
          ? raw.businessAddress.slice(0, 300)
          : defaults.businessAddress,
      binOrTin:
        typeof raw.binOrTin === 'string'
          ? raw.binOrTin.slice(0, 64)
          : defaults.binOrTin,
      invoicePrefix: sanitizeInvoicePrefix(raw.invoicePrefix),
      defaultVatRate:
        raw.defaultVatRate !== undefined
          ? safeVatRate(raw.defaultVatRate)
          : defaults.defaultVatRate,
      bkashNumber:
        typeof raw.bkashNumber === 'string'
          ? raw.bkashNumber.slice(0, 40)
          : defaults.bkashNumber,
      nagadNumber:
        typeof raw.nagadNumber === 'string'
          ? raw.nagadNumber.slice(0, 40)
          : defaults.nagadNumber,
      invoiceFooterNote:
        typeof raw.invoiceFooterNote === 'string'
          ? raw.invoiceFooterNote.slice(0, 300)
          : defaults.invoiceFooterNote,
      brandAccent: normalizeBrandAccent(raw.brandAccent),
      taxLabel: sanitizeTaxLabel(raw.taxLabel),
      paymentTermsDays:
        raw.paymentTermsDays !== undefined
          ? safeInt(Number(raw.paymentTermsDays), 0, 365)
          : defaults.paymentTermsDays,
      invoiceTemplateStyle: normalizeInvoiceTemplate(raw.invoiceTemplateStyle),
      showCustomerAddressOnInvoice:
        typeof raw.showCustomerAddressOnInvoice === 'boolean'
          ? raw.showCustomerAddressOnInvoice
          : defaults.showCustomerAddressOnInvoice,
      linkedSpreadsheetId: sanitizeGoogleResourceId(raw.linkedSpreadsheetId),
      driveFolderId: sanitizeGoogleResourceId(raw.driveFolderId),
    };

    const needsSync =
      Object.entries(normalizedFields).some(([k, v]) => raw[k] !== v) ||
      !raw.createdAt ||
      !raw.updatedAt;

    if (!needsSync) {
      return;
    }

    try {
      await updateDoc(userRef, {
        ...normalizedFields,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userPath);
    }
    return;
  }

  await runTransaction(db, async (tx) => {
    if ((await tx.get(userRef)).exists()) return;
    tx.set(userRef, {
      uid: user.uid,
      email,
      displayName: authDisplayName,
      role: 'owner',
      ...defaults,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  });
}

export function subscribeOwnerStore(
  uid: string,
  callbacks: {
    onProfile: (profile: UserBusinessProfile) => void;
    onItems: (items: InventoryItem[]) => void;
    onCustomers: (customers: Customer[]) => void;
    onInvoices: (invoices: Invoice[]) => void;
    onPayments: (payments: Payment[]) => void;
    onCreditNotes?: (creditNotes: CreditNote[]) => void;
    onError: (error: Error) => void;
  }
): Unsubscribe {
  const emitError = (error: unknown, path: string) => {
    try {
      handleFirestoreError(error, OperationType.LIST, path);
    } catch (wrapped) {
      callbacks.onError(
        wrapped instanceof Error ? wrapped : new Error(String(wrapped))
      );
    }
  };

  const unsubProfile = onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      if (snap.exists()) {
        callbacks.onProfile(
          mapUserProfileDoc(uid, snap.data() as Record<string, unknown>)
        );
      }
    },
    (error) => emitError(error, `users/${uid}`)
  );

  const unsubItems = onSnapshot(
    query(collection(db, 'items'), where('ownerId', '==', uid)),
    (snap) => {
      const list: InventoryItem[] = snap.docs.map((d) => {
        const data = d.data();
        return {
          id: d.id,
          name: String(data.name || ''),
          sku: String(data.sku || ''),
          category: String(data.category || 'General'),
          quantity: Number(data.quantity || 0),
          price: Number(data.price || 0),
          lowStockThreshold: Number(data.lowStockThreshold || 10),
          ...(data.archived === true ? { archived: true } : {}),
          updatedAt: toIsoString(data.updatedAt),
        };
      });
      callbacks.onItems(sortByIsoDesc(list, (it) => it.updatedAt));
    },
    (error) => emitError(error, 'items')
  );

  const unsubCustomers = onSnapshot(
    query(collection(db, 'customers'), where('ownerId', '==', uid)),
    (snap) => {
      const list: Customer[] = snap.docs.map((d) => customerFromRecord(d.id, d.data()));
      callbacks.onCustomers(sortByIsoDesc(list, (c) => c.updatedAt));
    },
    (error) => emitError(error, 'customers')
  );

  const unsubInvoices = onSnapshot(
    query(collection(db, 'invoices'), where('ownerId', '==', uid)),
    (snap) => {
      const list: Invoice[] = snap.docs.map((d) => invoiceFromRecord(d.id, d.data()));
      callbacks.onInvoices(sortByIsoDesc(list, (inv) => inv.createdAt));
    },
    (error) => emitError(error, 'invoices')
  );

  const unsubPayments = onSnapshot(
    query(collection(db, 'payments'), where('ownerId', '==', uid)),
    (snap) => {
      const list: Payment[] = snap.docs.map((d) => {
        const data = d.data();
        const method = String(data.method || 'cash');
        const status = String(data.status || 'completed');
        return {
          ...(hasRecognizedPaymentFields(data.status, data.method) ? {} : { needsReview: true as const }),
          id: d.id,
          invoiceId: String(data.invoiceId || ''),
          invoiceNumber: String(data.invoiceNumber || ''),
          customerName: String(data.customerName || ''),
          method:
            method === 'bkash' || method === 'nagad' || method === 'cash'
              ? method
              : 'cash',
          transactionId: String(data.transactionId || ''),
          amount: Number(data.amount || 0),
          status:
            status === 'completed' || status === 'pending' || status === 'failed'
              ? status
              : 'completed',
          createdAt: toIsoString(data.createdAt),
        };
      });
      callbacks.onPayments(sortByIsoDesc(list, (p) => p.createdAt));
    },
    (error) => emitError(error, 'payments')
  );

  const unsubCreditNotes = callbacks.onCreditNotes
    ? onSnapshot(
        query(collection(db, 'creditNotes'), where('ownerId', '==', uid)),
        (snap) => {
          const list = snap.docs.map((d) => creditNoteFromRecord(d.id, d.data()));
          callbacks.onCreditNotes?.(sortByIsoDesc(list, (note) => note.createdAt));
        },
        (error) => emitError(error, 'creditNotes')
      )
    : () => {};

  return () => {
    unsubProfile();
    unsubItems();
    unsubCustomers();
    unsubInvoices();
    unsubPayments();
    unsubCreditNotes();
  };
}

/** The shop's invoice and credit-note counters (owner may read; server writes). Carried by the export. */
export async function readLedgerCounters(uid: string): Promise<{ invoice?: number; creditNote?: number }> {
  const read = async (name: string) => {
    try {
      const snap = await getDoc(doc(db, 'users', uid, 'counters', name));
      const value = Number(snap.data()?.value);
      return snap.exists() && Number.isInteger(value) ? value : undefined;
    } catch {
      return undefined;
    }
  };
  const [invoice, creditNote] = await Promise.all([read('invoice'), read('creditNote')]);
  return { ...(invoice !== undefined ? { invoice } : {}), ...(creditNote !== undefined ? { creditNote } : {}) };
}

export async function updateUserBusinessProfile(
  uid: string,
  updates: Partial<
    Omit<UserBusinessProfile, 'uid' | 'email' | 'role' | 'createdAt' | 'updatedAt'>
  >
): Promise<void> {
  const path = `users/${uid}`;
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (updates.displayName !== undefined) {
    payload.displayName = updates.displayName.trim().slice(0, 160) || 'Store Owner';
  }
  if (updates.onboardingCompleted !== undefined) {
    payload.onboardingCompleted = Boolean(updates.onboardingCompleted);
  }
  if (updates.businessName !== undefined) {
    payload.businessName = updates.businessName.trim().slice(0, 160);
  }
  if (updates.businessType !== undefined) {
    payload.businessType = normalizeBusinessType(updates.businessType);
  }
  if (updates.businessPhone !== undefined) {
    payload.businessPhone = updates.businessPhone.trim().slice(0, 40);
  }
  if (updates.businessEmail !== undefined) {
    payload.businessEmail = updates.businessEmail.trim().slice(0, 254);
  }
  if (updates.businessAddress !== undefined) {
    payload.businessAddress = updates.businessAddress.trim().slice(0, 300);
  }
  if (updates.binOrTin !== undefined) {
    payload.binOrTin = updates.binOrTin.trim().slice(0, 64);
  }
  if (updates.invoicePrefix !== undefined) {
    payload.invoicePrefix = sanitizeInvoicePrefix(updates.invoicePrefix);
  }
  if (updates.defaultVatRate !== undefined) {
    payload.defaultVatRate = safeVatRate(updates.defaultVatRate);
  }
  if (updates.bkashNumber !== undefined) {
    payload.bkashNumber = updates.bkashNumber.trim().slice(0, 40);
  }
  if (updates.nagadNumber !== undefined) {
    payload.nagadNumber = updates.nagadNumber.trim().slice(0, 40);
  }
  if (updates.invoiceFooterNote !== undefined) {
    payload.invoiceFooterNote = updates.invoiceFooterNote.trim().slice(0, 300);
  }
  if (updates.brandAccent !== undefined) {
    payload.brandAccent = normalizeBrandAccent(updates.brandAccent);
  }
  if (updates.taxLabel !== undefined) {
    payload.taxLabel = sanitizeTaxLabel(updates.taxLabel);
  }
  if (updates.paymentTermsDays !== undefined) {
    payload.paymentTermsDays = safeInt(updates.paymentTermsDays, 0, 365);
  }
  if (updates.invoiceTemplateStyle !== undefined) {
    payload.invoiceTemplateStyle = normalizeInvoiceTemplate(
      updates.invoiceTemplateStyle
    );
  }
  if (updates.showCustomerAddressOnInvoice !== undefined) {
    payload.showCustomerAddressOnInvoice = Boolean(
      updates.showCustomerAddressOnInvoice
    );
  }
  if (updates.linkedSpreadsheetId !== undefined) {
    payload.linkedSpreadsheetId = sanitizeGoogleResourceId(
      updates.linkedSpreadsheetId
    );
  }
  if (updates.driveFolderId !== undefined) {
    payload.driveFolderId = sanitizeGoogleResourceId(updates.driveFolderId);
  }

  try {
    await updateDoc(doc(db, 'users', uid), payload);
    if (
      updates.displayName !== undefined &&
      auth.currentUser &&
      auth.currentUser.uid === uid
    ) {
      updateProfile(auth.currentUser, {
        displayName: String(payload.displayName),
      }).catch(() => {});
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}


// ---------------------------------------------------------------------------
// Ledger writes go through the server (ledger PR B-2). The browser rules deny
// every client write to invoices, payments, credit notes, stock movements,
// audit events, counters and keys, and to item quantity, item create and
// item/customer delete. Names, categories, prices, thresholds and customer
// contact details stay browser edits (rules-validated).
// ---------------------------------------------------------------------------

configureLedgerApi({
  getToken: async (uid: string) => {
    const user = auth.currentUser;
    if (!user || user.uid !== uid) throw new Error('No signed-in owner for this shop.');
    return user.getIdToken();
  },
});

const toLedgerLines = (lines: InvoiceLineItem[]) =>
  lines.map((line) => ({ itemId: line.itemId, quantity: Math.trunc(Number(line.quantity)) }));

export async function importInventoryItemsBatch(
  uid: string,
  existingItems: InventoryItem[],
  rows: {
    name: string;
    sku: string;
    category: string;
    quantity: number;
    price: number;
    lowStockThreshold: number;
  }[]
): Promise<ImportResult> {
  // Existing SKUs, live and archived: an archived product keeps its SKU.
  const existing = new Map(existingItems.map((it) => [it.sku.trim().toLowerCase(), Boolean(it.archived)]));
  const seenInFile = new Set<string>();
  let createdCount = 0;
  const skipped: ImportSkip[] = [];
  rows.forEach((row, index) => {
    if (index >= IMPORT_ROW_LIMIT) skipped.push({ reason: 'over-limit', row: index + 1, sku: String(row.sku ?? '').trim().toUpperCase() });
  });
  for (const [index, row] of rows.slice(0, IMPORT_ROW_LIMIT).entries()) {
    const rowNumber = index + 1;
    const cleanName = row.name.trim().slice(0, 160);
    const cleanSku = row.sku.trim().slice(0, 64).toUpperCase();
    const key = cleanSku.toLowerCase();
    if (!cleanName || !cleanSku) { skipped.push({ reason: 'missing', row: rowNumber, sku: cleanSku }); continue; }
    if (seenInFile.has(key)) { skipped.push({ reason: 'repeated', row: rowNumber, sku: cleanSku }); continue; }
    seenInFile.add(key);
    if (existing.has(key)) {
      skipped.push({ reason: existing.get(key) ? 'archived' : 'exists', row: rowNumber, sku: cleanSku });
      continue;
    }
    try {
      // One server call per row, keyed by the SKU: a retried import replays
      // the rows it already created instead of creating them twice (C6).
      const result = await ledgerPost<{ replayed: boolean }>(uid, '/items', {
        requestId: `import-item-${cleanSku}`,
        name: cleanName,
        sku: cleanSku,
        category: (row.category.trim() || 'General').slice(0, 80),
        quantity: safeInt(row.quantity, 0, 10_000_000),
        price: safeMoney(row.price),
        lowStockThreshold: safeInt(row.lowStockThreshold, 1, 1_000_000),
      });
      if (result.replayed) skipped.push({ reason: 'already-imported', row: rowNumber, sku: cleanSku });
      else createdCount += 1;
    } catch (error) {
      const code = (error as { code?: string }).code;
      const reason: ImportSkipReason | undefined = code === 'shonchoy/sku-taken' ? 'exists'
        : code === 'shonchoy/key-conflict' ? 'changed'
        : code === 'shonchoy/invalid-request' ? 'invalid' : undefined;
      if (reason) { skipped.push({ reason, row: rowNumber, sku: cleanSku }); continue; }
      throw error;
    }
  }
  skipped.sort((a, b) => a.row - b.row);
  return { createdCount, skippedCount: skipped.length, skipped };
}

export async function importCustomersBatch(
  uid: string,
  existingCustomers: Customer[],
  rows: {
    name: string;
    phone?: string;
    email?: string;
    currentAddress?: string;
  }[]
): Promise<{ createdCount: number; skippedCount: number }> {
  const seenNames = new Set(
    existingCustomers.map((c) => c.name.trim().toLowerCase())
  );
  const seenPhones = new Set(
    existingCustomers
      .map((c) => c.phone.trim().toLowerCase())
      .filter(Boolean)
  );
  const seenEmails = new Set(
    existingCustomers
      .map((c) => (c.email || '').trim().toLowerCase())
      .filter(Boolean)
  );

  const batch = writeBatch(db);
  const nowIso = new Date().toISOString();
  let createdCount = 0;
  let skippedCount = 0;

  for (const row of rows.slice(0, 100)) {
    const cleanName = row.name.trim().slice(0, 160);
    const cleanPhone = (row.phone || '').trim().slice(0, 40);
    const cleanEmail = normalizeCustomerEmail(row.email, false);
    const cleanAddress = (row.currentAddress || '').trim().slice(0, 300);

    const dupByName = !cleanName || seenNames.has(cleanName.toLowerCase());
    const dupByPhone =
      Boolean(cleanPhone) && seenPhones.has(cleanPhone.toLowerCase());
    const dupByEmail =
      Boolean(cleanEmail) && seenEmails.has(cleanEmail.toLowerCase());

    if (dupByName || dupByPhone || dupByEmail) {
      skippedCount += 1;
      continue;
    }

    seenNames.add(cleanName.toLowerCase());
    if (cleanPhone) seenPhones.add(cleanPhone.toLowerCase());
    if (cleanEmail) seenEmails.add(cleanEmail.toLowerCase());

    const custId = makeId('cust');
    const addressHistory: CustomerAddressEntry[] = cleanAddress
      ? [
          {
            address: cleanAddress,
            recordedAt: nowIso,
            note: 'Imported from Google Workspace',
          },
        ]
      : [];

    batch.set(doc(db, 'customers', custId), {
      ownerId: uid,
      name: cleanName,
      phone: cleanPhone,
      email: cleanEmail,
      currentAddress: cleanAddress,
      addressHistory,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    createdCount += 1;
  }

  if (createdCount === 0) {
    return { createdCount: 0, skippedCount };
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'customers (import batch)');
  }
  return { createdCount, skippedCount };
}


export async function createInventoryItem(
  uid: string,
  existingItems: InventoryItem[],
  body: {
    name: string;
    sku: string;
    category: string;
    quantity: number;
    price: number;
    lowStockThreshold: number;
  },
  requestId: string = crypto.randomUUID()
): Promise<void> {
  const cleanName = body.name.trim().slice(0, 160);
  const cleanSku = body.sku.trim().slice(0, 64).toUpperCase();
  const cleanCategory = (body.category.trim() || 'General').slice(0, 80);

  if (!cleanName || !cleanSku) {
    throw new Error('Item name and SKU are required.');
  }
  if (existingItems.some((it) => it.sku.toLowerCase() === cleanSku.toLowerCase())) {
    throw new Error('An inventory item with this SKU already exists.');
  }
  // The server creates the item with its opening quantity and the opening
  // stock movement in one transaction.
  await ledgerPost(uid, '/items', {
    requestId,
    name: cleanName,
    sku: cleanSku,
    category: cleanCategory,
    quantity: safeInt(body.quantity, 0, 10_000_000),
    price: safeMoney(body.price),
    lowStockThreshold: safeInt(body.lowStockThreshold, 1, 1_000_000),
  });
}

/** Edits an item's catalog fields. Quantity is server-only: use adjustInventoryCount. */
export async function updateInventoryItem(
  itemId: string,
  body: {
    name?: string;
    category?: string;
    price?: number;
    lowStockThreshold?: number;
  }
): Promise<void> {
  if ('quantity' in body) {
    throw new Error('Stock quantity changes go through a stock count.');
  }
  const path = `items/${itemId}`;
  const updates: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (body.name !== undefined) {
    const cleanName = body.name.trim().slice(0, 160);
    if (!cleanName) throw new Error('Item name cannot be empty.');
    updates.name = cleanName;
  }
  if (body.category !== undefined) {
    updates.category = (body.category.trim() || 'General').slice(0, 80);
  }
  if (body.price !== undefined) {
    updates.price = safeMoney(body.price);
  }
  if (body.lowStockThreshold !== undefined) {
    updates.lowStockThreshold = safeInt(body.lowStockThreshold, 1, 1_000_000);
  }
  try {
    await updateDoc(doc(db, 'items', itemId), updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

/**
 * Sets an item's counted quantity through the server (a `count` adjustment
 * with a stock movement). `expectedFrom` is the quantity the owner saw: if a
 * sale moved the shelf since, the server refuses with `shonchoy/stock-changed`
 * instead of un-selling it (C1).
 */
export async function adjustInventoryCount(
  uid: string,
  item: Pick<InventoryItem, 'id' | 'quantity'>,
  quantity: number,
  requestId: string = crypto.randomUUID()
): Promise<{ from: number; to: number }> {
  return ledgerPost(uid, '/stock-adjustments', {
    requestId,
    itemId: item.id,
    kind: 'count',
    expectedFrom: safeInt(item.quantity, 0, 10_000_000),
    quantity: safeInt(quantity, 0, 10_000_000),
  });
}

/** Archives an item (never deleted): it can't be sold and leaves the active list. */
export async function archiveInventoryItem(uid: string, itemId: string): Promise<void> {
  await ledgerPost(uid, `/items/${encodeURIComponent(itemId)}/archive`, { requestId: `archive-item-${itemId}` });
}


export async function createCustomerRecord(
  uid: string,
  body: {
    name: string;
    phone: string;
    email?: string;
    currentAddress: string;
    addressNote?: string;
  }
): Promise<void> {
  const cleanName = body.name.trim().slice(0, 160);
  if (!cleanName) throw new Error('Customer name is required.');

  const cleanPhone = body.phone.trim().slice(0, 40);
  const cleanEmail = normalizeCustomerEmail(body.email, true);
  const cleanAddress = body.currentAddress.trim().slice(0, 300);
  const nowIso = new Date().toISOString();
  const addressHistory: CustomerAddressEntry[] = cleanAddress
    ? [
        {
          address: cleanAddress,
          recordedAt: nowIso,
          note: body.addressNote?.trim().slice(0, 120) || 'Initial address',
        },
      ]
    : [];

  const custId = makeId('cust');
  const path = `customers/${custId}`;
  try {
    await setDoc(doc(db, 'customers', custId), {
      ownerId: uid,
      name: cleanName,
      phone: cleanPhone,
      email: cleanEmail,
      currentAddress: cleanAddress,
      addressHistory,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCustomerRecord(
  existingCustomer: Customer,
  body: {
    name?: string;
    phone?: string;
    email?: string;
    currentAddress?: string;
    addressNote?: string;
  }
): Promise<void> {
  const cleanName =
    body.name !== undefined
      ? body.name.trim().slice(0, 160)
      : existingCustomer.name;
  if (!cleanName) throw new Error('Customer name cannot be empty.');

  const cleanPhone =
    body.phone !== undefined
      ? body.phone.trim().slice(0, 40)
      : existingCustomer.phone;

  const cleanEmail =
    body.email !== undefined
      ? normalizeCustomerEmail(body.email, true)
      : normalizeCustomerEmail(existingCustomer.email, false);

  const nextAddress =
    body.currentAddress !== undefined
      ? body.currentAddress.trim().slice(0, 300)
      : existingCustomer.currentAddress;

  const addressHistory = [...existingCustomer.addressHistory];
  if (
    nextAddress &&
    nextAddress.toLowerCase() !==
      existingCustomer.currentAddress.trim().toLowerCase()
  ) {
    addressHistory.push({
      address: nextAddress,
      recordedAt: new Date().toISOString(),
      note: body.addressNote?.trim().slice(0, 120) || 'Updated address',
    });
  }

  const boundedHistory = addressHistory.slice(-50);
  const path = `customers/${existingCustomer.id}`;
  try {
    await updateDoc(doc(db, 'customers', existingCustomer.id), {
      name: cleanName,
      phone: cleanPhone,
      email: cleanEmail,
      currentAddress: nextAddress,
      addressHistory: boundedHistory,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}


/** Archives a customer (never deleted): their invoices and dues stay. */
export async function archiveCustomerRecord(uid: string, customerId: string): Promise<void> {
  await ledgerPost(uid, `/customers/${encodeURIComponent(customerId)}/archive`, {
    requestId: `archive-customer-${customerId}`,
  });
}

/**
 * Creates a sale through the server ledger. `requestId` is required (B2-1):
 * the form keeps one per session, so a retry after a timeout returns the sale
 * that committed instead of selling twice. The server prices every line from
 * the live item, takes VAT from the shop's saved rate (`vatRate` here is only
 * a check), allocates the invoice number and writes stock movements.
 */
export async function createInvoiceAtomic(
  uid: string,
  _state: {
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
    requestId: string;
    expectedTotal?: number;
  }
): Promise<Invoice> {
  const cleanName = body.customerName.trim().slice(0, 160);
  if (!cleanName || body.items.length === 0 || body.items.length > 50) {
    throw new Error('Customer name and 1–50 line items are required.');
  }
  const requestId = String(body.requestId || '').trim();
  if (!requestId) {
    throw Object.assign(new Error('This sale has no request ID. Close the form and open it again.'), {
      code: 'shonchoy/invalid-request',
    });
  }
  const optional = (value: string | undefined, max: number) => {
    const cleaned = (value || '').trim().slice(0, max);
    return cleaned || undefined;
  };
  const created = await ledgerPost<Record<string, unknown>>(uid, '/sales', {
    requestId: requestId.slice(0, 128),
    ...(body.customerId ? { customerId: body.customerId } : {}),
    customerName: cleanName,
    ...(optional(body.customerPhone, 40) ? { customerPhone: optional(body.customerPhone, 40) } : {}),
    ...(optional(body.customerEmail, 254) ? { customerEmail: optional(body.customerEmail, 254) } : {}),
    ...(optional(body.customerAddress, 300) ? { customerAddress: optional(body.customerAddress, 300) } : {}),
    items: toLedgerLines(body.items),
    vatRate: body.vatRate,
    paid: body.paid,
    ...(body.paid ? { paymentMethod: body.paymentMethod || 'cash' } : {}),
    ...(body.paid && optional(body.transactionId, 64) ? { transactionId: optional(body.transactionId, 64) } : {}),
    ...(body.expectedTotal !== undefined ? { expectedTotal: body.expectedTotal } : {}),
  });
  return invoiceFromRecord(String(created.id || ''), created);
}

/**
 * Cancels an invoice with a numbered credit note (CN-1001, ...). Invoices are
 * never deleted: the server keeps the invoice and its receipts, restocks every
 * line, and records the refund method for any money collected.
 */
export async function cancelInvoiceWithCreditNote(
  uid: string,
  body: { invoiceId: string; reason: string; refundMethod?: PaymentMethod; requestId: string }
): Promise<CreditNote> {
  const created = await ledgerPost<Record<string, unknown>>(uid, `/invoices/${encodeURIComponent(body.invoiceId)}/cancel`, {
    requestId: body.requestId,
    reason: body.reason.trim().slice(0, 300),
    ...(body.refundMethod ? { refundMethod: body.refundMethod } : {}),
  });
  return creditNoteFromRecord(String(created.id || ''), created);
}

/**
 * Records a payment through the server ledger, keyed by the Transaction ID:
 * a repeat of the same receipt is a no-op, a different receipt reusing the ID
 * is refused, and the amount is capped at the remaining due in poisha.
 */
export async function recordPaymentAtomic(
  uid: string,
  _state: { invoices: Invoice[]; payments: Payment[] },
  body: { invoiceId: string; method: PaymentMethod; transactionId: string; amount: number }
): Promise<void> {
  const transactionId = body.transactionId.trim().slice(0, 64);
  const amount = Number(body.amount);
  if (!transactionId) throw new Error('Enter a valid Transaction ID.');
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Enter a positive payment amount.');
  await ledgerPost(uid, '/payments', { invoiceId: body.invoiceId, method: body.method, transactionId, amount });
}

