/**
 * Every browser write goes through the Admin ledger API. The client-side
 * write branches below exist only for the unit suite (SHONCHOY_CLIENT_LEDGER=1);
 * production has one write path, and firestore.rules deny the client writes.
 */
export function serverLedgerEnabled(): boolean {
  // Browsers have no `process`; only the Node unit suite sets the flag. A bare
  // `process.env` read here crashed every browser write with a ReferenceError.
  return (
    typeof process === 'undefined' ||
    process.env.SHONCHOY_CLIENT_LEDGER !== '1'
  );
}
