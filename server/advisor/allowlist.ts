import type { AdvisorMemo } from './types.ts';

const BANNED_KEYS = new Set([
  'phone',
  'address',
  'currentAddress',
  'addressHistory',
  'transactionId',
  'transaction_id',
]);

export function assertMemoAllowed(memo: AdvisorMemo, bannedValues: string[] = []): void {
  const banned = bannedValues.filter((value) => value.trim().length >= 4);
  const json = JSON.stringify(memo);
  for (const value of banned) {
    if (json.includes(value)) {
      throw new Error('Advisor memo includes a redacted shop field.');
    }
  }
  walk(memo.facts);
}

function walk(value: unknown): void {
  if (Array.isArray(value)) {
    for (const entry of value) walk(entry);
    return;
  }
  if (!value || typeof value !== 'object') return;
  for (const [key, entry] of Object.entries(value)) {
    if (BANNED_KEYS.has(key)) {
      throw new Error(`Advisor memo includes ${key}.`);
    }
    walk(entry);
  }
}
