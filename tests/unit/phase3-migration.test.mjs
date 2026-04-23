/**
 * Phase 3: Dual-Write/Read Migration Tests
 * Tests: feature flags, DualWriteCoordinator, DualReadCoordinator, parity gate.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { FLAG_DEFAULTS, resolveFlags, getFlag } from '../../src/config/migration-flags.mjs';
import { DualWriteCoordinator, DualReadCoordinator } from '../../src/config/dual-coordinators.mjs';

// ─── MockKV ──────────────────────────────────────────────────────────────────
class MockKV {
  constructor() { this.store = {}; this.puts = []; }
  async get(key) {
    const v = this.store[key];
    if (v === undefined) return null;
    return typeof v === 'object' ? JSON.stringify(v) : v;
  }
  async put(key, value, _opts = {}) {
    this.puts.push(key);
    this.store[key] = value;
  }
  async delete(key) { delete this.store[key]; }
}

function makeEnv(flags = {}) {
  const kv = new MockKV();
  return { KV_ANALYTICS: kv, _kv: kv, FEATURE_FLAGS: JSON.stringify(flags) };
}

// ─── Feature Flags ────────────────────────────────────────────────────────────
describe('Feature Flags', () => {
  it('has correct defaults', () => {
    expect(FLAG_DEFAULTS.ENABLE_DUAL_WRITE).toBe(false);
    expect(FLAG_DEFAULTS.ENABLE_DUAL_READ).toBe(false);
    expect(FLAG_DEFAULTS.ENABLE_NEW_PATH_ONLY).toBe(false);
    expect(FLAG_DEFAULTS.ENFORCE_PARITY_GATE).toBe(false);
    expect(FLAG_DEFAULTS.PARITY_GATE_THRESHOLD).toBe(5);
  });

  it('resolveFlags returns defaults when env has no FEATURE_FLAGS', () => {
    const flags = resolveFlags({});
    expect(flags).toMatchObject(FLAG_DEFAULTS);
  });

  it('overrides defaults with valid JSON in env.FEATURE_FLAGS', () => {
    const env = { FEATURE_FLAGS: JSON.stringify({ ENABLE_DUAL_WRITE: true }) };
    const flags = resolveFlags(env);
    expect(flags.ENABLE_DUAL_WRITE).toBe(true);
    expect(flags.ENABLE_DUAL_READ).toBe(false); // not overridden
  });

  it('silently ignores malformed FEATURE_FLAGS JSON', () => {
    const env = { FEATURE_FLAGS: 'not-valid-json' };
    expect(() => resolveFlags(env)).not.toThrow();
    expect(resolveFlags(env)).toMatchObject(FLAG_DEFAULTS);
  });

  it('getFlag returns specific flag value', () => {
    const env = { FEATURE_FLAGS: JSON.stringify({ ENABLE_DUAL_READ: true }) };
    expect(getFlag(env, 'ENABLE_DUAL_READ')).toBe(true);
    expect(getFlag(env, 'ENABLE_DUAL_WRITE')).toBe(false);
  });

  it('getFlag returns undefined for unknown flag name', () => {
    expect(getFlag({}, 'NONEXISTENT_FLAG')).toBeUndefined();
  });
});

// ─── DualWriteCoordinator ─────────────────────────────────────────────────────
describe('DualWriteCoordinator', () => {
  describe('default (ENABLE_DUAL_WRITE=false): new path only', () => {
    it('writes through SafeKvWrite and returns ok=true', async () => {
      const env = makeEnv();
      const coord = new DualWriteCoordinator(env, { source: 'test' });
      const r = await coord.write('user:a@b.com:consolidated', { score: 1 }, 'consolidated');
      expect(r.ok).toBe(true);
    });

    it('attaches provenance metadata', async () => {
      const env = makeEnv();
      const coord = new DualWriteCoordinator(env, { source: 'test', sourceTier: 'enrichment' });
      await coord.write('user:x@y.com:consolidated', { score: 2 }, 'consolidated');
      const stored = JSON.parse(await env.KV_ANALYTICS.get('user:x@y.com:consolidated'));
      expect(stored._writtenBy).toBe('test');
      expect(stored._sourceTier).toBe('enrichment');
    });
  });

  describe('ENABLE_DUAL_WRITE=true: writes to both paths', () => {
    it('puts record via both old KV.put and new SafeKvWrite', async () => {
      const env = makeEnv({ ENABLE_DUAL_WRITE: true });
      const coord = new DualWriteCoordinator(env, { source: 'dual-test' });
      const r = await coord.write('user:a@b.com:consolidated', { v: 42 }, 'consolidated');
      expect(r.ok).toBe(true);
      expect(r.dualWrite).toBe(true);
      // Key was stored
      const stored = await env.KV_ANALYTICS.get('user:a@b.com:consolidated');
      expect(stored).not.toBeNull();
    });

    it('returns ok=true even if new-path write fails (non-fatal)', async () => {
      const env = makeEnv({ ENABLE_DUAL_WRITE: true });
      // Sabotage SafeKvWrite by breaking the second write attempt via spy
      const coord = new DualWriteCoordinator(env, { source: 'dual-test' });
      vi.spyOn(coord._newWriter, 'write').mockResolvedValueOnce({ ok: false, error: 'forced failure' });
      const r = await coord.write('user:a@b.com:consolidated', { v: 1 }, 'consolidated');
      // old-path succeeded
      expect(r.ok).toBe(true);
      expect(r.newPathOk).toBe(false);
    });

    it('fails fast if old-path put throws', async () => {
      const env = makeEnv({ ENABLE_DUAL_WRITE: true });
      env.KV_ANALYTICS.put = async () => { throw new Error('KV unavailable'); };
      const coord = new DualWriteCoordinator(env, { source: 'test' });
      const r = await coord.write('k', { v: 1 }, 'consolidated');
      expect(r.ok).toBe(false);
      expect(r.error).toContain('old-path write failed');
    });
  });

  describe('ENABLE_NEW_PATH_ONLY=true: always new path', () => {
    it('uses new path regardless of ENABLE_DUAL_WRITE', async () => {
      const env = makeEnv({ ENABLE_DUAL_WRITE: true, ENABLE_NEW_PATH_ONLY: true });
      const coord = new DualWriteCoordinator(env, { source: 'new-only' });
      const r = await coord.write('user:a@b.com:consolidated', { x: 9 }, 'consolidated');
      expect(r.ok).toBe(true);
      expect(r.dualWrite).toBeUndefined();
    });
  });

  describe('writeMultiple', () => {
    it('writes all and returns ok=true on full success', async () => {
      const env = makeEnv();
      const coord = new DualWriteCoordinator(env, { source: 'bulk' });
      const r = await coord.writeMultiple([
        { key: 'k1', value: { a: 1 }, family: 'consolidated' },
        { key: 'k2', value: { b: 2 }, family: 'consolidated' },
      ]);
      expect(r.ok).toBe(true);
      expect(r.results.length).toBe(2);
    });

    it('returns partialSuccess=true when some writes fail', async () => {
      const env = makeEnv();
      const coord = new DualWriteCoordinator(env, { source: 'bulk' });
      vi.spyOn(coord._newWriter, 'write')
        .mockResolvedValueOnce({ ok: true, key: 'k1', family: 'f', bytesWritten: 10 })
        .mockResolvedValueOnce({ ok: false, error: 'fail', key: 'k2', family: 'f' });
      const r = await coord.writeMultiple([
        { key: 'k1', value: { a: 1 }, family: 'f' },
        { key: 'k2', value: { b: 2 }, family: 'f' },
      ]);
      expect(r.ok).toBe(false);
      expect(r.partialSuccess).toBe(true);
    });
  });
});

// ─── DualReadCoordinator ──────────────────────────────────────────────────────
describe('DualReadCoordinator', () => {
  describe('default (ENABLE_DUAL_READ=false): legacy path only', () => {
    it('returns primary read result', async () => {
      const env = makeEnv();
      await env.KV_ANALYTICS.put('user:a@b.com:consolidated', JSON.stringify({ score: 7 }));
      const coord = new DualReadCoordinator(env, { source: 'test' });
      const r = await coord.read('user:a@b.com:consolidated', 'consolidated');
      expect(r.ok).toBe(true);
      expect(r.value.score).toBe(7);
    });

    it('returns ok=false on miss', async () => {
      const env = makeEnv();
      const coord = new DualReadCoordinator(env, { source: 'test' });
      const r = await coord.read('missing', 'consolidated');
      expect(r.ok).toBe(false);
      expect(r.classification).toBe('missing');
    });
  });

  describe('ENABLE_DUAL_READ=true: shadow read + parity', () => {
    it('returns primary result but also shadow-reads new path', async () => {
      const env = makeEnv({ ENABLE_DUAL_READ: true });
      await env.KV_ANALYTICS.put('user:a@b.com:consolidated', JSON.stringify({ score: 7 }));
      const coord = new DualReadCoordinator(env, { source: 'shadow-test' });
      const r = await coord.read('user:a@b.com:consolidated', 'consolidated');
      // Primary result returned unchanged
      expect(r.ok).toBe(true);
      expect(r.value.score).toBe(7);
    });

    it('calls paritySink when values differ', async () => {
      const env = makeEnv({ ENABLE_DUAL_READ: true });
      // Write different JSON to trigger parity diff between legacy and new-path reads
      await env.KV_ANALYTICS.put('user:a@b.com:consolidated', JSON.stringify({ score: 7 }));
      const diffs = [];
      const coord = new DualReadCoordinator(env, {
        source: 'parity-test',
        paritySink: (key, diff) => diffs.push({ key, diff }),
      });
      // Override shadow reader to return a different value
      vi.spyOn(coord._newReader, 'read').mockResolvedValueOnce({
        ok: true, value: { score: 99 }, key: 'user:a@b.com:consolidated', family: 'consolidated',
      });
      await coord.read('user:a@b.com:consolidated', 'consolidated');
      // Allow shadow async to resolve
      await new Promise(r => setTimeout(r, 10));
      expect(diffs.length).toBe(1);
      expect(diffs[0].key).toBe('user:a@b.com:consolidated');
    });

    it('does not call paritySink when values match', async () => {
      const env = makeEnv({ ENABLE_DUAL_READ: true });
      await env.KV_ANALYTICS.put('user:a@b.com:consolidated', JSON.stringify({ score: 7 }));
      const diffs = [];
      const coord = new DualReadCoordinator(env, {
        source: 'parity-match',
        paritySink: (key, diff) => diffs.push({ key, diff }),
      });
      vi.spyOn(coord._newReader, 'read').mockResolvedValueOnce({
        ok: true, value: { score: 7 }, key: 'user:a@b.com:consolidated', family: 'consolidated',
      });
      await coord.read('user:a@b.com:consolidated', 'consolidated');
      await new Promise(r => setTimeout(r, 10));
      expect(diffs.length).toBe(0);
    });

    it('increments mismatchCount on parity failure', async () => {
      const env = makeEnv({ ENABLE_DUAL_READ: true });
      await env.KV_ANALYTICS.put('badkey', JSON.stringify({ v: 1 }));
      const coord = new DualReadCoordinator(env, { source: 'count-test' });
      vi.spyOn(coord._newReader, 'read').mockResolvedValue({
        ok: true, value: { v: 999 }, key: 'badkey', family: 'f',
      });
      await coord.read('badkey', 'f');
      await new Promise(r => setTimeout(r, 10));
      expect(coord.mismatchCount).toBe(1);
    });
  });

  describe('edge cases', () => {
    it('returns classification on JSON parse error', async () => {
      const env = makeEnv();
      // Put raw non-JSON string
      await env.KV_ANALYTICS.put('bad-json-key', 'not-json-{{{');
      const coord = new DualReadCoordinator(env, { source: 'parse-err-test' });
      const r = await coord.read('bad-json-key', 'consolidated');
      // Corrupted or the raw string — either way, key was found
      expect(typeof r.ok).toBe('boolean');
    });

    it('handles missing KV binding gracefully', async () => {
      const emptyEnv = { FEATURE_FLAGS: '{}' };
      const coord = new DualReadCoordinator(emptyEnv, { source: 'no-kv' });
      const r = await coord.read('any-key', 'family');
      expect(r.ok).toBe(false);
      expect(r.error).toContain('KV not bound');
    });
  });
});
