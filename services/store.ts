import type {
  Customer,
  InventoryItem,
  Invoice,
  InvoiceLineItem,
  Payment,
  PaymentMethod,
  UserBusinessProfile,
} from '../types';

/**
 * The store the app calls, loaded on demand.
 *
 * The unauthenticated landing route must not pay for the Firestore SDK (~180 kB
 * gzip). `App.tsx` imports this thin gateway instead of `firestoreStore.ts`
 * directly; the first authenticated call loads that module (and, with it, the
 * Firestore client) once. Every later call reuses the same module instance, so
 * the client is initialised exactly once and no call races it: they all await
 * the same promise.
 *
 * Signatures are derived from the implementation, so a change there fails the
 * type check here rather than silently drifting.
 */
type Store = typeof import('./firestoreStore.ts');

let loaded: Promise<Store> | null = null;

export function loadStore(): Promise<Store> {
  loaded ??= import('./firestoreStore.ts');
  return loaded;
}

/** True once the authenticated store module has been requested. */
export function isStoreLoaded(): boolean {
  return loaded !== null;
}

export async function ensureUserProfile(
  ...args: Parameters<Store['ensureUserProfile']>
): ReturnType<Store['ensureUserProfile']> {
  return (await loadStore()).ensureUserProfile(...args);
}

export async function updateUserBusinessProfile(
  ...args: Parameters<Store['updateUserBusinessProfile']>
): ReturnType<Store['updateUserBusinessProfile']> {
  return (await loadStore()).updateUserBusinessProfile(...args);
}

export async function importInventoryItemsBatch(
  ...args: Parameters<Store['importInventoryItemsBatch']>
): ReturnType<Store['importInventoryItemsBatch']> {
  return (await loadStore()).importInventoryItemsBatch(...args);
}

export async function importCustomersBatch(
  ...args: Parameters<Store['importCustomersBatch']>
): ReturnType<Store['importCustomersBatch']> {
  return (await loadStore()).importCustomersBatch(...args);
}

export async function createInventoryItem(
  ...args: Parameters<Store['createInventoryItem']>
): ReturnType<Store['createInventoryItem']> {
  return (await loadStore()).createInventoryItem(...args);
}

export async function updateInventoryItem(
  ...args: Parameters<Store['updateInventoryItem']>
): ReturnType<Store['updateInventoryItem']> {
  return (await loadStore()).updateInventoryItem(...args);
}

export async function deleteInventoryItem(
  ...args: Parameters<Store['deleteInventoryItem']>
): ReturnType<Store['deleteInventoryItem']> {
  return (await loadStore()).deleteInventoryItem(...args);
}

export async function createCustomerRecord(
  ...args: Parameters<Store['createCustomerRecord']>
): ReturnType<Store['createCustomerRecord']> {
  return (await loadStore()).createCustomerRecord(...args);
}

export async function updateCustomerRecord(
  ...args: Parameters<Store['updateCustomerRecord']>
): ReturnType<Store['updateCustomerRecord']> {
  return (await loadStore()).updateCustomerRecord(...args);
}

export async function deleteCustomerRecord(
  ...args: Parameters<Store['deleteCustomerRecord']>
): ReturnType<Store['deleteCustomerRecord']> {
  return (await loadStore()).deleteCustomerRecord(...args);
}

export async function createInvoiceAtomic(
  ...args: Parameters<Store['createInvoiceAtomic']>
): ReturnType<Store['createInvoiceAtomic']> {
  return (await loadStore()).createInvoiceAtomic(...args);
}

export async function deleteInvoiceWithoutPayments(
  ...args: Parameters<Store['deleteInvoiceWithoutPayments']>
): ReturnType<Store['deleteInvoiceWithoutPayments']> {
  return (await loadStore()).deleteInvoiceWithoutPayments(...args);
}

export async function recordPaymentAtomic(
  ...args: Parameters<Store['recordPaymentAtomic']>
): ReturnType<Store['recordPaymentAtomic']> {
  return (await loadStore()).recordPaymentAtomic(...args);
}

/**
 * Subscriptions keep the synchronous `Unsubscribe` contract callers rely on in
 * effects. Until the store finishes loading the returned function only marks the
 * subscription cancelled, so a sign-out during that window never leaves a
 * listener attached.
 */
export function subscribeOwnerStore(
  ...args: Parameters<Store['subscribeOwnerStore']>
): ReturnType<Store['subscribeOwnerStore']> {
  let stop: ReturnType<Store['subscribeOwnerStore']> | undefined;
  let cancelled = false;
  void loadStore().then(
    (store) => {
      if (cancelled) return;
      stop = store.subscribeOwnerStore(...args);
    },
    (error) => {
      if (!cancelled) args[1].onError(error instanceof Error ? error : new Error(String(error)));
    }
  );
  return () => {
    cancelled = true;
    stop?.();
  };
}

export type { Customer, InventoryItem, Invoice, InvoiceLineItem, Payment, PaymentMethod, UserBusinessProfile };
