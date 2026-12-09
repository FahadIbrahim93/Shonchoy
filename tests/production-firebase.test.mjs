import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import hostedConfig from '../firebase-applet-config.json' with { type: 'json' };
import {
  HOSTED_PROJECT_ID,
  PRODUCTION_MARKER_FILE,
  resolveFirebaseTarget,
} from '../services/firebaseTarget.ts';
import { resolveProductionRuntime } from '../server/productionFirebase.ts';
import { resolveStagingRuntime } from '../server/stagingFirebase.ts';

const databaseId = hostedConfig.firestoreDatabaseId;
const marker = () => JSON.stringify({ projectId: HOSTED_PROJECT_ID, databaseId });
const unusedKey = '-----BEGIN PRIVATE KEY-----\nSYNTHETIC parser only\n-----END PRIVATE KEY-----\n';
const goodCredential = {
  type: 'service_account',
  project_id: HOSTED_PROJECT_ID,
  client_email: `fixture@${HOSTED_PROJECT_ID}.iam.gserviceaccount.com`,
  private_key: unusedKey,
};
const emptyMarker = () => {
  throw Object.assign(new Error('no file'), { code: 'ENOENT' });
};

test('production startup requires matching browser marker plus dedicated Admin credentials', () => {
  const target = resolveFirebaseTarget({ NODE_ENV: 'production' });
  const env = { SHONCHOY_PROD_ADMIN_CREDENTIALS_JSON: JSON.stringify(goodCredential) };
  assert.throws(() => resolveProductionRuntime(target, env, emptyMarker), /browser build marker/);
  assert.throws(
    () => resolveProductionRuntime(target, env, () => JSON.stringify({ projectId: HOSTED_PROJECT_ID, databaseId: 'wrong-db' })),
    /do not match/
  );
  assert.throws(
    () => resolveProductionRuntime(target, { ...env, GCLOUD_PROJECT: 'other-project' }, marker),
    /conflicts/
  );
  assert.throws(() => resolveProductionRuntime(target, {}, marker), /Admin credential/);
  assert.throws(
    () => resolveProductionRuntime(target, {
      SHONCHOY_PROD_ADMIN_CREDENTIALS_JSON: JSON.stringify({
        ...goodCredential,
        project_id: 'shonchoy-staging-example',
        client_email: 'fixture@shonchoy-staging-example.iam.gserviceaccount.com',
      }),
    }, marker),
    /production Firebase project/
  );
  assert.throws(
    () => resolveProductionRuntime(target, {
      ...env,
      SHONCHOY_STAGING_ADMIN_CREDENTIALS_JSON: '{}',
    }, marker),
    /staging Admin credentials/
  );
  assert.deepEqual(resolveProductionRuntime(target, env, marker), {
    projectId: HOSTED_PROJECT_ID,
    clientEmail: goodCredential.client_email,
    privateKey: unusedKey,
  });
});

test('emulator and staging runtimes refuse production Admin credentials', () => {
  const emulator = resolveFirebaseTarget({});
  assert.equal(resolveProductionRuntime(emulator, {}, emptyMarker), null);
  // Leftover production build markers must not block local emulator/dev starts.
  assert.equal(resolveProductionRuntime(emulator, {}, marker), null);
  assert.throws(
    () => resolveProductionRuntime(emulator, { SHONCHOY_PROD_ADMIN_CREDENTIALS_JSON: '{}' }, emptyMarker),
    /outside a production runtime/
  );

  const staging = resolveFirebaseTarget({
    NODE_ENV: 'production',
    SHONCHOY_FIREBASE_TARGET: 'staging',
    SHONCHOY_STAGING_PROJECT_ID: 'shonchoy-staging-example',
    SHONCHOY_STAGING_DATABASE_ID: '(default)',
    SHONCHOY_STAGING_CLIENT_CONFIG: JSON.stringify({
      projectId: 'shonchoy-staging-example',
      authDomain: 'shonchoy-staging-example.firebaseapp.com',
      apiKey: 'synthetic-web-key',
      appId: '1:12345:web:abcdef',
    }),
  });
  assert.equal(resolveProductionRuntime(staging, {}, emptyMarker), null);
  assert.throws(
    () => resolveProductionRuntime(staging, { SHONCHOY_PROD_ADMIN_CREDENTIALS_JSON: JSON.stringify(goodCredential) }, emptyMarker),
    /outside a production runtime/
  );
  // Staging Admin path remains independent of the production loader.
  assert.ok(resolveStagingRuntime(staging, {
    SHONCHOY_STAGING_ADMIN_CREDENTIALS_JSON: JSON.stringify({
      type: 'service_account',
      project_id: 'shonchoy-staging-example',
      client_email: 'fixture@shonchoy-staging-example.iam.gserviceaccount.com',
      private_key: unusedKey,
    }),
  }, () => JSON.stringify({ projectId: 'shonchoy-staging-example', databaseId: '(default)' })));
});

test('production Express refuses missing Admin credentials when the browser marker is present', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), 'shonchoy-prod-guard-'));
  const dist = join(dir, 'dist');
  mkdirSync(dist, { recursive: true });
  writeFileSync(join(dist, PRODUCTION_MARKER_FILE), marker());
  const env = { ...process.env, NODE_ENV: 'production' };
  for (const key of [
    'FIRESTORE_EMULATOR_HOST',
    'FIREBASE_AUTH_EMULATOR_HOST',
    'SHONCHOY_ALLOW_HOSTED_FIREBASE',
    'SHONCHOY_FIREBASE_TARGET',
    'SHONCHOY_STAGING_PROJECT_ID',
    'SHONCHOY_STAGING_DATABASE_ID',
    'SHONCHOY_STAGING_CLIENT_CONFIG',
    'SHONCHOY_STAGING_ADMIN_CREDENTIALS_JSON',
    'SHONCHOY_PROD_ADMIN_CREDENTIALS_JSON',
    'VERCEL_ENV',
  ]) {
    delete env[key];
  }
  try {
    const startup = spawnSync(process.execPath, [join(root, 'server.ts')], {
      cwd: dir,
      env,
      encoding: 'utf8',
      timeout: 20000,
    });
    assert.equal(startup.error, undefined);
    assert.notEqual(startup.status, 0);
    assert.match(startup.stderr, /Dedicated production Admin credential is missing or invalid JSON/);
    assert.doesNotMatch(startup.stdout, /Shonchoy server running/);

    writeFileSync(join(dist, PRODUCTION_MARKER_FILE), JSON.stringify({ projectId: HOSTED_PROJECT_ID, databaseId: 'wrong-db' }));
    const mismatched = spawnSync(process.execPath, [join(root, 'server.ts')], {
      cwd: dir,
      env: {
        ...env,
        SHONCHOY_PROD_ADMIN_CREDENTIALS_JSON: JSON.stringify(goodCredential),
      },
      encoding: 'utf8',
      timeout: 20000,
    });
    assert.notEqual(mismatched.status, 0);
    assert.match(mismatched.stderr, /Production browser and Admin Firebase project\/database do not match/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
