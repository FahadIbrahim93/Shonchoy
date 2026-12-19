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
    en: 'Restore could not reach the server. Check the ledger before trying again.',
    bn: 'সার্ভারে পৌঁছানো যায়নি। আবার চেষ্টা করার আগে হিসাব দেখে নিন।',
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
  wrongShop: {
    en: 'Choose a backup belonging to this shop.',
    bn: 'এই দোকানের ব্যাকআপ বেছে নিন।',
  },
  notEmpty: {
    en: 'Full restore requires an empty shop ledger.',
    bn: 'সম্পূর্ণ ফেরানোর জন্য দোকানের হিসাব খালি থাকতে হবে।',
  },
  unverified: {
    en: 'A verified owner account is required.',
    bn: 'যাচাই করা মালিক অ্যাকাউন্ট লাগবে।',
  },
  invalidBackup: {
    en: 'This backup is not valid. Choose a Shonchoy JSON backup.',
    bn: 'এই ব্যাকআপটি বৈধ নয়। একটি সঞ্চয় JSON ব্যাকআপ বেছে নিন।',
  },
  needsReview: {
    en: 'This backup contains payments that need review. No records were restored.',
    bn: 'এই ব্যাকআপে এমন রসিদ আছে যেগুলো যাচাই করা দরকার। কোনো রেকর্ড ফেরানো হয়নি।',
  },
  duplicate: {
    en: 'This backup contains duplicate or empty records.',
    bn: 'এই ব্যাকআপে একই রেকর্ড একাধিকবার আছে, অথবা কোনো রেকর্ড খালি।',
  },
  invalidContents: {
    en: 'This backup failed the server checks. No records were restored.',
    bn: 'এই ব্যাকআপ সার্ভারের যাচাইয়ে উত্তীর্ণ হয়নি। কোনো রেকর্ড ফেরানো হয়নি।',
  },
  tooManyWrites: {
    en: 'This backup is too large to restore in one step.',
    bn: 'এই ব্যাকআপ এক ধাপে ফেরানোর জন্য খুব বড়।',
  },
  paymentKey: {
    en: 'A payment retry key conflicts with this backup.',
    bn: 'একটি রসিদের পুনরায় চেষ্টার তথ্য এই ব্যাকআপের সঙ্গে মেলে না।',
  },
  commitFailed: {
    en: 'Restore could not commit. Check the ledger before trying again.',
    bn: 'ফেরানো সম্পন্ন হয়নি। আবার চেষ্টা করার আগে হিসাব দেখে নিন।',
  },
  rateLimited: {
    en: 'Too many restore attempts. Please wait and try again.',
    bn: 'ফেরানোর চেষ্টা অনেকবার হয়েছে। কিছুক্ষণ অপেক্ষা করে আবার চেষ্টা করুন।',
  },
  unavailable: {
    en: 'Restore is temporarily unavailable. Please try again later.',
    bn: 'ফেরানো সাময়িকভাবে করা যাচ্ছে না। কিছুক্ষণ পরে আবার চেষ্টা করুন।',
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


/** Known server rejections, matched on the English text the restore route returns. */
function rejectionKey(error: string, status: number): keyof typeof COPY | null {
  if (status === 503 || error.startsWith('Rate limit service unavailable')) return 'unavailable';
  if (status === 429 || error.startsWith('Too many requests')) return 'rateLimited';
  if (error === 'Choose a backup belonging to this shop.') return 'wrongShop';
  if (error === 'Full restore requires an empty shop ledger.') return 'notEmpty';
  if (error === 'A verified owner account is required.') return 'unverified';
  if (error.startsWith('Invalid backup')) return 'invalidBackup';
  if (error.startsWith('This backup contains payments that need review')) return 'needsReview';
  if (error.startsWith('This backup needs ') && error.includes('writes')) return 'tooManyWrites';
  if (error === 'A payment retry key conflicts with this backup.') return 'paymentKey';
  if (error.startsWith('Restore could not commit')) return 'commitFailed';
  if (
    error.startsWith('The backup contains a duplicate or empty ') ||
    error === 'The backup contains duplicate record or payment identifiers.'
  ) {
    return 'duplicate';
  }
  if (
    error.startsWith('A receipt ') ||
    error.startsWith('A credit note ') ||
    error.startsWith('Invoice ') ||
    error.startsWith('Credit note ') ||
    error.startsWith('Cancelled invoice ')
  ) {
    return 'invalidContents';
  }
  return null;
}

function rejectionMessage(error: unknown, status: number, locale: RestoreLocale): string {
  if (typeof error === 'string' && error) {
    const key = rejectionKey(error, status);
    if (key) return restoreMessage(key, locale);
    return error;
  }
  if (status === 503) return restoreMessage('unavailable', locale);
  if (status === 429) return restoreMessage('rateLimited', locale);
  return restoreMessage('failed', locale);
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
      message: rejectionMessage(body.error, response.status, locale),
    };
  }
  const restored = body.restored !== false;
  return { ok: true, restored, message: restoreMessage(restored ? 'restored' : 'already', locale) };
}
