import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

import {
  applyWorkspaceScopesToProvider,
  WORKSPACE_SCOPES,
} from './googleWorkspaceAuth';

const app = initializeApp(firebaseConfig);
const typedFirebaseConfig = firebaseConfig as typeof firebaseConfig & {
  firestoreDatabaseId?: string;
};
const firestoreDatabaseId =
  typedFirebaseConfig.firestoreDatabaseId ||
  'ai-studio-shonchoyinvoicem-18188bda-30f1-4b0c-bb42-3736728ee62f';
export const db = getFirestore(app, firestoreDatabaseId);
export const auth = getAuth(app);

export { WORKSPACE_SCOPES };

export const googleAuthProvider = applyWorkspaceScopesToProvider(
  new GoogleAuthProvider()
);

// Strict in-memory token cache (never stored in localStorage or sessionStorage).
let cachedWorkspaceAccessToken: string | null = null;
let isWorkspacePopupActive = false;
const tokenListeners = new Set<(token: string | null) => void>();

function notifyTokenListeners() {
  for (const listener of tokenListeners) {
    listener(cachedWorkspaceAccessToken);
  }
}

export function setWorkspaceAccessToken(token: string | null): void {
  cachedWorkspaceAccessToken = token;
  notifyTokenListeners();
}

export function getWorkspaceAccessToken(): string | null {
  return cachedWorkspaceAccessToken;
}

export function clearWorkspaceAccessToken(): void {
  if (cachedWorkspaceAccessToken !== null) {
    cachedWorkspaceAccessToken = null;
    notifyTokenListeners();
  }
}

export function subscribeWorkspaceToken(
  listener: (token: string | null) => void
): () => void {
  tokenListeners.add(listener);
  listener(cachedWorkspaceAccessToken);
  return () => {
    tokenListeners.delete(listener);
  };
}

export function initAuth(
  onUserChange: (user: User | null) => void
): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (!user && !isWorkspacePopupActive) {
      clearWorkspaceAccessToken();
    }
    onUserChange(user);
  });
}

export async function signInWithGoogleWorkspace(): Promise<{
  user: User;
  accessToken: string | null;
}> {
  isWorkspacePopupActive = true;
  try {
    const result = await signInWithPopup(auth, googleAuthProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const token = credential?.accessToken ?? null;
    setWorkspaceAccessToken(token);
    return { user: result.user, accessToken: token };
  } finally {
    isWorkspacePopupActive = false;
  }
}

export async function connectWorkspaceSession(): Promise<string> {
  isWorkspacePopupActive = true;
  try {
    const result = auth.currentUser
      ? await reauthenticateWithPopup(auth.currentUser, googleAuthProvider)
      : await signInWithPopup(auth, googleAuthProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const token = credential?.accessToken;
    if (!token) {
      throw new Error(
        'Google Workspace permissions were not granted. Please accept the requested permissions to connect.'
      );
    }
    setWorkspaceAccessToken(token);
    return token;
  } finally {
    isWorkspacePopupActive = false;
  }
}

export async function ensureWorkspaceSessionToken(): Promise<string> {
  if (cachedWorkspaceAccessToken) {
    return cachedWorkspaceAccessToken;
  }
  return connectWorkspaceSession();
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
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}
