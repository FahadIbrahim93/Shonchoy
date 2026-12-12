import dotenv from 'dotenv';
import path from 'path';
import { createApp } from './server/app.ts';
import { installProcessHandlers } from './server/observability.ts';

dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config();
installProcessHandlers();

const app = await createApp();
const port = Number(process.env.PORT) || 3000;
app.listen(port, '0.0.0.0', () => {
  console.log(`Shonchoy server running on http://0.0.0.0:${port}`);
});
