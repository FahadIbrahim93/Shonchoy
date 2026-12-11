import type { LegalLocale } from '../domain/legal.ts';

export type ConsentStatus = { version: string; accepted: boolean; acceptedAt: string | null };

export type ConsentErrorCode =
  | 'shonchoy/legal-version-changed'
  | 'shonchoy/consent-unavailable';

export type ConsentError = Error & { code: ConsentErrorCode; status?: number };

type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;
type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

const PATH = '/api/v1/legal/consent';

function consentError(code: ConsentErrorCode, message: string, status?: number): ConsentError {
  return Object.assign(new Error(message), { code, status });
}

export function consentCacheKey(uid: string, version: string): string {
  return `shonchoy_consent_${uid}_${version}`;
}

/**
 * Talks to the consent API and remembers an acceptance on this device, so a
 * shop that already agreed can still open the till when the network is down.
 * The server record is the evidence; the device cache is only a convenience.
 */
export function createConsentClient(deps: {
  getIdToken: () => Promise<string>;
  fetch?: FetchFn;
  storage?: StorageLike | null;
}) {
  const doFetch: FetchFn = deps.fetch ?? ((input, init) => fetch(input, init));
  const storage = deps.storage ?? null;

  async function request(method: 'GET' | 'POST', body?: unknown): Promise<ConsentStatus> {
    let response: Response;
    try {
      const token = await deps.getIdToken();
      response = await doFetch(PATH, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw consentError('shonchoy/consent-unavailable', 'network');
    }
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (response.status === 409 && payload.code === 'shonchoy/legal-version-changed') {
      throw consentError('shonchoy/legal-version-changed', 'version changed', 409);
    }
    if (!response.ok) {
      throw consentError('shonchoy/consent-unavailable', String(payload.error ?? response.status), response.status);
    }
    return {
      version: String(payload.version ?? ''),
      accepted: payload.accepted === true,
      acceptedAt: typeof payload.acceptedAt === 'string' ? payload.acceptedAt : null,
    };
  }

  const remember = (uid: string, status: ConsentStatus) => {
    if (status.accepted) {
      try {
        storage?.setItem(consentCacheKey(uid, status.version), status.acceptedAt ?? 'yes');
      } catch {
        // Private browsing or a full quota: the server record still stands.
      }
    }
  };

  return {
    acceptedOnThisDevice(uid: string, version: string): boolean {
      try {
        return Boolean(storage?.getItem(consentCacheKey(uid, version)));
      } catch {
        return false;
      }
    },
    async status(uid: string): Promise<ConsentStatus> {
      const status = await request('GET');
      remember(uid, status);
      return status;
    },
    async accept(uid: string, version: string, locale: LegalLocale): Promise<ConsentStatus> {
      const status = await request('POST', { version, locale });
      remember(uid, status);
      return status;
    },
  };
}

export type ConsentClient = ReturnType<typeof createConsentClient>;

export type GateState =
  | { kind: 'checking' }
  | { kind: 'accepted' }
  | { kind: 'needs-acceptance' }
  | { kind: 'outdated' }
  | { kind: 'unavailable' };

/**
 * What the gate shows after asking the server. A network failure lets an owner
 * who already accepted this version on this device through, so a dropped
 * connection never locks the till; anyone else sees a retry screen.
 */
export function gateStateAfterCheck(
  result: { status: ConsentStatus } | { error: unknown },
  clientVersion: string,
  acceptedOnThisDevice: boolean
): GateState {
  if ('status' in result) {
    if (result.status.version && result.status.version !== clientVersion) return { kind: 'outdated' };
    return result.status.accepted ? { kind: 'accepted' } : { kind: 'needs-acceptance' };
  }
  const code = (result.error as { code?: string } | null)?.code;
  if (code === 'shonchoy/legal-version-changed') return { kind: 'outdated' };
  return acceptedOnThisDevice ? { kind: 'accepted' } : { kind: 'unavailable' };
}
