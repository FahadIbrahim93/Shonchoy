import { initializeApp } from 'firebase/app';
import {
  connectAuthEmulator,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut,
  type Auth,
  type User,
} from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore';
import {
  firebaseEnvFromInjection,
  resolveFirebaseTarget,
  splitEmulatorHost,
  type FirebaseEnv,
  type FirebaseTarget,
} from './firebaseTarget';

import {
  applyWorkspaceScopesToProvider,
  WORKSPACE_SCOPES,
} from './googleWorkspaceAuth';

const HOSTED_FIRESTORE_DATABASE_FALLBACK =
  'ai-studio-shonchoyinvoicem-18188bda-30f1-4b0c-bb42-3736728ee62f';

const firebaseTarget = resolveFirebaseTarget(readClientFirebaseEnv());
const app = initializeApp(firebaseTarget.clientConfig);
export const auth = getAuth(app);
export const db =
  firebaseTarget.mode === 'hosted'
    ? getFirestore(
        app,
        firebaseTarget.firestoreDatabaseId || HOSTED_FIRESTORE_DATABASE_FALLBACK
      )
    : getFirestore(app);
connectConfiguredEmulators(auth, db, firebaseTarget);
logFirebaseTarget(firebaseTarget);

function readClientFirebaseEnv(): FirebaseEnv {
  return firebaseEnvFromInjection(
    {
      stageProjectId: typeof __SHONCHOY_STAGE_PROJECT_ID__ === 'string' ? __SHONCHOY_STAGE_PROJECT_ID__ : undefined,
      stageDatabaseId: typeof __SHONCHOY_STAGE_DATABASE_ID__ === 'string' ? __SHONCHOY_STAGE_DATABASE_ID__ : undefined,
      stageClientConfig: typeof __SHONCHOY_STAGE_CLIENT_CONFIG__ === 'string' ? __SHONCHOY_STAGE_CLIENT_CONFIG__ : undefined,
      nodeEnv: typeof __SHONCHOY_NODE_ENV__ === 'string' ? __SHONCHOY_NODE_ENV__ : undefined,
      allowHosted:
        typeof __SHONCHOY_ALLOW_HOSTED_FIREBASE__ === 'string'
          ? __SHONCHOY_ALLOW_HOSTED_FIREBASE__
          : undefined,
      firestoreEmulatorHost:
        typeof __SHONCHOY_FIRESTORE_EMULATOR_HOST__ === 'string'
          ? __SHONCHOY_FIRESTORE_EMULATOR_HOST__
          : undefined,
      authEmulatorHost:
        typeof __SHONCHOY_AUTH_EMULATOR_HOST__ === 'string'
          ? __SHONCHOY_AUTH_EMULATOR_HOST__
          : undefined,
    },
    typeof process === 'undefined'
      ? {}
      : {
          NODE_ENV: process.env.NODE_ENV,
          VERCEL_ENV: process.env.VERCEL_ENV,
          SHONCHOY_FIREBASE_TARGET: process.env.SHONCHOY_FIREBASE_TARGET,
          SHONCHOY_STAGING_PROJECT_ID: process.env.SHONCHOY_STAGING_PROJECT_ID,
          SHONCHOY_STAGING_DATABASE_ID: process.env.SHONCHOY_STAGING_DATABASE_ID,
          SHONCHOY_STAGING_CLIENT_CONFIG: process.env.SHONCHOY_STAGING_CLIENT_CONFIG,
          SHONCHOY_ALLOW_HOSTED_FIREBASE: process.env.SHONCHOY_ALLOW_HOSTED_FIREBASE,
          FIRESTORE_EMULATOR_HOST: process.env.FIRESTORE_EMULATOR_HOST,
          FIREBASE_AUTH_EMULATOR_HOST: process.env.FIREBASE_AUTH_EMULATOR_HOST,
        }
  );
}

function connectConfiguredEmulators(auth: Auth, db: Firestore, target: FirebaseTarget): void {
  if (target.mode !== 'emulator') return;
  const firestore = splitEmulatorHost(target.firestoreEmulatorHost);
  const authHost = splitEmulatorHost(target.authEmulatorHost);
  connectFirestoreEmulator(db, firestore.host, firestore.port);
  connectAuthEmulator(auth, `http://${authHost.host}:${authHost.port}`, {
    disableWarnings: true,
  });
}

function logFirebaseTarget(target: FirebaseTarget): void {
  if (target.mode === 'emulator') {
    console.info(
      `Shonchoy local Firebase: emulator project ${target.projectId}, Firestore ${target.firestoreEmulatorHost}, Auth ${target.authEmulatorHost}.`
    );
    return;
  }
  if (target.explicitHostedOptIn) {
    console.warn(
      `Shonchoy local Firebase: using hosted project ${target.projectId} because SHONCHOY_ALLOW_HOSTED_FIREBASE=1.`
    );
  }
}

export { WORKSPACE_SCOPES };

const signInProvider = new GoogleAuthProvider();
const workspaceProvider = applyWorkspaceScopesToProvider(
  new GoogleAuthProvider()
);

// Strict in-memory token cache (never stored in localStorage or sessionStorage).
let cachedWorkspaceAccessToken: string | null = null;
let tokenOwner: string | null = null;
const tokenListeners = new Set<(token: string | null) => void>();

function notifyTokenListeners() {
  for (const listener of tokenListeners) {
    listener(getWorkspaceAccessToken());
  }
}

function setWorkspaceAccessToken(token: string, uid: string): void {
  tokenOwner = uid;
  cachedWorkspaceAccessToken = token;
  notifyTokenListeners();
}

export function getWorkspaceAccessToken(): string | null {
  return tokenOwner === auth.currentUser?.uid ? cachedWorkspaceAccessToken : null;
}

export function clearWorkspaceAccessToken(): void {
  if (cachedWorkspaceAccessToken !== null) {
    tokenOwner = null;
    cachedWorkspaceAccessToken = null;
    notifyTokenListeners();
  }
}

export function subscribeWorkspaceToken(
  listener: (token: string | null) => void
): () => void {
  tokenListeners.add(listener);
  listener(getWorkspaceAccessToken());
  return () => {
    tokenListeners.delete(listener);
  };
}

export function initAuth(
  onUserChange: (user: User | null) => void
): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (tokenOwner !== user?.uid) {
      clearWorkspaceAccessToken();
    }
    onUserChange(user);
  });
}

export async function signInWithGoogleWorkspace(): Promise<{
  user: User;
  accessToken: string | null;
}> {
  const result = await signInWithPopup(auth, signInProvider);
  return { user: result.user, accessToken: null };
}

export async function connectWorkspaceSession(): Promise<string> {
  const user = auth.currentUser;
  if (!user) throw new Error('Sign in before connecting Google Workspace.');
  const result = await reauthenticateWithPopup(user, workspaceProvider);
  if (auth.currentUser?.uid !== user.uid || result.user.uid !== user.uid) {
    throw new Error('The signed-in account changed. Please reconnect Google Workspace.');
  }
  const token = GoogleAuthProvider.credentialFromResult(result)?.accessToken;
  if (!token) throw new Error('Reconnect Google Workspace and grant the requested permissions.');
  setWorkspaceAccessToken(token, user.uid);
  return token;
}

export async function ensureWorkspaceSessionToken(): Promise<string> {
  return getWorkspaceAccessToken() ?? connectWorkspaceSession();
}

export async function signOutWorkspace(): Promise<void> {
  clearWorkspaceAccessToken();
  await signOut(auth);
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  // Log only the operation and a safe code. errInfo carries the owner uid,
  // email and document path, so it must not be written to the console.
  const code =
    error && typeof error === 'object' && typeof (error as { code?: unknown }).code === 'string'
      ? (error as { code: string }).code
      : error instanceof Error
        ? error.name
        : 'unknown';
  console.error('Firestore Error:', JSON.stringify({ operationType, code }));
  throw new Error(JSON.stringify(errInfo));
}
