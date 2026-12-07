import type { Locale } from '../types';

// Store errors carry stable codes. The UI shows these messages in the owner's
// language instead of the store's English text.

type Details = Record<string, unknown> | undefined;
type Message = (details: Details) => string;

const taka = (value: unknown) => `৳${Number(value ?? 0).toFixed(2)}`;

/** The server-down banner (B2-10). No queue: nothing is saved until Retry succeeds. */
export const SERVER_DOWN = {
  en: 'Not recorded yet. Nothing was saved. Check the connection and press Retry.',
  bn: 'এখনও রেকর্ড হয়নি। কিছুই সেভ হয়নি। সংযোগ দেখে রিট্রাই চাপুন।',
} as const;

/** A client whose write the locked-down rules refuse is running an old build. */
export const UPDATE_APP = {
  en: 'This app is out of date. Reload the page to update it, then try again. Nothing was saved.',
  bn: 'অ্যাপটি পুরোনো। আপডেট করতে পেজটি রিলোড করুন, তারপর আবার চেষ্টা করুন। কিছুই সেভ হয়নি।',
} as const;

/** True when the owner can safely press Retry with the same form and request id. */
export function isRetryable(error: unknown): boolean {
  const code = errorCode(error);
  return code === 'shonchoy/server-unavailable' || code === 'shonchoy/rate-limited' || code === 'shonchoy/session-expired';
}

const MESSAGES: Record<string, { en: Message; bn: Message }> = {
  'shonchoy/payment-exceeds-due': {
    en: (d) => `The payment is more than the ${taka(d?.due)} still due on this invoice.`,
    bn: (d) => `পেমেন্ট এই ইনভয়েসের বকেয়া ${taka(d?.due)} এর চেয়ে বেশি।`,
  },
  'shonchoy/invoice-settled': {
    en: () => 'This invoice is already paid.',
    bn: () => 'এই ইনভয়েস আগেই পরিশোধ করা হয়েছে।',
  },
  'shonchoy/server-unavailable': {
    en: () => SERVER_DOWN.en,
    bn: () => SERVER_DOWN.bn,
  },
  'shonchoy/session-expired': {
    en: () => 'Your sign-in has expired. Sign in again, then press Retry. Nothing was saved.',
    bn: () => 'আপনার সাইন-ইন মেয়াদ শেষ হয়েছে। আবার সাইন ইন করে রিট্রাই চাপুন। কিছুই সেভ হয়নি।',
  },
  'shonchoy/rate-limited': {
    en: () => 'Too many requests at once. Wait a few seconds, then press Retry.',
    bn: () => 'একসাথে অনেক অনুরোধ এসেছে। কয়েক সেকেন্ড অপেক্ষা করে রিট্রাই চাপুন।',
  },
  'permission-denied': {
    en: () => UPDATE_APP.en,
    bn: () => UPDATE_APP.bn,
  },
  'shonchoy/update-app': {
    en: () => UPDATE_APP.en,
    bn: () => UPDATE_APP.bn,
  },
  'shonchoy/insufficient-stock': {
    en: (d) => `Not enough stock${d?.name ? ` for ${String(d.name)}` : ''}${d?.available !== undefined ? ` (available: ${Number(d.available)})` : ''}.`,
    bn: (d) => `${d?.name ? `${String(d.name)} এর ` : ''}যথেষ্ট স্টক নেই${d?.available !== undefined ? ` (আছে: ${Number(d.available)})` : ''}।`,
  },
  'shonchoy/vat-rate-changed': {
    en: () => 'The shop VAT rate was changed in Settings. Check the new total, then save again.',
    bn: () => 'সেটিংসে দোকানের ভ্যাট হার বদলানো হয়েছে। নতুন মোট দেখে আবার সেভ করুন।',
  },
  'shonchoy/quick-sale-total-changed': {
    en: () => 'A price changed since you opened this sale. Check the new total, then save again.',
    bn: () => 'বিক্রি খোলার পর দাম বদলেছে। নতুন মোট দেখে আবার সেভ করুন।',
  },
  'shonchoy/quick-sale-stock-changed': {
    en: () => 'Stock changed since you opened this sale. Check the quantity, then save again.',
    bn: () => 'বিক্রি খোলার পর স্টক বদলেছে। পরিমাণ দেখে আবার সেভ করুন।',
  },
  'shonchoy/refund-method-required': {
    en: () => 'Money was collected on this invoice. Choose how it was refunded (cash, bKash or Nagad).',
    bn: () => 'এই ইনভয়েসে টাকা নেওয়া হয়েছে। কীভাবে ফেরত দেওয়া হলো বাছাই করুন (নগদ টাকা, বিকাশ বা নগদ)।',
  },
  'shonchoy/invoice-cancelled': {
    en: () => 'This invoice was cancelled with a credit note. It cannot take payments or be cancelled again.',
    bn: () => 'এই ইনভয়েস ক্রেডিট নোট দিয়ে বাতিল করা হয়েছে। এতে আর পেমেন্ট নেওয়া বা আবার বাতিল করা যাবে না।',
  },
  'shonchoy/stock-changed': {
    en: () => 'Stock changed since you looked (a sale may have just happened). Check the count, then save again.',
    bn: () => 'আপনি দেখার পর স্টক বদলেছে (হয়তো এইমাত্র বিক্রি হয়েছে)। গণনা দেখে আবার সেভ করুন।',
  },
  'shonchoy/item-archived': {
    en: () => 'This item is archived and can no longer be sold or changed.',
    bn: () => 'এই পণ্যটি আর্কাইভ করা হয়েছে, তাই আর বিক্রি বা পরিবর্তন করা যাবে না।',
  },
  'shonchoy/sku-taken': {
    en: () => 'An inventory item with this SKU already exists.',
    bn: () => 'এই SKU দিয়ে একটি পণ্য আগেই আছে।',
  },
  'shonchoy/key-conflict': {
    en: () => 'This retry does not match the original request. Close the form and start again.',
    bn: () => 'এই রিট্রাই আগের অনুরোধের সাথে মেলে না। ফর্ম বন্ধ করে আবার শুরু করুন।',
  },
  'shonchoy/payment-conflict': {
    en: () => 'This Transaction ID was already used for a different payment. Check the ID.',
    bn: () => 'এই ট্রানজ্যাকশন আইডি অন্য একটি পেমেন্টে ব্যবহার হয়েছে। আইডিটি আবার দেখুন।',
  },
  'shonchoy/not-found': {
    en: () => 'That record was not found in this shop. Refresh and try again.',
    bn: () => 'এই দোকানে রেকর্ডটি পাওয়া যায়নি। রিফ্রেশ করে আবার চেষ্টা করুন।',
  },
  'shonchoy/customer-missing': {
    en: () => 'The selected customer no longer exists. Choose the customer again.',
    bn: () => 'বাছাই করা গ্রাহক আর নেই। আবার গ্রাহক বাছাই করুন।',
  },
  'shonchoy/customer-phone-conflict': {
    en: () => 'This phone number belongs to another customer. Choose them from the list, or check the number.',
    bn: () => 'এই ফোন নম্বর অন্য একজন গ্রাহকের। তালিকা থেকে তাকে বাছাই করুন, অথবা নম্বরটি আবার দেখুন।',
  },
  'shonchoy/customer-email-conflict': {
    en: () => 'This email belongs to another customer. Choose them from the list, or check the address.',
    bn: () => 'এই ইমেইল অন্য একজন গ্রাহকের। তালিকা থেকে তাকে বাছাই করুন, অথবা ঠিকানাটি আবার দেখুন।',
  },
  'shonchoy/customer-name-ambiguous': {
    en: () => 'A customer with this name already exists. Choose them from the list, or add a phone number for a different customer.',
    bn: () => 'এই নামে একজন গ্রাহক আছেন। তালিকা থেকে তাকে বাছাই করুন, অথবা ভিন্ন গ্রাহক হলে ফোন নম্বর দিন।',
  },
};

export function errorCode(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : undefined;
}

export function errorMessage(error: unknown, locale: Locale, fallback = 'Something went wrong. Please try again.'): string {
  const code = errorCode(error);
  const entry = code ? MESSAGES[code] : undefined;
  if (entry) return entry[locale]((error as { details?: Details }).details);
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}
