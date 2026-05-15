/**
 * Canonical payload contracts for cockpit compute and client bridge boundaries.
 */

export const PAYLOAD_SCHEMA_VERSION = '2026-05-loop-proof-v1';

export const CRITICAL_CANONICAL_FIELDS = Object.freeze({
    diagnosis: ['diagnosis'],
    aeoReadiness: ['aeoReadiness'],
    aeoTelemetry: ['discoverySignals', 'mentionCitationTelemetry'],
    aiForecasts: ['aiForecasts'],
    ranked: ['ranked'],
    sessionState: ['sessionState'],
    siteHealth: ['siteHealth'],
    loopProof: ['loopProof'],
});

export const CRITICAL_CLIENT_FIELDS = Object.freeze([
    'ranked',
    'scatter',
    'geo',
    'sparklines',
    'health',
    'kpis',
    'meta',
    'siteStats',
    'keywordTrends',
    'contentRewrites',
    'aiForecasts',
    'kpiTrend',
    'actionEvents',
    'diagnosis',
    'aeoReadiness',
    'discoverySignals',
    'mentionCitationTelemetry',
    'consolidatedData',
    'opportunities',
    'authContext',
    'loopProof',
]);

const DEFAULTS = Object.freeze({
    diagnosis: null,
    aeoReadiness: null,
    discoverySignals: null,
    mentionCitationTelemetry: null,
    aiForecasts: null,
    ranked: [],
    sessionState: null,
    siteHealth: null,
    loopProof: null,
});

function _isPresent(value) {
    return value !== undefined;
}

function _missingByFamily(payload, familyMap) {
    const out = {};
    for (const [family, fields] of Object.entries(familyMap)) {
        const missing = fields.filter((field) => !_isPresent(payload[field]));
        if (missing.length > 0) {
            out[family] = missing;
        }
    }
    return out;
}

/**
 * Ensures critical canonical payload families are always present.
 * Missing fields are injected with safe defaults.
 */
export function ensureCanonicalPayload(payload = {}) {
    const normalized = { ...payload };
    const missingByFamily = _missingByFamily(normalized, CRITICAL_CANONICAL_FIELDS);

    for (const fields of Object.values(missingByFamily)) {
        for (const field of fields) {
            normalized[field] = DEFAULTS[field];
        }
    }

    if (!Array.isArray(normalized.ranked)) {
        normalized.ranked = [];
    }

    return {
        payload: normalized,
        missingByFamily,
    };
}

export function getMissingClientPayloadFields(clientPayload = {}) {
    return CRITICAL_CLIENT_FIELDS.filter((field) => !_isPresent(clientPayload[field]));
}

export function buildPayloadMeta(payload = {}, missingByFamily = {}) {
    const aiSource = payload.aiForecasts
        ? payload.aiForecasts.synthesized
            ? 'deterministic-fallback'
            : 'ai-or-hybrid'
        : 'none';

    return {
        schemaVersion: PAYLOAD_SCHEMA_VERSION,
        generatedAt: new Date().toISOString(),
        missingByFamily,
        families: {
            diagnosis: { source: 'deterministic' },
            aeoReadiness: { source: 'deterministic' },
            aeoTelemetry: { source: 'deterministic' },
            ranked: { source: 'deterministic' },
            sessionState: { source: 'deterministic' },
            siteHealth: { source: 'deterministic' },
            loopProof: { source: payload.loopProof ? 'contract' : 'none' },
            aiForecasts: { source: aiSource },
        },
    };
}

// ─────────────────────────────────────────────────────────────────────
// XRAY-002: Field alias registry and drift detection
// ─────────────────────────────────────────────────────────────────────

/**
 * Maps deprecated or variant field names → canonical names.
 * Level:
 *   'warn'  — still accepted but log every use; plan removal in next sprint.
 *   'error' — consumer should migrate immediately; may be removed without notice.
 *
 * When adding a new alias:
 *   1. Add entry here.
 *   2. Update the consumers listed in 'consumers' to use the canonical name.
 *   3. After migration, set level to 'error'; remove once all consumers fixed.
 */
export const FIELD_ALIASES = Object.freeze({
    // Narrative / diagnosis field names
    headline: {
        canonical: 'headlineText',
        level: 'warn',
        since: '2026-04-xray-v1',
        consumers: ['period-toggle.mjs', 'pulse-lede.mjs', 'narrative-stack.mjs'],
    },
    diagnosisString: {
        canonical: 'diagnosisText',
        level: 'warn',
        since: '2026-04-xray-v1',
        consumers: ['period-toggle.mjs', 'pulse-lede.mjs'],
    },
    // AI forecast field names
    forecast: {
        canonical: 'aiForecasts',
        level: 'warn',
        since: '2026-04-xray-v1',
        consumers: ['ai-view.mjs'],
    },
    aiSummary: {
        canonical: 'aiForecasts.summary',
        level: 'warn',
        since: '2026-04-xray-v1',
        consumers: ['ai-view.mjs'],
    },
    // Ranked / priority field names
    priorities: {
        canonical: 'ranked',
        level: 'warn',
        since: '2026-04-xray-v1',
        consumers: ['action-view.mjs', 'recommendations-api.mjs'],
    },
    // Site health / scoring
    score: {
        canonical: 'health',
        level: 'warn',
        since: '2026-04-xray-v1',
        consumers: ['health-ring.mjs'],
    },
});

/**
 * Resolve a field name to its canonical form.
 * Returns the canonical name if the input is a known alias; otherwise
 * returns the input unchanged (it may already be canonical or unknown).
 *
 * @param {string} name
 * @returns {string} canonical field name
 */
export function resolveFieldName(name) {
    if (typeof name !== 'string') {
        return name;
    }
    const entry = FIELD_ALIASES[name];
    return entry ? entry.canonical : name;
}

/**
 * Record a deprecated alias usage to telemetry for drift detection.
 * No-op when telemetry is absent or the name is not a known alias.
 *
 * @param {string} name - the field name as used by the consumer
 * @param {object|null} telemetry - render telemetry collector (ISSUE_KIND.PAYLOAD_SCHEMA_DRIFT)
 * @param {object} [context] - optional structured context (boundary, producer)
 * @returns {boolean} true if drift was recorded, false if name is canonical / unknown
 */
export function logFieldAliasDrift(name, telemetry, context = {}) {
    if (typeof name !== 'string') {
        return false;
    }
    const entry = FIELD_ALIASES[name];
    if (!entry) {
        return false;
    }
    if (telemetry && typeof telemetry.recordIssue === 'function') {
        telemetry.recordIssue('payload-schema-drift', {
            alias: name,
            canonical: entry.canonical,
            level: entry.level,
            since: entry.since,
            ...context,
        });
    }
    return true;
}
