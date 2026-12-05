import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';

// Exercise the app's auth handlers with a disposable provider and no network.
test('login, explicit Workspace consent, reuse and account switching', async () => {
  const user = { uid: 'fixture' };
  const auth = { currentUser: user };
  let observe, duringConsent;
  const scopes = [];
  class Provider {
    scopes = [];
    addScope(scope) { this.scopes.push(scope); }
    static credentialFromResult(result) { return result.credential; }
  }
  globalThis.shonchoyFixture = {
    initializeApp() {}, getFirestore() {}, getAuth: () => auth, GoogleAuthProvider: Provider,
    onAuthStateChanged(_, callback) { observe = callback; return () => {}; },
    connectAuthEmulator() {},
    connectFirestoreEmulator() {},
    signInWithPopup(_, provider) {
      scopes.push(provider.scopes);
      return { user, credential: { accessToken: 'identity-only' } };
    },
    reauthenticateWithPopup(_, provider) {
      scopes.push(provider.scopes);
      duringConsent?.();
      return { user: auth.currentUser, credential: { accessToken: 'workspace-fixture' } };
    },
    signOut() {},
  };
  const mock = 'data:text/javascript,' + encodeURIComponent(
    'export const {' + Object.keys(globalThis.shonchoyFixture).join(',') + '} = globalThis.shonchoyFixture;');
  registerHooks({
    resolve(spec, ctx, next) {
      if (spec.startsWith('firebase/')) return { url: mock, shortCircuit: true };
      if (spec.startsWith('.') && !spec.endsWith('.ts') && !spec.endsWith('.json'))
        return next(spec + '.ts', ctx);
      return next(spec, ctx);
    },
    load(url, ctx, next) {
      if (url.endsWith('.ts')) return { format: 'module', shortCircuit: true,
        source: transformSync(readFileSync(new URL(url), 'utf8'), { loader: 'ts' }).code };
      return next(url, ctx);
    },
  });
  const api = await import('../services/firebase.ts');
  api.initAuth(() => {});
  await api.signInWithGoogleWorkspace();
  assert.deepEqual(scopes, [[]]);
  assert.equal(api.getWorkspaceAccessToken(), null);
  await assert.rejects(api.ensureWorkspaceSessionToken(), /Connect/);
  const key = await api.connectWorkspaceSession();
  assert.deepEqual(scopes[1], ['https://www.googleapis.com/auth/drive.file']);
  assert.equal(await api.ensureWorkspaceSessionToken(), key);
  const { workspaceFetch } = await import('../services/workspaceApi.ts');
  const drive = 'https://www.googleapis.com/drive/v3/files';
  await assert.rejects(workspaceFetch('https://docs.googleapis.com/v1/documents', key), /disabled/);
  let finish;
  globalThis.fetch = () => new Promise(resolve => { finish = resolve; });
  const pending = workspaceFetch(drive, key);
  api.clearWorkspaceAccessToken();
  const other = { uid: 'other' };
  auth.currentUser = other;
  observe(other);
  const newKey = await api.connectWorkspaceSession();
  finish(new Response('{"files":["owner-a"]}'));
  await assert.rejects(pending, /Reconnect/);
  await assert.rejects(workspaceFetch(drive, key), /Reconnect/);
  assert.equal(api.getWorkspaceAccessToken(), newKey);
  const { listAppDriveFiles, uploadJsonBackupToDrive } = await import('../services/workspaceApi.ts');
  globalThis.fetch = async (url, init) => {
    assert.equal(init.headers.get('Authorization'), 'Bearer workspace-fixture');
    if (init.method === 'POST') {
      assert.match(init.body, /"shonchoyOwner":"other"/);
      return new Response('{"id":"backup-b"}');
    }
    assert.match(new URL(url).searchParams.get('q'), /shonchoyOwner.*value='other'/);
    return new Response('{"files":[]}');
  };
  assert.deepEqual(await listAppDriveFiles(newKey), []);
  assert.equal((await uploadJsonBackupToDrive(newKey, 'folder-b', 'fixture.json', {})).id, 'backup-b');
  globalThis.fetch = async () => new Response('{}', {status:401});
  await assert.rejects(workspaceFetch(drive, newKey), /expired/);
  assert.equal(api.getWorkspaceAccessToken(), null);
  auth.currentUser = user;
  observe(user);
  duringConsent = () => { auth.currentUser = { uid: 'other' }; observe(auth.currentUser); };
  await assert.rejects(api.connectWorkspaceSession(), /account changed/);
  assert.equal(api.getWorkspaceAccessToken(), null);
});
