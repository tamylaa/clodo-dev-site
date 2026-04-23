/**
 * Consolidated-cache schema enforcement (Phase C).
 *
 * Centralizes how we stamp and validate the `latest-consolidated`
 * (platform) + `user:<email>:latest-consolidated` (per-user) KV payloads.
 *
 * Problem this solves:
 *   The cockpit pipeline shipped with payloads stamped `_schemaVersion='v1'`
 *   (or unversioned legacy payloads) that silently rendered even after the
 *   consolidator shape changed. Mismatched fields produced blank/empty
 *   panels with no observable reason. Phase A telemetry now surfaces
 *   empty panels with reasons, but we still silently accepted legacy
 *   payloads as valid.
 *
 * Design:
 *   - **Single schema version constant** for the consolidated payload.
 *     Bump this any time the consolidator output shape changes in a way
 *     readers cannot reliably fall back on.
 *   - **`stampConsolidatedPayload(value, opts)`** attaches the version +
 *     provenance fields without mutating the caller's object.
 *   - **`writeConsolidated(kv, key, value, opts)`** is the canonical
 *     writer. Wraps raw `KV.put` for contexts that don't use
 *     `SafeKvWrite`. Callers that already use `SafeKvWrite` pass
 *     `schemaVersion: CONSOLIDATED_SCHEMA_VERSION` through options.
 *   - **`classifyConsolidatedPayload(value)`** returns a structured
 *     classification; readers use it to decide whether to accept, evict,
 *     or warn.
 *   - **`readAndValidateConsolidated(kv, key, opts)`** reads + classifies
 *     + optionally evicts + optionally records telemetry. Returns a
 *     normalized result tuple.
 *
 * Back-compat:
 *   - Unversioned or `v1`-stamped payloads are rejected by default but
 *     can be opted into via `opts.acceptLegacy = true` for read-only
 *     diagnostic surfaces (e.g. admin viewers that just inspect content).
 *
 * Thread-safety:
 *   - Module-scoped constants only. No mutable module state.
 *
 * @module config/consolidated-cache
 */

import { ISSUE_KIND } from '../visualization/cockpit/utils/render-telemetry.mjs';

/**
 * Current schema version for the consolidated payload. Bump this whenever
 * the consolidator output shape changes in a way that readers can't
 * safely reconcile. Readers will evict anything that isn't this exact
 * string.
 */
export const CONSOLIDATED_SCHEMA_VERSION = 'v2';

/** Classification outcomes for a payload read from KV. */
export const CONSOLIDATED_CLASSIFICATION = Object.freeze({
    MISSING: 'missing',
    CORRUPT: 'corrupt',
    UNVERSIONED: 'unversioned',
    LEGACY_V1: 'legacy-v1',
    UNKNOWN_VERSION: 'unknown-version',
    CURRENT: 'current',
});

/**
 * Attach `_schemaVersion`, `_writtenAt`, `_writtenBy` to an object payload
 * without mutating the original. Non-object inputs are returned as-is
 * (callers are responsible for shape).
 *
 * @param {object} value
 * @param {{source?: string, writtenAt?: number}} [opts]
 * @returns {object}
 */
export function stampConsolidatedPayload(value, opts = {}) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return value;
    }
    return {
        ...value,
        _schemaVersion: CONSOLIDATED_SCHEMA_VERSION,
        _writtenAt: typeof opts.writtenAt === 'number' ? opts.writtenAt : Date.now(),
        _writtenBy: opts.source || 'unknown',
    };
}

/**
 * Canonical writer for consolidated payloads. Stamps schema version and
 * writes as JSON. Intended for call sites that don't already route through
 * `SafeKvWrite`.
 *
 * @param {KVNamespace} kv
 * @param {string} key
 * @param {object} value - consolidated payload (will be stamped)
 * @param {{ttl?: number, source?: string}} [opts]
 * @returns {Promise<{ok: boolean, error?: string}>}
 */
export async function writeConsolidated(kv, key, value, opts = {}) {
    if (!kv || typeof kv.put !== 'function') {
        return { ok: false, error: 'KV namespace not bound' };
    }
    if (!key || typeof key !== 'string') {
        return { ok: false, error: 'key required' };
    }
    try {
        const stamped = stampConsolidatedPayload(value, { source: opts.source });
        const putOpts = {};
        if (typeof opts.ttl === 'number' && opts.ttl > 0) {
            putOpts.expirationTtl = opts.ttl;
        }
        await kv.put(key, JSON.stringify(stamped), putOpts);
        return { ok: true };
    } catch (err) {
        return { ok: false, error: err?.message || String(err) };
    }
}

/**
 * Inspect a payload pulled from KV and classify its schema state.
 * Pure function — does not mutate or evict.
 *
 * @param {unknown} value
 * @returns {{classification: string, schemaVersion: string|null}}
 */
export function classifyConsolidatedPayload(value) {
    if (value === null || value === undefined) {
        return { classification: CONSOLIDATED_CLASSIFICATION.MISSING, schemaVersion: null };
    }
    if (typeof value !== 'object' || Array.isArray(value)) {
        return { classification: CONSOLIDATED_CLASSIFICATION.CORRUPT, schemaVersion: null };
    }

    const stamped = value._schemaVersion || value.schemaVersion || null;

    if (!stamped) {
        // Legacy writers that predate schema stamping. Treat as evictable by
        // default — the cockpit has no safe way to reconcile an unknown shape.
        return {
            classification: CONSOLIDATED_CLASSIFICATION.UNVERSIONED,
            schemaVersion: null,
        };
    }
    if (stamped === CONSOLIDATED_SCHEMA_VERSION) {
        return {
            classification: CONSOLIDATED_CLASSIFICATION.CURRENT,
            schemaVersion: stamped,
        };
    }
    if (stamped === 'v1') {
        return {
            classification: CONSOLIDATED_CLASSIFICATION.LEGACY_V1,
            schemaVersion: stamped,
        };
    }
    return {
        classification: CONSOLIDATED_CLASSIFICATION.UNKNOWN_VERSION,
        schemaVersion: stamped,
    };
}

/**
 * Map a classification to the telemetry issue kind (if any) that should
 * be recorded for observability.
 *
 * @param {string} classification
 * @returns {string|null} ISSUE_KIND.* or null (no telemetry for this case)
 */
function classificationToIssueKind(classification) {
    switch (classification) {
        case CONSOLIDATED_CLASSIFICATION.LEGACY_V1:
        case CONSOLIDATED_CLASSIFICATION.UNVERSIONED:
            return ISSUE_KIND.CACHE_V1_EVICTED;
        case CONSOLIDATED_CLASSIFICATION.UNKNOWN_VERSION:
            return ISSUE_KIND.CACHE_VARIANT_MISMATCH;
        default:
            return null;
    }
}

/**
 * Read, classify, and optionally evict a consolidated payload.
 *
 * Return shape:
 *   - `ok: true, value, classification: 'current', schemaVersion: 'v2'` — accepted
 *   - `ok: false, classification: 'missing' | 'legacy-v1' | …` — rejected
 *
 * @param {KVNamespace} kv
 * @param {string} key
 * @param {object} [opts]
 * @param {object} [opts.telemetry] - render-telemetry collector; if present,
 *   records `CACHE_V1_EVICTED` / `CACHE_VARIANT_MISMATCH` issues.
 * @param {boolean} [opts.evictOnMismatch=true] - best-effort delete of
 *   rejected legacy payloads so the next write heals the slot.
 * @param {boolean} [opts.acceptLegacy=false] - opt-in for read-only
 *   diagnostic viewers; returns `ok: true` for legacy payloads.
 * @returns {Promise<{ok: boolean, value?: any, classification: string, schemaVersion: string|null, error?: string}>}
 */
export async function readAndValidateConsolidated(kv, key, opts = {}) {
    const { telemetry = null, evictOnMismatch = true, acceptLegacy = false } = opts;

    if (!kv || typeof kv.get !== 'function') {
        return {
            ok: false,
            classification: CONSOLIDATED_CLASSIFICATION.MISSING,
            schemaVersion: null,
            error: 'KV namespace not bound',
        };
    }

    let value;
    try {
        value = await kv.get(key, 'json');
    } catch (err) {
        return {
            ok: false,
            classification: CONSOLIDATED_CLASSIFICATION.CORRUPT,
            schemaVersion: null,
            error: err?.message || String(err),
        };
    }

    const { classification, schemaVersion } = classifyConsolidatedPayload(value);

    if (classification === CONSOLIDATED_CLASSIFICATION.CURRENT) {
        return { ok: true, value, classification, schemaVersion };
    }

    if (classification === CONSOLIDATED_CLASSIFICATION.MISSING) {
        return { ok: false, classification, schemaVersion };
    }

    // Mismatched, legacy, unversioned, or corrupt — emit telemetry and optionally evict.
    const kind = classificationToIssueKind(classification);
    if (kind && telemetry && typeof telemetry.recordIssue === 'function') {
        telemetry.recordIssue(kind, { key, classification, schemaVersion });
    }

    if (evictOnMismatch && classification !== CONSOLIDATED_CLASSIFICATION.CORRUPT) {
        // Best-effort eviction; swallow errors so a flaky KV delete never
        // breaks the caller's happy path.
        try {
            await kv.delete(key);
        } catch {
            /* silent */
        }
    }

    if (acceptLegacy && classification === CONSOLIDATED_CLASSIFICATION.LEGACY_V1) {
        return { ok: true, value, classification, schemaVersion };
    }

    return { ok: false, classification, schemaVersion };
}
