/**
 * Auto-Apply Rollback — Undo mechanism for AI-applied recommendations (J9)
 *
 * Provides a write-ahead log (WAL) pattern: before any AI recommendation is
 * auto-applied, the previous state is snapshot-ed. If the change produces a
 * negative signal (e.g. traffic drop, error spike) within the observation
 * window, the rollback entry allows the system (or an operator) to revert.
 *
 * Storage: KV (KV_ANALYTICS) with TTL for automatic cleanup of old snapshots.
 *
 * @module ai/auto-apply-rollback
 */

import { TTL } from '../config/ttl.mjs';

const ROLLBACK_PREFIX = 'rollback:';
const OBSERVATION_WINDOW_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

/**
 * Snapshot the current state before an AI recommendation is applied.
 *
 * @param {KVNamespace} kv - KV_ANALYTICS namespace
 * @param {object} opts
 * @param {string} opts.recommendationId - The recommendation being applied
 * @param {string} opts.shopId - Shop or site identifier
 * @param {string} opts.field - What is being changed (e.g. 'meta_title', 'robots_txt')
 * @param {*} opts.previousValue - The value before the change
 * @param {*} opts.newValue - The value after the change
 * @param {object} [opts.metadata] - Additional context (model, prompt hash, etc.)
 * @returns {Promise<string>} rollbackId
 */
export async function snapshotBeforeApply(kv, opts) {
    const {
        recommendationId,
        shopId,
        field,
        previousValue,
        newValue,
        metadata = {},
    } = opts;

    const rollbackId = `${ROLLBACK_PREFIX}${shopId}:${recommendationId}:${Date.now()}`;

    const snapshot = {
        rollbackId,
        recommendationId,
        shopId,
        field,
        previousValue,
        newValue,
        metadata,
        appliedAt: new Date().toISOString(),
        status: 'applied', // applied | rolled_back | expired
        observationWindowEnds: new Date(Date.now() + OBSERVATION_WINDOW_MS).toISOString(),
    };

    await kv.put(rollbackId, JSON.stringify(snapshot), {
        expirationTtl: TTL.DAYS_30,
    });

    return rollbackId;
}

/**
 * Execute a rollback — restores the previous value and marks the snapshot.
 *
 * @param {KVNamespace} kv - KV_ANALYTICS namespace
 * @param {string} rollbackId - The rollback snapshot key
 * @param {Function} applyFn - Async function(previousValue) that re-applies the old state
 * @returns {Promise<{success: boolean, snapshot: object}>}
 */
export async function executeRollback(kv, rollbackId, applyFn) {
    const raw = await kv.get(rollbackId, 'json');
    if (!raw) {
        return { success: false, reason: 'Rollback snapshot not found or expired' };
    }

    if (raw.status === 'rolled_back') {
        return { success: false, reason: 'Already rolled back' };
    }

    await applyFn(raw.previousValue);

    raw.status = 'rolled_back';
    raw.rolledBackAt = new Date().toISOString();

    await kv.put(rollbackId, JSON.stringify(raw), {
        expirationTtl: TTL.DAYS_30,
    });

    return { success: true, snapshot: raw };
}

/**
 * List rollback snapshots for a shop (most recent first).
 *
 * @param {KVNamespace} kv
 * @param {string} shopId
 * @param {object} [opts]
 * @param {number} [opts.limit=20]
 * @returns {Promise<object[]>}
 */
export async function listRollbacks(kv, shopId, opts = {}) {
    const limit = opts.limit || 20;
    const prefix = `${ROLLBACK_PREFIX}${shopId}:`;
    const list = await kv.list({ prefix, limit });

    const snapshots = [];
    for (const key of list.keys || []) {
        const snap = await kv.get(key.name, 'json').catch(() => null);
        if (snap) {
            snapshots.push(snap);
        }
    }

    return snapshots.sort((a, b) => new Date(b.appliedAt) - new Date(a.appliedAt));
}
