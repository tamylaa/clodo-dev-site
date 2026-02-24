import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import workerModule, { scheduled } from '../../src/workers/index-notification.mjs';

// ─── Mock Helpers ────────────────────────────────────────────────────────

function makeEnv(overrides = {}) {
  const kvMock = () => ({
    get: vi.fn(async () => null),
    put: vi.fn(async () => {}),
    list: vi.fn(async () => ({ keys: [] })),
    delete: vi.fn(async () => {})
  });
  return {
    ADMIN_TOKEN: 'test-admin-token',
    SITE_URL: 'https://clodo.dev',
    KV_ANALYTICS: kvMock(),
    KV_NOTIFICATIONS: kvMock(),
    KV_HISTORY: kvMock(),
    R2_ANALYTICS: {
      get: vi.fn(async () => null),
      put: vi.fn(async () => {}),
      list: vi.fn(async () => ({ objects: [], truncated: false }))
    },
    ...overrides
  };
}

function makeRequest(path, options = {}) {
  const url = `https://visibility-analytics.workers.dev${path}`;
  return new Request(url, {
    method: options.method || 'GET',
    headers: new Headers(options.headers || {}),
    body: options.body || undefined
  });
}

// ─── Tests ───────────────────────────────────────────────────────────────

describe('Worker Index (Entry Point)', () => {
  const ctx = { waitUntil: vi.fn() };

  describe('Health endpoint', () => {
    it('returns 200 with JSON for /health', async () => {
      const request = makeRequest('/health');
      const response = await workerModule.fetch(request, makeEnv(), ctx);
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.status).toBe('healthy');
      expect(body.timestamp).toBeDefined();
    });
  });

  describe('CORS handling', () => {
    it('responds to OPTIONS with CORS headers', async () => {
      const request = makeRequest('/health', { method: 'OPTIONS' });
      const response = await workerModule.fetch(request, makeEnv(), ctx);
      expect(response.status).toBe(200);
      expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
      expect(response.headers.get('Access-Control-Allow-Methods')).toContain('GET');
    });

    it('adds CORS headers for allowed origin', async () => {
      const request = makeRequest('/health', {
        headers: { 'Origin': 'https://clodo.dev' }
      });
      const response = await workerModule.fetch(request, makeEnv(), ctx);
      expect(response.headers.get('Access-Control-Allow-Origin')).toBe('https://clodo.dev');
    });

    it('does not add CORS for disallowed origin', async () => {
      const request = makeRequest('/health', {
        headers: { 'Origin': 'https://evil-site.com' }
      });
      const response = await workerModule.fetch(request, makeEnv(), ctx);
      expect(response.headers.get('Access-Control-Allow-Origin')).not.toBe('https://evil-site.com');
    });
  });

  describe('Security headers', () => {
    it('adds X-Content-Type-Options', async () => {
      const request = makeRequest('/health');
      const response = await workerModule.fetch(request, makeEnv(), ctx);
      expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff');
    });

    it('adds X-Frame-Options', async () => {
      const request = makeRequest('/health');
      const response = await workerModule.fetch(request, makeEnv(), ctx);
      expect(response.headers.get('X-Frame-Options')).toBe('DENY');
    });
  });

  describe('Admin authentication', () => {
    it('rejects admin endpoints without token', async () => {
      const request = makeRequest('/admin/cache/clear', { method: 'POST' });
      const response = await workerModule.fetch(request, makeEnv(), ctx);
      expect(response.status).toBe(401);
    });
  });

  describe('Module exports', () => {
    it('exports fetch handler', () => {
      expect(typeof workerModule.fetch).toBe('function');
    });

    it('exports scheduled handler', () => {
      expect(typeof scheduled).toBe('function');
      expect(typeof workerModule.scheduled).toBe('function');
    });
  });
});
