import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  type DocumentData,
  type UpdateData,
} from 'firebase/firestore';
import type {
  Customer,
  CustomerAddressEntry,
  InventoryItem,
} from '../types';
import { db, handleFirestoreError, OperationType } from './firebase';
import { ledgerApi } from './ledgerApi.ts';
import { serverLedgerEnabled } from './ledgerMode.ts';
import { normalizeCustomerEmail, safeInt, safeMoney } from './storeProfile.ts';
import { planStockCount } from '../domain/stockCount.ts';

function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`;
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

  if (serverLedgerEnabled()) {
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
  },
  options: {
    /**
     * Quantity shown when the edit form (or +/- / quick-restock control)
     * opened. Sent to the server as `expectedFrom` for the count
     * compare-and-set. Required on the server-ledger path when `quantity`
     * is given; never re-read at save time.
     */
    openedQuantity?: number;
  } = {}
): Promise<void> {
  const path = `items/${itemId}`;
  const ref = doc(db, 'items', itemId);

  const keys = Object.keys(body).filter(
    (k) => body[k as keyof typeof body] !== undefined
  );

  if (serverLedgerEnabled() && body.quantity !== undefined) {
    // Compare-and-set against the quantity the owner saw when the form opened.
    // Re-reading the stored quantity here would make the check always pass and
    // let a stale count silently overwrite a sale made in between.
    const plan = planStockCount({
      openedQuantity: options.openedQuantity,
      countedQuantity: body.quantity,
    });
    if (plan.send) {
      await ledgerApi.adjustStock({
        requestId: crypto.randomUUID(),
        itemId,
        reason: 'count',
        expectedFrom: plan.expectedFrom,
        quantity: plan.quantity,
      });
    }
    // Non-quantity fields still update through the client until rules lock metadata.
    const meta: UpdateData<DocumentData> = { updatedAt: serverTimestamp() };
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

  const updates: UpdateData<DocumentData> = {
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
  if (serverLedgerEnabled()) {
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
  if (serverLedgerEnabled()) {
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

