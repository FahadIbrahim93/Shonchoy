import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const script = join(root, 'scripts/smoke-staging-preview.mjs');

test('smoke:staging exits 2 when STAGING_BASE_URL is unset (BLOCKED, not FAIL)', () => {
  const result = spawnSync(process.execPath, [script], {
    env: { ...process.env, STAGING_BASE_URL: '', STAGING_PROTECTION_BYPASS_HEADER: '', STAGING_PROTECTION_BYPASS_VALUE: '' },
    encoding: 'utf8',
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /BLOCKED: set STAGING_BASE_URL/);
});

test('smoke:staging exits 2 when only one bypass env is set', () => {
  const result = spawnSync(process.execPath, [script], {
    env: {
      ...process.env,
      STAGING_BASE_URL: 'https://example.invalid',
      STAGING_PROTECTION_BYPASS_HEADER: 'x-vercel-protection-bypass',
      STAGING_PROTECTION_BYPASS_VALUE: '',
    },
    encoding: 'utf8',
  });
  assert.equal(result.status, 2);
  assert.match(result.stderr, /both STAGING_PROTECTION_BYPASS_HEADER and STAGING_PROTECTION_BYPASS_VALUE/);
});

test('smoke:staging script classifies 302 / HTML protection shells as BLOCKED', () => {
  const source = readFileSync(script, 'utf8');
  assert.match(source, /status === 302/);
  assert.match(source, /looksLikeVercelShellHtml/);
  assert.match(source, /process\.exit\(2\)/);
});

test('smoke:staging supports STAGING_VERCEL_SHARE cookie-jar path', () => {
  const source = readFileSync(script, 'utf8');
  assert.match(source, /STAGING_VERCEL_SHARE/);
  assert.match(source, /_vercel_share/);
  assert.match(source, /establishShareSession/);
  assert.match(source, /status === 307/);
});

test('smoke:staging asserts Express security headers on /api/health, not static SPA', () => {
  const source = readFileSync(script, 'utf8');
  assert.match(source, /serveSpa:false/);
  assert.match(source, /health\.headers\.get\('x-frame-options'\)/);
  assert.match(source, /content-security-policy-report-only/);
  // SPA routes only need mount; headers live on the API function / vercel.json.
  assert.doesNotMatch(
    source,
    /for \(const route of \['\/', '\/invoices'\]\) \{[\s\S]*x-frame-options/
  );
});
