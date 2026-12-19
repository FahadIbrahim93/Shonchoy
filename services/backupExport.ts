import {
  collection,
  doc,
  getDocFromServer,
  getDocsFromServer,
  query,
  where,
} from 'firebase/firestore';
import type { UserBusinessProfile } from '../types';
import { db } from './firebase';
import {
  creditNoteFromRecord,
  invoiceFromRecord,
  paymentFromRecord,
  toIsoString,
} from './ledgerRecords.ts';
import { customerFromRecord, mapUserProfileDoc } from './storeProfile.ts';

/**
 * Full-ledger backup export (B1).
 *
 * The live listeners in firestoreStore.ts only keep a recent window
 * (LIVE_LEDGER_LIMIT invoices, payments and credit notes, plus OPEN_INVOICE_LIMIT
 * open invoices). A backup built from that in-memory state silently drops older
 * records, and its summary counts match the truncated rows, so restore cannot
 * tell it apart from a complete backup by counts alone.
 *
 * This export reads every owner record straight from the server, with no limit,
 * and marks the file as a complete export (version 3, complete: true). Restore
 * refuses a backup without that marker once any windowed collection reaches the
 * listener window, and refuses any backup whose summary disagrees with its rows.
 */
export const BACKUP_VERSION = 3 as const;

export interface BackupSummary {
  itemsCount: number;
  customersCount: number;
  invoicesCount: number;
  paymentsCount: number;
  creditNotesCount: number;
}

export async function buildFullBackup(uid: string, fallbackProfile: UserBusinessProfile | null) {
  const owned = (name: string) =>
    getDocsFromServer(query(collection(db, name), where('ownerId', '==', uid)));

  const [profileSnap, itemSnap, customerSnap, invoiceSnap, paymentSnap, creditNoteSnap] =
    await Promise.all([
      getDocFromServer(doc(db, 'users', uid)),
      owned('items'),
      owned('customers'),
      owned('invoices'),
      owned('payments'),
      owned('creditNotes'),
    ]);

  const items = itemSnap.docs.map((d) => {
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
      ...(typeof data.archived === 'boolean' ? { archived: data.archived } : {}),
    };
  });
  const customers = customerSnap.docs.map((d) => {
    const data = d.data();
    return {
      ...customerFromRecord(d.id, data),
      ...(typeof data.archived === 'boolean' ? { archived: data.archived } : {}),
    };
  });
  const invoices = invoiceSnap.docs.map((d) =>
    invoiceFromRecord(d.id, d.data() as Record<string, unknown>)
  );
  const payments = paymentSnap.docs.map((d) => paymentFromRecord(d.id, d.data()));
  const creditNotes = creditNoteSnap.docs.map((d) =>
    creditNoteFromRecord(d.id, d.data() as Record<string, unknown>)
  );

  const businessProfile = profileSnap.exists()
    ? mapUserProfileDoc(uid, profileSnap.data() as Record<string, unknown>)
    : fallbackProfile;
  if (!businessProfile || businessProfile.uid !== uid) {
    throw new Error('The shop profile could not be read. Sign in again and retry the export.');
  }

  const summary: BackupSummary = {
    itemsCount: items.length,
    customersCount: customers.length,
    invoicesCount: invoices.length,
    paymentsCount: payments.length,
    creditNotesCount: creditNotes.length,
  };

  return {
    version: BACKUP_VERSION,
    complete: true as const,
    exportedAt: new Date().toISOString(),
    businessProfile,
    summary,
    items,
    customers,
    invoices,
    payments,
    creditNotes,
  };
}
