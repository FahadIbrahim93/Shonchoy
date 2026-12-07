import { connectFirestoreEmulator, getFirestore, type Firestore } from 'firebase/firestore';
import { firebaseApp, firebaseTarget } from './firebase.ts';
import { splitEmulatorHost } from './firebaseTarget.ts';

/**
 * Firestore client, kept out of the sign-in bundle.
 *
 * `services/firebase.ts` and therefore the unauthenticated landing route load
 * only the app + auth SDK. This module is imported by `services/firestoreStore.ts`,
 * which `services/store.ts` loads with a dynamic `import()` after a user signs
 * in. That keeps the Firestore SDK (the largest client dependency) off the first
 * paint while every authenticated screen still uses a fully initialised client.
 *
 * The client is created exactly once per page: this module has a single
 * instance, and the store module that imports it is also a single instance.
 */

const HOSTED_FIRESTORE_DATABASE_FALLBACK =
  'ai-studio-shonchoyinvoicem-18188bda-30f1-4b0c-bb42-3736728ee62f';

export const db: Firestore =
  firebaseTarget.mode === 'hosted'
    ? getFirestore(
        firebaseApp,
        firebaseTarget.firestoreDatabaseId || HOSTED_FIRESTORE_DATABASE_FALLBACK
      )
    : getFirestore(firebaseApp);

if (firebaseTarget.mode === 'emulator') {
  const host = splitEmulatorHost(firebaseTarget.firestoreEmulatorHost);
  connectFirestoreEmulator(db, host.host, host.port);
}
