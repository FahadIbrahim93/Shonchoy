import dotenv from 'dotenv';
import path from 'path';
import { createApp } from '../server/app.ts';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config();

// Vercel Express entry: export the app; do not call listen.
const app = await createApp({
  // On Vercel, static assets are served from public/** by the platform.
  // Keep SPA fallback off here so the function only owns /api/* rewrites.
  serveSpa: false,
});

export default app;
