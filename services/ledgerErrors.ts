import type { Locale } from '../types';

// Store errors carry stable codes. The UI shows these messages in the owner's
// language instead of the store's English text.

type Details = Record<string, unknown> | undefined;
type Message = (details: Details) => string;

const taka = (value: unknown) => `৳${Number(value ?? 0).toFixed(2)}`;

const MESSAGES: Record<string, { en: Message; bn: Message }> = {
  'shonchoy/payment-exceeds-due': {
    en: (d) => `The payment is more than the ${taka(d?.due)} still due on this invoice.`,
    bn: (d) => `পেমেন্ট এই ইনভয়েসের বকেয়া ${taka(d?.due)} এর চেয়ে বেশি।`,
  },
  'shonchoy/invoice-settled': {
    en: () => 'This invoice is already paid.',
    bn: () => 'এই ইনভয়েস আগেই পরিশোধ করা হয়েছে।',
  },
  'shonchoy/invoice-has-payments': {
    en: () => 'This invoice has a recorded payment, so it cannot be deleted. Receipts are kept for the books.',
    bn: () => 'এই ইনভয়েসে পেমেন্ট নেওয়া হয়েছে, তাই এটি মোছা যাবে না। হিসাবের জন্য রসিদ রাখা হয়।',
  },
  'shonchoy/invoice-cancelled': {
    en: () => 'This invoice is already cancelled.',
    bn: () => 'এই ইনভয়েস আগেই বাতিল করা হয়েছে।',
  },
  'shonchoy/refund-method-required': {
    en: () => 'Choose a refund method for the money already collected on this invoice (cash, bKash or Nagad).',
    bn: () => 'এই ইনভয়েসে নেওয়া টাকার জন্য রিফান্ডের মাধ্যম বাছাই করুন (ক্যাশ, বিকাশ বা নগদ)।',
  },
  'shonchoy/insufficient-stock': {
    en: () => 'Not enough stock for this sale.',
    bn: () => 'এই বিক্রির জন্য পর্যাপ্ত স্টক নেই।',
  },
  'shonchoy/stock-conflict': {
    en: () => 'Stock changed since you opened this item (a sale or another change was saved). Nothing was changed. Close this form, check the current stock and count again.',
    bn: () => 'আপনি এই পণ্যটি খোলার পর স্টক বদলে গেছে (একটি বিক্রি বা অন্য কোনো পরিবর্তন সেভ হয়েছে)। কিছুই বদলানো হয়নি। এই ফর্ম বন্ধ করে বর্তমান স্টক দেখুন এবং আবার গণনা করুন।',
  },
  'shonchoy/stock-count-missing-opened': {
    en: () => 'The stock count is missing the quantity shown when this item was opened. Nothing was changed. Close and reopen the item, then count again.',
    bn: () => 'এই পণ্যটি খোলার সময় দেখানো স্টকের পরিমাণ পাওয়া যায়নি। কিছুই বদলানো হয়নি। পণ্যটি বন্ধ করে আবার খুলুন, তারপর আবার গণনা করুন।',
  },
  'shonchoy/server-unavailable': {
    en: () => "Couldn't confirm the request. Retry is safe, or check the list first.",
    bn: () => 'অনুরোধ নিশ্চিত করা যায়নি। আবার চেষ্টা নিরাপদ, অথবা আগে তালিকা দেখুন।',
  },
  'shonchoy/unauthorized': {
    en: () => 'Your session has expired. Sign in again.',
    bn: () => 'আপনার সেশন শেষ হয়ে গেছে। আবার সাইন ইন করুন।',
  },
  'shonchoy/rate-limited': {
    en: () => 'Too many requests. Please wait and try again.',
    bn: () => 'অনেকবার চেষ্টা হয়েছে। একটু অপেক্ষা করে আবার চেষ্টা করুন।',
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

// A cancel retried after a lost response can reach an invoice an earlier
// attempt already cancelled; reaching that state is success, not an error.
export function isCancelEndState(error: unknown): boolean {
  return errorCode(error) === 'shonchoy/invoice-cancelled';
}

export function errorMessage(error: unknown, locale: Locale, fallback?: string): string {
  const code = errorCode(error);
  const entry = code ? MESSAGES[code] : undefined;
  if (entry) return entry[locale]((error as { details?: Details }).details);
  if (error instanceof Error && error.message) return error.message;
  if (fallback) return fallback;
  return locale === 'bn' ? 'কিছু ভুল হয়েছে। আবার চেষ্টা করুন।' : 'Something went wrong. Please try again.';
}
