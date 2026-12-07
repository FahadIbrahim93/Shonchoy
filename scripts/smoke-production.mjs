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
  // The unauthenticated route must fetch only what it renders: its own entry,
  // auth/app and the stylesheet — never the Firestore SDK (see N2 step 2).
  const home = await (await fetch('http://127.0.0.1:' + port + '/')).text();
  const initialAssets = [...home.matchAll(/(?:<script[^>]+src|<link[^>]+href)="([^"]+\.(?:js|css))"/g)]
    .map((match) => match[1]);
  assert.ok(initialAssets.length > 0, 'The home document must reference its assets');
  assert.deepEqual(initialAssets.filter((href) => /firestore/i.test(href)), [],
    'The signed-out route must not load the Firestore SDK');
  for (const href of initialAssets) {
    const asset = await fetch('http://127.0.0.1:' + port + href);
    assert.equal(asset.status, 200, `Initial asset ${href} must be served`);
  }
  const denied = await fetch('http://127.0.0.1:' + port + '/api/v1/restore', { method: 'POST' });
  assert.equal(denied.status, 401);
  console.log('Production home, deep link, security headers, initial assets and restore authentication passed.');
} finally {
  child.kill();
  await stopped;
}
