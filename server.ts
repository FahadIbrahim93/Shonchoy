import path from 'path';
import dotenv from 'dotenv';
import { createApp } from './server/app.ts';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config();

export { createApp };
export { readStore, storePath, StoreCorruptError } from './server/store/jsonStore.ts';

export function missingRuntimeEnv(): string[] {
  return ['OPERATOR_PASSWORD', 'SESSION_SECRET'].filter((name) => !process.env[name]);
}

export async function startServer() {
  const missing = missingRuntimeEnv();
  if (missing.length > 0) {
    console.error(`Missing ${missing.join(', ')}`);
    process.exit(1);
  }
  const app = await createApp();
  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`Shonchoy server running on http://0.0.0.0:${port}`);
  });
}

if (process.env.SHONCHOY_DISABLE_LISTEN !== '1') {
  startServer();
}
