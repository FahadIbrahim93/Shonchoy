import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const result = spawnSync(
  process.execPath,
  ['node_modules/@playwright/test/cli.js', 'test', ...process.argv.slice(2)],
  {
    cwd: root,
    stdio: 'inherit',
    // Browsers were installed into node_modules so this machine never needs a
    // global Playwright cache.
    env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: '0' },
  }
);

process.exit(result.status ?? 1);
