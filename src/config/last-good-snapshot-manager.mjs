/**
 * LastGoodSnapshotManager — Phase 4
 *
 * Captures the last-known-good value of a KV key before it is overwritten.
 * Enables rollback without service downtime when a write introduces bad data.
 *
 * Pattern:
 *   1. Before overwriting a key, call saveSnapshot(email, family, currentReadResult).
 *   2. If the new value causes issues, call restore(email, family) to roll back.
 *   3. readSnapshot(email, family) returns the saved value at any time.
 *
 * Snapshot keys live at: user:{email}:last-good:{family}
 * TTL: 30 days (from KV_FAMILIES.LAST_GOOD registry entry)
 *
 * Usage:
 *   const mgr = new LastGoodSnapshotManager(env, { source: 'user-cockpit' });
 *   const current = await reader.read(liveKey, KV_FAMILIES.CONSOLIDATED);
 *   await mgr.saveSnapshot(email, KV_FAMILIES.CONSOLIDATED, current);
 *   // ... overwrite liveKey with new data ...
 *   // If problems arise:
 *   await mgr.restore(email, KV_FAMILIES.CONSOLIDATED, writer);
 */

import { SafeKvWrite } from './kv-write-wrapper.mjs';
import { SafeKvRead } from './kv-read-wrapper.mjs';
import { buildLastGoodKey, KV_FAMILIES } from './my-kv-keys.mjs';

export class LastGoodSnapshotManager {
    constructor(env, options = {}) {
        this.env = env;
        this.source = options.source ?? 'last-good-snapshot';
        this._reader = new SafeKvRead(env, { source: this.source });
        this._writer = new SafeKvWrite(env, {
            source: this.source,
            sourceTier: options.sourceTier ?? null,
        });
    }

    /**
     * Save a snapshot of the current value before it is overwritten.
     *
     * @param {string} email - User email (determines key namespace)
     * @param {string} family - KV family name (e.g. KV_FAMILIES.CONSOLIDATED)
     * @param {object} currentReadResult - Result from SafeKvRead.read() for the live key
     * @returns {{ snapped: boolean, snapshotKey?: string, family: string, error?: string }}
     *
     * EDGE CASE: If currentReadResult.ok is false (key missing/corrupted), skips the snapshot.
     * EDGE CASE: Snapshot value preserves all original fields + adds _snapshotOf / _snappedAt.
     */
    async saveSnapshot(email, family, currentReadResult) {
        if (!email || !family) {
            return { snapped: false, reason: 'email and family are required', family };
        }
        if (!currentReadResult?.ok) {
            return { snapped: false, reason: 'source not ok — nothing to snapshot', family };
        }

        const snapshotKey = buildLastGoodKey(email, family);
        const valueToSnap = currentReadResult.value;

        // Shallow-merge provenance fields without mutating the caller's value
        const snapshotPayload =
            typeof valueToSnap === 'object' && valueToSnap !== null && !Array.isArray(valueToSnap)
                ? { ...valueToSnap, _snapshotOf: family, _snappedAt: Date.now() }
                : valueToSnap;

        const result = await this._writer.write(snapshotKey, snapshotPayload, KV_FAMILIES.LAST_GOOD);

        return {
            snapped: result.ok,
            snapshotKey,
            family,
            error: result.ok ? undefined : result.error,
        };
    }

    /**
     * Read the last-good snapshot for a given email + family.
     *
     * @param {string} email
     * @param {string} family
     * @returns SafeKvRead result: { ok, value?, error?, key, family }
     */
    async readSnapshot(email, family) {
        if (!email || !family) {
            return { ok: false, error: 'email and family are required', key: null, family };
        }
        const snapshotKey = buildLastGoodKey(email, family);
        return this._reader.read(snapshotKey, KV_FAMILIES.LAST_GOOD);
    }

    /**
     * Restore the last-good snapshot back into the live key.
     * Only proceeds if a valid snapshot exists.
     *
     * @param {string} email
     * @param {string} family  - KV family; live key is built as user:{email}:{family}
     * @param {SafeKvWrite} [writer] - Optional external writer; defaults to internal writer
     * @returns {{ restored: boolean, sourceKey?: string, targetKey?: string, family: string, error?: string }}
     */
    async restore(email, family, writer) {
        if (!email || !family) {
            return { restored: false, reason: 'email and family are required', family };
        }

        const snapshot = await this.readSnapshot(email, family);
        if (!snapshot.ok) {
            return { restored: false, reason: 'no valid snapshot found', family };
        }

        const snapshotKey = buildLastGoodKey(email, family);
        const liveKey = `user:${email}:${family}`;

        // Strip snapshot-specific metadata before restoring to live key
        const snapshotValue = snapshot.value;
        let cleanValue = snapshotValue;
        if (typeof snapshotValue === 'object' && snapshotValue !== null && !Array.isArray(snapshotValue)) {
            const { _snapshotOf, _snappedAt, ...rest } = snapshotValue; // eslint-disable-line no-unused-vars
            cleanValue = rest;
        }

        const liveWriter = writer ?? this._writer;
        const writeResult = await liveWriter.write(liveKey, cleanValue, family);

        return {
            restored: writeResult.ok,
            sourceKey: snapshotKey,
            targetKey: liveKey,
            family,
            error: writeResult.ok ? undefined : writeResult.error,
        };
    }
}

export default LastGoodSnapshotManager;
