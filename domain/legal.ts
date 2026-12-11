/**
 * Version of the Terms of Service and Privacy Policy that an owner accepts.
 * Change this string whenever either document changes in substance (including
 * when the lawyer-approved text replaces the drafts): every owner is then asked
 * to accept again before they can keep working. Use only letters, digits and
 * dashes, because it is also a Firestore document id.
 */
export const LEGAL_VERSION = '2026-12-11-draft';

/** True while the published text is still a draft awaiting legal approval. */
export const LEGAL_TEXT_IS_DRAFT = true;

export type LegalLocale = 'en' | 'bn';

export function isLegalLocale(value: unknown): value is LegalLocale {
  return value === 'en' || value === 'bn';
}

/** Locale for a public legal page: ?lang= first, then the app's saved choice, then Bangla. */
export function initialLegalLocale(search: string, saved: string | null): LegalLocale {
  const lang = new URLSearchParams(search).get('lang');
  if (isLegalLocale(lang)) return lang;
  if (isLegalLocale(saved)) return saved;
  return 'bn';
}
