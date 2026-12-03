import path from 'path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { firebaseClientDefines } from './services/firebaseTarget.ts';

export default defineConfig(({ mode }) => {
  const fileEnv = loadEnv(mode, process.cwd(), '');
  const pick = (key: 'SHONCHOY_ALLOW_HOSTED_FIREBASE' | 'FIRESTORE_EMULATOR_HOST' | 'FIREBASE_AUTH_EMULATOR_HOST') =>
    process.env[key] || fileEnv[key] || '';
  return {
    define: firebaseClientDefines(mode, {
      SHONCHOY_ALLOW_HOSTED_FIREBASE: pick('SHONCHOY_ALLOW_HOSTED_FIREBASE'),
      FIRESTORE_EMULATOR_HOST: pick('FIRESTORE_EMULATOR_HOST'),
      FIREBASE_AUTH_EMULATOR_HOST: pick('FIREBASE_AUTH_EMULATOR_HOST'),
    }),
    server: {
      port: 3000,
      host: '0.0.0.0',
      hmr: false,
    },
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
  };
});
