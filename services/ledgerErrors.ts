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
