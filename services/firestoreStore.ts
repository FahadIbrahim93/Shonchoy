import { updateProfile, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  updateDoc,
  where,
  type DocumentData,
  type Unsubscribe,
  type UpdateData,
} from 'firebase/firestore';
import type {
  CreditNote,
  Customer,
  InventoryItem,
  Invoice,
  Payment,
  UserBusinessProfile,
} from '../types';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { bindLedgerAuth } from './ledgerApi.ts';
import {
  creditNoteFromRecord,
  invoiceFromRecord,
  paymentFromRecord,
  toIsoString,
} from './ledgerRecords.ts';
import {
  customerFromRecord,
  defaultUserProfileFields,
  mapUserProfileDoc,
  normalizeBrandAccent,
  normalizeBusinessType,
  normalizeInvoiceTemplate,
  safeInt,
  safeVatRate,
  sanitizeGoogleResourceId,
  sanitizeInvoicePrefix,
  sanitizeTaxLabel,
} from './storeProfile.ts';

/** Live listener window for money history (SCORECARD N3). Unpaid open invoices
 * are merged from a second query so Overview dues stay correct beyond the window. */
export const LIVE_LEDGER_LIMIT = 400;
export const OPEN_INVOICE_LIMIT = 200;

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

function sortByIsoDesc<T>(rows: T[], pickIso: (row: T) => string): T[] {
  return [...rows].sort((a, b) => pickIso(b).localeCompare(pickIso(a)));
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
      callbacks.onPayments(
        snap.docs.map((d) => paymentFromRecord(d.id, d.data()))
      );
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
  const payload: UpdateData<DocumentData> = {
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

