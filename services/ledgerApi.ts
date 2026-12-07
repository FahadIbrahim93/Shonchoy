import { auth } from './firebase';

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
 * Authenticated POST to `/api/v1/ledger/*`. Keeps `requestId` on the caller;
 * maps transport failures to `shonchoy/server-unavailable` for the server-down banner.
 */
export async function ledgerPost<T>(
  path: string,
  body: Record<string, unknown>
): Promise<T> {
  const user = auth.currentUser;
  if (!user) {
    throw apiError(
      'shonchoy/unauthorized',
      'Your session has expired. Sign in again.',
      401
    );
  }

  let idToken: string;
  try {
    idToken = await user.getIdToken();
  } catch {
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
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify(body),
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

export const ledgerApi = {
  createSale: (body: Record<string, unknown>) =>
    ledgerPost<SaleApiResult>('/api/v1/ledger/sales', body),
  recordPayment: (body: Record<string, unknown>) =>
    ledgerPost<PaymentApiResult>('/api/v1/ledger/payments', body),
  cancelInvoice: (invoiceId: string, body: Record<string, unknown>) =>
    ledgerPost<CancelApiResult>(
      `/api/v1/ledger/invoices/${encodeURIComponent(invoiceId)}/cancel`,
      body
    ),
  adjustStock: (body: Record<string, unknown>) =>
    ledgerPost<StockAdjustApiResult>('/api/v1/ledger/stock-adjustments', body),
  createItem: (body: Record<string, unknown>) =>
    ledgerPost<CreateItemApiResult>('/api/v1/ledger/items', body),
  archiveItem: (id: string, body: Record<string, unknown>) =>
    ledgerPost<ArchiveApiResult>(
      `/api/v1/ledger/items/${encodeURIComponent(id)}/archive`,
      body
    ),
  archiveCustomer: (id: string, body: Record<string, unknown>) =>
    ledgerPost<ArchiveApiResult>(
      `/api/v1/ledger/customers/${encodeURIComponent(id)}/archive`,
      body
    ),
};
