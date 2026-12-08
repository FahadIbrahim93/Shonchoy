import type { DayEndReport } from './dayEndReport.ts';
import type { CollectionSummary } from './paymentCollections.ts';

export type LedgerApiError = Error & {
  code: string;
  status?: number;
  details?: Record<string, unknown>;
};

const TIMEOUT_MS = 10_000;

function apiError(
  code: string,
  message: string,
  status?: number,
  details?: Record<string, unknown>
): LedgerApiError {
  return Object.assign(new Error(message), { code, status, details });
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  try {
    return (await response.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/**
 * Authenticated call to `/api/v1/ledger/*`. The caller supplies the Firebase ID
 * token so this module has no `./firebase` import (emulator fixtures only hook
 * that binding for `firestoreStore.ts`).
 */
async function send<T>(
  path: string,
  method: 'GET' | 'POST',
  body: Record<string, unknown> | undefined,
  idToken: string
): Promise<T> {
  if (!idToken) {
    throw apiError(
      'shonchoy/unauthorized',
      'Your session has expired. Sign in again.',
      401
    );
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(path, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        Authorization: `Bearer ${idToken}`,
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const payload = await readJson(response);
    if (!response.ok) {
      throw apiError(
        typeof payload.code === 'string' ? payload.code : 'shonchoy/invalid-request',
        typeof payload.error === 'string'
          ? payload.error
          : `Request failed (${response.status})`,
        response.status,
        (payload.details as Record<string, unknown> | undefined) ??
          (payload.customerId
            ? { customerId: payload.customerId }
            : undefined)
      );
    }
    return payload as T;
  } catch (error) {
    if ((error as LedgerApiError)?.code?.startsWith('shonchoy/')) throw error;
    throw apiError(
      'shonchoy/server-unavailable',
      'Not recorded yet. Nothing was saved. Check the connection and press Retry.',
      503
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function ledgerPost<T>(
  path: string,
  body: Record<string, unknown>,
  idToken: string
): Promise<T> {
  return send<T>(path, 'POST', body, idToken);
}

export async function ledgerGet<T>(path: string, idToken: string): Promise<T> {
  return send<T>(path, 'GET', undefined, idToken);
}

export type SaleApiResult = {
  invoiceId: string;
  invoiceNumber: string;
  replayed: boolean;
  total: number;
  paid: boolean;
};

export type PaymentApiResult = {
  paymentId: string;
  invoiceId: string;
  replayed: boolean;
  amount: number;
  amountPaid: number;
  paid: boolean;
};

export type CancelApiResult = {
  invoiceId: string;
  creditNoteId: string;
  creditNoteNumber: string;
  replayed: boolean;
};

export type StockAdjustApiResult = {
  itemId: string;
  from: number;
  to: number;
  replayed: boolean;
};

export type CreateItemApiResult = {
  itemId: string;
  replayed: boolean;
};

export type ArchiveApiResult = {
  id: string;
  replayed: boolean;
};

type TokenFn = () => Promise<string>;

let resolveIdToken: TokenFn = async () => {
  throw apiError(
    'shonchoy/unauthorized',
    'Your session has expired. Sign in again.',
    401
  );
};

/** Wired once from firestoreStore so ledger calls reuse the same auth binding. */
export function bindLedgerAuth(getIdToken: TokenFn): void {
  resolveIdToken = getIdToken;
}

async function post<T>(path: string, body: Record<string, unknown>): Promise<T> {
  return ledgerPost<T>(path, body, await resolveIdToken());
}

async function get<T>(path: string): Promise<T> {
  return ledgerGet<T>(path, await resolveIdToken());
}

export const ledgerApi = {
  createSale: (body: Record<string, unknown>) =>
    post<SaleApiResult>('/api/v1/ledger/sales', body),
  recordPayment: (body: Record<string, unknown>) =>
    post<PaymentApiResult>('/api/v1/ledger/payments', body),
  cancelInvoice: (invoiceId: string, body: Record<string, unknown>) =>
    post<CancelApiResult>(
      `/api/v1/ledger/invoices/${encodeURIComponent(invoiceId)}/cancel`,
      body
    ),
  adjustStock: (body: Record<string, unknown>) =>
    post<StockAdjustApiResult>('/api/v1/ledger/stock-adjustments', body),
  createItem: (body: Record<string, unknown>) =>
    post<CreateItemApiResult>('/api/v1/ledger/items', body),
  archiveItem: (id: string, body: Record<string, unknown>) =>
    post<ArchiveApiResult>(
      `/api/v1/ledger/items/${encodeURIComponent(id)}/archive`,
      body
    ),
  archiveCustomer: (id: string, body: Record<string, unknown>) =>
    post<ArchiveApiResult>(
      `/api/v1/ledger/customers/${encodeURIComponent(id)}/archive`,
      body
    ),
  dayEndReport: (day: string) =>
    get<DayEndReport>(
      `/api/v1/ledger/reports/day-end?day=${encodeURIComponent(day)}`
    ),
  collections: () =>
    get<CollectionSummary>('/api/v1/ledger/reports/collections'),
};
