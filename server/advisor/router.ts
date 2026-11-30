import type { SpecialistName } from './types.ts';

export type { SpecialistName };

const TABLE: Array<{ name: SpecialistName; words: string[] }> = [
  { name: 'inventory', words: ['stock', 'inventory', 'sku', 'reorder', 'স্টক', 'মজুদ'] },
  { name: 'receivables', words: ['unpaid', 'due', 'invoice', 'receivable', 'বকেয়া', 'ইনভয়েস'] },
  { name: 'forecast', words: ['forecast', 'projection', 'next week', 'পূর্বাভাস'] },
  { name: 'payments', words: ['bkash', 'nagad', 'cash', 'payment', 'collection', 'বিকাশ', 'নগদ'] },
];

export function routeQuestion(question: string): SpecialistName[] {
  const text = question.toLowerCase();
  const matched = TABLE.filter((row) => row.words.some((word) => text.includes(word))).map(
    (row) => row.name
  );
  if (matched.length === 0) return TABLE.map((row) => row.name);
  return matched;
}
