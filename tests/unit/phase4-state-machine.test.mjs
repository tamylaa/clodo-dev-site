/**
 * Phase 4: State Machine + InFlight Gates + Scope Isolation Tests
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  EnrichmentStateMachine,
  InFlightPromotionGates,
  ENRICHMENT_STATES,
} from '../../src/config/enrichment-state-machine.mjs';
import {
  validateKeyScope,
  enforceUserScopeIsolation,
  validateBatchScope,
  SCOPE_TYPES,
} from '../../src/config/scope-validator.mjs';

// ─── MockKV ──────────────────────────────────────────────────────────────────
class MockKV {
  constructor() { this.store = {}; }
  async get(key) {
    const v = this.store[key];
    return v !== undefined ? v : null;
  }
  async put(key, value, _opts = {}) { this.store[key] = value; }
  async delete(key) { delete this.store[key]; }
}

const makeEnv = () => ({ KV_ANALYTICS: new MockKV() });

// ─── ENRICHMENT_STATES enum ──────────────────────────────────────────────────
describe('ENRICHMENT_STATES', () => {
  it('defines all six states', () => {
    expect(Object.keys(ENRICHMENT_STATES)).toHaveLength(6);
    expect(ENRICHMENT_STATES.IDLE).toBe('idle');
    expect(ENRICHMENT_STATES.FETCHING).toBe('fetching');
    expect(ENRICHMENT_STATES.ENRICHING).toBe('enriching');
    expect(ENRICHMENT_STATES.READY).toBe('ready');
    expect(ENRICHMENT_STATES.STALE).toBe('stale');
    expect(ENRICHMENT_STATES.ERROR).toBe('error');
  });

  it('is frozen', () => {
    expect(() => { ENRICHMENT_STATES.EXTRA = 'x'; }).toThrow();
  });
});

// ─── EnrichmentStateMachine ──────────────────────────────────────────────────
describe('EnrichmentStateMachine', () => {
  let sm;
  beforeEach(() => { sm = new EnrichmentStateMachine(makeEnv()); });

  describe('getState', () => {
    it('returns idle for unknown key', async () => {
      const { state } = await sm.getState('user:a@b.com:hash1');
      expect(state).toBe(ENRICHMENT_STATES.IDLE);
    });

    it('returns stored state after a transition', async () => {
      await sm.transition('user:a@b.com:hash1', 'fetching');
      const { state } = await sm.getState('user:a@b.com:hash1');
      expect(state).toBe(ENRICHMENT_STATES.FETCHING);
    });
  });

  describe('transition', () => {
    it('idle -> fetching is allowed', async () => {
      const r = await sm.transition('k', 'fetching');
      expect(r.ok).toBe(true);
      expect(r.from).toBe('idle');
      expect(r.to).toBe('fetching');
    });

    it('fetching -> enriching is allowed', async () => {
      await sm.transition('k', 'fetching');
      const r = await sm.transition('k', 'enriching');
      expect(r.ok).toBe(true);
    });

    it('enriching -> ready is allowed', async () => {
      await sm.transition('k', 'fetching');
      await sm.transition('k', 'enriching');
      const r = await sm.transition('k', 'ready');
      expect(r.ok).toBe(true);
    });

    it('ready -> stale is allowed', async () => {
      await sm.transition('k', 'fetching');
      await sm.transition('k', 'enriching');
      await sm.transition('k', 'ready');
      const r = await sm.transition('k', 'stale');
      expect(r.ok).toBe(true);
    });

    it('error -> idle is allowed (recovery)', async () => {
      await sm.transition('k', 'fetching');
      await sm.transition('k', 'error');
      const r = await sm.transition('k', 'idle');
      expect(r.ok).toBe(true);
    });

    it('idle -> enriching is NOT allowed', async () => {
      const r = await sm.transition('k', 'enriching');
      expect(r.ok).toBe(false);
      expect(r.reason).toMatch(/Illegal transition/);
      expect(r.from).toBe('idle');
      expect(r.to).toBe('enriching');
    });

    it('ready -> enriching is NOT allowed', async () => {
      await sm.transition('k', 'fetching');
      await sm.transition('k', 'enriching');
      await sm.transition('k', 'ready');
      const r = await sm.transition('k', 'enriching');
      expect(r.ok).toBe(false);
    });

    it('rejects an unknown target state', async () => {
      const r = await sm.transition('k', 'banana');
      expect(r.ok).toBe(false);
      expect(r.reason).toContain('Unknown state');
    });

    it('records transitionedAt timestamp', async () => {
      const before = Date.now();
      const r = await sm.transition('k', 'fetching');
      expect(r.transitionedAt).toBeGreaterThanOrEqual(before);
    });
  });

  describe('reset', () => {
    it('can reset from error to idle', async () => {
      await sm.transition('k', 'fetching');
      await sm.transition('k', 'error');
      const r = await sm.reset('k');
      expect(r.ok).toBe(true);
      expect(r.to).toBe('idle');
    });
  });

  describe('markStale', () => {
    it('marks ready key as stale', async () => {
      await sm.transition('k', 'fetching');
      await sm.transition('k', 'enriching');
      await sm.transition('k', 'ready');
      const r = await sm.markStale('k');
      expect(r.ok).toBe(true);
      expect(r.to).toBe('stale');
    });

    it('refuses to mark non-ready key as stale', async () => {
      await sm.transition('k', 'fetching');
      const r = await sm.markStale('k');
      expect(r.ok).toBe(false);
      expect(r.reason).toContain('Cannot mark stale');
    });
  });

  describe('edge cases', () => {
    it('handles missing KV binding gracefully', async () => {
      const emptySm = new EnrichmentStateMachine({});
      const { state } = await emptySm.getState('k');
      expect(state).toBe('idle');
    });

    it('two independent keys do not interfere', async () => {
      await sm.transition('k1', 'fetching');
      await sm.transition('k2', 'fetching');
      await sm.transition('k1', 'enriching');
      const s1 = await sm.getState('k1');
      const s2 = await sm.getState('k2');
      expect(s1.state).toBe('enriching');
      expect(s2.state).toBe('fetching');
    });
  });
});

// ─── InFlightPromotionGates ───────────────────────────────────────────────────
describe('InFlightPromotionGates', () => {
  let gates;
  beforeEach(() => { gates = new InFlightPromotionGates(makeEnv()); });

  it('acquires gate when none exists', async () => {
    const r = await gates.acquire('promo-1');
    expect(r.acquired).toBe(true);
    expect(r.token).toBeDefined();
  });

  it('returns acquired=false when gate is held', async () => {
    await gates.acquire('promo-2');
    const r = await gates.acquire('promo-2');
    expect(r.acquired).toBe(false);
    expect(r.reason).toContain('in flight');
  });

  it('isInFlight returns true while lock is held', async () => {
    await gates.acquire('promo-3');
    expect(await gates.isInFlight('promo-3')).toBe(true);
  });

  it('isInFlight returns false after release', async () => {
    await gates.acquire('promo-4');
    await gates.release('promo-4');
    expect(await gates.isInFlight('promo-4')).toBe(false);
  });

  it('second acquire succeeds after release', async () => {
    await gates.acquire('promo-5');
    await gates.release('promo-5');
    const r = await gates.acquire('promo-5');
    expect(r.acquired).toBe(true);
  });

  it('handles missing KV gracefully', async () => {
    const noKvGates = new InFlightPromotionGates({});
    const r = await noKvGates.acquire('x');
    expect(r.acquired).toBe(false);
    expect(r.error).toContain('KV not bound');
  });
});

// ─── ScopeValidator ──────────────────────────────────────────────────────────
describe('validateKeyScope', () => {
  it('accepts valid user-scoped key', () => {
    const r = validateKeyScope('user:a@b.com:consolidated');
    expect(r.valid).toBe(true);
    expect(r.scope).toBe('user');
  });

  it('accepts user-scoped key with variant', () => {
    const r = validateKeyScope('user:a@b.com:precompute-insights:hash1');
    expect(r.valid).toBe(true);
  });

  it('accepts tenant-scoped key', () => {
    const r = validateKeyScope('tenant:consolidated');
    expect(r.valid).toBe(true);
    expect(r.scope).toBe('tenant');
  });

  it('accepts admin-scoped key', () => {
    const r = validateKeyScope('admin:settings');
    expect(r.valid).toBe(true);
    expect(r.scope).toBe('admin');
  });

  it('rejects null/undefined', () => {
    expect(validateKeyScope(null).valid).toBe(false);
    expect(validateKeyScope(undefined).valid).toBe(false);
  });

  it('rejects unknown scope prefix', () => {
    const r = validateKeyScope('legacy:some-key');
    expect(r.valid).toBe(false);
    expect(r.error).toContain('Unknown scope prefix');
  });

  it('rejects malformed user key (missing family segment)', () => {
    const r = validateKeyScope('user:a@b.com');
    expect(r.valid).toBe(false);
  });
});

describe('enforceUserScopeIsolation', () => {
  it('allows owner to access their own user-scoped key', () => {
    const r = enforceUserScopeIsolation('user:a@b.com:consolidated', 'a@b.com');
    expect(r.allowed).toBe(true);
  });

  it('blocks cross-user access', () => {
    const r = enforceUserScopeIsolation('user:a@b.com:consolidated', 'evil@b.com');
    expect(r.allowed).toBe(false);
    expect(r.reason).toContain('Cross-scope violation');
  });

  it('allows any user to read tenant-scoped keys', () => {
    const r = enforceUserScopeIsolation('tenant:consolidated', 'anyone@b.com');
    expect(r.allowed).toBe(true);
  });

  it('allows admin-scoped key without email check', () => {
    const r = enforceUserScopeIsolation('admin:config', 'whoever@b.com');
    expect(r.allowed).toBe(true);
  });

  it('returns not-allowed for null arguments', () => {
    expect(enforceUserScopeIsolation(null, 'a@b.com').allowed).toBe(false);
    expect(enforceUserScopeIsolation('user:a@b.com:f', null).allowed).toBe(false);
  });

  it('rejects invalid key format', () => {
    const r = enforceUserScopeIsolation('raw-key-no-scope', 'a@b.com');
    expect(r.allowed).toBe(false);
  });
});

describe('validateBatchScope', () => {
  it('all valid -> { valid: true, violations: [] }', () => {
    const pairs = [
      { key: 'user:a@b.com:consolidated', requestingEmail: 'a@b.com' },
      { key: 'tenant:consolidated',       requestingEmail: 'a@b.com' },
    ];
    const r = validateBatchScope(pairs);
    expect(r.valid).toBe(true);
    expect(r.violations).toHaveLength(0);
  });

  it('strict mode stops at first violation', () => {
    const pairs = [
      { key: 'user:a@b.com:consolidated', requestingEmail: 'evil@b.com' },
      { key: 'user:x@b.com:consolidated', requestingEmail: 'evil@b.com' },
    ];
    const r = validateBatchScope(pairs, { strict: true });
    expect(r.valid).toBe(false);
    expect(r.violations).toHaveLength(1);
  });

  it('non-strict mode collects all violations', () => {
    const pairs = [
      { key: 'user:a@b.com:consolidated', requestingEmail: 'evil@b.com' },
      { key: 'user:x@b.com:consolidated', requestingEmail: 'evil@b.com' },
    ];
    const r = validateBatchScope(pairs, { strict: false });
    expect(r.valid).toBe(false);
    expect(r.violations).toHaveLength(2);
  });
});
