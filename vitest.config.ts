import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    env: { SHONCHOY_DISABLE_LISTEN: '1' },
    fileParallelism: false,
  },
});
