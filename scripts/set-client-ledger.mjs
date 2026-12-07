// Preload for npm run test:emulator while suites still use the temporary
// client write path. Remove once B-2 re-points every emulator case.
process.env.SHONCHOY_CLIENT_LEDGER ??= '1';
