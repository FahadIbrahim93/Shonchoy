// The browser's only path for money and stock writes after ledger PR B-2:
// the server ledger API (/api/v1/ledger). Every call carries the signed-in
// owner's Firebase ID token; the server takes the owner from the token only.
//
// Server-down behaviour (design §8, no queue): a call that can't connect,
// takes longer than 10 s, or gets a 5xx fails with
// `shonchoy/server-unavailable`. Nothing is queued or resent in the
// background: the form keeps its inputs and its requestId, and the owner's
// Retry resends the same requestId, so a sale that did commit is returned,
// not made twice.

export const LEDGER_TIMEOUT_MS = 10_000;

export type LedgerApiErrorCode =
  | 'shonchoy/server-unavailable'
  | 'shonchoy/session-expired'
  | 'shonchoy/request-failed'
  | (string & {});

export class LedgerApiError extends Error {
  code: LedgerApiErrorCode;
  status: number;
  details?: Record<string, unknown>;
  constructor(code: LedgerApiErrorCode, message: string, status = 0, details?: Record<string, unknown>) {
    super(message);
    this.name = 'LedgerApiError';
    this.code = code;
    this.status = status;
    if (details) this.details = details;
  }
}

type TokenSource = (uid: string) => Promise<string>;

interface LedgerApiConfig {
  baseUrl: string;
  timeoutMs: number;
  fetch: typeof fetch;
  getToken: TokenSource;
}

const notConfigured: TokenSource = async () => {
  throw new LedgerApiError('shonchoy/session-expired', 'Your session has expired. Sign in again.', 401);
};

const config: LedgerApiConfig = {
  baseUrl: '',
  timeoutMs: LEDGER_TIMEOUT_MS,
  fetch: (input, init) => globalThis.fetch(input, init),
  getToken: notConfigured,
};

/** Set the token source (the app does this once) or, in tests, the base URL and transport. */
export function configureLedgerApi(next: Partial<LedgerApiConfig>): void {
  Object.assign(config, next);
}

const unavailable = (details: Record<string, unknown>) =>
  new LedgerApiError(
    'shonchoy/server-unavailable',
    'Not recorded yet. Nothing was saved. Check the connection and press Retry.',
    0,
    details
  );

/** POST one ledger call. Resolves with the server's JSON, or throws a LedgerApiError. */
export async function ledgerPost<T>(uid: string, path: string, body: Record<string, unknown>): Promise<T> {
  let token: string;
  try {
    token = await config.getToken(uid);
  } catch {
    throw new LedgerApiError('shonchoy/session-expired', 'Your session has expired. Sign in again.', 401);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), config.timeoutMs);
  let response: Response;
  try {
    response = await config.fetch(`${config.baseUrl}/api/v1/ledger${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch {
    throw unavailable({ cause: controller.signal.aborted ? 'timeout' : 'network' });
  } finally {
    clearTimeout(timer);
  }
  const payload = (await response.json().catch(() => null)) as
    | ({ error?: string; code?: string; details?: Record<string, unknown> } & Record<string, unknown>)
    | null;
  if (response.ok && payload) return payload as T;
  if (response.ok || response.status >= 500) {
    throw unavailable({ cause: 'server', status: response.status, serverCode: payload?.code });
  }
  if (response.status === 401) {
    throw new LedgerApiError('shonchoy/session-expired', 'Your session has expired. Sign in again.', 401);
  }
  throw new LedgerApiError(
    payload?.code || 'shonchoy/request-failed',
    payload?.error || `The ledger refused this request (${response.status}).`,
    response.status,
    payload?.details
  );
}
