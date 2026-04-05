/**
 * Compliance constants shared by public trust pages and consent capture.
 */

export const COMPLIANCE_POLICY_VERSION = '2026-04-04';
export const COMPLIANCE_LAST_UPDATED = 'April 4, 2026';

export const COMPLIANCE_DEFAULTS = Object.freeze({
    CONTACT_EMAIL: 'privacy@clodo.dev',
    CONTENT_LANGUAGE: 'en',
    SECURITY_TXT_LANGUAGES: 'en',
    CONSENT_SCOPE_DEFAULT: 'gsc-oauth',
    PAGE_CACHE_SECONDS: 300,
});

export const COMPLIANCE_PATHS = Object.freeze({
    TRUST: '/trust',
    PRIVACY: '/privacy',
    SECURITY: '/security',
    SECURITY_TXT: '/security.txt',
    SECURITY_TXT_WELL_KNOWN: '/.well-known/security.txt',
    SITEMAP: '/sitemap.xml',
    DATA_PRACTICES: '/data-practices',
    CONSENT: '/consent',
    STATUS: '/status',
    STATUS_JSON: '/status.json',
    CHANGELOG: '/changelog',
    METHODOLOGY: '/methodology',
    EVIDENCE: '/evidence',
});

export const COMPLIANCE_PAGES = Object.freeze({
    TRUST: Object.freeze({
        path: COMPLIANCE_PATHS.TRUST,
        navLabel: 'Trust Center',
        title: 'Trust Center',
        description:
            'Live product evidence, privacy, security, and consent controls for Visibility Engine.',
    }),
    PRIVACY: Object.freeze({
        path: COMPLIANCE_PATHS.PRIVACY,
        navLabel: 'Privacy',
        title: 'Privacy Policy',
        description:
            'How Visibility Engine handles OAuth data, analytics data, and account information.',
    }),
    SECURITY: Object.freeze({
        path: COMPLIANCE_PATHS.SECURITY,
        navLabel: 'Security',
        title: 'Security Overview',
        description: 'Security controls and disclosure process for Visibility Engine.',
    }),
    DATA_PRACTICES: Object.freeze({
        path: COMPLIANCE_PATHS.DATA_PRACTICES,
        navLabel: 'Data Practices',
        title: 'Data Practices',
        description: 'Catalog of sensitive data classes, purpose, and control surfaces.',
    }),
    CONSENT: Object.freeze({
        path: COMPLIANCE_PATHS.CONSENT,
        navLabel: 'Consent',
        title: 'Consent Recording',
        description: 'How disclosure acceptance is captured and stored before OAuth onboarding.',
    }),
    STATUS: Object.freeze({
        path: COMPLIANCE_PATHS.STATUS,
        navLabel: 'Status',
        title: 'Reliability Status',
        description: 'Current platform reliability indicators, SLOs, and recent incident log.',
    }),
    CHANGELOG: Object.freeze({
        path: COMPLIANCE_PATHS.CHANGELOG,
        navLabel: 'Changelog',
        title: 'Public Changelog',
        description: 'Release cadence and user-visible product changes.',
    }),
    METHODOLOGY: Object.freeze({
        path: COMPLIANCE_PATHS.METHODOLOGY,
        navLabel: 'Methodology',
        title: 'AI Methodology',
        description: 'How visibility insights are generated, validated, and actioned.',
    }),
    EVIDENCE: Object.freeze({
        path: COMPLIANCE_PATHS.EVIDENCE,
        navLabel: 'Evidence',
        title: 'Product Evidence',
        description: 'Live product outputs, workflow evidence, and public beta proof points.',
    }),
});

export const RELIABILITY_TARGETS = Object.freeze({
    AVAILABILITY_SLO: '99.9%',
    INCIDENT_RESPONSE_TARGET: 'within 24 hours',
    STATUS_PAGE_CACHE_SECONDS: COMPLIANCE_DEFAULTS.PAGE_CACHE_SECONDS,
});

export const STATUS_FEED = Object.freeze({
    SCHEMA_VERSION: '1.0.0',
    CORS_ALLOW_METHODS: 'GET, OPTIONS',
    CORS_ALLOW_HEADERS: 'Content-Type',
    CORS_VARY: 'Origin',
});

export const PUBLIC_CHANGELOG = Object.freeze([
    Object.freeze({
        date: '2026-04-04',
        version: '2026.4.0',
        title: 'Trust and Compliance Surfaces',
        highlights: Object.freeze([
            'Published trust, privacy, security, data-practices, and consent pages.',
            'Added consent capture endpoint before OAuth initiation.',
            'Added machine-readable security.txt policy surface.',
        ]),
    }),
    Object.freeze({
        date: '2026-04-02',
        version: '2026.3.4',
        title: 'AI Engine Contract Hardening',
        highlights: Object.freeze([
            'Aligned service-binding authentication behavior across workers.',
            'Expanded authenticated smoke test coverage for protected routes.',
            'Improved ai-engine auth parity for internal-secret and bearer paths.',
        ]),
    }),
    Object.freeze({
        date: '2026-03-29',
        version: '2026.3.1',
        title: 'Ownership Trendline Reliability',
        highlights: Object.freeze([
            'Hardened ownership trendline persistence for non-fatal fallback paths.',
            'Added focused validation for trendline data integrity.',
            'Improved resilience around missing enrichment data.',
        ]),
    }),
]);

export const PUBLIC_INCIDENTS = Object.freeze([
    Object.freeze({
        date: '2026-04-02',
        severity: 'minor',
        summary: 'Compliance pages not deployed on production edge route set.',
        resolution: 'Route wiring and deployment checklist added to release validation.',
        impact: 'Public trust routes returned 404 until next deploy.',
    }),
    Object.freeze({
        date: '2026-03-28',
        severity: 'minor',
        summary: 'AI availability checks had environment auth mismatch during rollout.',
        resolution: 'Auth contract synchronized and smoke checks expanded.',
        impact: 'Intermittent AI capability status mismatch in diagnostics.',
    }),
]);

export const AI_METHODOLOGY = Object.freeze({
    PROMPT_SURFACES: Object.freeze([
        'src/ai/prompt-builder.mjs',
        'src/ai/recommendation-engine-v2.mjs',
        'src/feedback/learning-context.mjs',
    ]),
    PIPELINE_STEPS: Object.freeze([
        'Collect first-party signals from connected data sources.',
        'Consolidate and normalize metrics into shared analytics contracts.',
        'Apply deterministic detectors (trend, anomaly, intent, health checks).',
        'Use AI for explanation, prioritization, and rewrite/forecast assistance.',
        'Track recommendation outcomes and feed learning context back into prompts.',
    ]),
    DIFFERENTIATORS: Object.freeze([
        'Action-tracking loop with impact measurement rather than static advice.',
        'Cross-signal diagnosis (traffic, intent, page quality, and trendline context).',
        'Tier-aware outputs with explicit premium/credit boundaries.',
    ]),
    SAMPLE_OUTPUTS: Object.freeze([
        'Priority recommendation with projected impact and affected pages.',
        'AI briefing with situation, one-thing focus, risks, and actions.',
        'Content rewrite suggestion tied to observed CTR/position gaps.',
    ]),
});

export const CONSENT_SCOPE_ALLOWLIST = Object.freeze([
    'gsc-oauth',
    'ga4-oauth',
    'cloudflare-apikey',
    'bing-apikey',
    'shopify-oauth',
]);

export const CONSENT_FIELD_LIMITS = Object.freeze({
    SCOPE: 40,
    POLICY_VERSION: 32,
    PAGE: 200,
    USER_AGENT: 180,
    LOCALE: 80,
    REFERRER: 200,
});

export const CONSENT_LOG = Object.freeze({
    RECENT_KEY: 'compliance:consent:recent',
    MAX_ENTRIES: 500,
});
