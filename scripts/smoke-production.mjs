import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout } from 'node:timers/promises';

const port = process.env.SMOKE_PORT ?? '18724';
const child = spawn(process.execPath, ['server.ts'], {
  env: { ...process.env, PORT: port, NODE_ENV: 'production' }, stdio: 'inherit',
});
const stopped = once(child, 'exit');
try {
  let ready = false;
  for (let attempt = 0; attempt < 100 && child.exitCode === null; attempt++) {
    const response = await fetch('http://127.0.0.1:' + port).catch(() => null);
    if (response?.ok) { ready = true; break; }
    await setTimeout(100);
  }
  assert.ok(ready && child.exitCode === null, 'Production server failed to start');
  for (const route of ['/', '/invoices']) {
    const response = await fetch('http://127.0.0.1:' + port + route);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /id="root"/);
    assert.equal(response.headers.get('x-frame-options'), 'DENY');
    assert.match(response.headers.get('content-security-policy-report-only') ?? '', /frame-ancestors 'none'/);
  }
  const denied = await fetch('http://127.0.0.1:' + port + '/api/v1/restore', { method: 'POST' });
  assert.equal(denied.status, 401);
  const health = await fetch('http://127.0.0.1:' + port + '/api/health');
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true });
  for (const route of ['/api/v1/ledger/sales', '/api/v1/ledger/payments', '/api/v1/ledger/stock-adjustments', '/api/v1/ledger/items']) {
    const ledger = await fetch('http://127.0.0.1:' + port + route, { method: 'POST' });
    assert.equal(ledger.status, 401, route);
  }
  console.log('Production home, deep link, security headers, health, and restore and ledger authentication passed.');
} finally {
  child.kill();
  await stopped;
}
