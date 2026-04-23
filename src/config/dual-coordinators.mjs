/**
 * DualWriteCoordinator — Phase 3
 *
 * Coordinates writing to both the old (legacy) KV path and the new
 * SafeKvWrite path. Enables zero-downtime migration: both paths stay
 * in sync until the operator promotes the new path.
 *
 * States:
 *  - DUAL_WRITE off:  write to old path only (default/safe)
 *  - DUAL_WRITE on:   write to both; new path failure is non-fatal
 *  - NEW_PATH_ONLY on: write to new path only (post-promotion)
 *
 * Usage:
 *   const coord = new DualWriteCoordinator(env, { source: 'user-cockpit' });
 *   const result = await coord.write(key, value, family, options);
 */

import { SafeKvWrite } from './kv-write-wrapper.mjs';
import { resolveFlags } from './migration-flags.mjs';
import { compareReadResults, evaluateParityGate } from './kv-parity-utils.mjs';

export class DualWriteCoordinator {
  constructor(env, options = {}) {
    this.env = env;
    this.source = options.source ?? 'unknown';
    this.sourceTier = options.sourceTier ?? null;
    this.telemetry = options.telemetry ?? null;
    this._newWriter = new SafeKvWrite(env, {
      source: this.source,
      sourceTier: this.sourceTier,
      telemetry: this.telemetry,
    });
    this._mismatches = 0;
  }

  /**
   * Write with dual-write feature flag awareness.
   * - ENABLE_DUAL_WRITE=false (default): writes ONLY through SafeKvWrite (new path)
   * - ENABLE_DUAL_WRITE=true: writes through both old KV.put() and SafeKvWrite
   * - ENABLE_NEW_PATH_ONLY=true: same as default (only new path)
   *
   * EDGE CASE: new path failure is logged but does NOT fail the primary write.
   */
  async write(key, value, family, options = {}) {
    const flags = resolveFlags(this.env);

    if (flags.ENABLE_DUAL_WRITE && !flags.ENABLE_NEW_PATH_ONLY) {
      return this._dualWrite(key, value, family, options, flags);
    }

    // Default / NEW_PATH_ONLY: always use the new write wrapper
    return this._newWriter.write(key, value, family, options);
  }

  async _dualWrite(key, value, family, options, flags) {
    const kvNs = this.env.KV_ANALYTICS || this.env.KV;

    // Old-path write (fire-and-forget serialize)
    let oldOk = false;
    try {
      const serialized = typeof value === 'string' ? value : JSON.stringify(value);
      const kvOpts = options.ttl ? { expirationTtl: options.ttl } : {};
      await kvNs.put(key, serialized, kvOpts);
      oldOk = true;
    } catch (err) {
      // Old path failure is fatal — surface it
      return { ok: false, error: `old-path write failed: ${err.message}`, key, family };
    }

    // New path write — failure is non-fatal
    const newResult = await this._newWriter.write(key, value, family, options);
    if (!newResult.ok) {
      console.warn('DualWriteCoordinator: new path write failed (non-fatal)', {
        key, family, error: newResult.error,
      });
    }

    return { ok: oldOk, bytesWritten: newResult.bytesWritten, key, family, dualWrite: true, newPathOk: newResult.ok };
  }

  async writeMultiple(writes) {
    const results = [];
    const failures = [];
    for (const { key, value, family, options } of writes) {
      const r = await this.write(key, value, family, options ?? {});
      (r.ok ? results : failures).push(r);
    }
    return { ok: failures.length === 0, results, failures, partialSuccess: results.length > 0 };
  }
}

/**
 * DualReadCoordinator — Phase 3
 *
 * Shadow-reads the new SafeKvRead path alongside the primary read,
 * compares results for parity, and logs discrepancies.
 * NEVER blocks the caller response.
 *
 * Usage:
 *   const coord = new DualReadCoordinator(env, { source: 'cockpit-data-api' });
 *   const result = await coord.read(key, family);
 *   // result is always from the primary (legacy) path
 */

import { SafeKvRead } from './kv-read-wrapper.mjs';

export class DualReadCoordinator {
  constructor(env, options = {}) {
    this.env = env;
    this.source = options.source ?? 'unknown';
    this.telemetry = options.telemetry ?? null;
    this._newReader = new SafeKvRead(env, {
      source: this.source,
      telemetry: this.telemetry,
    });
    this._mismatches = 0;
    this.paritySink = options.paritySink ?? null; // optional callback(key, diff)
  }

  /**
   * Read from primary KV path.
   * When ENABLE_DUAL_READ=true, also shadow-reads new path and logs diffs.
   */
  async read(key, family, parseMode = 'json', options = {}) {
    const flags = resolveFlags(this.env);

    // Primary read: raw KV.get() to simulate old-path access
    const primaryResult = await this._legacyRead(key, family, parseMode);

    if (!flags.ENABLE_DUAL_READ) {
      return primaryResult;
    }

    // Shadow read (non-blocking: run async, don't await)
    this._shadowRead(key, family, parseMode, primaryResult, flags).catch(() => { });

    return primaryResult;
  }

  async _legacyRead(key, family, parseMode) {
    const kvNs = this.env.KV_ANALYTICS || this.env.KV;
    if (!kvNs) return { ok: false, error: 'KV not bound', key, family, classification: 'unknown' };
    try {
      const raw = await kvNs.get(key);
      if (raw === null) return { ok: false, error: 'key missing', key, family, classification: 'missing' };
      const value = parseMode === 'json' && typeof raw === 'string' ? JSON.parse(raw) : raw;
      return { ok: true, value, key, family };
    } catch (err) {
      return { ok: false, error: err.message, key, family, classification: 'corrupted' };
    }
  }

  async _shadowRead(key, family, parseMode, primaryResult, flags) {
    const newResult = await this._newReader.read(key, family, parseMode);
    const comparison = compareReadResults(primaryResult, newResult);

    if (!comparison.equal) {
      this._mismatches++;
      if (this.paritySink) {
        this.paritySink(key, comparison.diff, { primaryResult, newResult });
      }

      if (flags.ENFORCE_PARITY_GATE) {
        const gate = evaluateParityGate(comparison, {
          mismatches: this._mismatches,
          threshold: flags.PARITY_GATE_THRESHOLD,
        });
        if (!gate.allow) {
          console.error('DualReadCoordinator parity gate blocked', { key, reason: gate.reason });
        }
      }
    }
    return { comparison, newResult };
  }

  get mismatchCount() { return this._mismatches; }
}
