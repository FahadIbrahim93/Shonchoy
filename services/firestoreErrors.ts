// Browser-side Firestore error handling (B2-5). The console line carries only
// the operation and Firestore's error code: no uid, email, provider details or
// document path, which can name the owner. The thrown error keeps the code so
// the UI can choose its message.

export type FirestoreOperation = 'create' | 'update' | 'delete' | 'list' | 'get' | 'write';

const WRITES: ReadonlySet<FirestoreOperation> = new Set(['create', 'update', 'delete', 'write']);

/** Shown when the rules refuse a write: after the B-2 lockdown that means an outdated app. */
export const UPDATE_APP_MESSAGE =
  'This change was refused. The app may be out of date: reload the page (Update the app) and try again. Nothing was saved.';

export function firestoreErrorCode(error: unknown): string {
  const raw = (error as { code?: unknown } | null)?.code;
  return typeof raw === 'string' && /^[a-z-]{1,40}$/.test(raw) ? raw : 'unknown';
}

export function describeFirestoreError(error: unknown, operationType: FirestoreOperation) {
  const code = firestoreErrorCode(error);
  const logEntry = { event: 'firestore-error', operationType, code };
  const message =
    code === 'permission-denied' && WRITES.has(operationType)
      ? UPDATE_APP_MESSAGE
      : code === 'permission-denied'
        ? 'You do not have access to this data. Sign in again or reload the app.'
        : error instanceof Error && error.message
          ? error.message
          : 'The shop data could not be saved or loaded. Check the connection and try again.';
  return { logEntry, error: Object.assign(new Error(message), { code }) };
}
