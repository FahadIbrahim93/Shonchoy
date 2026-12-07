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
  assert.ok(raw.functions?.['api/index.ts']?.includeFiles);
  assert.match(raw.functions['api/index.ts'].includeFiles, /server-app\.mjs/);
  const apiEntry = readFileSync(join(root, 'api', 'index.ts'), 'utf8');
  const runtimeImports = apiEntry
    .split(/\r?\n/)
    .filter((line) => /^\s*import\b/.test(line) && !/^\s*import\s+type\b/.test(line));
  for (const line of runtimeImports) {
    assert.doesNotMatch(line, /\.tsx?['"]/, 'api/index.ts must not have runtime .ts imports');
  }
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
