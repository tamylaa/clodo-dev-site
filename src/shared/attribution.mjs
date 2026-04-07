/**
 * Attribution Helpers — Cross-session visitor identity and source tracking.
 *
 * Handles all attribution cookie concerns in one module:
 *
 *   _vid           — stable UUID assigned on first visit (90-day, SameSite=Lax)
 *   _outbound_ref  — or_xxx token from an outbound cold-email link (30-day, SameSite=Lax)
 *   __audit_ref    — existing domain cookie set by free-audit confirm (unchanged)
 *
 * Entry vectors covered by this module:
 *
 *   A. Cold email → /report/{or_token}      : see readOutboundRef, buildOutboundRefCookie
 *   B. Cold email CTA → /audit?ref={token}  : see readOutboundRef, buildOutboundRefCookie
 *   C. Organic / direct → /my              : see readVisitorId, buildVisitorIdCookie
 *   D. Paid ad / affiliate → ?ref={code}   : handled by affiliateAttributionMiddleware (unchanged)
 *   E. Share link → /cockpit/share/{slug}  : handled by share-events system (unchanged)
 *   F. Free audit form → /audit            : audit.completed picks up visitorId below
 *   G. Return visit (any entry)            : visitorId stitches the session
 *
 * Security:
 *   - visitorId is a random UUID — contains no PII.
 *   - outboundRef is validated to start with "or_" to prevent injection.
 *   - All cookies are HttpOnly, Secure, SameSite=Lax.
 *
 * @module shared/attribution
 */

import {
    VISITOR_ID_COOKIE,
    VISITOR_ID_MAX_AGE,
    VISITOR_ID_PREFIX,
    VISITOR_ID_MAX_LENGTH,
    OUTBOUND_REF_COOKIE,
    OUTBOUND_REF_MAX_AGE,
    OUTBOUND_TOKEN_PREFIX,
    OUTBOUND_TOKEN_MAX_LENGTH,
} from '../config/audit-constants.mjs';

// ── Cookie parsing helper ─────────────────────────────────────────────────

/**
 * Parse a single named value from the Cookie header.
 * @param {string|null} cookieHeader
 * @param {string} name
 * @returns {string|null}
 */
function parseCookieValue(cookieHeader, name) {
    if (!cookieHeader) return null;
    const prefix = `${name}=`;
    for (const part of cookieHeader.split(';')) {
        const trimmed = part.trim();
        if (trimmed.startsWith(prefix)) {
            return decodeURIComponent(trimmed.slice(prefix.length));
        }
    }
    return null;
}

// ── Visitor ID ────────────────────────────────────────────────────────────

/**
 * Generate a new visitor UUID (crypto-random, no PII).
 * @returns {string}  e.g. "vid_a3f1b9c82d4e6f8a"
 */
function generateVisitorId() {
    const bytes = new Uint8Array(8);
    crypto.getRandomValues(bytes);
    const hex = Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    return `${VISITOR_ID_PREFIX}${hex}`;
}

/**
 * Read the visitor ID from the incoming request cookie.
 * Returns null if no valid cookie is present.
 * @param {Request} request
 * @returns {string|null}
 */
export function readVisitorId(request) {
    const cookieHeader = request.headers.get('Cookie');
    const raw = parseCookieValue(cookieHeader, VISITOR_ID_COOKIE);
    // Basic validation: must be the right prefix and a plausible length
    if (raw && raw.startsWith(VISITOR_ID_PREFIX) && raw.length <= VISITOR_ID_MAX_LENGTH) return raw;
    return null;
}

/**
 * Get the existing visitor ID or generate a new one.
 * Use this when you need the ID for attribution — the caller is responsible
 * for appending the Set-Cookie header via buildVisitorIdCookie().
 * @param {Request} request
 * @returns {{ visitorId: string; isNew: boolean }}
 */
export function resolveVisitorId(request) {
    const existing = readVisitorId(request);
    if (existing) return { visitorId: existing, isNew: false };
    return { visitorId: generateVisitorId(), isNew: true };
}

/**
 * Build a Set-Cookie header value for the visitor ID.
 * @param {string} visitorId
 * @returns {string}
 */
export function buildVisitorIdCookie(visitorId) {
    return (
        `${VISITOR_ID_COOKIE}=${encodeURIComponent(visitorId)};` +
        ` Path=/; Max-Age=${VISITOR_ID_MAX_AGE}; HttpOnly; Secure; SameSite=Lax`
    );
}

// ── Outbound Ref ──────────────────────────────────────────────────────────

/**
 * Validate an outbound ref token.  Must start with "or_" and be short.
 * Prevents injection of arbitrary values into the cookie.
 * @param {string|null} value
 * @returns {string|null}
 */
function validateOutboundRef(value) {
    if (
        value &&
        typeof value === 'string' &&
        value.startsWith(OUTBOUND_TOKEN_PREFIX) &&
        value.length <= OUTBOUND_TOKEN_MAX_LENGTH &&
        new RegExp(`^${OUTBOUND_TOKEN_PREFIX}[0-9a-f]+$`).test(value)
    ) {
        return value;
    }
    return null;
}

/**
 * Read the outbound ref from either:
 *   1. _outbound_ref cookie (set on the first email click — first-touch wins)
 *   2. ?ref= query param (fallback for the very first click before cookie is set)
 *
 * Cookie takes precedence so the original email attribution is preserved across
 * subsequent clicks from different emails in the same drip sequence.
 * @param {Request} request
 * @returns {string|null}
 */
export function readOutboundRef(request) {
    // First-touch model: cookie from the first email click wins over any later ?ref= param.
    const cookieHeader = request.headers.get('Cookie');
    const cookieRef = validateOutboundRef(parseCookieValue(cookieHeader, OUTBOUND_REF_COOKIE));
    if (cookieRef) return cookieRef;

    const url = new URL(request.url);
    return validateOutboundRef(url.searchParams.get('ref'));
}

/**
 * Build a Set-Cookie header value for the outbound ref.
 * @param {string} outboundRef
 * @returns {string}
 */
export function buildOutboundRefCookie(outboundRef) {
    return (
        `${OUTBOUND_REF_COOKIE}=${encodeURIComponent(outboundRef)};` +
        ` Path=/; Max-Age=${OUTBOUND_REF_MAX_AGE}; HttpOnly; Secure; SameSite=Lax`
    );
}

// ── Composite read ────────────────────────────────────────────────────────

/**
 * Read all attribution signals from a request in one call.
 * Returns a plain context object safe to spread into journey events and
 * OAuth state payloads.
 *
 * @param {Request} request
 * @returns {{
 *   visitorId: string|null,
 *   outboundRef: string|null,
 *   utmSource: string|null,
 *   utmMedium: string|null,
 *   utmCampaign: string|null,
 *   utmContent: string|null,
 *   entryReferrer: string|null,
 *   country: string|null,
 * }}
 */
export function readAttribution(request) {
    const url = new URL(request.url);
    return {
        visitorId: readVisitorId(request),
        outboundRef: readOutboundRef(request),
        utmSource: url.searchParams.get('utm_source') || null,
        utmMedium: url.searchParams.get('utm_medium') || null,
        utmCampaign: url.searchParams.get('utm_campaign') || null,
        utmContent: url.searchParams.get('utm_content') || null,
        entryReferrer: request.headers.get('Referer') || null,
        country: request.headers.get('CF-IPCountry') || null,
    };
}

/**
 * Build all attribution Set-Cookie headers that need to be set for this request.
 * Returns an array of header values suitable for Response/Headers.append().
 *
 * @param {{ visitorId: string; isNew: boolean; outboundRef: string|null }} params
 * @returns {string[]}
 */
export function buildAttributionCookies({ visitorId, isNew, outboundRef }) {
    const headers = [];
    if (isNew) {
        headers.push(buildVisitorIdCookie(visitorId));
    }
    if (outboundRef) {
        headers.push(buildOutboundRefCookie(outboundRef));
    }
    return headers;
}
