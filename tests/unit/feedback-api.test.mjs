import { describe, it, expect, vi, beforeEach } from 'vitest';

// ── Mock env + Request helpers ──────────────────────────────────────────

function createMockEnv(kvData = {}) {
  const store = { ...kvData };
  return {
    KV_ANALYTICS: {
      get: vi.fn(async (key, format) => {
        const val = store[key];
        if (!val) return null;
        return format === 'json' ? JSON.parse(val) : val;
      }),
      put: vi.fn(async (key, value) => {
        store[key] = typeof value === 'string' ? value : JSON.stringify(value);
      }),
      delete: vi.fn()
    },
    KV_HISTORY: {
      get: vi.fn(async (key, format) => {
        const val = store[key];
        if (!val) return null;
        return format === 'json' ? JSON.parse(val) : val;
      }),
      put: vi.fn(async (key, value) => {
        store[key] = typeof value === 'string' ? value : JSON.stringify(value);
      }),
      list: vi.fn(async ({ prefix, limit }) => {
        const keys = Object.keys(store)
          .filter(k => k.startsWith(prefix))
          .slice(0, limit || 100)
          .map(name => ({ name }));
        return { keys };
      }),
      delete: vi.fn()
    },
    KV_NOTIFICATIONS: {
      get: vi.fn().mockResolvedValue(null),
      put: vi.fn()
    },
    ADMIN_TOKEN: 'test-admin-token',
    ENCRYPTION_KEY: 'test-key-32chars-for-vitest-000',
    _store: store
  };
}

function makeRequest(url, options = {}) {
  const method = options.method || 'GET';
  const body = options.body ? JSON.stringify(options.body) : undefined;
  const headers = { 'Content-Type': 'application/json' };
  // All feedback routes now require auth (Bearer token matches ADMIN_TOKEN in makeEnv)
  headers['Authorization'] = 'Bearer test-admin-token';
  return new Request(url, {
    method,
    headers,
    body
  });
}

// ── Import the worker ───────────────────────────────────────────────────

// We need to dynamically import the worker to get the fetch handler
let workerFetch;

beforeEach(async () => {
  vi.resetModules();
  // Mock the framework imports
  vi.doMock('@tamyla/clodo-framework', () => ({
    createEnhancedRouter: vi.fn(),
    createCorsMiddleware: vi.fn(),
    createErrorHandler: vi.fn(),
    checkHealth: vi.fn(),
    createLogger: vi.fn(() => ({
      info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn()
    })),
    createRateLimitGuard: vi.fn()
  }));

  const mod = await import('../../src/workers/index-notification.mjs');
  workerFetch = mod.default.fetch;
});

// ── Tests ───────────────────────────────────────────────────────────────

describe('Feedback API Routes (Phase 5)', () => {

  describe('GET /api/feedback/effectiveness', () => {
    it('should return effectiveness summary', async () => {
      const now = new Date().toISOString();
      const env = createMockEnv({
        'impact-v2:default:imp-1': JSON.stringify({
          id: 'imp-1', category: 'seo', priority: 'high', success: true,
          confidence: 0.8, summary: { avgPositionDelta: 2 }, measuredAt: now
        })
      });

      const req = makeRequest('http://localhost/api/feedback/effectiveness');
      const res = await workerFetch(req, env, {});
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json.success).toBe(true);
      expect(json.summary).toBeDefined();
      expect(json.summary.overall).toBeDefined();
    });

    it('should respect days query parameter', async () => {
      const env = createMockEnv();
      const req = makeRequest('http://localhost/api/feedback/effectiveness?days=30');
      const res = await workerFetch(req, env, {});
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json.success).toBe(true);
    });
  });

  describe('GET /api/feedback/impact/:id', () => {
    it('should return impact data for a recommendation', async () => {
      const baseline = {
        id: 'baseline-rec-abc', recommendationId: 'rec-abc',
        category: 'seo', capturedAt: new Date().toISOString(),
        keywords: [], pages: [], measurementSchedule: []
      };
      const env = createMockEnv({
        'baseline:default:rec-abc': JSON.stringify(baseline)
      });

      const req = makeRequest('http://localhost/api/feedback/impact/rec-abc');
      const res = await workerFetch(req, env, {});
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json.success).toBe(true);
      expect(json.impact).toBeDefined();
      expect(json.impact.recommendationId).toBe('rec-abc');
    });

    it('should return null impact for non-existent recommendation', async () => {
      const env = createMockEnv();
      const req = makeRequest('http://localhost/api/feedback/impact/nonexistent');
      const res = await workerFetch(req, env, {});
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json.success).toBe(true);
      expect(json.impact).toBeNull();
    });
  });

  describe('GET /api/feedback/quality', () => {
    it('should return quality scores', async () => {
      const env = createMockEnv();
      const req = makeRequest('http://localhost/api/feedback/quality');
      const res = await workerFetch(req, env, {});
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json.success).toBe(true);
      expect(json.scores).toBeDefined();
      expect(json.scores).toHaveProperty('lifecycle');
      expect(json.scores).toHaveProperty('effectiveness');
      expect(json.scores).toHaveProperty('calibration');
      expect(json.scores).toHaveProperty('learningMemory');
    });
  });

  describe('GET /api/feedback/anomalies', () => {
    it('should return latest anomalies when available', async () => {
      const anomalyData = {
        detectedAt: new Date().toISOString(),
        anomalies: [{ id: 'a1', type: 'position_drop', severity: 'critical' }],
        stats: { total: 1, critical: 1, warning: 0 }
      };
      const env = createMockEnv({
        'latest-anomalies': JSON.stringify(anomalyData)
      });

      const req = makeRequest('http://localhost/api/feedback/anomalies');
      const res = await workerFetch(req, env, {});
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json.success).toBe(true);
      expect(json.anomalies.anomalies.length).toBe(1);
    });

    it('should return empty anomalies when none stored', async () => {
      const env = createMockEnv();
      const req = makeRequest('http://localhost/api/feedback/anomalies');
      const res = await workerFetch(req, env, {});
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json.anomalies.anomalies).toEqual([]);
      expect(json.anomalies.stats.total).toBe(0);
    });
  });

  describe('GET /api/feedback/learning-memory', () => {
    it('should return stored learning memory', async () => {
      const memory = {
        version: '1.0',
        totalRecommendationsAnalyzed: 20,
        rankedCategories: [{ category: 'seo', successRate: 75 }]
      };
      const env = createMockEnv({
        'learning-memory': JSON.stringify(memory)
      });

      const req = makeRequest('http://localhost/api/feedback/learning-memory');
      const res = await workerFetch(req, env, {});
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json.success).toBe(true);
      expect(json.hasMemory).toBe(true);
      expect(json.learningMemory.version).toBe('1.0');
    });

    it('should indicate no memory when none stored', async () => {
      const env = createMockEnv();
      const req = makeRequest('http://localhost/api/feedback/learning-memory');
      const res = await workerFetch(req, env, {});
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json.hasMemory).toBe(false);
      expect(json.learningMemory).toBeNull();
    });
  });

  describe('Unknown feedback routes', () => {
    it('should return 404 for unknown feedback path', async () => {
      const env = createMockEnv();
      const req = makeRequest('http://localhost/api/feedback/unknown-route');
      const res = await workerFetch(req, env, {});

      expect(res.status).toBe(404);
    });
  });

  describe('POST /api/actions/dismiss/:id', () => {
    it('should dismiss a recommendation', async () => {
      // Seed a recommendation batch
      const batch = {
        id: 'batch-dismiss',
        status: 'active',
        recommendations: [
          { id: 'rec-dismiss-1', title: 'Test', status: 'viewed', category: 'seo', priority: 'low' }
        ]
      };
      const env = createMockEnv({
        'recommendations:batch-dismiss': JSON.stringify(batch)
      });

      const req = makeRequest('http://localhost/api/actions/dismiss/rec-dismiss-1', {
        method: 'POST',
        body: { reason: 'not_relevant' }
      });

      const res = await workerFetch(req, env, {});
      const json = await res.json();

      expect(res.status).toBe(200);
      expect(json.success).toBe(true);
    });

    it('should accept dismiss without reason', async () => {
      const env = createMockEnv({
        'recommendations:batch-d2': JSON.stringify({
          id: 'batch-d2', status: 'active',
          recommendations: [{ id: 'rec-d2', status: 'generated' }]
        })
      });

      const req = makeRequest('http://localhost/api/actions/dismiss/rec-d2', {
        method: 'POST'
      });

      const res = await workerFetch(req, env, {});
      expect(res.status).toBe(200);
    });
  });
});
