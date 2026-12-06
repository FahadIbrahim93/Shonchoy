// Vercel function entry (design §2.1). Exports the Express app as the default
// export without listening. createApp() runs the #25 guard on every cold start
// and refuses to start on Vercel without the staging target (server/runtime.ts).
// vercel.json rewrites /api/* here; static assets come from public/**.
import { createApp } from '../server/app.ts';

const app = await createApp({ serveDist: false });
export default app;
