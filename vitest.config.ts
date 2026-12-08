import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    globals: false,
    clearMocks: true,
    restoreMocks: true,
    testTimeout: 15000,
  },
});
