import { describe, expect, it } from 'vitest';
import { routeQuestion } from '../server/advisor/router';

describe('routeQuestion', () => {
  it('sends restock questions to inventory only', () => {
    expect(routeQuestion('Which items need restocking urgently?')).toEqual(['inventory']);
  });

  it('sends unpaid questions to receivables only', () => {
    expect(routeQuestion('Summarize unpaid customer invoices')).toEqual(['receivables']);
  });

  it('unions overlapping keywords', () => {
    expect(routeQuestion('unpaid invoices and low stock')).toEqual(['inventory', 'receivables']);
  });

  it('runs every specialist when nothing matches', () => {
    expect(routeQuestion('How is the shop doing?')).toEqual([
      'inventory',
      'receivables',
      'forecast',
      'payments',
    ]);
  });
});
