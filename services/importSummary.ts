import type { Locale } from '../types';

// Why a product row was not imported (follow-up F6). The server creates
// products one row at a time; nothing is skipped silently.
export type ImportSkipReason =
  | 'missing'          // no name or no SKU
  | 'exists'           // the SKU is already in Inventory
  | 'archived'         // the SKU belongs to an archived product
  | 'repeated'         // the same SKU appears earlier in this file
  | 'already-imported' // this exact row was imported before (a retry)
  | 'changed'          // this SKU was imported before with different values
  | 'invalid'          // the server refused the values (price, quantity, length)
  | 'over-limit';      // past the 100-row limit of one import

export interface ImportSkip { reason: ImportSkipReason; row: number; sku: string }
export interface ImportResult { createdCount: number; skippedCount: number; skipped: ImportSkip[] }

export const IMPORT_ROW_LIMIT = 100;

const COPY: Record<Locale, { imported: (n: number) => string; skipped: (n: number) => string; reasons: Record<ImportSkipReason, string>; rows: string }> = {
  en: {
    imported: (n) => `Imported ${n} new product(s).`,
    skipped: (n) => `Skipped ${n}:`,
    rows: 'row',
    reasons: {
      missing: 'missing name or SKU',
      exists: 'SKU already in Inventory',
      archived: 'SKU of an archived product (use a new SKU)',
      repeated: 'SKU repeated in the file',
      'already-imported': 'already imported earlier',
      changed: 'imported earlier with different values (edit it in Inventory)',
      invalid: 'refused: check name, price and quantity',
      'over-limit': `over the ${IMPORT_ROW_LIMIT}-row limit (import the rest separately)`,
    },
  },
  bn: {
    imported: (n) => `${n}টি নতুন পণ্য যোগ হয়েছে।`,
    skipped: (n) => `${n}টি বাদ গেছে:`,
    rows: 'সারি',
    reasons: {
      missing: 'নাম বা SKU নেই',
      exists: 'এই SKU ইনভেন্টরিতে আগেই আছে',
      archived: 'আর্কাইভ করা পণ্যের SKU (নতুন SKU দিন)',
      repeated: 'ফাইলে একই SKU আবার এসেছে',
      'already-imported': 'আগেই যোগ করা হয়েছে',
      changed: 'আগে ভিন্ন তথ্যে যোগ হয়েছিল (ইনভেন্টরিতে বদলান)',
      invalid: 'গ্রহণ হয়নি: নাম, দাম ও পরিমাণ দেখুন',
      'over-limit': `${IMPORT_ROW_LIMIT}টি সারির সীমার বাইরে (বাকিগুলো আলাদা করে যোগ করুন)`,
    },
  },
};

const ORDER: ImportSkipReason[] = ['missing', 'exists', 'archived', 'repeated', 'already-imported', 'changed', 'invalid', 'over-limit'];

/** One line for the owner: how many were imported and why each skipped row was skipped. */
export function describeImport(result: ImportResult, locale: Locale): string {
  const copy = COPY[locale];
  const parts = [copy.imported(result.createdCount)];
  if (result.skipped.length) {
    const groups = ORDER.map((reason) => {
      const rows = result.skipped.filter((s) => s.reason === reason);
      if (!rows.length) return '';
      const shown = rows.slice(0, 5).map((s) => s.sku || `${copy.rows} ${s.row}`);
      const more = rows.length > 5 ? ` +${rows.length - 5}` : '';
      return `${copy.reasons[reason]} (${rows.length}): ${shown.join(', ')}${more}`;
    }).filter(Boolean);
    parts.push(`${copy.skipped(result.skipped.length)} ${groups.join('; ')}.`);
  }
  return parts.join(' ');
}
