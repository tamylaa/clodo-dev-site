/**
 * EnrichmentStateMachine — Phase 4
 *
 * Tracks enrichment pipeline state per user/variant key.
 * States: idle -> fetching -> enriching -> ready -> stale
 * Transitions enforce invariants to prevent concurrent duplication.
 *
 * Usage:
 *   const sm = new EnrichmentStateMachine(env);
 *   await sm.transition(key, 'fetching');
 *   const state = await sm.getState(key);
 */

import { SafeKvWrite } from './kv-write-wrapper.mjs';
import { KV_FAMILIES } from './my-kv-keys.mjs';

export const ENRICHMENT_STATES = Object.freeze({
  IDLE: 'idle',
  FETCHING: 'fetching',
  ENRICHING: 'enriching',
  READY: 'ready',
  STALE: 'stale',
  ERROR: 'error',
});

const ALLOWED_TRANSITIONS = {
  idle: ['fetching'],
  fetching: ['enriching', 'error', 'idle'],
  enriching: ['ready', 'error', 'idle'],
  ready: ['stale', 'fetching'],
  stale: ['fetching', 'idle'],
  error: ['idle', 'fetching'],
};

export class EnrichmentStateMachine {
  constructor(env, options = {}) {
    this.env = env;
    this.prefix = options.prefix ?? 'sm:enrichment:';
    this.ttlSeconds = options.ttlSeconds ?? 3600;
    this.logger = options.logger ?? { warn: () => { }, debug: () => { } };
  }

  _kvNs() {
    return this.env.KV_ANALYTICS || this.env.KV;
  }

  _stateKey(key) {
    return `${this.prefix}${key}`;
  }

  /** Read current state for a key. Returns IDLE if not set. */
  async getState(key) {
    const kv = this._kvNs();
    if (!kv) return { state: ENRICHMENT_STATES.IDLE, error: 'KV not bound' };
    try {
      const raw = await kv.get(this._stateKey(key));
      if (!raw) return { state: ENRICHMENT_STATES.IDLE };
      const rec = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return { state: rec.state, transitionedAt: rec.transitionedAt };
    } catch {
      return { state: ENRICHMENT_STATES.STALE, error: 'state read failed' };
    }
  }

  /**
   * Attempt a state transition.
   * Returns { ok, from, to } or { ok: false, reason }.
   * EDGE CASE: rejects invalid target state & illegal transitions.
   */
  async transition(key, targetState, options = {}) {
    if (!Object.values(ENRICHMENT_STATES).includes(targetState)) {
      return { ok: false, reason: `Unknown state: ${targetState}` };
    }

    const { state: current } = await this.getState(key);
    const allowed = ALLOWED_TRANSITIONS[current] ?? [];

    if (!allowed.includes(targetState)) {
      this.logger.warn('EnrichmentSM: illegal transition', { key, from: current, to: targetState });
      return { ok: false, reason: `Illegal transition: ${current} -> ${targetState}`, from: current, to: targetState };
    }

    const kv = this._kvNs();
    const record = {
      state: targetState,
      transitionedAt: Date.now(),
      transitionedBy: options.source ?? 'unknown',
      previousState: current,
    };

    try {
      const writer = new SafeKvWrite(this.env, {
        source: options.source ?? 'enrichment-state-machine',
        skipTTLValidation: true,
      });
      const writeResult = await writer.write(
        this._stateKey(key),
        record,
        KV_FAMILIES.ENRICHMENT_STATE,
        { ttl: this.ttlSeconds },
      );
      if (!writeResult.ok) {
        return { ok: false, reason: `KV write failed: ${writeResult.error}`, from: current, to: targetState };
      }
    } catch (err) {
      return { ok: false, reason: `KV write failed: ${err.message}`, from: current, to: targetState };
    }

    return { ok: true, from: current, to: targetState, transitionedAt: record.transitionedAt };
  }

  /** Reset key to idle (e.g. after error recovery). */
  async reset(key) {
    return this.transition(key, ENRICHMENT_STATES.IDLE);
  }

  /** Mark as stale (e.g. after TTL-based invalidation). */
  async markStale(key) {
    const { state } = await this.getState(key);
    if (state === ENRICHMENT_STATES.READY) {
      return this.transition(key, ENRICHMENT_STATES.STALE);
    }
    return { ok: false, reason: `Cannot mark stale from ${state}` };
  }
}

/**
 * InFlightPromotionGates — Phase 4
 *
 * Prevents double-promotion when multiple worker instances race to promote
 * a key from the enrichment pipeline. Uses a simple ephemeral KV lock.
 */
export class InFlightPromotionGates {
  constructor(env, options = {}) {
    this.env = env;
    this.prefix = options.prefix ?? 'gate:promotion:';
    this.lockTtlSeconds = options.lockTtlSeconds ?? 30;
    this.maxWaitMs = options.maxWaitMs ?? 5000;
    this.pollIntervalMs = options.pollIntervalMs ?? 200;
  }

  _kvNs() { return this.env.KV_ANALYTICS || this.env.KV; }
  _lockKey(promotionId) { return `${this.prefix}${promotionId}`; }

  /** Attempt to acquire the promotion lock. Returns { acquired, token } or { acquired: false }. */
  async acquire(promotionId) {
    const kv = this._kvNs();
    if (!kv) return { acquired: false, error: 'KV not bound' };

    const existing = await kv.get(this._lockKey(promotionId));
    if (existing !== null) return { acquired: false, reason: 'gate already in flight' };

    const token = Math.random().toString(36).slice(2, 12);
    await kv.put(this._lockKey(promotionId), JSON.stringify({ token, acquiredAt: Date.now() }), {
      expirationTtl: this.lockTtlSeconds,
    });
    return { acquired: true, token };
  }

  /** Release the gate lock. */
  async release(promotionId) {
    const kv = this._kvNs();
    if (kv) await kv.delete(this._lockKey(promotionId));
  }

  /** Returns true if a promotion is currently running. */
  async isInFlight(promotionId) {
    const kv = this._kvNs();
    if (!kv) return false;
    return (await kv.get(this._lockKey(promotionId))) !== null;
  }
}
