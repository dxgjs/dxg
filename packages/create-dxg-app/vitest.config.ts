import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    globals: true,
    maxWorkers: process.env.CI ? 2 : undefined,
    teardownTimeout: 3000,
    testTimeout: 60000,
  },
});
