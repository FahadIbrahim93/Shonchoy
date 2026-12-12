import { expect, test } from '@playwright/test';

test('unauthenticated shell renders the sign-in gate on / and a deep link', async ({ page }) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  await page.goto('/');
  await expect(page.getByRole('button', { name: /sign in with google/i })).toBeVisible();

  await page.goto('/invoices');
  await expect(page.getByRole('button', { name: /sign in with google/i })).toBeVisible();

  expect(pageErrors).toEqual([]);
});

test('health endpoint answers and ledger writes require a session', async ({ request }) => {
  const health = await request.get('/api/health');
  expect(health.status()).toBe(200);
  expect(await health.json()).toMatchObject({ ok: true, release: expect.any(String) });
  expect(health.headers()['x-request-id']).toBeTruthy();

  const sale = await request.post('/api/v1/ledger/sales', {
    data: { requestId: 'e2e', customerName: 'E2E', items: [], paid: false },
  });
  expect(sale.status()).toBe(401);
});
