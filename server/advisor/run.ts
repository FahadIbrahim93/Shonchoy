import { GoogleGenAI } from '@google/genai';
import type { Store } from '../store/types.ts';
import { renderBriefing } from './briefing.ts';
import { groundAnswer } from './grounding.ts';
import { routeQuestion } from './router.ts';
import { buildMemos } from './specialists.ts';
import type { AdvisorAnswer } from './types.ts';

const SYSTEM =
  'You are the Shonchoy shop advisor. Use only numbers and names that appear in SPECIALIST MEMOS. If a memo is missing, say you do not have that figure. Do not invent stock, balances, or forecast values. The forecast memo is a heuristic, and you must call it a heuristic. Reply in English or Bengali as LANGUAGE says. Use ৳ for amounts. Keep the reply under 180 words.';

const hits = new Map<string, number[]>();

export function consumeAdvisorCall(sessionId: string, now = Date.now()): boolean {
  const windowMs = 10 * 60 * 1000;
  const recent = (hits.get(sessionId) ?? []).filter((stamp) => now - stamp < windowMs);
  if (recent.length >= 20) {
    hits.set(sessionId, recent);
    return false;
  }
  recent.push(now);
  hits.set(sessionId, recent);
  return true;
}

export function promptFor(locale: 'en' | 'bn', memos: unknown, question: string): string {
  return `LANGUAGE: ${locale}\nSPECIALIST MEMOS:\n${JSON.stringify(memos)}\nQUESTION:\n${question}`;
}

export async function geminiComplete(prompt: string): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'PLACEHOLDER_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured.');
  }
  const ai = new GoogleGenAI({ apiKey });
  const pending = ai.models.generateContent({
    model: process.env.GEMINI_MODEL || 'gemini-4-hydrogen',
    contents: prompt,
    config: { systemInstruction: SYSTEM },
  });
  const timeout = new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error('Advisor model timed out.')), 20_000);
  });
  const response = await Promise.race([pending, timeout]);
  return response.text ?? '';
}

export async function runAdvisor(input: {
  question: string;
  locale: 'en' | 'bn';
  store: Store;
  now: Date;
  complete?: (prompt: string) => Promise<string>;
}): Promise<AdvisorAnswer> {
  const names = routeQuestion(input.question);
  const memos = buildMemos(input.store, names, input.now);
  const briefing = (): AdvisorAnswer => ({
    answer: renderBriefing(memos, input.locale),
    locale: input.locale,
    source: 'briefing',
    specialists: names,
    grounded: true,
  });
  const key = process.env.GEMINI_API_KEY;
  const complete = input.complete;
  if (!complete && (!key || key === 'PLACEHOLDER_API_KEY')) return briefing();
  try {
    const text = (await (complete ?? geminiComplete)(promptFor(input.locale, memos, input.question))).trim();
    if (!text) return briefing();
    const checked = groundAnswer(text, memos, input.locale);
    if (!checked.grounded) {
      return { ...briefing(), answer: checked.answer, grounded: false };
    }
    return {
      answer: checked.answer,
      locale: input.locale,
      source: 'model',
      specialists: names,
      grounded: true,
    };
  } catch {
    return briefing();
  }
}
