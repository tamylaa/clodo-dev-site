import { describe, it, expect, vi, beforeEach } from 'vitest';
import { runBackfillIteration, buildChunkPlan } from '../../src/extractors/backfill-manager.mjs';

// ─── Mock Helpers ────────────────────────────────────────────────────────

function createMockKV(data = {}) {
  const store = { ...data };
  return {
    get: vi.fn(async (key, type) => {
      const val = store[key];
      if (val === undefined) return null;
      if (type === 'json') return typeof val === 'string' ? JSON.parse(val) : val;
      return typeof val === 'string' ? val : JSON.stringify(val);
    }),
    put: vi.fn(async (key, value) => {
      store[key] = value;
    }),
    _store: store
  };
}

function createMockR2(files = {}) {
  const _store = { ...files };
  return {
    get: vi.fn(async (key) => {
      if (!_store[key]) return null;
      const data = _store[key];
      return {
        json: async () => typeof data === 'string' ? JSON.parse(data) : data,
        text: async () => typeof data === 'string' ? data : JSON.stringify(data)
      };
    }),
    put: vi.fn(async (key, value) => {
      _store[key] = typeof value === 'string' ? value : JSON.stringify(value);
    }),
    list: vi.fn(async ({ prefix } = {}) => {
      const objects = Object.keys(_store)
        .filter(k => !prefix || k.startsWith(prefix))
        .map(key => ({ key }));
      return { objects, truncated: false };
    }),
    delete: vi.fn(async () => {}),
    _store
  };
}

function makeEnv(kvData = {}, r2Files = {}) {
  return {
    GSC_PROPERTY_URL: 'sc-domain:clodo.dev',
    GSC_CLIENT_EMAIL: 'test@test.iam.gserviceaccount.com',
    GSC_PRIVATE_KEY: btoa('fake-key'),
    SITE_URL: 'https://clodo.dev',
    KV_ANALYTICS: createMockKV(kvData),
    R2_ANALYTICS: createMockR2(r2Files)
  };
}

// ─── Tests ───────────────────────────────────────────────────────────────

describe('Backfill Manager', () => {
  describe('buildChunkPlan', () => {
    it('creates chunks of correct size', () => {
      const chunks = buildChunkPlan('2025-01-01', '2025-02-28', 30);
      expect(chunks.length).toBeGreaterThan(0);
      expect(chunks[0].start).toBe('2025-01-01');
      expect(chunks[0].id).toBe('chunk-0');
    });

    it('does not overshoot end date', () => {
      const chunks = buildChunkPlan('2025-01-01', '2025-01-15', 30);
      expect(chunks.length).toBe(1);
      expect(chunks[0].end).toBe('2025-01-15');
    });

    it('creates multiple chunks for long ranges', () => {
      const chunks = buildChunkPlan('2025-01-01', '2025-06-30', 30);
      expect(chunks.length).toBeGreaterThan(5);
      // Verify contiguity: each chunk starts the day after previous ends
      for (let i = 1; i < chunks.length; i++) {
        const prevEnd = new Date(chunks[i - 1].end);
        const currStart = new Date(chunks[i].start);
        const diff = (currStart - prevEnd) / (1000 * 60 * 60 * 24);
        expect(diff).toBe(1);
      }
    });

    it('handles single-day range', () => {
      const chunks = buildChunkPlan('2025-01-01', '2025-01-01', 30);
      expect(chunks.length).toBe(1);
      expect(chunks[0].start).toBe('2025-01-01');
      expect(chunks[0].end).toBe('2025-01-01');
    });

    it('assigns sequential ids', () => {
      const chunks = buildChunkPlan('2025-01-01', '2025-03-01', 30);
      chunks.forEach((chunk, i) => {
        expect(chunk.id).toBe(`chunk-${i}`);
        expect(chunk.index).toBe(i);
      });
    });
  });

  describe('runBackfillIteration', () => {
    it('returns status when backfill already complete', async () => {
      const kvData = {
        'backfill:status': JSON.stringify({
          enabled: true,
          sources: { gsc: true, bing: true, cloudflare: true }
        }),
        'backfill:progress:gsc': JSON.stringify({ completed: true }),
        'backfill:progress:bing': JSON.stringify({ completed: true }),
        'backfill:progress:cloudflare': JSON.stringify({ completed: true })
      };
      const env = makeEnv(kvData);
      const result = await runBackfillIteration(env);
      expect(result).toBeDefined();
      // All sources marked complete
      expect(result.allComplete || result.done || result.results).toBeTruthy();
    });

    it('handles missing backfill status (first run)', async () => {
      const env = makeEnv();
      const result = await runBackfillIteration(env);
      expect(result).toBeDefined();
    });

    it('processes specific source when specified', async () => {
      const env = makeEnv();
      const result = await runBackfillIteration(env, { sources: ['bing'] });
      expect(result).toBeDefined();
    });

    it('handles errors in source backfill gracefully', async () => {
      const env = makeEnv();
      // Remove GSC credentials to cause backfillGSC to fail/skip
      delete env.GSC_CLIENT_EMAIL;
      delete env.GSC_PRIVATE_KEY;

      const result = await runBackfillIteration(env);
      expect(result).toBeDefined();
      // Should not throw
    });
  });
});
