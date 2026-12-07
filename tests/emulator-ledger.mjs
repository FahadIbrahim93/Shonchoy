// B-2 integration harness: the server ledger API on the Admin SDK against the
// disposable loopback emulator, with the browser's ledger client pointed at it.
// Call after importing services/firestoreStore.ts (the store's module init
// installs the production token source; this replaces it with `test:<uid>`).
import { initializeApp as adminApp, deleteApp as deleteAdmin } from 'firebase-admin/app';
import { getFirestore as adminStore } from 'firebase-admin/firestore';
import { startLedgerServer } from './ledger-api-harness.mjs';

export async function startEmulatorLedger(name, projectId = 'demo-shonchoy') {
  // projectId selects the emulator project (gate 4 restores into its own).
  const admin = adminApp({ projectId }, `ledger-api-${name}-${crypto.randomUUID().slice(0, 8)}`);
  const db = adminStore(admin);
  const server = await startLedgerServer({ db });
  return {
    db,
    logs: server.logs,
    bind: server.bind,
    close: async () => { await server.close(); await deleteAdmin(admin); },
  };
}
