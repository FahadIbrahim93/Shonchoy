import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const APP_PORT = 3100;
const GATE_PORT = 3199;
const FIRESTORE_PORT = 8080;
const AUTH_PORT = 9099;
const JAR_URL =
  'https://storage.googleapis.com/firebase-preview-drop/emulator/cloud-firestore-emulator-v1.19.8.jar';
const JAR_SHA = '9d43599ed6151199e8d604dc87fac51218e49e5f3a48519b1ae560bbe5e3382d';
const JAR = join(root, '.tools', 'cloud-firestore-emulator-v1.19.8.jar');
const LOG_DIR = join(root, '.tools', 'e2e-logs');

const children = [];
let ready = false;
let gate = null;

function javaBin() {
  const exe = process.platform === 'win32' ? 'java.exe' : 'java';
  const candidates = [
    process.env.JAVA_HOME && join(process.env.JAVA_HOME, 'bin', exe),
    join(root, '.tools', 'jdk21', 'bin', exe),
  ].filter(Boolean);
  return candidates.find(existsSync) ?? 'java';
}

function killTree(child) {
  if (!child?.pid) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
    return;
  }
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    child.kill('SIGTERM');
  }
}

function stopAll() {
  for (const child of children) killTree(child);
  children.length = 0;
  gate?.close();
  gate = null;
}

process.on('SIGTERM', () => {
  stopAll();
  process.exit(0);
});
process.on('SIGINT', () => {
  stopAll();
  process.exit(0);
});
process.on('exit', stopAll);

async function ensureJar() {
  if (existsSync(JAR)) {
    const digest = createHash('sha256').update(readFileSync(JAR)).digest('hex');
    if (digest !== JAR_SHA) throw new Error(`Existing emulator jar failed checksum: ${digest}`);
    return;
  }
  console.log('[e2e] downloading the pinned Firestore emulator');
  const response = await fetch(JAR_URL);
  if (!response.ok) throw new Error(`Emulator download failed: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  const digest = createHash('sha256').update(bytes).digest('hex');
  if (digest !== JAR_SHA) throw new Error(`Emulator checksum mismatch: ${digest}`);
  mkdirSync(join(root, '.tools'), { recursive: true });
  writeFileSync(JAR, bytes);
}

function portFree(port) {
  return new Promise((resolvePort) => {
    const socket = connect({ host: '127.0.0.1', port }, () => {
      socket.destroy();
      resolvePort(false);
    });
    socket.on('error', () => resolvePort(true));
  });
}

function start(name, command, args, env) {
  const startedAt = Date.now();
  mkdirSync(LOG_DIR, { recursive: true });
  const out = openSync(join(LOG_DIR, `${name}.log`), 'w');
  console.log(`[e2e] starting ${name}`);
  const child = spawn(command, args, {
    cwd: root,
    env: { ...process.env, ...env },
    stdio: ['ignore', out, out],
    detached: process.platform !== 'win32',
  });
  child.on('exit', (code, signal) => {
    if (code !== 0 && code !== null) {
      console.error(`[e2e] ${name} exited code=${code} signal=${signal} after ${Date.now() - startedAt}ms`);
    }
  });
  children.push(child);
  return child;
}

async function waitFor(name, url, accept) {
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline) {
    const failed = children.find((child) => child.exitCode !== null && child.exitCode !== 0);
    if (failed) throw new Error(`${name} stack stopped: ${failed.spawnargs[0]} exited`);
    try {
      const response = await fetch(url);
      if (await accept(response)) return;
    } catch {
      // not up yet
    }
    await new Promise((done) => setTimeout(done, 500));
  }
  throw new Error(`${name} did not become ready at ${url}`);
}

function dumpLogs() {
  for (const name of ['firestore', 'auth', 'app']) {
    const path = join(LOG_DIR, `${name}.log`);
    if (!existsSync(path)) continue;
    console.error(`\n--- ${name}.log ---\n${readFileSync(path, 'utf8').split('\n').slice(-30).join('\n')}`);
  }
}

async function main() {
  gate = createServer((_req, res) => {
    res.statusCode = ready ? 200 : 503;
    res.end(ready ? 'ready' : 'starting');
  });
  await new Promise((done, fail) => {
    gate.once('error', fail);
    gate.listen(GATE_PORT, '127.0.0.1', done);
  });

  await ensureJar();
  for (const [label, port] of [
    ['Firestore', FIRESTORE_PORT],
    ['Auth', AUTH_PORT],
    ['app', APP_PORT],
    ['readiness gate', GATE_PORT],
    ['Emulator UI', 4000],
    ['Emulator hub', 4400],
    ['Emulator logging', 4500],
  ]) {
    if (port === GATE_PORT) continue;
    if (!(await portFree(port))) throw new Error(`Port ${port} (${label}) is already in use.`);
  }

  start(
    'firestore',
    javaBin(),
    ['-jar', JAR, '--host', '127.0.0.1', '--port', String(FIRESTORE_PORT), '--rules', 'firestore.rules', '--project_id', 'demo-shonchoy'],
    {}
  );
  start(
    'auth',
    process.platform === 'win32' ? (process.env.ComSpec ?? 'cmd.exe') : 'npx',
    process.platform === 'win32'
      ? ['/d', '/s', '/c', 'npx --yes firebase-tools@15.38.1 emulators:start --only auth --project demo-shonchoy']
      : ['--yes', 'firebase-tools@15.38.1', 'emulators:start', '--only', 'auth', '--project', 'demo-shonchoy'],
    {}
  );
  start(
    'app',
    process.execPath,
    ['node_modules/tsx/dist/cli.mjs', 'server.ts'],
    {
      PORT: String(APP_PORT),
      NODE_ENV: 'development',
      FIRESTORE_EMULATOR_HOST: `127.0.0.1:${FIRESTORE_PORT}`,
      FIREBASE_AUTH_EMULATOR_HOST: `127.0.0.1:${AUTH_PORT}`,
      SHONCHOY_ALLOW_HOSTED_FIREBASE: '',
      SHONCHOY_FIREBASE_TARGET: '',
      SHONCHOY_PROD_ADMIN_CREDENTIALS_JSON: '',
      SHONCHOY_STAGING_ADMIN_CREDENTIALS_JSON: '',
    }
  );

  await waitFor('Firestore', `http://127.0.0.1:${FIRESTORE_PORT}/`, (r) => r.ok);
  await waitFor('Auth', `http://127.0.0.1:${AUTH_PORT}/`, async (r) => {
    if (!r.ok) return false;
    const warmup = await fetch(
      `http://127.0.0.1:${AUTH_PORT}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email: 'e2e-warmup@shonchoy.test',
          password: 'e2e-warmup-pass',
          returnSecureToken: true,
        }),
      }
    ).catch(() => null);
    return Boolean(warmup?.ok);
  });
  await waitFor('app', `http://127.0.0.1:${APP_PORT}/api/health`, (r) => r.ok);

  ready = true;
  console.log(`[e2e] ready at http://127.0.0.1:${APP_PORT}`);
}

main().catch((error) => {
  console.error(`[e2e] ${error instanceof Error ? error.message : error}`);
  dumpLogs();
  stopAll();
  process.exit(1);
});
