import { renderBriefing } from './briefing.ts';
import type { AdvisorMemo } from './types.ts';

const NUMBER = /-?\d+(?:\.\d+)?/g;

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function numbersIn(text: string): Set<number> {
  const found = new Set<number>();
  for (const match of text.matchAll(NUMBER)) {
    const value = Number(match[0]);
    if (Number.isFinite(value)) found.add(round2(value));
  }
  return found;
}

export function groundAnswer(
  text: string,
  memos: AdvisorMemo[],
  locale: 'en' | 'bn' = 'en'
): { grounded: boolean; answer: string } {
  const allowed = numbersIn(JSON.stringify(memos));
  const forecast = memos.find((memo) => memo.specialist === 'forecast');
  const year =
    typeof forecast?.facts.date === 'string' ? forecast.facts.date.slice(0, 4) : '';
  for (const match of text.matchAll(NUMBER)) {
    const raw = match[0];
    const rounded = round2(Number(raw));
    if (forecast && rounded === 7) continue;
    if (year && raw === year) continue;
    if (!allowed.has(rounded)) {
      return { grounded: false, answer: renderBriefing(memos, locale) };
    }
  }
  return { grounded: true, answer: text };
}
