/**
 * Unit tests for src/config/consolidated-cache.mjs (Phase C2-C4).
 *
 * Covers:
 *   - stampConsolidatedPayload: provenance stamping, non-mutation, non-object passthrough
 *   - classifyConsolidatedPayload: all 6 classification outcomes
 *   - writeConsolidated: happy path, guard rails, TTL propagation
 *   - readAndValidateConsolidated: current accept, legacy evict+telemetry,
 *     corrupt no-evict, acceptLegacy opt-in, missing KV graceful return
 */
import { describe, it, expect, vi } from 'vitest';
import {
    CONSOLIDATED_SCHEMA_VERSION,
    CONSOLIDATED_CLASSIFICATION,
    stampConsolidatedPayload,
    classifyConsolidatedPayload,
    writeConsolidated,
    readAndValidateConsolidated,
} from '../../src/config/consolidated-cache.mjs';
import { ISSUE_KIND } from '../../src/visualization/cockpit/utils/render-telemetry.mjs';

function makeKv({ value = null, throwGet = null, throwDelete = null } = {}) {
    const put = vi.fn().mockResolvedValue(undefined);
    const get = vi.fn(async () => {
        if (throwGet) throw throwGet;
        return value;
    });
    const del = vi.fn(async () => {
        if (throwDelete) throw throwDelete;
    });
    return { put, get, delete: del };
}

describe('CONSOLIDATED_SCHEMA_VERSION', () => {
    it('is the current v2 string', () => {
        expect(CONSOLIDATED_SCHEMA_VERSION).toBe('v2');
    });
});

describe('stampConsolidatedPayload', () => {
    it('attaches schema version + provenance without mutating input', () => {
        const input = { foo: 'bar' };
        const stamped = stampConsolidatedPayload(input, { source: 'test', writtenAt: 1000 });
        expect(stamped).not.toBe(input);
        expect(input._schemaVersion).toBeUndefined();
        expect(stamped).toEqual({
            foo: 'bar',
            _schemaVersion: 'v2',
            _writtenAt: 1000,
            _writtenBy: 'test',
        });
    });

    it('defaults source to "unknown" and writtenAt to Date.now()', () => {
        const before = Date.now();
        const stamped = stampConsolidatedPayload({});
        const after = Date.now();
        expect(stamped._writtenBy).toBe('unknown');
        expect(stamped._writtenAt).toBeGreaterThanOrEqual(before);
        expect(stamped._writtenAt).toBeLessThanOrEqual(after);
    });

    it('passes non-object inputs through unchanged', () => {
        expect(stampConsolidatedPayload(null)).toBe(null);
        expect(stampConsolidatedPayload(undefined)).toBe(undefined);
        expect(stampConsolidatedPayload('string')).toBe('string');
        const arr = [1, 2, 3];
        expect(stampConsolidatedPayload(arr)).toBe(arr);
    });
});

describe('classifyConsolidatedPayload', () => {
    it('returns MISSING for null / undefined', () => {
        expect(classifyConsolidatedPayload(null).classification).toBe(
            CONSOLIDATED_CLASSIFICATION.MISSING
        );
        expect(classifyConsolidatedPayload(undefined).classification).toBe(
            CONSOLIDATED_CLASSIFICATION.MISSING
        );
    });

    it('returns CORRUPT for non-object values', () => {
        expect(classifyConsolidatedPayload('string').classification).toBe(
            CONSOLIDATED_CLASSIFICATION.CORRUPT
        );
        expect(classifyConsolidatedPayload([1, 2]).classification).toBe(
            CONSOLIDATED_CLASSIFICATION.CORRUPT
        );
        expect(classifyConsolidatedPayload(42).classification).toBe(
            CONSOLIDATED_CLASSIFICATION.CORRUPT
        );
    });

    it('returns UNVERSIONED for objects without _schemaVersion', () => {
        const result = classifyConsolidatedPayload({ data: 'x' });
        expect(result.classification).toBe(CONSOLIDATED_CLASSIFICATION.UNVERSIONED);
        expect(result.schemaVersion).toBe(null);
    });

    it('returns LEGACY_V1 for v1-stamped payloads', () => {
        const result = classifyConsolidatedPayload({ _schemaVersion: 'v1', data: 'x' });
        expect(result.classification).toBe(CONSOLIDATED_CLASSIFICATION.LEGACY_V1);
        expect(result.schemaVersion).toBe('v1');
    });

    it('returns CURRENT for v2-stamped payloads', () => {
        const result = classifyConsolidatedPayload({ _schemaVersion: 'v2', data: 'x' });
        expect(result.classification).toBe(CONSOLIDATED_CLASSIFICATION.CURRENT);
        expect(result.schemaVersion).toBe('v2');
    });

    it('returns UNKNOWN_VERSION for unexpected schema strings', () => {
        const result = classifyConsolidatedPayload({ _schemaVersion: 'v99' });
        expect(result.classification).toBe(CONSOLIDATED_CLASSIFICATION.UNKNOWN_VERSION);
        expect(result.schemaVersion).toBe('v99');
    });

    it('recognizes legacy camelCase "schemaVersion" field as well', () => {
        const result = classifyConsolidatedPayload({ schemaVersion: 'v1' });
        expect(result.classification).toBe(CONSOLIDATED_CLASSIFICATION.LEGACY_V1);
    });
});

describe('writeConsolidated', () => {
    it('stamps payload, serializes to JSON, and passes expirationTtl', async () => {
        const kv = makeKv();
        const result = await writeConsolidated(
            kv,
            'latest-consolidated',
            { data: 'x' },
            { ttl: 3600, source: 'unit-test' }
        );
        expect(result).toEqual({ ok: true });
        expect(kv.put).toHaveBeenCalledTimes(1);
        const [key, json, opts] = kv.put.mock.calls[0];
        expect(key).toBe('latest-consolidated');
        expect(opts).toEqual({ expirationTtl: 3600 });
        const parsed = JSON.parse(json);
        expect(parsed._schemaVersion).toBe('v2');
        expect(parsed._writtenBy).toBe('unit-test');
        expect(parsed.data).toBe('x');
    });

    it('omits expirationTtl when ttl is not provided', async () => {
        const kv = makeKv();
        await writeConsolidated(kv, 'k', { data: 'x' });
        expect(kv.put.mock.calls[0][2]).toEqual({});
    });

    it('returns ok:false when KV is missing', async () => {
        const result = await writeConsolidated(null, 'k', {});
        expect(result.ok).toBe(false);
        expect(result.error).toContain('KV');
    });

    it('returns ok:false when key is missing', async () => {
        const kv = makeKv();
        const result = await writeConsolidated(kv, '', {});
        expect(result.ok).toBe(false);
    });

    it('catches thrown put errors and returns structured failure', async () => {
        const kv = {
            put: vi.fn().mockRejectedValue(new Error('boom')),
        };
        const result = await writeConsolidated(kv, 'k', { data: 'x' });
        expect(result).toEqual({ ok: false, error: 'boom' });
    });
});

describe('readAndValidateConsolidated', () => {
    it('accepts current-schema payloads without telemetry or eviction', async () => {
        const kv = makeKv({ value: { _schemaVersion: 'v2', data: 'x' } });
        const telemetry = { recordIssue: vi.fn() };
        const result = await readAndValidateConsolidated(kv, 'k', { telemetry });
        expect(result.ok).toBe(true);
        expect(result.classification).toBe(CONSOLIDATED_CLASSIFICATION.CURRENT);
        expect(telemetry.recordIssue).not.toHaveBeenCalled();
        expect(kv.delete).not.toHaveBeenCalled();
    });

    it('rejects MISSING without telemetry or eviction', async () => {
        const kv = makeKv({ value: null });
        const telemetry = { recordIssue: vi.fn() };
        const result = await readAndValidateConsolidated(kv, 'k', { telemetry });
        expect(result.ok).toBe(false);
        expect(result.classification).toBe(CONSOLIDATED_CLASSIFICATION.MISSING);
        expect(telemetry.recordIssue).not.toHaveBeenCalled();
        expect(kv.delete).not.toHaveBeenCalled();
    });

    it('rejects LEGACY_V1, emits CACHE_V1_EVICTED, and evicts by default', async () => {
        const kv = makeKv({ value: { _schemaVersion: 'v1', data: 'old' } });
        const telemetry = { recordIssue: vi.fn() };
        const result = await readAndValidateConsolidated(kv, 'k', { telemetry });
        expect(result.ok).toBe(false);
        expect(result.classification).toBe(CONSOLIDATED_CLASSIFICATION.LEGACY_V1);
        expect(telemetry.recordIssue).toHaveBeenCalledWith(
            ISSUE_KIND.CACHE_V1_EVICTED,
            expect.objectContaining({ classification: CONSOLIDATED_CLASSIFICATION.LEGACY_V1 })
        );
        expect(kv.delete).toHaveBeenCalledWith('k');
    });

    it('rejects UNVERSIONED with CACHE_V1_EVICTED telemetry', async () => {
        const kv = makeKv({ value: { data: 'x' } });
        const telemetry = { recordIssue: vi.fn() };
        await readAndValidateConsolidated(kv, 'k', { telemetry });
        expect(telemetry.recordIssue).toHaveBeenCalledWith(
            ISSUE_KIND.CACHE_V1_EVICTED,
            expect.objectContaining({ classification: CONSOLIDATED_CLASSIFICATION.UNVERSIONED })
        );
    });

    it('rejects UNKNOWN_VERSION with CACHE_VARIANT_MISMATCH telemetry', async () => {
        const kv = makeKv({ value: { _schemaVersion: 'v99' } });
        const telemetry = { recordIssue: vi.fn() };
        await readAndValidateConsolidated(kv, 'k', { telemetry });
        expect(telemetry.recordIssue).toHaveBeenCalledWith(
            ISSUE_KIND.CACHE_VARIANT_MISMATCH,
            expect.objectContaining({ schemaVersion: 'v99' })
        );
    });

    it('does NOT evict CORRUPT values (may be caused by transient parse error)', async () => {
        const kv = makeKv({ value: 'not-an-object' });
        const result = await readAndValidateConsolidated(kv, 'k');
        expect(result.ok).toBe(false);
        expect(result.classification).toBe(CONSOLIDATED_CLASSIFICATION.CORRUPT);
        expect(kv.delete).not.toHaveBeenCalled();
    });

    it('does NOT evict when evictOnMismatch=false', async () => {
        const kv = makeKv({ value: { _schemaVersion: 'v1' } });
        await readAndValidateConsolidated(kv, 'k', { evictOnMismatch: false });
        expect(kv.delete).not.toHaveBeenCalled();
    });

    it('accepts legacy v1 payloads when acceptLegacy=true', async () => {
        const kv = makeKv({ value: { _schemaVersion: 'v1', data: 'old' } });
        const result = await readAndValidateConsolidated(kv, 'k', { acceptLegacy: true });
        expect(result.ok).toBe(true);
        expect(result.value).toEqual({ _schemaVersion: 'v1', data: 'old' });
    });

    it('swallows delete errors during eviction', async () => {
        const kv = makeKv({
            value: { _schemaVersion: 'v1' },
            throwDelete: new Error('kv-down'),
        });
        const result = await readAndValidateConsolidated(kv, 'k');
        expect(result.ok).toBe(false);
        expect(kv.delete).toHaveBeenCalled();
    });

    it('returns missing + error when KV is not bound', async () => {
        const result = await readAndValidateConsolidated(null, 'k');
        expect(result.ok).toBe(false);
        expect(result.classification).toBe(CONSOLIDATED_CLASSIFICATION.MISSING);
        expect(result.error).toContain('KV');
    });

    it('returns CORRUPT when KV get throws', async () => {
        const kv = makeKv({ throwGet: new Error('network') });
        const result = await readAndValidateConsolidated(kv, 'k');
        expect(result.ok).toBe(false);
        expect(result.classification).toBe(CONSOLIDATED_CLASSIFICATION.CORRUPT);
        expect(result.error).toBe('network');
    });

    it('does not require a telemetry collector', async () => {
        const kv = makeKv({ value: { _schemaVersion: 'v1' } });
        const result = await readAndValidateConsolidated(kv, 'k');
        expect(result.ok).toBe(false);
        expect(result.classification).toBe(CONSOLIDATED_CLASSIFICATION.LEGACY_V1);
    });
});
