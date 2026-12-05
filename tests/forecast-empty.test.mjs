import test from 'node:test';
import assert from 'node:assert/strict';
import { buildForecast } from '../services/forecast.ts';

test('empty or inactive shops do not show invented revenue forecasts', () => {
  for (const invoices of [[], [{ createdAt: '2000-01-01T00:00:00.000Z', total: 12000 }]]) {
    const forecast = buildForecast(invoices);
    assert.equal(forecast.length, 7);
    assert.ok(forecast.every((point) => point.actualRevenue === 0 && point.forecastRevenue === null));
  }
});

test('recent real sales still support a clearly separate estimate', () => {
  const forecast = buildForecast([{ createdAt: new Date().toISOString(), total: 120 }]);
  assert.equal(forecast.length, 14);
  assert.equal(forecast[6].actualRevenue, 120);
  assert.ok(forecast.slice(7).every((point) => point.actualRevenue === null && point.forecastRevenue > 0));
});
