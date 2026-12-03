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
    signInWithPopup(_, provider) {
      scopes.push(provider.scopes);
      return { user, credential: { accessToken: 'identity-only' } };
    },
    reauthenticateWithPopup(_, provider) {
      scopes.push(provider.scopes);
      duringConsent?.();
      return { user, credential: { accessToken: 'workspace-fixture' } };
    },
    signOut() {},
  };
  const mock = 'data:text/javascript,' + encodeURIComponent(
    'export const {' + Object.keys(globalThis.shonchoyFixture).join(',') + '} = globalThis.shonchoyFixture;');
  registerHooks({
    resolve(spec, ctx, next) {
      if (spec.startsWith('firebase/')) return { url: mock, shortCircuit: true };
      if (spec.endsWith('googleWorkspaceAuth')) return next(spec + '.ts', ctx);
      if (spec.endsWith('firebase-applet-config.json'))
        return { url: 'data:text/javascript,export default {}', shortCircuit: true };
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
  assert.equal(await api.ensureWorkspaceSessionToken(), 'workspace-fixture');
  assert.deepEqual(scopes[1], [...api.WORKSPACE_SCOPES]);
  await api.ensureWorkspaceSessionToken();
  assert.equal(scopes.length, 2);
  duringConsent = () => { auth.currentUser = { uid: 'other' }; observe(auth.currentUser); };
  await assert.rejects(api.connectWorkspaceSession(), /account changed/);
  assert.equal(api.getWorkspaceAccessToken(), null);
});
