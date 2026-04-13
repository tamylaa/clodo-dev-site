import { describe, it, expect } from 'vitest';
import {
    buildFrameAncestors,
    resolveEmbedContentSecurityPolicy,
    CONTENT_SECURITY_POLICIES,
} from '../../src/config/security-headers.mjs';

describe('buildFrameAncestors', () => {
    it("returns 'none' for an empty array", () => {
        expect(buildFrameAncestors([])).toBe("'none'");
    });

    it("returns 'none' for a non-array value", () => {
        expect(buildFrameAncestors(null)).toBe("'none'");
        expect(buildFrameAncestors(undefined)).toBe("'none'");
    });

    it("returns 'none' when all entries are non-HTTPS", () => {
        expect(buildFrameAncestors(['http://app.partner.com', 'ftp://other'])).toBe("'none'");
    });

    it('includes valid HTTPS origins', () => {
        const result = buildFrameAncestors(['https://app.partner.com']);
        expect(result).toBe("'self' https://app.partner.com");
    });

    it('includes multiple HTTPS origins', () => {
        const result = buildFrameAncestors([
            'https://app.partner.com',
            'https://dashboard.acme.com',
        ]);
        expect(result).toBe("'self' https://app.partner.com https://dashboard.acme.com");
    });

    it('allows wildcard subdomain https entries', () => {
        const result = buildFrameAncestors(['https://*.partner.com']);
        expect(result).toBe("'self' https://*.partner.com");
    });

    it('filters out non-HTTPS entries from a mixed list', () => {
        const result = buildFrameAncestors([
            'https://safe.partner.com',
            'http://unsafe.attacker.com',
        ]);
        expect(result).toBe("'self' https://safe.partner.com");
    });
});

describe('resolveEmbedContentSecurityPolicy', () => {
    it('returns the default HTML CSP when no origins are configured', () => {
        const csp = resolveEmbedContentSecurityPolicy([]);
        expect(csp).toBe(CONTENT_SECURITY_POLICIES.HTML);
    });

    it('replaces frame-ancestors with allowed origins', () => {
        const csp = resolveEmbedContentSecurityPolicy(['https://app.partner.com']);
        expect(csp).toContain("frame-ancestors 'self' https://app.partner.com");
        expect(csp).not.toContain("frame-ancestors 'none'");
    });

    it('preserves the rest of the CSP directives', () => {
        const csp = resolveEmbedContentSecurityPolicy(['https://app.partner.com']);
        expect(csp).toContain("default-src 'self'");
        expect(csp).toContain("object-src 'none'");
        expect(csp).toContain("base-uri 'self'");
    });

    it('returns the locked-down CSP when all entries are non-HTTPS', () => {
        const csp = resolveEmbedContentSecurityPolicy(['http://unsafe.com']);
        expect(csp).toBe(CONTENT_SECURITY_POLICIES.HTML);
        expect(csp).toContain("frame-ancestors 'none'");
    });
});
