/**
 * Health Routes — Tests
 *
 * Validates system health check and manual trigger endpoints.
 *
 * Key risks tested:
 * - Health check returns 200 when all KV bindings healthy
 * - Health check returns 503 when any binding fails
 * - AI engine health reporting (configured vs not)
 * - Manual trigger requires admin auth
 * - Response shape includes all expected fields
 */

import { describe, it, expect, vi } from 'vitest';

vi.mock('@tamyla/clodo-framework', () => ({
  createLogger: () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn() }),
}));

vi.mock('../../src/notifications/index.js', () => ({
  parseContactsFromEnv: vi.fn(() => []),
}));

vi.mock('../../src/workers/middleware.mjs', () => ({
  verifyAdminToken: vi.fn((token) => token === 'Bearer valid-admin-token'),
}));

vi.mock('../../src/ai/ai-engine-client.mjs', () => ({
  createAiEngineClient: vi.fn(() => ({
    enabled: false,
    isAvailable: async () => false,
  })),
}));

const { handleHealthCheck, handleManualTrigger } = await import('../../src/workers/routes/health-routes.mjs');

// ── Helpers ──────────────────────────────────────────────────────────────────

function createHealthyEnv() {
  return {
    KV_ANALYTICS: { get: vi.fn(async () => null) },
    KV_NOTIFICATIONS: { get: vi.fn(async () => null) },
    KV_HISTORY: { get: vi.fn(async () => null) },
  };
}

// ── Health Check ─────────────────────────────────────────────────────────────

describe('handleHealthCheck', () => {
  it('returns 200 when all bindings healthy', async () => {
    const env = createHealthyEnv();
    const resp = await handleHealthCheck(new Request('https://app.test/health'), env);
    expect(resp.status).toBe(200);

    const body = await resp.json();
    expect(body.status).toBe('healthy');
    expect(body.service).toBe('visibility-analytics');
    expect(body.checks).toBeInstanceOf(Array);
    expect(body.timestamp).toBeDefined();
  });

  it('returns 503 when KV_ANALYTICS is down', async () => {
    const env = createHealthyEnv();
    env.KV_ANALYTICS.get.mockRejectedValue(new Error('KV unavailable'));

    const resp = await handleHealthCheck(new Request('https://app.test/health'), env);
    expect(resp.status).toBe(503);

    const body = await resp.json();
    expect(body.status).toBe('unhealthy');
    const kvCheck = body.checks.find(c => c.name === 'kv_analytics');
    expect(kvCheck.status).toBe('unhealthy');
    expect(kvCheck.error).toContain('KV unavailable');
  });

  it('returns 503 when KV_NOTIFICATIONS is down', async () => {
    const env = createHealthyEnv();
    env.KV_NOTIFICATIONS.get.mockRejectedValue(new Error('KV down'));

    const resp = await handleHealthCheck(new Request('https://app.test/health'), env);
    expect(resp.status).toBe(503);
  });

  it('reports AI engine as not_configured when disabled', async () => {
    const env = createHealthyEnv();
    const resp = await handleHealthCheck(new Request('https://app.test/health'), env);
    const body = await resp.json();

    const aiCheck = body.checks.find(c => c.name === 'ai_engine');
    expect(aiCheck.status).toBe('not_configured');
  });

  it('treats not_configured as healthy (non-blocking)', async () => {
    const env = createHealthyEnv();
    const resp = await handleHealthCheck(new Request('https://app.test/health'), env);
    expect(resp.status).toBe(200);
  });

  it('includes version string', async () => {
    const env = createHealthyEnv();
    const resp = await handleHealthCheck(new Request('https://app.test/health'), env);
    const body = await resp.json();
    expect(body.version).toBeDefined();
  });
});

// ── Manual Trigger ───────────────────────────────────────────────────────────

describe('handleManualTrigger', () => {
  it('rejects requests without auth', async () => {
    const req = new Request('https://app.test/trigger', { method: 'POST' });
    const resp = await handleManualTrigger(req, createHealthyEnv(), {});
    expect(resp.status).toBe(401);
  });

  it('rejects requests with wrong token', async () => {
    const req = new Request('https://app.test/trigger', {
      method: 'POST',
      headers: { Authorization: 'Bearer wrong-token' },
    });
    const resp = await handleManualTrigger(req, createHealthyEnv(), {});
    expect(resp.status).toBe(401);
  });
});
