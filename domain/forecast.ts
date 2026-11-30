import type { ForecastPoint, Invoice } from '../types.ts';

export const FORECAST_BASELINE_TAKA = 12000;
export const FORECAST_DAILY_TREND = 0.035;
export const FORECAST_WEEKDAY_AMPLITUDE = 0.08;
export const FORECAST_WEEKDAY_FREQUENCY = 1.1;
export const FORECAST_METHOD = 'heuristic' as const;

// Uncalibrated demo curve, not a fitted model:
// baseline = mean of non-zero actuals in the last 7 days, or FORECAST_BASELINE_TAKA
// projected = round(baseline * (1 + day * FORECAST_DAILY_TREND) * (1 + sin(day * FORECAST_WEEKDAY_FREQUENCY) * FORECAST_WEEKDAY_AMPLITUDE))
export function buildForecast(invoices: Invoice[]): ForecastPoint[] {
  const dayMs = 86_400_000;
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const byDay = new Map<string, number>();
  for (const inv of invoices) {
    const d = new Date(inv.createdAt);
    d.setHours(0, 0, 0, 0);
    const key = d.toISOString().slice(0, 10);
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
      : FORECAST_BASELINE_TAKA;

  for (let offset = 1; offset <= 7; offset++) {
    const d = new Date(today.getTime() + offset * dayMs);
    const key = d.toISOString().slice(0, 10);
    const trendFactor = 1 + offset * FORECAST_DAILY_TREND;
    const weekdayWave = 1 + Math.sin(offset * FORECAST_WEEKDAY_FREQUENCY) * FORECAST_WEEKDAY_AMPLITUDE;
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
