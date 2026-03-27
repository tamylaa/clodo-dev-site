import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    testTimeout: 15000,
    hookTimeout: 30000,
    fileParallelism: false,
    maxConcurrency: 1,
    exclude: ['**/node_modules/**', '**/dist/**', 'tests/e2e/**'],
  }
})