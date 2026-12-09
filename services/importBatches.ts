import {
  doc,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import type {
  Customer,
  CustomerAddressEntry,
  InventoryItem,
} from '../types';
import { db, handleFirestoreError, OperationType } from './firebase.ts';
import {
  IMPORT_ROW_LIMIT,
  type ImportResult,
  type ImportSkip,
  type ImportSkipReason,
} from './importSummary.ts';
import { ledgerApi } from './ledgerApi.ts';
import { serverLedgerEnabled } from './ledgerMode.ts';
import { normalizeCustomerEmail, safeInt, safeMoney } from './storeProfile.ts';

function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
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
      if (serverLedgerEnabled()) {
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
      if (!serverLedgerEnabled()) {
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

