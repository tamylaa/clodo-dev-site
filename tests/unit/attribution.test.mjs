/**
 * Attribution Helpers — Unit Tests
 *
 * Covers all exported functions in src/shared/attribution.mjs:
 *   - readVisitorId       : parse _vid from Cookie header
 *   - resolveVisitorId    : existing → returned; absent → new UUID issued
 *   - buildVisitorIdCookie: produces correct Set-Cookie string
 *   - readOutboundRef     : cookie (first touch) wins over query param; validates or_xxx token
 *   - buildOutboundRefCookie: produces correct Set-Cookie string
 *   - readAttribution     : composite read of all signals
 *   - buildAttributionCookies: emits only necessary headers
 *
 * Does NOT test the middleware wiring in index-notification.mjs
 * (that is covered in index-notification-coverage.test.mjs).
 */

import { describe, it, expect } from 'vitest';
import {
    readVisitorId,
    resolveVisitorId,
    buildVisitorIdCookie,
    readOutboundRef,
    buildOutboundRefCookie,
    readAttribution,
    buildAttributionCookies,
} from '../../src/shared/attribution.mjs';
import {
    VISITOR_ID_COOKIE,
    VISITOR_ID_PREFIX,
    VISITOR_ID_MAX_LENGTH,
    OUTBOUND_REF_COOKIE,
    OUTBOUND_TOKEN_PREFIX,
    OUTBOUND_TOKEN_MAX_LENGTH,
} from '../../src/config/audit-constants.mjs';

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeRequest(url = 'https://example.com/', cookieStr = '', extraHeaders = {}) {
    const headers = {};
    if (cookieStr) headers['Cookie'] = cookieStr;
    Object.assign(headers, extraHeaders);
    return new Request(url, { headers: new Headers(headers) });
}

function validVid() {
    // Produce a plausible _vid value: "vid_" + 16 hex chars
    return `${VISITOR_ID_PREFIX}${'a'.repeat(16)}`;
}

function validRef() {
    // Produce a plausible or_xxx value: "or_" + 12 hex chars
    return `${OUTBOUND_TOKEN_PREFIX}${'b'.repeat(12)}`;
}

// ── readVisitorId ─────────────────────────────────────────────────────────────

describe('readVisitorId', () => {
    it('returns null when Cookie header is absent', () => {
        const req = makeRequest();
        expect(readVisitorId(req)).toBeNull();
    });

    it('returns null when cookie is present but unrelated', () => {
        const req = makeRequest('https://example.com/', '__audit_ref=example.com; session=abc123');
        expect(readVisitorId(req)).toBeNull();
    });

    it('returns null for a _vid value without the correct prefix', () => {
        const req = makeRequest('https://example.com/', `${VISITOR_ID_COOKIE}=bad_prefix`);
        expect(readVisitorId(req)).toBeNull();
    });

    it('returns null for a _vid value that is too long', () => {
        const longVal = `${VISITOR_ID_PREFIX}${'x'.repeat(VISITOR_ID_MAX_LENGTH + 10)}`;
        const req = makeRequest('https://example.com/', `${VISITOR_ID_COOKIE}=${longVal}`);
        expect(readVisitorId(req)).toBeNull();
    });

    it('returns the visitor ID when the cookie is valid', () => {
        const vid = validVid();
        const req = makeRequest('https://example.com/', `${VISITOR_ID_COOKIE}=${vid}`);
        expect(readVisitorId(req)).toBe(vid);
    });

    it('handles leading/trailing spaces around cookie segments', () => {
        const vid = validVid();
        const req = makeRequest('https://example.com/', `other=x;  ${VISITOR_ID_COOKIE}=${vid};  last=y`);
        expect(readVisitorId(req)).toBe(vid);
    });
});

// ── resolveVisitorId ──────────────────────────────────────────────────────────

describe('resolveVisitorId', () => {
    it('returns isNew=false and the cookie value when _vid is present', () => {
        const vid = validVid();
        const req = makeRequest('https://example.com/', `${VISITOR_ID_COOKIE}=${vid}`);
        const result = resolveVisitorId(req);
        expect(result.isNew).toBe(false);
        expect(result.visitorId).toBe(vid);
    });

    it('returns isNew=true and a fresh ID when _vid is absent', () => {
        const req = makeRequest();
        const result = resolveVisitorId(req);
        expect(result.isNew).toBe(true);
        expect(result.visitorId).toMatch(new RegExp(`^${VISITOR_ID_PREFIX}[0-9a-f]{16}$`));
    });

    it('generates a unique ID on each call without a cookie', () => {
        const r1 = resolveVisitorId(makeRequest());
        const r2 = resolveVisitorId(makeRequest());
        // Extremely unlikely to collide — 64 bits of randomness
        expect(r1.visitorId).not.toBe(r2.visitorId);
    });

    it('generated ID has the correct max length', () => {
        const { visitorId } = resolveVisitorId(makeRequest());
        expect(visitorId.length).toBeLessThanOrEqual(VISITOR_ID_MAX_LENGTH);
    });
});

// ── buildVisitorIdCookie ──────────────────────────────────────────────────────

describe('buildVisitorIdCookie', () => {
    it('contains the cookie name and value', () => {
        const vid = validVid();
        const header = buildVisitorIdCookie(vid);
        expect(header).toContain(`${VISITOR_ID_COOKIE}=${vid}`);
    });

    it('is HttpOnly, Secure, SameSite=Lax', () => {
        const header = buildVisitorIdCookie(validVid());
        expect(header).toContain('HttpOnly');
        expect(header).toContain('Secure');
        expect(header).toContain('SameSite=Lax');
    });

    it('contains a positive Max-Age', () => {
        const header = buildVisitorIdCookie(validVid());
        const match = header.match(/Max-Age=(\d+)/);
        expect(match).not.toBeNull();
        expect(Number(match[1])).toBeGreaterThan(0);
    });
});

// ── readOutboundRef ───────────────────────────────────────────────────────────

describe('readOutboundRef', () => {
    it('returns null when neither query param nor cookie is present', () => {
        expect(readOutboundRef(makeRequest())).toBeNull();
    });

    it('returns null for a ?ref= value without the or_ prefix', () => {
        const req = makeRequest('https://example.com/audit?ref=aff_code123');
        expect(readOutboundRef(req)).toBeNull();
    });

    it('returns null for a ?ref= value exceeding max length', () => {
        const longRef = `${OUTBOUND_TOKEN_PREFIX}${'c'.repeat(OUTBOUND_TOKEN_MAX_LENGTH + 5)}`;
        const req = makeRequest(`https://example.com/?ref=${longRef}`);
        expect(readOutboundRef(req)).toBeNull();
    });

    it('returns null when or_xxx contains non-hex characters', () => {
        const req = makeRequest('https://example.com/?ref=or_ZZZZZZZZZZZZ');
        expect(readOutboundRef(req)).toBeNull();
    });

    it('returns the token from a valid ?ref= query param', () => {
        const ref = validRef();
        const req = makeRequest(`https://example.com/audit?ref=${ref}`);
        expect(readOutboundRef(req)).toBe(ref);
    });

    it('reads the token from _outbound_ref cookie when no query param', () => {
        const ref = validRef();
        const req = makeRequest('https://example.com/', `${OUTBOUND_REF_COOKIE}=${ref}`);
        expect(readOutboundRef(req)).toBe(ref);
    });

    it('prefers cookie (first touch) over query param when both are present', () => {
        // First-touch: cookie was set by first email click; later drip emails carry
        // different ?ref= params but must not overwrite the original attribution.
        const paramRef = `${OUTBOUND_TOKEN_PREFIX}${'1'.repeat(12)}`;
        const cookieRef = `${OUTBOUND_TOKEN_PREFIX}${'2'.repeat(12)}`;
        const req = makeRequest(
            `https://example.com/?ref=${paramRef}`,
            `${OUTBOUND_REF_COOKIE}=${cookieRef}`
        );
        expect(readOutboundRef(req)).toBe(cookieRef);
    });

    it('returns null for cookie with invalid prefix', () => {
        const req = makeRequest('https://example.com/', `${OUTBOUND_REF_COOKIE}=invalid_prefix`);
        expect(readOutboundRef(req)).toBeNull();
    });
});

// ── buildOutboundRefCookie ────────────────────────────────────────────────────

describe('buildOutboundRefCookie', () => {
    it('contains the cookie name and value', () => {
        const ref = validRef();
        const header = buildOutboundRefCookie(ref);
        expect(header).toContain(`${OUTBOUND_REF_COOKIE}=${ref}`);
    });

    it('is HttpOnly, Secure, SameSite=Lax', () => {
        const header = buildOutboundRefCookie(validRef());
        expect(header).toContain('HttpOnly');
        expect(header).toContain('Secure');
        expect(header).toContain('SameSite=Lax');
    });

    it('contains a positive Max-Age', () => {
        const header = buildOutboundRefCookie(validRef());
        const match = header.match(/Max-Age=(\d+)/);
        expect(match).not.toBeNull();
        expect(Number(match[1])).toBeGreaterThan(0);
    });
});

// ── readAttribution ───────────────────────────────────────────────────────────

describe('readAttribution', () => {
    it('returns all null values for a bare request', () => {
        const result = readAttribution(makeRequest());
        expect(result.visitorId).toBeNull();
        expect(result.outboundRef).toBeNull();
        expect(result.utmSource).toBeNull();
        expect(result.utmMedium).toBeNull();
        expect(result.utmCampaign).toBeNull();
        expect(result.utmContent).toBeNull();
        expect(result.entryReferrer).toBeNull();
        expect(result.country).toBeNull();
    });

    it('reads visitorId from cookie', () => {
        const vid = validVid();
        const result = readAttribution(makeRequest('https://example.com/', `${VISITOR_ID_COOKIE}=${vid}`));
        expect(result.visitorId).toBe(vid);
    });

    it('reads outboundRef from query param', () => {
        const ref = validRef();
        const result = readAttribution(makeRequest(`https://example.com/?ref=${ref}`));
        expect(result.outboundRef).toBe(ref);
    });

    it('reads UTM params from URL', () => {
        const result = readAttribution(
            makeRequest('https://example.com/?utm_source=outbound&utm_medium=email&utm_campaign=step1&utm_content=cold')
        );
        expect(result.utmSource).toBe('outbound');
        expect(result.utmMedium).toBe('email');
        expect(result.utmCampaign).toBe('step1');
        expect(result.utmContent).toBe('cold');
    });

    it('reads Referer header as entryReferrer', () => {
        const result = readAttribution(makeRequest('https://example.com/', '', { Referer: 'https://google.com/' }));
        expect(result.entryReferrer).toBe('https://google.com/');
    });

    it('reads CF-IPCountry as country', () => {
        const result = readAttribution(makeRequest('https://example.com/', '', { 'CF-IPCountry': 'DE' }));
        expect(result.country).toBe('DE');
    });
});

// ── buildAttributionCookies ───────────────────────────────────────────────────

describe('buildAttributionCookies', () => {
    it('returns empty array when isNew=false and outboundRef=null', () => {
        const result = buildAttributionCookies({ visitorId: validVid(), isNew: false, outboundRef: null });
        expect(result).toEqual([]);
    });

    it('returns one _vid cookie when isNew=true', () => {
        const vid = validVid();
        const result = buildAttributionCookies({ visitorId: vid, isNew: true, outboundRef: null });
        expect(result).toHaveLength(1);
        expect(result[0]).toContain(VISITOR_ID_COOKIE);
    });

    it('returns one _outbound_ref cookie when outboundRef is set and isNew=false', () => {
        const ref = validRef();
        const result = buildAttributionCookies({ visitorId: validVid(), isNew: false, outboundRef: ref });
        expect(result).toHaveLength(1);
        expect(result[0]).toContain(OUTBOUND_REF_COOKIE);
    });

    it('returns two cookies when isNew=true and outboundRef is set', () => {
        const result = buildAttributionCookies({
            visitorId: validVid(),
            isNew: true,
            outboundRef: validRef(),
        });
        expect(result).toHaveLength(2);
        const joined = result.join(' ');
        expect(joined).toContain(VISITOR_ID_COOKIE);
        expect(joined).toContain(OUTBOUND_REF_COOKIE);
    });
});
