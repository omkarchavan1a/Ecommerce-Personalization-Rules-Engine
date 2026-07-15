import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    include: ['server/__tests__/**/*.test.ts'],
    // Exclude Redis integration tests from the default unit test run
    exclude: ['server/__tests__/**/*.redis.test.ts'],
  },
});
