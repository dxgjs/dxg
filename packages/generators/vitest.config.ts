import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    maxWorkers: 4,
    isolate: false,
    teardownTimeout: 3000,
    testTimeout: 120000,
  },
});
