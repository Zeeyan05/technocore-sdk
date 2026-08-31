import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    exclude: ['node_modules', 'dist'],
    testTimeout: 15_000,
    // Live integration tests are opt-in via TECHNOCORE_LIVE=1
    env: {},
  },
});
