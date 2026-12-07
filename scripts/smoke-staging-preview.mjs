/**
 * Unauthenticated smoke against a protected staging preview URL.
 *
 * Does not deploy, does not touch Firebase consoles, and does not use Google
 * accounts. Gate 5 identity / Quick Sale / restore / server-down drills remain
 * Fahad-owned browser checks — see docs/GATE5_CHECKLIST.md.
 *
 * Usage:
 *   STAGING_BASE_URL='https://<host>' npm run smoke:staging
 *
 * Optional Vercel protection bypass (never commit values):
 *   STAGING_PROTECTION_BYPASS_HEADER='x-vercel-protection-bypass'
 *   STAGING_PROTECTION_BYPASS_VALUE='…'
 *
 * Exit codes:
 *   0 — checks passed
 *   1 — reachable host failed an assertion (FAIL)
 *   2 — missing/unreachable base URL (BLOCKED / not run)
 */
import assert from 'node:assert/strict';

const baseRaw = process.env.STAGING_BASE_URL?.trim();
if (!baseRaw) {
  console.error(
    'BLOCKED: set STAGING_BASE_URL to the protected staging preview origin (no trailing slash required).'
  );
  console.error('Example: STAGING_BASE_URL=https://shonchoy-staging.vercel.app npm run smoke:staging');
  process.exit(2);
}

let baseUrl;
try {
  baseUrl = new URL(baseRaw).origin;
} catch {
  console.error(`BLOCKED: STAGING_BASE_URL is not a valid URL: ${baseRaw}`);
  process.exit(2);
}

const bypassHeader = process.env.STAGING_PROTECTION_BYPASS_HEADER?.trim();
const bypassValue = process.env.STAGING_PROTECTION_BYPASS_VALUE?.trim();
const headers = {};
if (bypassHeader && bypassValue) {
  headers[bypassHeader] = bypassValue;
} else if (bypassHeader || bypassValue) {
  console.error(
    'BLOCKED: set both STAGING_PROTECTION_BYPASS_HEADER and STAGING_PROTECTION_BYPASS_VALUE, or neither.'
  );
  process.exit(2);
}

async function fetchPath(path, init = {}) {
  const url = new URL(path, baseUrl);
  const response = await fetch(url, {
    ...init,
    headers: { ...headers, ...(init.headers ?? {}) },
    redirect: 'manual',
  });
  return response;
}

function isProtectionStatus(status) {
  // Vercel Authentication: 401/403, or 302 to the login wall.
  return status === 401 || status === 403 || status === 302;
}

function looksLikeVercelShellHtml(body) {
  return (
    /<!DOCTYPE html/i.test(body) &&
    (/instant-preview-site\.vercel\.app/i.test(body) ||
      /Deployment is building/i.test(body) ||
      /Protected by Vercel Authentication/i.test(body))
  );
}

try {
  let health;
  try {
    health = await fetchPath('/api/health');
  } catch (error) {
    console.error(`BLOCKED: could not reach ${baseUrl}/api/health (${error.message})`);
    process.exit(2);
  }

  if (isProtectionStatus(health.status) && !bypassValue) {
    console.error(
      `BLOCKED: ${baseUrl}/api/health returned ${health.status} (likely Vercel protection). ` +
        'Provide an approved bypass header/value out-of-band, or run from an authorized session.'
    );
    process.exit(2);
  }

  const healthType = health.headers.get('content-type') ?? '';
  if (healthType.includes('text/html')) {
    const html = await health.text();
    if (looksLikeVercelShellHtml(html)) {
      console.error(
        `BLOCKED: ${baseUrl}/api/health returned HTML (Vercel building/protection shell), not Express JSON.`
      );
      process.exit(2);
    }
    console.error(`FAIL: /api/health returned unexpected HTML (content-type ${healthType})`);
    process.exit(1);
  }

  assert.equal(health.status, 200, `/api/health expected 200, got ${health.status}`);
  assert.deepEqual(await health.json(), { ok: true });
  // Express owns /api/* (api/entry.ts serveSpa:false). Security headers are asserted
  // on health JSON, not on static SPA HTML (Vercel rewrite → index.html).
  assert.equal(health.headers.get('x-frame-options'), 'DENY');
  assert.match(
    health.headers.get('content-security-policy-report-only') ?? '',
    /frame-ancestors 'none'/
  );

  for (const route of ['/', '/invoices']) {
    const response = await fetchPath(route);
    assert.equal(response.status, 200, `${route} expected 200, got ${response.status}`);
    const body = await response.text();
    assert.match(body, /id="root"/, `${route} missing root mount`);
  }

  const deniedRestore = await fetchPath('/api/v1/restore', { method: 'POST' });
  assert.equal(deniedRestore.status, 401, 'unauthenticated restore must be 401');

  const deniedLedger = await fetchPath('/api/v1/ledger/sales', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      requestId: 'gate5-smoke',
      customerName: 'Synthetic',
      items: [],
      paid: false,
    }),
  });
  assert.equal(deniedLedger.status, 401, 'unauthenticated ledger sale must be 401');

  console.log(
    `Staging preview smoke passed for ${baseUrl}: /api/health, SPA routes, security headers, restore 401, ledger 401.`
  );
  console.log(
    'Not covered: Google sign-in, owner switch, Quick Sale, restore, server-down (see docs/GATE5_CHECKLIST.md).'
  );
} catch (error) {
  console.error(`FAIL: ${error.message}`);
  process.exit(1);
}
