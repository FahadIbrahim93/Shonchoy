import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { rename, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import hostedConfig from '../firebase-applet-config.json' with { type: 'json' };
import {
  applyEmulatorEnvironment,
  DEMO_PROJECT_ID,
  firebaseClientDefines,
  firebaseEnvFromInjection,
  HOSTED_PROJECT_ID,
  resolveFirebaseTarget,
} from '../services/firebaseTarget.ts';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));

function fingerprint(value) {
  return createHash('sha256').update(String(value)).digest('hex');
}

test('non-production defaults to the local emulators and a demo project', () => {
  for (const env of [{}, { NODE_ENV: 'development' }, { NODE_ENV: 'test' }]) {
    const snapshot = { ...env };
    const target = resolveFirebaseTarget(env);
    assert.deepEqual(env, snapshot);
    assert.equal(target.mode, 'emulator');
    assert.equal(target.projectId, DEMO_PROJECT_ID);
    assert.equal(target.firestoreEmulatorHost, '127.0.0.1:8080');
    assert.equal(target.authEmulatorHost, '127.0.0.1:9099');
    assert.equal(target.clientConfig.apiKey, 'demo-shonchoy-api-key');
    assert.notEqual(target.projectId, HOSTED_PROJECT_ID);
    assert.notEqual(target.projectId, hostedConfig.projectId);
    assert.notEqual(fingerprint(target.clientConfig.apiKey), fingerprint(hostedConfig.apiKey));
  }
});

test('blank and non-1 opt-in values stay on the emulators', () => {
  for (const value of ['', '0', 'true', 'yes', 'false', ' 1']) {
    const target = resolveFirebaseTarget({ SHONCHOY_ALLOW_HOSTED_FIREBASE: value });
    assert.equal(target.mode, 'emulator');
    assert.equal(target.projectId, DEMO_PROJECT_ID);
  }
});

test('explicit opt-in selects the hosted project and rejects emulator hosts', () => {
  const target = resolveFirebaseTarget({ SHONCHOY_ALLOW_HOSTED_FIREBASE: '1' });
  assert.equal(target.mode, 'hosted');
  assert.equal(target.explicitHostedOptIn, true);
  assert.equal(target.projectId, hostedConfig.projectId);
  assert.equal(target.firestoreDatabaseId, hostedConfig.firestoreDatabaseId);
  assert.equal(target.clientConfig.projectId, hostedConfig.projectId);
  assert.throws(
    () => resolveFirebaseTarget({
      SHONCHOY_ALLOW_HOSTED_FIREBASE: '1',
      FIRESTORE_EMULATOR_HOST: '127.0.0.1:8080',
    }),
    /cannot be combined/
  );
});

test('production keeps the hosted project and does not rewrite emulator settings', () => {
  const env = {
    NODE_ENV: 'production',
    SHONCHOY_ALLOW_HOSTED_FIREBASE: '1',
    FIRESTORE_EMULATOR_HOST: '127.0.0.1:8713',
    FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
    GCLOUD_PROJECT: hostedConfig.projectId,
    GOOGLE_APPLICATION_CREDENTIALS: '/tmp/hosted.json',
  };
  const target = resolveFirebaseTarget(env);
  applyEmulatorEnvironment(env, target);
  assert.equal(target.mode, 'hosted');
  assert.equal(target.explicitHostedOptIn, false);
  assert.equal(target.projectId, hostedConfig.projectId);
  assert.equal(target.firestoreDatabaseId, hostedConfig.firestoreDatabaseId);
  assert.equal(env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8713');
  assert.equal(env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099');
  assert.equal(env.GCLOUD_PROJECT, hostedConfig.projectId);
  assert.equal(env.GOOGLE_APPLICATION_CREDENTIALS, '/tmp/hosted.json');
});

test('custom loopback emulator hosts are kept and hosted endpoints are refused', () => {
  const target = resolveFirebaseTarget({
    FIRESTORE_EMULATOR_HOST: ' localhost:8713 ',
    FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
  });
  assert.equal(target.firestoreEmulatorHost, 'localhost:8713');
  assert.equal(target.authEmulatorHost, '127.0.0.1:9099');
  assert.throws(
    () => resolveFirebaseTarget({ FIRESTORE_EMULATOR_HOST: `${HOSTED_PROJECT_ID}.firebaseio.com:443` }),
    /hosted Firebase/
  );
  assert.throws(
    () => resolveFirebaseTarget({ FIREBASE_AUTH_EMULATOR_HOST: 'http://127.0.0.1:9099' }),
    /host:port/
  );
});

test('emulator environment drops hosted project credentials', () => {
  const env = {
    GOOGLE_APPLICATION_CREDENTIALS: '/tmp/hosted.json',
    FIREBASE_CONFIG: JSON.stringify({ projectId: HOSTED_PROJECT_ID }),
    GCLOUD_PROJECT: HOSTED_PROJECT_ID,
    GOOGLE_CLOUD_PROJECT: hostedConfig.projectId,
  };
  const target = resolveFirebaseTarget(env);
  applyEmulatorEnvironment(env, target);
  assert.equal(target.mode, 'emulator');
  assert.equal(env.FIRESTORE_EMULATOR_HOST, '127.0.0.1:8080');
  assert.equal(env.FIREBASE_AUTH_EMULATOR_HOST, '127.0.0.1:9099');
  assert.equal(env.GCLOUD_PROJECT, DEMO_PROJECT_ID);
  assert.equal(env.GOOGLE_CLOUD_PROJECT, DEMO_PROJECT_ID);
  assert.equal(env.GOOGLE_APPLICATION_CREDENTIALS, undefined);
  assert.equal(env.FIREBASE_CONFIG, undefined);
  assert.equal(JSON.stringify(env).includes(HOSTED_PROJECT_ID), false);
});

test('production client defines cannot carry a dev opt-in or emulator host', () => {
  const defines = firebaseClientDefines('production', {
    NODE_ENV: 'development',
    SHONCHOY_ALLOW_HOSTED_FIREBASE: '1',
    FIRESTORE_EMULATOR_HOST: '127.0.0.1:8713',
    FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
  });
  const target = resolveFirebaseTarget(firebaseEnvFromInjection({
    nodeEnv: JSON.parse(defines.__SHONCHOY_NODE_ENV__),
    allowHosted: JSON.parse(defines.__SHONCHOY_ALLOW_HOSTED_FIREBASE__),
    firestoreEmulatorHost: JSON.parse(defines.__SHONCHOY_FIRESTORE_EMULATOR_HOST__),
    authEmulatorHost: JSON.parse(defines.__SHONCHOY_AUTH_EMULATOR_HOST__),
  }, {
    SHONCHOY_ALLOW_HOSTED_FIREBASE: '1',
    FIRESTORE_EMULATOR_HOST: 'example.firebaseio.com:443',
  }));
  assert.equal(defines.__SHONCHOY_ALLOW_HOSTED_FIREBASE__, JSON.stringify(''));
  assert.equal(defines.__SHONCHOY_FIRESTORE_EMULATOR_HOST__, JSON.stringify(''));
  assert.equal(target.mode, 'hosted');
  assert.equal(target.projectId, hostedConfig.projectId);
  assert.equal(target.explicitHostedOptIn, false);
});

test('development client defines preserve emulator hosts and still fail closed', () => {
  const defines = firebaseClientDefines('development', {
    FIRESTORE_EMULATOR_HOST: '127.0.0.1:8713',
    FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099',
  });
  const target = resolveFirebaseTarget(firebaseEnvFromInjection({
    nodeEnv: JSON.parse(defines.__SHONCHOY_NODE_ENV__),
    allowHosted: JSON.parse(defines.__SHONCHOY_ALLOW_HOSTED_FIREBASE__),
    firestoreEmulatorHost: JSON.parse(defines.__SHONCHOY_FIRESTORE_EMULATOR_HOST__),
    authEmulatorHost: JSON.parse(defines.__SHONCHOY_AUTH_EMULATOR_HOST__),
  }));
  assert.equal(target.mode, 'emulator');
  assert.equal(target.projectId, DEMO_PROJECT_ID);
  assert.equal(target.firestoreEmulatorHost, '127.0.0.1:8713');
  assert.equal(target.authEmulatorHost, '127.0.0.1:9099');
});

test('a missing Vite injection uses the Node environment and still fails closed', () => {
  const target = resolveFirebaseTarget(firebaseEnvFromInjection({}, {
    FIRESTORE_EMULATOR_HOST: '127.0.0.1:8713',
  }));
  assert.equal(target.mode, 'emulator');
  assert.equal(target.firestoreEmulatorHost, '127.0.0.1:8713');
  assert.notEqual(target.projectId, hostedConfig.projectId);
});

test('development server starts without the local JSON book and names the emulator project', async () => {
  const dataFile = new URL('../data/shonchoy-db.json', import.meta.url);
  const hidden = new URL('../data/shonchoy-db.json.off', import.meta.url);
  let moved = false;
  try {
    await stat(dataFile);
    await rename(dataFile, hidden);
    moved = true;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  const env = { ...process.env, NODE_ENV: 'development', PORT: '18726' };
  for (const key of [
    'SHONCHOY_ALLOW_HOSTED_FIREBASE',
    'FIRESTORE_EMULATOR_HOST',
    'FIREBASE_AUTH_EMULATOR_HOST',
    'GCLOUD_PROJECT',
    'GOOGLE_CLOUD_PROJECT',
    'GOOGLE_APPLICATION_CREDENTIALS',
    'FIREBASE_CONFIG',
  ]) delete env[key];

  const child = spawn(process.execPath, ['server.ts'], {
    cwd: repoRoot,
    env,
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => { output += chunk; });
  child.stderr.on('data', (chunk) => { output += chunk; });
  const stopped = once(child, 'exit');
  let interval;
  let timeout;
  try {
    const ready = await new Promise((resolve) => {
      interval = setInterval(() => {
        if (output.includes('Shonchoy server running') || output.includes(HOSTED_PROJECT_ID)) {
          resolve(output.includes('Shonchoy server running'));
        }
      }, 50);
      timeout = setTimeout(() => resolve(false), 40000);
    });
    assert.equal(ready, true, output);
    assert.match(output, /emulator project demo-shonchoy, Firestore 127\.0\.0\.1:8080, Auth 127\.0\.0\.1:9099/);
    assert.equal(output.includes(HOSTED_PROJECT_ID), false);
  } finally {
    clearInterval(interval);
    clearTimeout(timeout);
    if (child.pid) {
      try { process.kill(-child.pid, 'SIGTERM'); } catch { child.kill('SIGTERM'); }
    }
    let killWait;
    await Promise.race([
      stopped,
      new Promise((resolve) => { killWait = setTimeout(resolve, 2000); }),
    ]);
    clearTimeout(killWait);
    if (child.exitCode === null && child.pid) {
      try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
    }
    if (moved) await rename(hidden, dataFile);
  }
});
