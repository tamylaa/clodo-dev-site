/**
 * Phase 1 Contract Tests: KV Registry, Read Wrapper, Write Wrapper
 * 
 * Validates that the foundation modules work correctly before integration
 * Tests cover:
 * - Key registry builds correct key formats
 * - Read wrapper handles missing/corrupted data
 * - Write wrapper adds provenance metadata
 * - Error classification works
 * - TTL policies enforced
 * - Schema version validation
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
    MY_KV_KEYS,
    KV_FAMILIES,
    SCHEMA_VERSIONS,
    KEY_SCOPES,
    buildUserKey,
    buildVariantKey,
    buildTenantKey,
    buildOAuthKey,
    buildExtractionLockKey,
    buildMigrationKey,
    buildLastGoodKey,
    buildInflightKey,
    getTTL,
    inferScope,
    extractEmailFromKey,
    extractFamilyFromKey,
} from '../../src/config/my-kv-keys.mjs';

import {
    SafeKvRead,
    READ_ERROR_TYPES,
    createSafeKvRead,
    categorizeKvError,
} from '../../src/config/kv-read-wrapper.mjs';

import {
    SafeKvWrite,
    createSafeKvWrite,
    buildWriteBatch,
} from '../../src/config/kv-write-wrapper.mjs';

// ============================================================================
// PHASE 1.1: KEY REGISTRY TESTS
// ============================================================================

describe('Phase 1.1: KV Registry (my-kv-keys.mjs)', () => {
    // ---- Key Builder Tests ----

    describe('buildUserKey', () => {
        it('builds valid user-scoped key', () => {
            const key = buildUserKey('user@example.com', KV_FAMILIES.CONSOLIDATED);
            expect(key).toBe('user:user@example.com:latest-consolidated');
        });

        it('throws error if email missing', () => {
            expect(() => buildUserKey(null, KV_FAMILIES.CONSOLIDATED)).toThrow();
            expect(() => buildUserKey('', KV_FAMILIES.CONSOLIDATED)).toThrow();
        });

        it('throws error if family missing', () => {
            expect(() => buildUserKey('user@example.com', null)).toThrow();
            expect(() => buildUserKey('user@example.com', '')).toThrow();
        });

        it('preserves email format exactly', () => {
            const email = 'test+tag@subdomain.co.uk';
            const key = buildUserKey(email, KV_FAMILIES.AI_RESULT);
            expect(key).toContain(email);
        });
    });

    describe('buildVariantKey', () => {
        it('builds valid variant-scoped key', () => {
            const key = buildVariantKey('user@example.com', KV_FAMILIES.PRECOMPUTE_INSIGHTS, 'abc123hash');
            expect(key).toBe('user:user@example.com:precomputed-insights:abc123hash');
        });

        it('throws error if any parameter missing', () => {
            expect(() => buildVariantKey()).toThrow();
            expect(() => buildVariantKey('user@example.com')).toThrow();
            expect(() => buildVariantKey('user@example.com', KV_FAMILIES.PRECOMPUTE_INSIGHTS)).toThrow();
        });
    });

    describe('buildTenantKey', () => {
        it('builds valid tenant-scoped key', () => {
            const key = buildTenantKey('consolidated');
            expect(key).toBe('latest-consolidated');
        });

        it('throws error if family missing', () => {
            expect(() => buildTenantKey()).toThrow();
        });
    });

    describe('buildOAuthKey', () => {
        it('builds valid OAuth token key', () => {
            const key = buildOAuthKey('user@example.com', 'google');
            expect(key).toBe('user:user@example.com:oauth:google:tokens');
        });

        it('supports multiple providers', () => {
            expect(buildOAuthKey('user@example.com', 'google')).toContain('google');
            expect(buildOAuthKey('user@example.com', 'microsoft')).toContain('microsoft');
        });
    });

    describe('buildExtractionLockKey', () => {
        it('builds valid extraction lock key', () => {
            const key = buildExtractionLockKey('user@example.com', 'variant-hash-123');
            expect(key).toContain('gsc-extraction-lock');
            expect(key).toContain('variant-hash-123');
        });
    });

    describe('buildMigrationKey', () => {
        it('builds migration shadow key', () => {
            const key = buildMigrationKey('user@example.com', KV_FAMILIES.CONSOLIDATED, 'shadow');
            expect(key).toBe('user:user@example.com:latest-consolidated:_v2:shadow');
        });

        it('builds migration ready key', () => {
            const key = buildMigrationKey('user@example.com', KV_FAMILIES.CONSOLIDATED, 'ready');
            expect(key).toBe('user:user@example.com:latest-consolidated:_v2:ready');
        });

        it('defaults to shadow stage', () => {
            const k1 = buildMigrationKey('user@example.com', KV_FAMILIES.AI_RESULT);
            const k2 = buildMigrationKey('user@example.com', KV_FAMILIES.AI_RESULT, 'shadow');
            expect(k1).toBe(k2);
        });
    });

    describe('buildLastGoodKey', () => {
        it('builds last-good snapshot key', () => {
            const key = buildLastGoodKey('user@example.com', KV_FAMILIES.CONSOLIDATED);
            expect(key).toBe('user:user@example.com:last-good:latest-consolidated');
        });
    });

    describe('buildInflightKey', () => {
        it('builds in-flight key with variant and family', () => {
            const key = buildInflightKey('user@example.com', 'variant-123', KV_FAMILIES.CONSOLIDATED);
            expect(key).toContain('inflight');
            expect(key).toContain('variant-123');
            expect(key).toContain('consolidated');
        });
    });

    // ---- TTL and Metadata Tests ----

    describe('getTTL', () => {
        it('returns 604800 (7d) for consolidated', () => {
            expect(getTTL(KV_FAMILIES.CONSOLIDATED)).toBe(7 * 24 * 60 * 60);
        });

        it('returns 14400 (4h) for precompute', () => {
            expect(getTTL(KV_FAMILIES.PRECOMPUTE_INSIGHTS)).toBe(4 * 60 * 60);
        });

        it('returns 45 (45s) for extraction lock', () => {
            expect(getTTL(KV_FAMILIES.GSC_EXTRACTION_LOCK)).toBe(45);
        });

        it('returns null for keys with no TTL', () => {
            expect(getTTL(KV_FAMILIES.SELECTED_SITE)).toBeNull();
            expect(getTTL(KV_FAMILIES.FIRST_RUN_SEEN)).toBeNull();
        });

        it('returns null for unknown families', () => {
            expect(getTTL('non-existent-family')).toBeNull();
        });
    });

    // ---- Scope Inference Tests ----

    describe('inferScope', () => {
        it('identifies user scope', () => {
            const key = buildUserKey('user@example.com', KV_FAMILIES.AI_RESULT);
            expect(inferScope(key)).toBe(KEY_SCOPES.USER);
        });

        it('identifies variant scope', () => {
            const key = buildVariantKey('user@example.com', KV_FAMILIES.PRECOMPUTE_INSIGHTS, 'hash');
            expect(inferScope(key)).toBe(KEY_SCOPES.VARIANT);
        });

        it('identifies migration scope', () => {
            const key = buildMigrationKey('user@example.com', KV_FAMILIES.CONSOLIDATED);
            expect(inferScope(key)).toBe(KEY_SCOPES.MIGRATION);
        });

        it('identifies tenant scope', () => {
            const key = buildTenantKey(KV_FAMILIES.TENANT_CONSOLIDATED);
            expect(inferScope(key)).toBe(KEY_SCOPES.TENANT);
        });

        it('identifies global scope for unknown', () => {
            expect(inferScope('random-key')).toBe(KEY_SCOPES.GLOBAL);
            expect(inferScope(null)).toBe(KEY_SCOPES.GLOBAL);
        });
    });

    // ---- Key Analysis Tests ----

    describe('extractEmailFromKey', () => {
        it('extracts email from user-scoped key', () => {
            const key = buildUserKey('user@example.com', KV_FAMILIES.CONSOLIDATED);
            expect(extractEmailFromKey(key)).toBe('user@example.com');
        });

        it('handles complex email formats', () => {
            const email = 'test+tag@sub.domain.co.uk';
            const key = buildUserKey(email, KV_FAMILIES.AI_RESULT);
            expect(extractEmailFromKey(key)).toBe(email);
        });

        it('returns null for non-user-scoped keys', () => {
            const tenantKey = buildTenantKey(KV_FAMILIES.TENANT_CONSOLIDATED);
            expect(extractEmailFromKey(tenantKey)).toBeNull();
        });

        it('returns null for null/empty keys', () => {
            expect(extractEmailFromKey(null)).toBeNull();
            expect(extractEmailFromKey('')).toBeNull();
        });
    });

    describe('extractFamilyFromKey', () => {
        it('extracts family from user-scoped key', () => {
            const key = buildUserKey('user@example.com', KV_FAMILIES.CONSOLIDATED);
            expect(extractFamilyFromKey(key)).toBe(KV_FAMILIES.CONSOLIDATED);
        });

        it('extracts family from tenant-scoped key', () => {
            const key = buildTenantKey('consolidated');
            expect(extractFamilyFromKey(key)).toBe('consolidated');
        });

        it('returns null for invalid keys', () => {
            expect(extractFamilyFromKey(null)).toBeNull();
            expect(extractFamilyFromKey('invalid')).toBeNull();
        });
    });
});

// ============================================================================
// PHASE 1.2: READ WRAPPER TESTS
// ============================================================================

describe('Phase 1.2: KV Read Wrapper (kv-read-wrapper.mjs)', () => {
    let mockEnv;
    let mockKV;
    let reader;

    beforeEach(() => {
        mockKV = {
            get: vi.fn(),
        };

        mockEnv = {
            KV_ANALYTICS: mockKV,
        };

        reader = new SafeKvRead(mockEnv, { source: 'test-reader' });
    });

    describe('read success cases', () => {
        it('reads JSON value successfully', async () => {
            const testData = { test: 'data' };
            mockKV.get.mockResolvedValueOnce(testData);

            const result = await reader.read('test-key', KV_FAMILIES.CONSOLIDATED, 'json');

            expect(result.ok).toBe(true);
            expect(result.value).toEqual(testData);
            expect(result.key).toBe('test-key');
            expect(result.family).toBe(KV_FAMILIES.CONSOLIDATED);
        });

        it('reads text value successfully', async () => {
            const testData = 'plain text value';
            mockKV.get.mockResolvedValueOnce(testData);

            const result = await reader.read('test-key', KV_FAMILIES.SELECTED_SITE, 'text');

            expect(result.ok).toBe(true);
            expect(result.value).toBe(testData);
        });

        it('extracts metadata from object', async () => {
            const testData = {
                content: 'test',
                _schemaVersion: 'v1',
                _writtenAt: 1234567890,
                _writtenBy: 'user-cockpit',
            };
            mockKV.get.mockResolvedValueOnce(testData);

            const result = await reader.read('test-key', KV_FAMILIES.CONSOLIDATED, 'json');

            expect(result.ok).toBe(true);
            expect(result.metadata.schemaVersion).toBe('v1');
            expect(result.metadata.writtenAt).toBe(1234567890);
            expect(result.metadata.writtenBy).toBe('user-cockpit');
        });
    });

    describe('read error cases', () => {
        it('returns missing classification when key not found', async () => {
            mockKV.get.mockResolvedValueOnce(null);

            const result = await reader.read('nonexistent-key', KV_FAMILIES.CONSOLIDATED);

            expect(result.ok).toBe(false);
            expect(result.classification).toBe(READ_ERROR_TYPES.KEY_MISSING);
        });

        it('handles JSON parse errors', async () => {
            mockKV.get.mockResolvedValueOnce('{ invalid json ]');

            const result = await reader.read('corrupted-key', KV_FAMILIES.CONSOLIDATED, 'json');

            expect(result.ok).toBe(false);
            expect(result.classification).toBe(READ_ERROR_TYPES.PARSE_ERROR);
        });

        it('validates schema version when expected', async () => {
            const testData = {
                content: 'test',
                _schemaVersion: 'v2',
            };
            mockKV.get.mockResolvedValueOnce(testData);

            const reader2 = new SafeKvRead(mockEnv, {
                source: 'test',
                requireSchemaVersion: true,
                strict: true,
            });

            const result = await reader2.read('key', KV_FAMILIES.CONSOLIDATED, 'json', {
                expectedSchemaVersion: 'v1',
            });

            expect(result.ok).toBe(false);
            expect(result.classification).toBe(READ_ERROR_TYPES.SCHEMA_MISMATCH);
        });
    });

    describe('readWithFallback', () => {
        it('returns first successful key in chain', async () => {
            mockKV.get
                .mockResolvedValueOnce(null) // First key misses
                .mockResolvedValueOnce({ data: 'from second' }); // Second key hits

            const chain = [
                { key: 'key1', family: KV_FAMILIES.CONSOLIDATED },
                { key: 'key2', family: KV_FAMILIES.CONSOLIDATED },
            ];

            const result = await reader.readWithFallback(chain);

            expect(result.ok).toBe(true);
            expect(result.value.data).toBe('from second');
            expect(result.source).toContain('chain[1]');
        });

        it('returns error if all keys miss', async () => {
            mockKV.get.mockResolvedValue(null);

            const chain = [
                { key: 'key1', family: KV_FAMILIES.CONSOLIDATED },
                { key: 'key2', family: KV_FAMILIES.CONSOLIDATED },
            ];

            const result = await reader.readWithFallback(chain);

            expect(result.ok).toBe(false);
            expect(result.source).toBe('fallback-exhausted');
        });
    });

    describe('error categorization', () => {
        it('categorizes timeout errors', () => {
            const error = new Error('operation timeout');
            expect(categorizeKvError('key', error)).toBe(READ_ERROR_TYPES.TIMEOUT);
        });

        it('categorizes parse errors', () => {
            const error = new Error('JSON parse error');
            expect(categorizeKvError('key', error)).toBe(READ_ERROR_TYPES.PARSE_ERROR);
        });

        it('categorizes schema errors', () => {
            const error = new Error('schema mismatch');
            expect(categorizeKvError('key', error)).toBe(READ_ERROR_TYPES.SCHEMA_MISMATCH);
        });

        it('returns unknown for unclassified errors', () => {
            const error = new Error('something weird happened');
            expect(categorizeKvError('key', error)).toBe(READ_ERROR_TYPES.UNKNOWN);
        });
    });
});

// ============================================================================
// PHASE 1.3: WRITE WRAPPER TESTS
// ============================================================================

describe('Phase 1.3: KV Write Wrapper (kv-write-wrapper.mjs)', () => {
    let mockEnv;
    let mockKV;
    let writer;

    beforeEach(() => {
        mockKV = {
            put: vi.fn().mockResolvedValue(undefined),
            get: vi.fn(),
        };

        mockEnv = {
            KV_ANALYTICS: mockKV,
        };

        writer = new SafeKvWrite(mockEnv, { source: 'test-writer' });
    });

    describe('write success cases', () => {
        it('writes object with metadata', async () => {
            const testData = { content: 'test' };

            const result = await writer.write('test-key', testData, KV_FAMILIES.CONSOLIDATED);

            expect(result.ok).toBe(true);
            expect(result.bytesWritten).toBeGreaterThan(0);

            // Verify that metadata was attached
            const writtenArg = mockKV.put.mock.calls[0][1];
            const parsed = JSON.parse(writtenArg);
            expect(parsed._schemaVersion).toBe('v1');
            expect(parsed._writtenAt).toBeDefined();
            expect(parsed._writtenBy).toBe('test-writer');
        });

        it('writes string without extra wrapping', async () => {
            const result = await writer.write('test-key', 'plain text', KV_FAMILIES.SELECTED_SITE, {
                ttl: null, // No TTL required
            });

            expect(result.ok).toBe(true);
            const writtenArg = mockKV.put.mock.calls[0][1];
            // String writes stay as strings
            expect(writtenArg).toBe('plain text');
        });

        it('applies TTL from registry', async () => {
            const result = await writer.write('test-key', { data: 'test' }, KV_FAMILIES.CONSOLIDATED);

            expect(result.ok).toBe(true);

            const kvOptions = mockKV.put.mock.calls[0][2];
            expect(kvOptions.expirationTtl).toBe(getTTL(KV_FAMILIES.CONSOLIDATED));
        });

        it('allows TTL override', async () => {
            const result = await writer.write('test-key', { data: 'test' }, KV_FAMILIES.CONSOLIDATED, {
                ttl: 3600, // 1 hour override
            });

            expect(result.ok).toBe(true);
            const kvOptions = mockKV.put.mock.calls[0][2];
            expect(kvOptions.expirationTtl).toBe(3600);
        });
    });

    describe('conditional writes', () => {
        it('rejects write if key already exists (ifNotExists)', async () => {
            mockKV.get.mockResolvedValueOnce('existing-value');

            const result = await writer.write('existing-key', { new: 'data' }, KV_FAMILIES.CONSOLIDATED, {
                ifNotExists: true,
            });

            expect(result.ok).toBe(false);
            expect(result.classification).toBe('conditional-write-failed');
        });

        it('rejects write if previous value does not match', async () => {
            mockKV.get.mockResolvedValueOnce('old-value');

            const result = await writer.write('key', { new: 'data' }, KV_FAMILIES.CONSOLIDATED, {
                ifPreviousValue: 'expected-old-value',
            });

            expect(result.ok).toBe(false);
        });
    });

    describe('error handling', () => {
        it('handles KV put errors', async () => {
            mockKV.put.mockRejectedValueOnce(new Error('KV storage full'));

            const result = await writer.write('test-key', { data: 'test' }, KV_FAMILIES.CONSOLIDATED);

            expect(result.ok).toBe(false);
            expect(result.error).toContain('storage full');
        });

        it('validates required parameters', async () => {
            const result = await writer.write(null, { data: 'test' }, KV_FAMILIES.CONSOLIDATED);
            expect(result.ok).toBe(false);
            expect(result.error).toContain('key');
        });
    });

    describe('writeMultiple', () => {
        it('writes multiple keys in batch', async () => {
            const writes = [
                { key: 'key1', value: { a: 1 }, family: KV_FAMILIES.AI_RESULT },
                { key: 'key2', value: { b: 2 }, family: KV_FAMILIES.AI_STATUS },
            ];

            const result = await writer.writeMultiple(writes);

            expect(result.ok).toBe(true);
            expect(result.results.length).toBe(2);
            expect(result.failures.length).toBe(0);
            expect(mockKV.put).toHaveBeenCalledTimes(2);
        });

        it('handles partial failures in batch', async () => {
            mockKV.put
                .mockResolvedValueOnce(undefined)
                .mockRejectedValueOnce(new Error('Storage error'));

            const writes = [
                { key: 'key1', value: { a: 1 }, family: KV_FAMILIES.AI_RESULT },
                { key: 'key2', value: { b: 2 }, family: KV_FAMILIES.AI_STATUS },
            ];

            const result = await writer.writeMultiple(writes);

            expect(result.results.length).toBe(1);
            expect(result.failures.length).toBe(1);
            expect(result.partialSuccess).toBe(true);
        });
    });
});

// ============================================================================
// INTEGRATION TEST: Read + Write Together
// ============================================================================

describe('Phase 1 Integration: Read + Write Wrapper Together', () => {
    let mockEnv;
    let mockKV;
    let reader;
    let writer;

    beforeEach(() => {
        let storage = {};

        mockKV = {
            put: vi.fn(async (key, value, options) => {
                storage[key] = value;
            }),
            get: vi.fn(async (key, format) => {
                const value = storage[key];
                if (format === 'json' && typeof value === 'string') {
                    return JSON.parse(value);
                }
                return value;
            }),
        };

        mockEnv = { KV_ANALYTICS: mockKV };
        reader = new SafeKvRead(mockEnv, { source: 'reader' });
        writer = new SafeKvWrite(mockEnv, { source: 'writer' });
    });

    it('writes data and reads it back with metadata intact', async () => {
        const email = 'user@example.com';
        const key = buildUserKey(email, KV_FAMILIES.CONSOLIDATED);
        const data = { insights: 'test data' };

        // Write
        const writeResult = await writer.write(key, data, KV_FAMILIES.CONSOLIDATED);
        expect(writeResult.ok).toBe(true);

        // Read back
        const readResult = await reader.read(key, KV_FAMILIES.CONSOLIDATED);
        expect(readResult.ok).toBe(true);
        expect(readResult.value.insights).toBe('test data');
        // Metadata is available in result.metadata object, not nested under value
        expect(readResult.metadata.writtenBy).toBe('writer');
    });

    it('handles full user workflow: multiple keys', async () => {
        const email = 'user@example.com';
        const consolidatedKey = buildUserKey(email, KV_FAMILIES.CONSOLIDATED);
        const aiResultKey = buildUserKey(email, KV_FAMILIES.AI_RESULT);

        // Write multiple
        await writer.write(consolidatedKey, { insights: 'data1' }, KV_FAMILIES.CONSOLIDATED);
        await writer.write(aiResultKey, { forecast: 'data2' }, KV_FAMILIES.AI_RESULT);

        // Read all
        const r1 = await reader.read(consolidatedKey, KV_FAMILIES.CONSOLIDATED);
        const r2 = await reader.read(aiResultKey, KV_FAMILIES.AI_RESULT);

        expect(r1.ok && r2.ok).toBe(true);
        expect(r1.value.insights).toBe('data1');
        expect(r2.value.forecast).toBe('data2');
    });
});

