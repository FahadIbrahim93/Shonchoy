// C3: vercel.json cannot turn on deploys of main or production, no workflow
// can deploy to Vercel, and a Vercel production environment without the
// staging target fails closed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { assertVercelRuntime } from '../server/runtime.ts';
import { resolveFirebaseTarget } from '../services/firebaseTarget.ts';

const root = path.resolve(import.meta.dirname, '..');
const config = JSON.parse(readFileSync(path.join(root, 'vercel.json'), 'utf8'));

test('vercel.json: Git deploys off, and only the entries named in the design', () => {
  assert.deepEqual(Object.keys(config).sort(), ['$schema', 'buildCommand', 'framework', 'functions', 'git', 'outputDirectory', 'rewrites']);
  assert.deepEqual(config.git, { deploymentEnabled: false }, 'no per-branch override can re-enable Git deploys');
  for (const key of ['builds', 'crons', 'env', 'build', 'github', 'alias', 'redirects', 'headers', 'routes', 'regions', 'public']) {
    assert.equal(config[key], undefined, `${key} must not be set`);
  }
  assert.equal(config.framework, null);
  assert.equal(config.buildCommand, 'node scripts/vercel-build.mjs');
  assert.equal(config.outputDirectory, 'public');
  assert.deepEqual(config.functions, { 'api/index.ts': { includeFiles: 'dist/shonchoy-staging-target.json' } });
  assert.deepEqual(config.rewrites, [
    { source: '/api/(.*)', destination: '/api' },
    { source: '/((?!api/).*)', destination: '/index.html' },
  ]);
  const text = JSON.stringify(config).toLowerCase();
  for (const word of ['alias', 'promote', 'deployhook', 'deploy-hook', 'hook', 'production', 'cron', 'token']) {
    assert.ok(!text.includes(word), `vercel.json must not mention ${word}`);
  }
});

test('no workflow calls the vercel CLI or holds VERCEL_TOKEN', () => {
  const dir = path.join(root, '.github', 'workflows');
  const files = readdirSync(dir).filter((f) => /\.ya?ml$/.test(f));
  assert.ok(files.length > 0);
  for (const file of files) {
    const text = readFileSync(path.join(dir, file), 'utf8');
    assert.doesNotMatch(text, /VERCEL_TOKEN|VERCEL_ORG_ID|VERCEL_PROJECT_ID/i, file);
    assert.doesNotMatch(text, /(^|[\s/"'`@])(npx\s+|pnpm\s+dlx\s+|bunx\s+)?vercel(@[\w.-]+)?(\s|$)/im, `${file} must not run the vercel CLI`);
    assert.doesNotMatch(text, /amondnet\/vercel-action|vercel\/action|deploy-to-vercel/i, file);
  }
});

test('the Vercel-only build step never runs on a plain npm run build', () => {
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  for (const [name, script] of Object.entries(pkg.scripts)) {
    assert.doesNotMatch(script, /vercel-build/, `${name} must not call the Vercel build step`);
  }
  assert.equal(pkg.scripts['vercel-build'], undefined, 'no vercel-build npm script (Vercel would run it automatically)');
  assert.equal(pkg.scripts.build, 'vite build');
});

test('package.json pins the Node major Vercel runs (B2-13: engines node 24.x)', () => {
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.deepEqual(pkg.engines, { node: '24.x' });
  // The box and CI run the same major, so `.ts` stripping behaves identically.
  assert.equal(process.versions.node.split('.')[0], '24');
});

test('the Vercel build step refuses outside Vercel and refuses a production environment', () => {
  const run = (env) => spawnSync(process.execPath, ['scripts/vercel-build.mjs'], { cwd: root, env: { PATH: process.env.PATH, ...env }, encoding: 'utf8' });
  const local = run({});
  assert.notEqual(local.status, 0);
  assert.match(local.stderr, /only runs on Vercel/);
  const production = run({ VERCEL: '1', VERCEL_ENV: 'production', SHONCHOY_FIREBASE_TARGET: 'staging' });
  assert.notEqual(production.status, 0);
  assert.match(production.stderr, /refusing VERCEL_ENV=production/);
  const untargeted = run({ VERCEL: '1', VERCEL_ENV: 'preview' });
  assert.notEqual(untargeted.status, 0);
  assert.match(untargeted.stderr, /SHONCHOY_FIREBASE_TARGET=staging is required/);
});

test('VERCEL_ENV=production with no staging variables fails closed at runtime', () => {
  const env = { NODE_ENV: 'production', VERCEL: '1', VERCEL_ENV: 'production' };
  const target = resolveFirebaseTarget(env);
  assert.equal(target.mode, 'hosted', 'without the guard this would select the checked-in production project');
  assert.throws(() => assertVercelRuntime(env, target), /Refusing to start on Vercel \(production\)/);
  // The real entry point: importing api/index.ts must exit non-zero, before any Admin call.
  const child = spawnSync(process.execPath, ['--input-type=module', '-e', "await import('./api/index.ts'); console.log('STARTED');"], {
    cwd: root, env: { PATH: process.env.PATH, ...env }, encoding: 'utf8', timeout: 60_000,
  });
  assert.notEqual(child.status, 0);
  assert.doesNotMatch(child.stdout, /STARTED/);
  assert.match(child.stderr, /Refusing to start on Vercel/);
  // Off Vercel, local runs are unchanged.
  assert.doesNotThrow(() => assertVercelRuntime({ NODE_ENV: 'production' }, target));
});
