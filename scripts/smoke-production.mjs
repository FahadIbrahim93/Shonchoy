import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout } from 'node:timers/promises';
import hostedConfig from '../firebase-applet-config.json' with { type: 'json' };
import { HOSTED_PROJECT_ID, PRODUCTION_MARKER_FILE } from '../services/firebaseTarget.ts';

const port = process.env.SMOKE_PORT ?? '18724';
assert.deepEqual(JSON.parse(readFileSync(`dist/${PRODUCTION_MARKER_FILE}`, 'utf8')), {
  projectId: HOSTED_PROJECT_ID,
  databaseId: hostedConfig.firestoreDatabaseId,
});
// Ephemeral RSA PEM so Admin cert() accepts the JSON. Never used against hosted APIs.
const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const smokeAdmin = {
  type: 'service_account',
  project_id: HOSTED_PROJECT_ID,
  client_email: `smoke@${HOSTED_PROJECT_ID}.iam.gserviceaccount.com`,
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
};
const child = spawn(process.execPath, ['server.ts'], {
  env: {
    ...process.env,
    PORT: port,
    NODE_ENV: 'production',
    SHONCHOY_PROD_ADMIN_CREDENTIALS_JSON: JSON.stringify(smokeAdmin),
  },
  stdio: 'inherit',
});
const stopped = once(child, 'exit');
try {
  let ready = false;
  for (let attempt = 0; attempt < 100 && child.exitCode === null; attempt++) {
    const response = await fetch('http://127.0.0.1:' + port + '/api/health').catch(() => null);
    if (response?.ok) {
      ready = true;
      break;
    }
    await setTimeout(100);
  }
  assert.ok(ready && child.exitCode === null, 'Production server failed to start');

  const health = await fetch('http://127.0.0.1:' + port + '/api/health');
  assert.equal(health.status, 200);
  const healthBody = await health.json();
  assert.equal(healthBody.ok, true);
  assert.equal(typeof healthBody.release, 'string');
  assert.match(health.headers.get('x-request-id') ?? '', /^[A-Za-z0-9._:-]{8,128}$/);

  const unknownApi = await fetch('http://127.0.0.1:' + port + '/api/v1/does-not-exist');
  assert.equal(unknownApi.status, 404);
  assert.match(unknownApi.headers.get('content-type') ?? '', /application\/json/);

  const clientError = await fetch('http://127.0.0.1:' + port + '/api/v1/client-errors', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ kind: 'error', name: 'Error', message: 'smoke test error', url: '/' }),
  });
  assert.equal(clientError.status, 202);

  const cspReport = await fetch('http://127.0.0.1:' + port + '/api/v1/csp-reports', {
    method: 'POST',
    headers: { 'content-type': 'application/csp-report' },
    body: JSON.stringify({ 'csp-report': { 'effective-directive': 'img-src', 'blocked-uri': 'https://smoke.invalid/x.png', 'document-uri': '/' } }),
  });
  assert.equal(cspReport.status, 204);

  for (const route of ['/', '/invoices']) {
    const response = await fetch('http://127.0.0.1:' + port + route);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /id="root"/);
    assert.equal(response.headers.get('x-frame-options'), 'DENY');
    assert.match(
      response.headers.get('content-security-policy-report-only') ?? '',
      /frame-ancestors 'none'/
    );
  }

  const deniedRestore = await fetch('http://127.0.0.1:' + port + '/api/v1/restore', {
    method: 'POST',
  });
  assert.equal(deniedRestore.status, 401);

  const deniedLedger = await fetch('http://127.0.0.1:' + port + '/api/v1/ledger/sales', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ requestId: 'smoke', customerName: 'Smoke', items: [], paid: false }),
  });
  assert.equal(deniedLedger.status, 401);

  const deniedConsent = await fetch('http://127.0.0.1:' + port + '/api/v1/legal/consent');
  assert.equal(deniedConsent.status, 401);
  for (const route of ['/privacy', '/terms']) {
    const page = await fetch('http://127.0.0.1:' + port + route);
    assert.equal(page.status, 200);
  }

  console.log(
    'Production home, deep link, /api/health, API 404, client error intake, security headers, restore, ledger and consent auth, and legal pages passed.'
  );
} finally {
  child.kill();
  await stopped;
}
