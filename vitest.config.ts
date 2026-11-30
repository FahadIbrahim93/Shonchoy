import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    env: {
      SHONCHOY_DISABLE_LISTEN: '1',
      OPERATOR_PASSWORD: 'test-operator-password',
      SESSION_SECRET: 'test-session-secret',
    },
    fileParallelism: false,
  },
});
