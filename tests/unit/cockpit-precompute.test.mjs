/**
 * Cockpit Precompute — Tests
 *
 * Validates KV caching pipeline: precomputeAndCache() and loadPrecomputed().
 * Covers: successful caching, corrupt data, KV failures, JSON round-trip edge cases.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  precomputeAndCache,
  loadPrecomputed,
  isPrecomputedCompatible,
} from '../../src/materialization/cockpit-precompute.mjs';
import { COCKPIT_CACHE } from '../../src/config/cockpit-cache-constants.mjs';

// ── Mock computeCockpitData ──────────────────────────────────────────────────

vi.mock('../../src/visualization/cockpit/cockpit-renderer.mjs', () => ({
  computeCockpitData: vi.fn(),
}));

import { computeCockpitData } from '../../src/visualization/cockpit/cockpit-renderer.mjs';

// ── Helpers ──────────────────────────────────────────────────────────────────

function createMockEnv() {
  const store = new Map();
  return {
    KV_ANALYTICS: {
      put: vi.fn(async (key, value, opts) => store.set(key, { value, opts })),
      get: vi.fn(async (key, type) => {
        const entry = store.get(key);
        if (!entry) return null;
        if (type === 'json') return JSON.parse(entry.value);
        return entry.value;
      }),
    },
    _store: store,
  };
}

// ── Tests ────────────────────────────────────────────────────────────────────

describe('precomputeAndCache', () => {
  let env;

  beforeEach(() => {
    env = createMockEnv();
    vi.clearAllMocks();
  });

  it('caches computed data in KV with correct key and TTL', async () => {
    const fakeComputed = { health: { score: 75 }, kpis: { clicks: 100 } };
    computeCockpitData.mockReturnValue(fakeComputed);

    await precomputeAndCache({ some: 'data' }, env, 'user:alice@test.com');

    expect(computeCockpitData).toHaveBeenCalledWith({ some: 'data' });
    expect(env.KV_ANALYTICS.put).toHaveBeenCalledTimes(1);

    const [key, value, opts] = env.KV_ANALYTICS.put.mock.calls[0];
    expect(key).toBe('user:alice@test.com:precomputed-insights');
    const stored = JSON.parse(value);
    expect(stored).toMatchObject(fakeComputed);
    expect(stored._precomputeMeta).toBeDefined();
    expect(opts.expirationTtl).toBeGreaterThan(0);
  });

  it('uses a variant-scoped key when variantKey is provided', async () => {
    computeCockpitData.mockReturnValue({ ok: true });

    await precomputeAndCache({}, env, 'user:alice@test.com', {
      variantKey: 'v1|site=sc-domain:example.com|days=90',
    });

    const [key] = env.KV_ANALYTICS.put.mock.calls[0];
    expect(key.startsWith('user:alice@test.com:precomputed-insights:')).toBe(true);
  });

  it('does not throw when computeCockpitData throws', async () => {
    computeCockpitData.mockImplementation(() => { throw new Error('Pipeline exploded'); });

    // Should not throw — errors are swallowed (fire-and-forget)
    await expect(precomputeAndCache({}, env, 'user:bob@test.com')).resolves.toBeUndefined();
    expect(env.KV_ANALYTICS.put).not.toHaveBeenCalled();
  });

  it('does not throw when KV.put fails', async () => {
    computeCockpitData.mockReturnValue({ ok: true });
    env.KV_ANALYTICS.put.mockRejectedValue(new Error('KV write failed'));

    await expect(precomputeAndCache({}, env, 'user:x@test.com')).resolves.toBeUndefined();
  });

  it('handles data with undefined values (JSON.stringify drops them)', async () => {
    const dataWithUndefined = {
      score: 80,
      details: undefined,
      nested: { a: 1, b: undefined },
    };
    computeCockpitData.mockReturnValue(dataWithUndefined);

    await precomputeAndCache({}, env, 'user:test@test.com');

    const stored = JSON.parse(env.KV_ANALYTICS.put.mock.calls[0][1]);
    // undefined fields should be dropped by JSON.stringify
    expect(stored).not.toHaveProperty('details');
    expect(stored.nested).not.toHaveProperty('b');
    expect(stored.score).toBe(80);
  });

  it('handles data with NaN values (JSON.stringify converts to null)', async () => {
    const dataWithNaN = { score: NaN, clicks: Infinity, ratio: -Infinity };
    computeCockpitData.mockReturnValue(dataWithNaN);

    await precomputeAndCache({}, env, 'user:nan@test.com');

    const stored = JSON.parse(env.KV_ANALYTICS.put.mock.calls[0][1]);
    expect(stored.score).toBeNull();
    expect(stored.clicks).toBeNull();
    expect(stored.ratio).toBeNull();
  });

  it('handles data with Date objects (JSON.stringify converts to ISO string)', async () => {
    const d = new Date('2026-01-15T10:30:00Z');
    computeCockpitData.mockReturnValue({ timestamp: d, score: 50 });

    await precomputeAndCache({}, env, 'user:date@test.com');

    const stored = JSON.parse(env.KV_ANALYTICS.put.mock.calls[0][1]);
    expect(stored.timestamp).toBe('2026-01-15T10:30:00.000Z');
    expect(typeof stored.timestamp).toBe('string'); // NOT a Date object after round-trip
  });

  it('handles empty analytics data input', async () => {
    computeCockpitData.mockReturnValue({});

    await precomputeAndCache({}, env, 'user:empty@test.com');
    expect(env.KV_ANALYTICS.put).toHaveBeenCalledTimes(1);
    const stored = JSON.parse(env.KV_ANALYTICS.put.mock.calls[0][1]);
    expect(stored._precomputeMeta).toBeDefined();
    expect(Object.keys(stored).filter((key) => key !== '_precomputeMeta')).toEqual([]);
  });
});

describe('loadPrecomputed', () => {
  let env;

  beforeEach(() => {
    env = createMockEnv();
    vi.clearAllMocks();
  });

  it('returns cached data on hit', async () => {
    const cached = { health: { score: 90 } };
    env._store.set('user:alice@test.com:precomputed-insights', {
      value: JSON.stringify(cached),
    });

    const result = await loadPrecomputed(env, 'user:alice@test.com');
    expect(result).toEqual(cached);
  });

  it('returns null on cache miss', async () => {
    const result = await loadPrecomputed(env, 'user:nobody@test.com');
    expect(result).toBeNull();
  });

  it('returns null when KV.get throws', async () => {
    env.KV_ANALYTICS.get.mockRejectedValue(new Error('KV read failure'));

    const result = await loadPrecomputed(env, 'user:broken@test.com');
    expect(result).toBeNull();
  });

  it('returns null when stored JSON is corrupt', async () => {
    env.KV_ANALYTICS.get.mockRejectedValue(new SyntaxError('Unexpected token'));

    const result = await loadPrecomputed(env, 'user:corrupt@test.com');
    expect(result).toBeNull();
  });

  it('round-trips complex nested objects correctly', async () => {
    const complexData = {
      kpis: { clicks: 500, impressions: 10000, ctr: 5.0, position: 12.3 },
      ranked: [{ id: 'r1', title: 'Fix titles', severity: 'critical', actions: ['a', 'b'] }],
      health: { score: 72, grade: 'C', breakdown: [{ label: 'CTR', score: 12, max: 20 }] },
      sparklineData: [[1, 2, 3], [4, 5, 6]],
      meta: { lastUpdated: '2026-03-01T10:00:00Z', source: 'gsc' },
      emptyArray: [],
      nullField: null,
      zero: 0,
      falseVal: false,
      emptyString: '',
    };
    env._store.set('user:complex@test.com:precomputed-insights', {
      value: JSON.stringify(complexData),
    });

    const result = await loadPrecomputed(env, 'user:complex@test.com');
    expect(result).toEqual(complexData);
    expect(result.emptyArray).toEqual([]);
    expect(result.nullField).toBeNull();
    expect(result.zero).toBe(0);
    expect(result.falseVal).toBe(false);
    expect(result.emptyString).toBe('');
  });

  it('validates metadata compatibility for variant-aware reads', () => {
    const precomputed = {
      _precomputeMeta: {
        schemaVersion: COCKPIT_CACHE.PRECOMPUTE_SCHEMA_VERSION,
        variantKey: 'v1|site=sc-domain:example.com|days=90',
        sourceExtractedAt: '2026-03-30T10:00:00.000Z',
      },
    };

    expect(
      isPrecomputedCompatible(precomputed, {
        variantKey: 'v1|site=sc-domain:example.com|days=90',
        sourceExtractedAt: '2026-03-30T09:00:00.000Z',
      })
    ).toBe(true);

    expect(
      isPrecomputedCompatible(precomputed, {
        variantKey: 'v1|site=sc-domain:other.com|days=90',
      })
    ).toBe(false);

    expect(
      isPrecomputedCompatible(precomputed, {
        variantKey: 'v1|site=sc-domain:example.com|days=90',
        sourceExtractedAt: '2026-03-30T11:00:00.000Z',
      })
    ).toBe(false);
  });
});
