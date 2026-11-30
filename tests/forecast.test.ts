import { describe, expect, it } from 'vitest';
import {
  buildForecast,
  FORECAST_DAILY_TREND,
  FORECAST_METHOD,
  FORECAST_WEEKDAY_AMPLITUDE,
  FORECAST_WEEKDAY_FREQUENCY,
} from '../domain/forecast';

describe('buildForecast', () => {
  it('uses the named heuristic when there is no history', () => {
    const points = buildForecast([]);
    const dayOne = points.find((point) => point.actualRevenue === null);
    const expected = Math.round(
      12000 *
        (1 + FORECAST_DAILY_TREND) *
        (1 + Math.sin(FORECAST_WEEKDAY_FREQUENCY) * FORECAST_WEEKDAY_AMPLITUDE)
    );
    expect(FORECAST_METHOD).toBe('heuristic');
    expect(dayOne?.forecastRevenue).toBe(expected);
  });
});
