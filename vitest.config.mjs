import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    testTimeout: 15000,
    hookTimeout: 30000,
    fileParallelism: false,
    maxConcurrency: 1,
    exclude: ['**/node_modules/**', '**/dist/**', 'tests/e2e/**', 'tests/visual/**'],
    // Miniflare bindings for Durable Object integration tests (F11).
    // Tests that require DO stubs should use `env` from the Miniflare test context.
    miniflare: {
      durableObjects: {
        RATE_LIMITER: 'RateLimiterDO',
        CREDIT_LEDGER: 'CreditLedgerDO',
        SHARE_STATE: 'ShareStateDO',
      },
      kvNamespaces: ['KV_ANALYTICS', 'KV_SESSIONS'],
      d1Databases: ['DB'],
    },
  }
})