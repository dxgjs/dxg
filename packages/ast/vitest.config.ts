import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    maxWorkers: process.env.CI ? 2 : undefined,
    teardownTimeout: 3000,
    testTimeout: 60000,
    setupFiles: ['./vitest.setup.ts'],
  },
  resolve: {
    conditions: ['source', 'import', 'node'],
    mainFields: ['source', 'module', 'main'],
  },
});
