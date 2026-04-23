/**
 * Phase 2: KV Observability Tests
 * Covers: sourceTier provenance, telemetry snapshots, parity utilities.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { SafeKvWrite } from '../../src/config/kv-write-wrapper.mjs';
import { SafeKvRead } from '../../src/config/kv-read-wrapper.mjs';
import { clearKvTelemetry, getTelemetrySnapshot, getKvTelemetry } from '../../src/config/kv-telemetry.mjs';
import { SOURCE_TIER, isValidSourceTier, normaliseSourceTier } from '../../src/config/source-tiers.mjs';
import { compareReadResults, evaluateParityGate, batchParityCheck } from '../../src/config/kv-parity-utils.mjs';

// ─── mock KV ────────────────────────────────────────────────────────────────
class MockKV {
  constructor() { this.store = {}; }
  async get(key) {
    const v = this.store[key];
    if (v === undefined) return null;
    return typeof v === 'object' ? JSON.parse(JSON.stringify(v)) : v;
  }
  async put(key, value) {
    this.store[key] = typeof value === 'string' ? (() => { try { return JSON.parse(value); } catch { return value; } })() : value;
  }
  async delete(key) { delete this.store[key]; }
}

function makeEnv() { return { KV_ANALYTICS: new MockKV() }; }

// ─── SOURCE_TIER tests ───────────────────────────────────────────────────────
describe('SOURCE_TIER', () => {
  it('defines all expected tier values', () => {
    expect(SOURCE_TIER.GSC_FETCH).toBe('gsc-fetch');
    expect(SOURCE_TIER.ENRICHMENT).toBe('enrichment');
    expect(SOURCE_TIER.PRECOMPUTE).toBe('precompute');
    expect(SOURCE_TIER.AI_RESULT).toBe('ai-inference');
    expect(SOURCE_TIER.ADMIN).toBe('admin');
    expect(SOURCE_TIER.MIGRATION).toBe('migration');
    expect(SOURCE_TIER.UNKNOWN).toBe('unknown');
  });

  it('is frozen', () => {
    expect(() => { SOURCE_TIER.NEW_THING = 'x'; }).toThrow();
  });

  describe('isValidSourceTier', () => {
    it('accepts known tiers', () => {
      for (const tier of Object.values(SOURCE_TIER)) {
        expect(isValidSourceTier(tier)).toBe(true);
      }
    });
    it('rejects unknown strings', () => { expect(isValidSourceTier('hacker')).toBe(false); });
    it('rejects null/undefined', () => {
      expect(isValidSourceTier(null)).toBe(false);
      expect(isValidSourceTier(undefined)).toBe(false);
    });
  });

  describe('normaliseSourceTier', () => {
    it('passthrough for known tier', () => { expect(normaliseSourceTier('enrichment')).toBe('enrichment'); });
    it('defaults unknown to UNKNOWN', () => { expect(normaliseSourceTier('surprise')).toBe('unknown'); });
    it('defaults null to UNKNOWN', () => { expect(normaliseSourceTier(null)).toBe('unknown'); });
  });
});

// ─── _sourceTier propagation through SafeKvWrite ────────────────────────────
describe('SafeKvWrite sourceTier propagation', () => {
  it('attaches _sourceTier from constructor sourceTier option', async () => {
    const env = makeEnv();
    const writer = new SafeKvWrite(env, { source: 'gsc-pipeline', sourceTier: SOURCE_TIER.GSC_FETCH });
    const r = await writer.write('test-key', { data: 1 }, 'consolidated');
    expect(r.ok).toBe(true);
    const stored = await env.KV_ANALYTICS.get('test-key');
    expect(stored._sourceTier).toBe('gsc-fetch');
  });

  it('per-write sourceTier option overrides constructor default', async () => {
    const env = makeEnv();
    const writer = new SafeKvWrite(env, { source: 'pipeline', sourceTier: SOURCE_TIER.ENRICHMENT });
    const r = await writer.write('k', { x: 1 }, 'consolidated', { sourceTier: SOURCE_TIER.PRECOMPUTE });
    expect(r.ok).toBe(true);
    const stored = await env.KV_ANALYTICS.get('k');
    expect(stored._sourceTier).toBe('precompute');
  });

  it('sets _sourceTier to null when not specified', async () => {
    const env = makeEnv();
    const writer = new SafeKvWrite(env, { source: 'anon' });
    const r = await writer.write('k2', { y: 2 }, 'consolidated');
    expect(r.ok).toBe(true);
    const stored = await env.KV_ANALYTICS.get('k2');
    expect(stored._sourceTier).toBeNull();
  });

  it('attaches standard provenance metadata alongside _sourceTier', async () => {
    const env = makeEnv();
    const writer = new SafeKvWrite(env, { source: 'enrichment-svc', sourceTier: SOURCE_TIER.ENRICHMENT });
    await writer.write('kk', { score: 5 }, 'consolidated');
    const stored = await env.KV_ANALYTICS.get('kk');
    expect(stored._writtenBy).toBe('enrichment-svc');
    expect(stored._source).toBe('enrichment-svc');
    expect(stored._schemaVersion).toBe('v1');
    expect(stored._writtenAt).toBeTypeOf('number');
    expect(stored._sourceTier).toBe('enrichment');
  });
});

// ─── Telemetry snapshot tests ────────────────────────────────────────────────
describe('Telemetry observability', () => {
  beforeEach(() => clearKvTelemetry());

  it('getTelemetrySnapshot returns valid shape after reads/writes', async () => {
    const env = makeEnv();
    const reader = new SafeKvRead(env, { source: 'test', telemetry: getKvTelemetry() });
    const writer = new SafeKvWrite(env, { source: 'test', telemetry: getKvTelemetry() });

    await writer.write('snap-key', { v: 1 }, 'consolidated');
    await reader.read('snap-key', 'consolidated');
    await reader.read('missing-key', 'consolidated');

    const snap = getTelemetrySnapshot();
    expect(snap.timestamp).toBeTypeOf('number');
    expect(snap.bufferedEvents).toBeGreaterThanOrEqual(0);
    expect(snap.hitRatio).toBeGreaterThanOrEqual(0);
    expect(snap.errorRate).toBeGreaterThanOrEqual(0);
  });

  it('hitRatio increases after successful reads', async () => {
    const env = makeEnv();
    const reader = new SafeKvRead(env, { source: 'hr-test', telemetry: getKvTelemetry() });
    const writer = new SafeKvWrite(env, { source: 'hr-test', telemetry: getKvTelemetry() });

    for (let i = 0; i < 5; i++) {
      await writer.write(`hr-key-${i}`, { n: i }, 'consolidated');
      await reader.read(`hr-key-${i}`, 'consolidated');
    }

    const snap = getTelemetrySnapshot();
    expect(snap.hitRatio).toBeGreaterThan(0);
  });

  it('snapshot is safe when no events recorded (zero-division guard)', () => {
    const snap = getTelemetrySnapshot();
    expect(snap.hitRatio).toBeGreaterThanOrEqual(0);
    expect(snap.errorRate).toBeGreaterThanOrEqual(0);
    expect(isFinite(snap.hitRatio)).toBe(true);
    expect(isFinite(snap.errorRate)).toBe(true);
  });
});

// ─── Parity utils ────────────────────────────────────────────────────────────
describe('compareReadResults', () => {
  const ok = v => ({ ok: true, value: v });
  const miss = () => ({ ok: false, error: 'missing', classification: 'missing' });

  it('equal when both ok and same data', () => {
    const r = compareReadResults(ok({ a: 1 }), ok({ a: 1 }));
    expect(r.equal).toBe(true);
    expect(r.diff).toBeUndefined();
  });

  it('equal even when provenance fields differ', () => {
    const left = ok({ a: 1, _writtenAt: 1000, _writtenBy: 'old-pipeline', _sourceTier: 'enrichment' });
    const right = ok({ a: 1, _writtenAt: 2000, _writtenBy: 'new-pipeline', _sourceTier: 'precompute' });
    const r = compareReadResults(left, right);
    expect(r.equal).toBe(true);
  });

  it('not equal when data values differ', () => {
    const r = compareReadResults(ok({ a: 1 }), ok({ a: 2 }));
    expect(r.equal).toBe(false);
    expect(r.diff).toContain('values differ');
  });

  it('presence mismatch: one ok, one miss', () => {
    const r = compareReadResults(ok({ a: 1 }), miss());
    expect(r.equal).toBe(false);
    expect(r.diff).toContain('presence mismatch');
  });

  it('both miss counts as equal', () => {
    const r = compareReadResults(miss(), miss());
    expect(r.equal).toBe(true);
  });
});

describe('evaluateParityGate', () => {
  const equal   = { equal: true };
  const unequal = { equal: false };

  it('allows when equal', () => {
    expect(evaluateParityGate(equal).allow).toBe(true);
  });

  it('allows when unequal but below threshold', () => {
    expect(evaluateParityGate(unequal, { mismatches: 3, threshold: 5 }).allow).toBe(true);
  });

  it('blocks when at threshold', () => {
    const r = evaluateParityGate(unequal, { mismatches: 5, threshold: 5 });
    expect(r.allow).toBe(false);
    expect(r.reason).toContain('blocked');
  });
});

describe('batchParityCheck', () => {
  const ok = v => ({ ok: true, value: v });

  it('100% pass rate on all equal pairs', () => {
    const pairs = [
      { key: 'a', leftResult: ok({ x: 1 }), rightResult: ok({ x: 1 }) },
      { key: 'b', leftResult: ok({ y: 2 }), rightResult: ok({ y: 2 }) },
    ];
    const r = batchParityCheck(pairs);
    expect(r.passRate).toBe(1);
    expect(r.mismatches).toBe(0);
    expect(r.failures).toHaveLength(0);
  });

  it('records failure when values differ', () => {
    const pairs = [
      { key: 'a', leftResult: ok({ x: 1 }), rightResult: ok({ x: 99 }) },
    ];
    const r = batchParityCheck(pairs);
    expect(r.mismatches).toBe(1);
    expect(r.failures[0].key).toBe('a');
    expect(r.passRate).toBe(0);
  });

  it('handles empty pairs without dividing by zero', () => {
    const r = batchParityCheck([]);
    expect(r.passRate).toBe(1);
    expect(r.mismatches).toBe(0);
  });
});
