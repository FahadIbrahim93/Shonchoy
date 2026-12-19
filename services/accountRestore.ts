// Client pre-checks for the Account "Restore JSON backup" control.
// These checks only avoid obviously bad uploads. The server (/api/v1/restore)
// stays authoritative for ownership, validation, empty-ledger and retry rules;
// nothing here is an authorization decision.

export const RESTORE_MAX_BYTES = 4 * 1024 * 1024;

export type RestoreLocale = 'en' | 'bn';

export type RestoreFileCheck =
  | { ok: true; payload: Record<string, unknown> }
  | { ok: false; message: string };

const COPY = {
  tooLarge: {
    en: 'Backup file exceeds 4 MB. Choose a smaller JSON backup.',
    bn: 'ব্যাকআপ ফাইল ৪ MB-এর বেশি। ছোট JSON ব্যাকআপ নির্বাচন করুন।',
  },
  malformed: {
    en: 'This file is not valid JSON. Choose a Shonchoy JSON backup.',
    bn: 'এই ফাইলটি বৈধ JSON নয়। একটি সঞ্চয় JSON ব্যাকআপ বেছে নিন।',
  },
  signedOut: {
    en: 'Your session has expired. Please sign in again, then retry the restore.',
    bn: 'আপনার সেশনের মেয়াদ শেষ। আবার সাইন ইন করে ফেরানোর চেষ্টা করুন।',
  },
  network: {
    en: 'Restore could not reach the server. Nothing was changed; try again.',
    bn: 'সার্ভারে পৌঁছানো যায়নি। কিছুই বদলায়নি; আবার চেষ্টা করুন।',
  },
  restored: {
    en: 'Ledger restored from backup.',
    bn: 'ব্যাকআপ থেকে হিসাব ফেরানো হয়েছে।',
  },
  already: {
    en: 'This backup was already restored.',
    bn: 'এই ব্যাকআপটি আগেই ফেরানো হয়েছে।',
  },
  failed: {
    en: 'Restore failed.',
    bn: 'ফেরানো যায়নি।',
  },
} as const;

export function restoreMessage(key: keyof typeof COPY, locale: RestoreLocale): string {
  return COPY[key][locale === 'bn' ? 'bn' : 'en'];
}

/** Size and JSON checks only. Shape, ownership and money rules are the server's. */
export async function readRestoreFile(
  file: { size: number; text(): Promise<string> },
  locale: RestoreLocale
): Promise<RestoreFileCheck> {
  if (file.size > RESTORE_MAX_BYTES) {
    return { ok: false, message: restoreMessage('tooLarge', locale) };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    return { ok: false, message: restoreMessage('malformed', locale) };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, message: restoreMessage('malformed', locale) };
  }
  return { ok: true, payload: parsed as Record<string, unknown> };
}

export function describeBackupCounts(payload: Record<string, unknown>): {
  items: number;
  customers: number;
  invoices: number;
  payments: number;
} {
  const count = (value: unknown) => (Array.isArray(value) ? value.length : 0);
  return {
    items: count(payload.items),
    customers: count(payload.customers),
    invoices: count(payload.invoices),
    payments: count(payload.payments),
  };
}

export function restoreConfirmText(payload: Record<string, unknown>, locale: RestoreLocale): string {
  const c = describeBackupCounts(payload);
  return locale === 'bn'
    ? `এই ব্যাকআপে ${c.items}টি পণ্য, ${c.customers} জন কাস্টমার, ${c.invoices}টি ইনভয়েস ও ${c.payments}টি রসিদ আছে। সম্পূর্ণ হিসাব শুধু একই অ্যাকাউন্টের খালি দোকানে ফেরানো যায়; সার্ভার এটি যাচাই করে। বর্তমান রেকর্ড মুছে বা বদলে যাবে না। চালিয়ে যাবেন?`
    : `This backup contains ${c.items} items, ${c.customers} customers, ${c.invoices} invoices and ${c.payments} receipts. A full restore only works in the empty shop of the same account; the server checks this. Existing records are not deleted or overwritten. Continue?`;
}

export type RestoreOutcome =
  | { ok: true; restored: boolean; message: string }
  | { ok: false; status: number; message: string };

type TokenUser = { getIdToken(): Promise<string> };

/**
 * Sends the backup unchanged to the server. The owner comes only from the
 * verified ID token on the server; the file's uid is never trusted here.
 */
export async function postRestore(
  payload: unknown,
  user: TokenUser | null,
  locale: RestoreLocale,
  fetchImpl: typeof fetch = fetch
): Promise<RestoreOutcome> {
  if (!user) return { ok: false, status: 401, message: restoreMessage('signedOut', locale) };
  let token: string;
  try {
    token = await user.getIdToken();
  } catch {
    return { ok: false, status: 401, message: restoreMessage('signedOut', locale) };
  }
  let response: Response;
  try {
    response = await fetchImpl('/api/v1/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify(payload),
    });
  } catch {
    return { ok: false, status: 0, message: restoreMessage('network', locale) };
  }
  const body = (await response.json().catch(() => ({}))) as { restored?: boolean; error?: string };
  if (response.status === 401) {
    return { ok: false, status: 401, message: restoreMessage('signedOut', locale) };
  }
  if (response.status === 413) {
    return { ok: false, status: 413, message: restoreMessage('tooLarge', locale) };
  }
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      message: typeof body.error === 'string' && body.error ? body.error : restoreMessage('failed', locale),
    };
  }
  const restored = body.restored !== false;
  return { ok: true, restored, message: restoreMessage(restored ? 'restored' : 'already', locale) };
}
