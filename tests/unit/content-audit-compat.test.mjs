import { describe, it, expect } from 'vitest';
import {
    CONTENT_AUDIT_SCHEMA_VERSION,
    isContentAuditCompatible,
    normalizeContentAuditForRead,
    stampContentAuditSchemaVersion,
} from '../../src/analysis/content-audit-compat.mjs';

describe('content-audit-compat', () => {
    it('marks compatible audits as valid', () => {
        const audit = {
            pages: [{ url: 'https://example.com/' }],
            schemaVersion: CONTENT_AUDIT_SCHEMA_VERSION,
        };
        expect(isContentAuditCompatible(audit)).toBe(true);
    });

    it('rejects audits without pages array', () => {
        expect(isContentAuditCompatible({ schemaVersion: CONTENT_AUDIT_SCHEMA_VERSION })).toBe(false);
        expect(isContentAuditCompatible({ pages: null, schemaVersion: CONTENT_AUDIT_SCHEMA_VERSION })).toBe(false);
    });

    it('rejects older schema versions to force recrawl', () => {
        const audit = {
            pages: [{ url: 'https://example.com/' }],
            schemaVersion: CONTENT_AUDIT_SCHEMA_VERSION - 1,
        };
        expect(isContentAuditCompatible(audit)).toBe(false);
        expect(normalizeContentAuditForRead(audit)).toBeNull();
    });

    it('stamps schema version on write payload', () => {
        const audit = { analyzedAt: new Date().toISOString(), pages: [] };
        const stamped = stampContentAuditSchemaVersion(audit);
        expect(stamped.schemaVersion).toBe(CONTENT_AUDIT_SCHEMA_VERSION);
        expect(stamped.pages).toEqual([]);
    });

    it('returns null for invalid audits during read normalization', () => {
        expect(normalizeContentAuditForRead(null)).toBeNull();
        expect(normalizeContentAuditForRead({})).toBeNull();
    });
});
