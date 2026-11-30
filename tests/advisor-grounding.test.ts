import { describe, expect, it } from 'vitest';
import { renderBriefing } from '../server/advisor/briefing';
import { groundAnswer } from '../server/advisor/grounding';
import type { AdvisorMemo } from '../server/advisor/types';

const inventory: AdvisorMemo = {
  specialist: 'inventory',
  generatedAt: '2026-11-30T00:00:00.000Z',
  facts: { name: 'Rice', sku: 'SHN-RICE-050', quantity: 8, threshold: 12, priceTaka: 3450 },
};

const forecast: AdvisorMemo = {
  specialist: 'forecast',
  generatedAt: '2026-11-30T00:00:00.000Z',
  facts: {
    method: 'heuristic',
    dailyTrend: 0.035,
    weekdayAmplitude: 0.08,
    date: '2026-12-01',
    forecastRevenue: 12420,
  },
};

describe('advisor grounding', () => {
  it('replaces numbers that are not in the memo with the briefing', () => {
    const result = groundAnswer('Reorder 40 units', [inventory]);
    expect(result.grounded).toBe(false);
    expect(result.answer).toBe(renderBriefing([inventory], 'en'));
  });

  it('keeps an answer whose numbers are in the memo', () => {
    const text = 'SHN-RICE-050 has 8 on hand';
    const result = groundAnswer(text, [inventory]);
    expect(result.grounded).toBe(true);
    expect(result.answer).toBe(text);
  });

  it('labels the forecast as a heuristic in both languages', () => {
    const english = renderBriefing([forecast], 'en');
    const bangla = renderBriefing([forecast], 'bn');
    expect(english.toLowerCase()).toContain('heuristic');
    expect(bangla).toContain('আনুমানিক');
    expect(english).not.toContain('AI forecast');
    expect(bangla).not.toContain('AI forecast');
  });
});
