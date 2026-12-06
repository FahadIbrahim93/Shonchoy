import path from 'node:path';
import { readFileSync } from 'node:fs';
import dotenv from 'dotenv';
import { cert, getApp, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import {
  applyEmulatorEnvironment, resolveFirebaseTarget, STAGING_MARKER_FILE, type FirebaseEnv, type FirebaseTarget,
} from '../services/firebaseTarget.ts';
import { resolveStagingRuntime } from './stagingFirebase.ts';

/**
 * On Vercel the only runtime with an approved Admin credential path is the
 * isolated staging project (#25). A Vercel production or development
 * environment without the staging target fails closed here, before any Admin
 * call. The production credential and guard are planned separately (B5).
 */
export function assertVercelRuntime(env: FirebaseEnv & { VERCEL?: string }, target: FirebaseTarget): void {
  const onVercel = Boolean(env.VERCEL || env.VERCEL_ENV);
  if (!onVercel) return;
  if (target.mode !== 'hosted' || !target.staging) {
    throw new Error(
      `Refusing to start on Vercel (${env.VERCEL_ENV || 'unknown environment'}) without SHONCHOY_FIREBASE_TARGET=staging and the staging variables. Production has no approved credential path yet (planned as B5).`
    );
  }
}

export interface FirebaseRuntime {
  target: FirebaseTarget;
  adminApp: App;
  auth: Auth;
  db: Firestore;
}

let cached: FirebaseRuntime | undefined;

/** Runs the #25 guard, then initializes Admin. Called once per cold start, before any Admin call. */
export function firebaseRuntime(env: NodeJS.ProcessEnv = process.env): FirebaseRuntime {
  if (cached) return cached;
  dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
  dotenv.config();

  const target = resolveFirebaseTarget(env);
  assertVercelRuntime(env, target);
  if (target.mode === 'emulator') {
    applyEmulatorEnvironment(env, target);
    console.log(
      `Shonchoy local Firebase: emulator project ${target.projectId}, Firestore ${target.firestoreEmulatorHost}, Auth ${target.authEmulatorHost}. Set SHONCHOY_ALLOW_HOSTED_FIREBASE=1 to use the hosted project instead.`
    );
  } else if (env.NODE_ENV !== 'production') {
    console.warn(`Shonchoy local Firebase: using hosted project ${target.projectId} because SHONCHOY_ALLOW_HOSTED_FIREBASE=1.`);
  }
  const staging = resolveStagingRuntime(
    target, env, () => readFileSync(path.resolve(process.cwd(), 'dist', STAGING_MARKER_FILE), 'utf8')
  );
  let adminApp: App;
  if (staging) {
    try {
      adminApp = initializeApp({ projectId: target.projectId, credential: cert(staging) }, 'shonchoy-staging');
    } catch {
      throw new Error('Unable to initialize Firebase Admin with the dedicated staging service account.');
    }
  } else {
    // Reuse only the default app; a named app (a test fixture, or another
    // module's) is never borrowed.
    adminApp = getApps().some((app) => app.name === '[DEFAULT]') ? getApp() : initializeApp({ projectId: target.projectId });
  }
  const db = target.mode === 'hosted' && target.firestoreDatabaseId
    ? getFirestore(adminApp, target.firestoreDatabaseId)
    : getFirestore(adminApp);
  cached = { target, adminApp, auth: getAuth(adminApp), db };
  return cached;
}
