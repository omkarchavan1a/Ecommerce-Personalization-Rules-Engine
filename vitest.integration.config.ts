import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    include: ['server/__tests__/**/*.redis.test.ts'],
    testTimeout: 15_000, // Redis connections may take a moment
    hookTimeout: 10_000,
  },
});
