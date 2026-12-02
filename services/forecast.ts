import type { ForecastPoint, Invoice } from '../types';

export function buildForecast(invoices: Invoice[]): ForecastPoint[] {
  const dayMs = 86_400_000;
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const byDay = new Map<string, number>();
  for (const inv of invoices) {
    const parsed = new Date(inv.createdAt);
    if (Number.isNaN(parsed.getTime())) continue;
    parsed.setHours(0, 0, 0, 0);
    const key = parsed.toISOString().slice(0, 10);
    byDay.set(key, (byDay.get(key) || 0) + inv.total);
  }

  const points: ForecastPoint[] = [];
  const historicalValues: number[] = [];

  for (let offset = -6; offset <= 0; offset++) {
    const d = new Date(today.getTime() + offset * dayMs);
    const key = d.toISOString().slice(0, 10);
    const actual = Math.round(byDay.get(key) || 0);
    historicalValues.push(actual);
    points.push({
      date: key,
      label: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      actualRevenue: actual,
      forecastRevenue: offset === 0 ? actual : null,
    });
  }

  const nonZero = historicalValues.filter((v) => v > 0);
  const avg =
    nonZero.length > 0
      ? nonZero.reduce((a, b) => a + b, 0) / nonZero.length
      : 12000;

  for (let offset = 1; offset <= 7; offset++) {
    const d = new Date(today.getTime() + offset * dayMs);
    const key = d.toISOString().slice(0, 10);
    const trendFactor = 1 + offset * 0.035;
    const weekdayWave = 1 + Math.sin(offset * 1.1) * 0.08;
    const projected = Math.round(avg * trendFactor * weekdayWave);
    points.push({
      date: key,
      label: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
      actualRevenue: null,
      forecastRevenue: projected,
    });
  }

  return points;
}
