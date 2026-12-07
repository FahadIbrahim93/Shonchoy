import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOSTED_PROJECT_ID, firebaseClientDefines, firebaseEnvFromInjection, resolveFirebaseTarget } from '../services/firebaseTarget.ts';
import { resolveStagingRuntime } from '../server/stagingFirebase.ts';

const projectId = 'shonchoy-staging-example';
const databaseId = '(default)';
const cfg = { projectId, authDomain: projectId + '.firebaseapp.com', apiKey: 'synthetic-web-key', appId: '1:12345:web:abcdef' };
const envelope = {
  NODE_ENV: 'production',
  SHONCHOY_FIREBASE_TARGET: 'staging',
  SHONCHOY_STAGING_PROJECT_ID: projectId,
  SHONCHOY_STAGING_DATABASE_ID: databaseId,
  SHONCHOY_STAGING_CLIENT_CONFIG: JSON.stringify(cfg),
};
const marker = () => JSON.stringify({ projectId, databaseId });
const unusedKey = '-----BEGIN PRIVATE KEY-----\nSYNTHETIC parser only\n-----END PRIVATE KEY-----\n';
const goodCredential = {
  type: 'service_account', project_id: projectId,
  client_email: 'fixture@' + projectId + '.iam.gserviceaccount.com', private_key: unusedKey,
};
const emptyMarker = () => { throw Object.assign(new Error('no file'), { code: 'ENOENT' }); };

test('staging Vite injection and Node runtime resolve the same isolated target', () => {
  const defines = firebaseClientDefines('production', { ...envelope, VERCEL_ENV: 'preview', SHONCHOY_STAGING_ADMIN_CREDENTIALS_JSON: unusedKey });
  const inject = Object.fromEntries(Object.entries(defines).map(([key, value]) => [key, JSON.parse(value)]));
  const browser = resolveFirebaseTarget(firebaseEnvFromInjection({
    nodeEnv: inject.__SHONCHOY_NODE_ENV__,
    stageProjectId: inject.__SHONCHOY_STAGE_PROJECT_ID__,
    stageDatabaseId: inject.__SHONCHOY_STAGE_DATABASE_ID__,
    stageClientConfig: inject.__SHONCHOY_STAGE_CLIENT_CONFIG__,
  }));
  assert.deepEqual(browser, resolveFirebaseTarget(envelope));
  assert.equal(browser.staging, true);
  assert.equal(browser.projectId, projectId);
  assert.equal(browser.firestoreDatabaseId, databaseId);
  assert.ok(!JSON.stringify(defines).includes('PRIVATE KEY'));
  assert.deepEqual(browser.clientConfig, cfg);
});

test('staging and preview do not fall back with missing or mixed settings', () => {
  assert.throws(() => firebaseClientDefines('production', { VERCEL_ENV: 'preview' }), /explicitly select/);
  assert.throws(() => firebaseClientDefines('staging', {}), /distinct/);
  for (const override of [
    { SHONCHOY_STAGING_PROJECT_ID: HOSTED_PROJECT_ID },
    { SHONCHOY_STAGING_DATABASE_ID: '' },
    { SHONCHOY_STAGING_CLIENT_CONFIG: '{' },
    { SHONCHOY_STAGING_CLIENT_CONFIG: JSON.stringify({ ...cfg, projectId: HOSTED_PROJECT_ID }) },
    { SHONCHOY_STAGING_CLIENT_CONFIG: JSON.stringify({ ...cfg, authDomain: HOSTED_PROJECT_ID + '.firebaseapp.com' }) },
    { SHONCHOY_STAGING_CLIENT_CONFIG: JSON.stringify({ ...cfg, private_key: 'synthetic secret' }) },
    { FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080' },
    { SHONCHOY_ALLOW_HOSTED_FIREBASE: '1' },
  ]) assert.throws(() => resolveFirebaseTarget({ ...envelope, ...override }), /Staging/);
  assert.throws(() => resolveFirebaseTarget({ ...envelope, SHONCHOY_FIREBASE_TARGET: 'production' }), /explicitly select/);
  assert.equal(resolveFirebaseTarget({ NODE_ENV: 'production' }).staging, undefined);
});

test('staging startup requires matching browser project and DB plus separate Admin credentials', () => {
  const target = resolveFirebaseTarget(envelope);
  const env = { SHONCHOY_STAGING_ADMIN_CREDENTIALS_JSON: JSON.stringify(goodCredential) };
  assert.throws(() => resolveStagingRuntime(target, env, emptyMarker), /browser build marker/);
  assert.throws(() => resolveStagingRuntime(target, env, () => JSON.stringify({ projectId, databaseId: 'wrong-db' })), /do not match/);
  assert.throws(() => resolveStagingRuntime(target, { ...env, GCLOUD_PROJECT: HOSTED_PROJECT_ID }, marker), /conflicts/);
  assert.throws(() => resolveStagingRuntime(target, {}, marker), /Admin credential/);
  assert.throws(() => resolveStagingRuntime(target, { SHONCHOY_STAGING_ADMIN_CREDENTIALS_JSON: JSON.stringify({ ...goodCredential, project_id: HOSTED_PROJECT_ID }) }, marker), /dedicated staging/);
  assert.deepEqual(resolveStagingRuntime(target, env, marker), { projectId, clientEmail: goodCredential.client_email, privateKey: unusedKey });
  const escapedPem = unusedKey.replace(/\n/g, '\\n');
  const escapedEnv = {
    SHONCHOY_STAGING_ADMIN_CREDENTIALS_JSON: JSON.stringify({ ...goodCredential, private_key: escapedPem }),
  };
  assert.deepEqual(resolveStagingRuntime(target, escapedEnv, marker), {
    projectId,
    clientEmail: goodCredential.client_email,
    privateKey: unusedKey,
  });
});

test('regular server runtime refuses staging build or Admin credentials', () => {
  const prod = resolveFirebaseTarget({ NODE_ENV: 'production' });
  assert.equal(resolveStagingRuntime(prod, {}, emptyMarker), null);
  assert.throws(() => resolveStagingRuntime(prod, {}, marker), /outside a staging runtime/);
  assert.throws(() => resolveStagingRuntime(prod, { SHONCHOY_STAGING_ADMIN_CREDENTIALS_JSON: '{}' }, emptyMarker), /outside a staging runtime/);
});

test('real Vite staging build emits the same target and Express refuses a mismatched artifact', { timeout: 60000 }, () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), 'shonchoy-staging-build-'));
  const dist = join(dir, 'dist');
  const env = { ...process.env, ...envelope, VERCEL_ENV: 'preview' };
  for (const key of ['FIRESTORE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST', 'SHONCHOY_ALLOW_HOSTED_FIREBASE']) {
    delete env[key];
  }
  try {
    execFileSync(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--mode', 'staging', '--outDir', dist], {
      cwd: root,
      env: { ...env, SHONCHOY_STAGING_ADMIN_CREDENTIALS_JSON: 'synthetic-admin-credential-not-for-web' },
      timeout: 50000,
    });
    assert.deepEqual(JSON.parse(readFileSync(join(dist, 'shonchoy-staging-target.json'), 'utf8')), { projectId, databaseId });
    const scripts = readdirSync(join(dist, 'assets')).filter((name) => name.endsWith('.js'))
      .map((name) => readFileSync(join(dist, 'assets', name), 'utf8')).join('\n');
    assert.match(scripts, /synthetic-web-key/);
    assert.doesNotMatch(scripts, /synthetic-admin-credential-not-for-web/);

    writeFileSync(join(dist, 'shonchoy-staging-target.json'), JSON.stringify({ projectId, databaseId: 'wrong-db' }));
    const startup = spawnSync(process.execPath, [join(root, 'server.ts')], { cwd: dir, env, encoding: 'utf8', timeout: 5000 });
    assert.equal(startup.error, undefined);
    assert.notEqual(startup.status, 0);
    assert.match(startup.stderr, /Staging browser and Admin Firebase project\/database do not match/);
    assert.doesNotMatch(startup.stdout, /Shonchoy server running/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
