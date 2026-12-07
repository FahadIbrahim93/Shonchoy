import { updateProfile, type User } from 'firebase/auth';
import { hasRecognizedPaymentFields } from './paymentCollections.ts';
import {
  IMPORT_ROW_LIMIT,
  type ImportResult,
  type ImportSkip,
  type ImportSkipReason,
} from './importSummary.ts';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocsFromServer,
  limit,
  onSnapshot,
  orderBy,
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
import { resolveInvoiceCustomer } from './customerMatch.ts';
import { bindLedgerAuth, ledgerApi } from './ledgerApi.ts';

/** Live listener window for money history (SCORECARD N3). Unpaid open invoices
 * are merged from a second query so Overview dues stay correct beyond the window. */
export const LIVE_LEDGER_LIMIT = 400;
export const OPEN_INVOICE_LIMIT = 200;

/**
 * Signed-in browser sessions use the Admin ledger API.
 * Unit tests set SHONCHOY_CLIENT_LEDGER=1 to exercise the temporary client
 * helpers (e.g. deleteInvoiceWithoutPayments) without a live Express server.
 */
function useServerLedger(): boolean {
  if (process.env.SHONCHOY_CLIENT_LEDGER === '1') return false;
  return Boolean(auth.currentUser);
}

bindLedgerAuth(async () => {
  const user = auth.currentUser;
  if (!user) {
    throw Object.assign(new Error('Your session has expired. Sign in again.'), {
      code: 'shonchoy/unauthorized',
      status: 401,
    });
  }
  try {
    return await user.getIdToken();
  } catch {
    throw Object.assign(new Error('Your session has expired. Sign in again.'), {
      code: 'shonchoy/unauthorized',
      status: 401,
    });
  }
});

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
    cancelled: data.cancelled === true,
    cancelledAt: data.cancelledAt ? toIsoString(data.cancelledAt) : undefined,
    creditNoteNumber: data.creditNoteNumber
      ? String(data.creditNoteNumber)
      : undefined,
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
    workspaceScreensEnabled: false,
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
    // Strict true only — missing / legacy profiles stay launch-default-off.
    workspaceScreensEnabled: data.workspaceScreensEnabled === true,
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
      workspaceScreensEnabled: raw.workspaceScreensEnabled === true,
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

function creditNoteFromRecord(id: string, data: Record<string, unknown>): CreditNote {
  const method = String(data.refundMethod || '');
  return {
    id,
    number: String(data.number || ''),
    invoiceId: String(data.invoiceId || ''),
    invoiceNumber: String(data.invoiceNumber || ''),
    customerName: String(data.customerName || ''),
    total: Number(data.total || 0),
    collected: Number(data.collected || 0),
    refundMethod:
      method === 'bkash' || method === 'nagad' || method === 'cash' ? method : null,
    reason: data.reason ? String(data.reason) : undefined,
    createdAt: toIsoString(data.createdAt),
  };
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

  const recentInvoices = new Map<string, Invoice>();
  const openInvoices = new Map<string, Invoice>();
  const publishInvoices = () => {
    const merged = new Map<string, Invoice>([...recentInvoices, ...openInvoices]);
    callbacks.onInvoices(sortByIsoDesc([...merged.values()], (inv) => inv.createdAt));
  };

  const unsubRecentInvoices = onSnapshot(
    query(
      collection(db, 'invoices'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(LIVE_LEDGER_LIMIT)
    ),
    (snap) => {
      recentInvoices.clear();
      for (const d of snap.docs) {
        const inv = invoiceFromRecord(d.id, d.data() as Record<string, unknown>);
        recentInvoices.set(inv.id, inv);
      }
      publishInvoices();
    },
    (error) => emitError(error, 'invoices')
  );

  // Keep open unpaid invoices even when they fall outside the recent window.
  const unsubOpenInvoices = onSnapshot(
    query(
      collection(db, 'invoices'),
      where('ownerId', '==', uid),
      where('paid', '==', false),
      limit(OPEN_INVOICE_LIMIT)
    ),
    (snap) => {
      openInvoices.clear();
      for (const d of snap.docs) {
        const inv = invoiceFromRecord(d.id, d.data() as Record<string, unknown>);
        if (!inv.cancelled) openInvoices.set(inv.id, inv);
      }
      publishInvoices();
    },
    (error) => emitError(error, 'invoices/open')
  );

  const unsubPayments = onSnapshot(
    query(
      collection(db, 'payments'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(LIVE_LEDGER_LIMIT)
    ),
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
      callbacks.onPayments(list);
    },
    (error) => emitError(error, 'payments')
  );

  const unsubCreditNotes = callbacks.onCreditNotes
    ? onSnapshot(
        query(
          collection(db, 'creditNotes'),
          where('ownerId', '==', uid),
          orderBy('createdAt', 'desc'),
          limit(LIVE_LEDGER_LIMIT)
        ),
        (snap) => {
          const list: CreditNote[] = snap.docs.map((d) =>
            creditNoteFromRecord(d.id, d.data() as Record<string, unknown>)
          );
          callbacks.onCreditNotes!(list);
        },
        (error) => emitError(error, 'creditNotes')
      )
    : () => {};

  return () => {
    unsubProfile();
    unsubItems();
    unsubCustomers();
    unsubRecentInvoices();
    unsubOpenInvoices();
    unsubPayments();
    unsubCreditNotes();
  };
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
  if (updates.workspaceScreensEnabled !== undefined) {
    payload.workspaceScreensEnabled = Boolean(updates.workspaceScreensEnabled);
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
  // InventoryItem may omit `archived` on older snapshots — treat missing as live.
  const existing = new Map(
    existingItems.map((it) => [
      it.sku.trim().toLowerCase(),
      Boolean((it as InventoryItem & { archived?: boolean }).archived),
    ])
  );
  const seenInFile = new Set<string>();
  let createdCount = 0;
  const skipped: ImportSkip[] = [];
  rows.forEach((row, index) => {
    if (index >= IMPORT_ROW_LIMIT) {
      skipped.push({
        reason: 'over-limit',
        row: index + 1,
        sku: String(row.sku ?? '').trim().toUpperCase(),
      });
    }
  });

  for (const [index, row] of rows.slice(0, IMPORT_ROW_LIMIT).entries()) {
    const rowNumber = index + 1;
    const cleanName = row.name.trim().slice(0, 160);
    const cleanSku = row.sku.trim().slice(0, 64).toUpperCase();
    const key = cleanSku.toLowerCase();
    if (!cleanName || !cleanSku) {
      skipped.push({ reason: 'missing', row: rowNumber, sku: cleanSku });
      continue;
    }
    if (seenInFile.has(key)) {
      skipped.push({ reason: 'repeated', row: rowNumber, sku: cleanSku });
      continue;
    }
    seenInFile.add(key);
    if (existing.has(key)) {
      skipped.push({
        reason: existing.get(key) ? 'archived' : 'exists',
        row: rowNumber,
        sku: cleanSku,
      });
      continue;
    }

    const payload = {
      name: cleanName,
      sku: cleanSku,
      category: (row.category.trim() || 'General').slice(0, 80),
      quantity: safeInt(row.quantity, 0, 10_000_000),
      price: safeMoney(row.price),
      lowStockThreshold: safeInt(row.lowStockThreshold, 1, 1_000_000),
    };

    try {
      if (useServerLedger()) {
        // One server call per row, keyed by the SKU: a retried import replays
        // the rows it already created instead of creating them twice (C6).
        // firestore.rules deny client item create, so this must go through ledgerApi.
        const result = await ledgerApi.createItem({
          requestId: `import-item-${cleanSku}`,
          ...payload,
        });
        if (result.replayed) {
          skipped.push({ reason: 'already-imported', row: rowNumber, sku: cleanSku });
        } else {
          createdCount += 1;
          existing.set(key, false);
        }
      } else {
        // Unit-test client ledger path (SHONCHOY_CLIENT_LEDGER=1).
        const itemId = makeId('itm');
        await setDoc(doc(db, 'items', itemId), {
          ownerId: uid,
          ...payload,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        createdCount += 1;
        existing.set(key, false);
      }
    } catch (error) {
      const code = (error as { code?: string }).code;
      const reason: ImportSkipReason | undefined =
        code === 'shonchoy/sku-taken' || code === 'shonchoy/sku-conflict'
          ? 'exists'
          : code === 'shonchoy/key-conflict'
            ? 'changed'
            : code === 'shonchoy/invalid-request'
              ? 'invalid'
              : undefined;
      if (reason) {
        skipped.push({ reason, row: rowNumber, sku: cleanSku });
        continue;
      }
      if (!useServerLedger()) {
        handleFirestoreError(error, OperationType.WRITE, 'items (sheet import)');
      }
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
  }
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

  if (useServerLedger()) {
    await ledgerApi.createItem({
      requestId: crypto.randomUUID(),
      name: cleanName,
      sku: cleanSku,
      category: cleanCategory,
      quantity: safeInt(body.quantity, 0, 10_000_000),
      price: safeMoney(body.price),
      lowStockThreshold: safeInt(body.lowStockThreshold, 1, 1_000_000),
    });
    return;
  }

  const itemId = makeId('itm');
  const path = `items/${itemId}`;
  try {
    await setDoc(doc(db, 'items', itemId), {
      ownerId: uid,
      name: cleanName,
      sku: cleanSku,
      category: cleanCategory,
      quantity: safeInt(body.quantity, 0, 10_000_000),
      price: safeMoney(body.price),
      lowStockThreshold: safeInt(body.lowStockThreshold, 1, 1_000_000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateInventoryItem(
  itemId: string,
  body: {
    name?: string;
    category?: string;
    quantity?: number;
    price?: number;
    lowStockThreshold?: number;
  }
): Promise<void> {
  const path = `items/${itemId}`;
  const ref = doc(db, 'items', itemId);

  const keys = Object.keys(body).filter(
    (k) => body[k as keyof typeof body] !== undefined
  );

  if (useServerLedger() && body.quantity !== undefined) {
    const snap = await getDocFromServer(ref);
    if (!snap.exists()) {
      throw new Error('Inventory item no longer exists.');
    }
    const current = safeInt(Number(snap.data().quantity), 0, 10_000_000);
    const next = safeInt(body.quantity, 0, 10_000_000);
    if (current !== next) {
      await ledgerApi.adjustStock({
        requestId: crypto.randomUUID(),
        itemId,
        reason: 'count',
        expectedFrom: current,
        quantity: next,
      });
    }
    // Non-quantity fields still update through the client until rules lock metadata.
    const meta: Record<string, unknown> = { updatedAt: serverTimestamp() };
    let hasMeta = false;
    if (body.name !== undefined) {
      const cleanName = body.name.trim().slice(0, 160);
      if (!cleanName) throw new Error('Item name cannot be empty.');
      meta.name = cleanName;
      hasMeta = true;
    }
    if (body.category !== undefined) {
      meta.category = (body.category.trim() || 'General').slice(0, 80);
      hasMeta = true;
    }
    if (body.price !== undefined) {
      meta.price = safeMoney(body.price);
      hasMeta = true;
    }
    if (body.lowStockThreshold !== undefined) {
      meta.lowStockThreshold = safeInt(body.lowStockThreshold, 1, 1_000_000);
      hasMeta = true;
    }
    if (hasMeta) {
      try {
        await updateDoc(ref, meta);
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
    }
    return;
  }

  if (keys.length === 1 && body.quantity !== undefined) {
    try {
      await updateDoc(ref, {
        quantity: safeInt(body.quantity, 0, 10_000_000),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
    return;
  }

  const updates: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (body.name !== undefined) {
    const cleanName = body.name.trim().slice(0, 160);
    if (!cleanName) throw new Error('Item name cannot be empty.');
    updates.name = cleanName;
  }
  if (body.category !== undefined) {
    updates.category = (body.category.trim() || 'General').slice(0, 80);
  }
  if (body.quantity !== undefined) {
    updates.quantity = safeInt(body.quantity, 0, 10_000_000);
  }
  if (body.price !== undefined) {
    updates.price = safeMoney(body.price);
  }
  if (body.lowStockThreshold !== undefined) {
    updates.lowStockThreshold = safeInt(body.lowStockThreshold, 1, 1_000_000);
  }

  try {
    await updateDoc(ref, updates);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteInventoryItem(itemId: string): Promise<void> {
  if (useServerLedger()) {
    await ledgerApi.archiveItem(itemId, { requestId: crypto.randomUUID() });
    return;
  }
  const path = `items/${itemId}`;
  try {
    await deleteDoc(doc(db, 'items', itemId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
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

export async function deleteCustomerRecord(customerId: string): Promise<void> {
  if (useServerLedger()) {
    await ledgerApi.archiveCustomer(customerId, { requestId: crypto.randomUUID() });
    return;
  }
  const path = `customers/${customerId}`;
  try {
    await deleteDoc(doc(db, 'customers', customerId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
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
  if (useServerLedger()) {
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
  if (useServerLedger()) {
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
  if (useServerLedger()) {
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
