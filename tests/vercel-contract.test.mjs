import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

test('vercel.json disables Git auto-deploy and has no deploy hooks', () => {
  const raw = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'));
  assert.equal(raw.git?.deploymentEnabled, false);
  assert.equal(raw.builds, undefined);
  assert.equal(raw.crons, undefined);
  assert.equal(raw.env, undefined);
  assert.equal(raw.aliases, undefined);
  assert.ok(Array.isArray(raw.rewrites));
  // Static SPA is platform-served (serveSpa:false); mirror Express report-only headers.
  const spaHeaders = raw.headers?.find((entry) => entry.source === '/((?!api/).*)')?.headers;
  assert.ok(Array.isArray(spaHeaders));
  assert.ok(spaHeaders.some((h) => h.key === 'X-Frame-Options' && h.value === 'DENY'));
  assert.ok(
    spaHeaders.some(
      (h) =>
        h.key === 'Content-Security-Policy-Report-Only' &&
        typeof h.value === 'string' &&
        h.value.includes("frame-ancestors 'none'")
    )
  );
  // Bundled ESM entry (scripts/bundle-vercel-api.mjs); markers are fs-read at runtime.
  const includeFiles = raw.functions?.['api/index.js']?.includeFiles;
  assert.equal(typeof includeFiles, 'string');
  assert.match(includeFiles, /shonchoy-staging-target\.json/);
  assert.match(includeFiles, /shonchoy-production-target\.json/);
  assert.equal(raw.functions?.['api/index.ts'], undefined);
});

test('Vercel API source is api/entry.ts and committed api/index.js is the bundled entry', () => {
  const entry = readFileSync(join(root, 'api', 'entry.ts'), 'utf8');
  assert.match(entry, /createApp/);
  assert.match(entry, /serveSpa:\s*false/);
  const bundleScript = readFileSync(join(root, 'scripts', 'bundle-vercel-api.mjs'), 'utf8');
  assert.match(bundleScript, /['"]entry\.ts['"]/);
  assert.match(bundleScript, /['"]index\.js['"]/);
  assert.match(bundleScript, /packages:\s*['"]external['"]/);
  const bundled = readFileSync(join(root, 'api', 'index.js'), 'utf8');
  assert.match(bundled, /\/api\/health/);
  assert.match(bundled, /from ["']express["']/);
  assert.doesNotMatch(bundled, /from ['"]\.\.\/server\/app\.ts['"]/);
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  assert.match(pkg.scripts.build, /bundle-vercel-api/);
  assert.equal(pkg.engines?.node, '24.x');
  // jwks-rsa still require()'s jose; jose@6 is ESM-only and exits the Vercel function.
  assert.equal(pkg.overrides?.jose, '4.15.9');
});

test('CI workflows never invoke the Vercel CLI or hold a Vercel token name', () => {
  const dir = join(root, '.github', 'workflows');
  const files = readdirSync(dir).filter((name) => name.endsWith('.yml') || name.endsWith('.yaml'));
  assert.ok(files.length > 0);
  for (const name of files) {
    const text = readFileSync(join(dir, name), 'utf8');
    assert.doesNotMatch(text, /\bvercel\b/i, `${name} must not call vercel`);
    assert.doesNotMatch(text, /VERCEL_TOKEN/, `${name} must not reference VERCEL_TOKEN`);
  }
});

test('vercel.json pins functions to Mumbai and mirrors the server content policy exactly', async () => {
  const raw = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'));
  // The roadmap plans Firestore in asia-south1 (Mumbai); bom1 keeps each API call close to it.
  assert.deepEqual(raw.regions, ['bom1']);
  const spaHeaders = raw.headers.find((entry) => entry.source === '/((?!api/).*)').headers;
  const platform = spaHeaders.find((h) => h.key === 'Content-Security-Policy-Report-Only').value;
  const { securityHeaders } = await import('../server/httpGuards.ts');
  const headers = {};
  securityHeaders({ production: true, enforceCsp: false })(
    {},
    { setHeader: (k, v) => { headers[k] = v; } },
    () => {}
  );
  assert.equal(platform, headers['Content-Security-Policy-Report-Only']);
});
