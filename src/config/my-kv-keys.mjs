/**
 * Canonical KV Key Registry for /my Path
 * 
 * Single source of truth for all KV key patterns, schema versions, TTLs, scopes, and metadata.
 * This module eliminates scattered key builders and implicit contracts.
 * 
 * Usage:
 *   const keyPath = MY_KV_KEYS.buildUserKey('user@example.com', MY_KV_KEYS.FAMILIES.CONSOLIDATED);
 *   const ttl = MY_KV_KEYS.getTTL(MY_KV_KEYS.FAMILIES.CONSOLIDATED);
 * 
 * Phases: 1-4 (all phases use this as foundation)
 */

// ============================================================================
// KEY FAMILIES: Logical grouping of KV keys by purpose
// ============================================================================

export const KV_FAMILIES = {
    // User-scoped cache (tied to email)
    AVAILABLE_SITES: 'available-sites',
    SELECTED_SITE: 'selected-site',
    CONSOLIDATED: 'latest-consolidated',       // matches cockpit-cache-constants CONSOLIDATED_SUFFIX
    AI_RESULT: 'latest-ai-result',             // matches production :latest-ai-result key
    AI_STATUS: 'ai-analysis-status',           // matches production :ai-analysis-status key
    FIRST_RUN_SEEN: 'first-run-seen',
    FIRST_RUN_BANNER_DISMISSED: 'first-run-banner-dismissed',
    PRECOMPUTE_INSIGHTS: 'precomputed-insights', // matches cockpit-cache-constants PRECOMPUTE_SUFFIX (note 'd')
    RANKED_RECOMMENDATIONS: 'ranked-recommendations', // recommendations-api short-term cache

    // Extraction/Lock coordination
    GSC_EXTRACTION_LOCK: 'gsc-extraction-lock', // variant-suffixed

    // OAuth token management
    OAUTH_TOKENS: 'oauth-tokens', // provider + tenant suffixed

    // Enrichment state tracking (Phase 4)
    ENRICHMENT_STATE: 'enrichment-state', // variant-suffixed

    // In-flight promotion (Phase 4)
    INFLIGHT_KEY: 'inflight', // variant-suffixed

    // Last-known-good snapshots (Phase 4)
    LAST_GOOD: 'last-good', // family-suffixed

    // Migration keys (Phase 3)
    MIGRATION_V2_SHADOW: '_v2:shadow',
    MIGRATION_V2_READY: '_v2:ready',

    // Tenant-scoped fallbacks (deprecated pattern, Phase 5)
    TENANT_CONSOLIDATED: 'latest-consolidated',
    TENANT_INSIGHTS_ENGINE: 'latest-insights-engine',
    TENANT_OPPORTUNITIES: 'latest-opportunities',
    TENANT_CLUSTERS: 'latest-clusters',
    TENANT_SERP_ANALYSIS: 'latest-serp-analysis',
};

// ============================================================================
// SCHEMA VERSIONS: Versioning for data format evolution
// ============================================================================

export const SCHEMA_VERSIONS = {
    AVAILABLE_SITES_V1: 'v1',
    CONSOLIDATED_V1: 'v1',
    AI_RESULT_V1: 'v1',
    PRECOMPUTE_INSIGHTS_V1: 'v1',
    ENRICHMENT_STATE_V1: 'v1',
};

// ============================================================================
// SCOPE TYPES: How keys are scoped (who has access)
// ============================================================================

export const KEY_SCOPES = {
    USER: 'user',        // email-based, per-user isolation
    TENANT: 'tenant',    // no email prefix, shared within tenant
    VARIANT: 'variant',  // user + variant-hash based
    GLOBAL: 'global',    // system-wide, no scoping
    MIGRATION: 'migration', // temporary dual-key for migration
};

// ============================================================================
// TTL POLICIES: Expected lifetime for each key family
// ============================================================================

export const KEY_TTLS = {
    // Cache (7 days = 604800 seconds)
    [KV_FAMILIES.AVAILABLE_SITES]: 7 * 24 * 60 * 60,
    [KV_FAMILIES.CONSOLIDATED]: 7 * 24 * 60 * 60,
    [KV_FAMILIES.AI_RESULT]: 7 * 24 * 60 * 60,
    [KV_FAMILIES.LAST_GOOD]: 30 * 24 * 60 * 60, // 30d for recovery
    [KV_FAMILIES.TENANT_CONSOLIDATED]: 7 * 24 * 60 * 60,

    // Short-lived state
    [KV_FAMILIES.PRECOMPUTE_INSIGHTS]: 4 * 60 * 60, // 4h
    [KV_FAMILIES.AI_STATUS]: 1 * 60 * 60, // 1h
    [KV_FAMILIES.ENRICHMENT_STATE]: 1 * 60 * 60, // 1h

    // Coordination/Locks
    [KV_FAMILIES.GSC_EXTRACTION_LOCK]: 45, // 45 seconds
    [KV_FAMILIES.INFLIGHT_KEY]: 5 * 60, // 5 minutes

    // Long-lived tokens
    [KV_FAMILIES.OAUTH_TOKENS]: 365 * 24 * 60 * 60, // 1 year

    // No TTL (manual cleanup or user action)
    [KV_FAMILIES.SELECTED_SITE]: null,
    [KV_FAMILIES.FIRST_RUN_SEEN]: null,
    [KV_FAMILIES.FIRST_RUN_BANNER_DISMISSED]: null,
};

// ============================================================================
// METADATA: Additional properties per key family
// ============================================================================

const keyMetadata = {
    [KV_FAMILIES.AVAILABLE_SITES]: {
        format: 'JSON',
        description: 'Array of user\'s connected sites from GSC',
        writers: ['user-cockpit', 'gsc-extraction'],
        readers: ['user-cockpit', 'cockpit-data-api', 'recommendations-api'],
    },
    [KV_FAMILIES.SELECTED_SITE]: {
        format: 'Raw String (URL)',
        description: 'User\'s currently selected site in dashboard',
        writers: ['user-cockpit', 'user-action'],
        readers: ['user-cockpit', 'cockpit-data-api'],
    },
    [KV_FAMILIES.CONSOLIDATED]: {
        format: 'JSON',
        description: 'Consolidated metrics/insights for selected site',
        writers: ['user-cockpit', 'enrichment-orchestrator'],
        readers: ['user-cockpit', 'cockpit-data-api', 'recommendations-api'],
    },
    [KV_FAMILIES.AI_RESULT]: {
        format: 'JSON',
        description: 'AI-generated growth plan / forecast',
        writers: ['ai-engine-integration'],
        readers: ['user-cockpit', 'cockpit-data-api'],
    },
    [KV_FAMILIES.PRECOMPUTE_INSIGHTS]: {
        format: 'JSON',
        description: 'Pre-rendered insights payload for variant (site+days)',
        writers: ['cockpit-precompute'],
        readers: ['user-cockpit', 'recommendations-api'],
    },
    [KV_FAMILIES.ENRICHMENT_STATE]: {
        format: 'JSON',
        description: 'Current enrichment state: IDLE, RUNNING, READY, DEGRADED, FAILED, STALE',
        writers: ['enrichment-state-manager'],
        readers: ['enrichment-state-manager', 'user-cockpit'],
    },
};

// ============================================================================
// KEY BUILDER FUNCTIONS
// ============================================================================

/**
 * Build a user-scoped key (tied to email)
 * Format: user:{email}:{family}
 * Examples:
 *   user:user@example.com:consolidated
 *   user:user@example.com:ai-result
 */
export function buildUserKey(email, family) {
    if (!email || !family) {
        throw new Error(`buildUserKey: email and family are required (got ${email}, ${family})`);
    }
    return `user:${email}:${family}`;
}

/**
 * Build a variant-scoped key (tied to email + variant hash)
 * Format: user:{email}:{family}:{variantHash}
 * Examples:
 *   user:user@example.com:precompute-insights:abc123hash
 *   user:user@example.com:enrichment-state:xyz789hash
 */
export function buildVariantKey(email, family, variantHash) {
    if (!email || !family || !variantHash) {
        throw new Error(`buildVariantKey: email, family, and variantHash are required`);
    }
    return `user:${email}:${family}:${variantHash}`;
}

/**
 * Build a tenant-scoped key (shared within tenant, no email)
 * Format: latest-{family}
 * Examples:
 *   latest-consolidated
 *   latest-insights-engine
 * 
 * NOTE: This pattern is deprecated and being phased out (Phase 5).
 * Prefer user-scoped keys for new code.
 */
export function buildTenantKey(family) {
    if (!family) {
        throw new Error(`buildTenantKey: family is required`);
    }
    return `latest-${family}`;
}

/**
 * Build an OAuth token key (per user + provider)
 * Format: user:{email}:oauth:{provider}:tokens
 */
export function buildOAuthKey(email, provider) {
    if (!email || !provider) {
        throw new Error(`buildOAuthKey: email and provider are required`);
    }
    return `user:${email}:oauth:${provider}:tokens`;
}

/**
 * Build an extraction lock key (per variant)
 * Format: user:{email}:gsc-extraction-lock:{variantHash}
 */
export function buildExtractionLockKey(email, variantHash) {
    if (!email || !variantHash) {
        throw new Error(`buildExtractionLockKey: email and variantHash are required`);
    }
    return buildVariantKey(email, KV_FAMILIES.GSC_EXTRACTION_LOCK, variantHash);
}

/**
 * Build a migration v2 key (Phase 3)
 * Format: user:{email}:{family}:_v2:shadow (or :_v2:ready)
 */
export function buildMigrationKey(email, family, stage = 'shadow') {
    if (!email || !family) {
        throw new Error(`buildMigrationKey: email and family are required`);
    }
    const baseKey = buildUserKey(email, family);
    return `${baseKey}:_v2:${stage}`;
}

/**
 * Build a last-good snapshot key (Phase 4)
 * Format: user:{email}:last-good:{family}
 */
export function buildLastGoodKey(email, family) {
    if (!email || !family) {
        throw new Error(`buildLastGoodKey: email and family are required`);
    }
    return `user:${email}:last-good:${family}`;
}

/**
 * Build an in-flight key (Phase 4)
 * Format: user:{email}:inflight:{variantHash}:{family}
 */
export function buildInflightKey(email, variantHash, family) {
    if (!email || !variantHash || !family) {
        throw new Error(`buildInflightKey: email, variantHash, and family are required`);
    }
    return buildVariantKey(email, KV_FAMILIES.INFLIGHT_KEY, `${variantHash}:${family}`);
}

// ============================================================================
// POLICY FUNCTIONS
// ============================================================================

/**
 * Get the expected TTL (in seconds) for a key family
 * Returns null if key has no TTL (manual cleanup or user-driven)
 */
export function getTTL(family) {
    return KEY_TTLS[family] ?? null;
}

/**
 * Get metadata about a key family
 */
export function getMetadata(family) {
    return keyMetadata[family] ?? null;
}

/**
 * Determine the scope type of a key based on its format
 */
export function inferScope(key) {
    if (!key) return KEY_SCOPES.GLOBAL;
    if (key.startsWith('user:')) {
        if (key.includes(':_v2:')) return KEY_SCOPES.MIGRATION;
        if (key.includes(':oauth:')) return KEY_SCOPES.USER;
        if (key.includes(':precomputed-insights:')) return KEY_SCOPES.VARIANT;
        if (key.includes(':gsc-extraction-lock:')) return KEY_SCOPES.VARIANT;
        if (key.includes(':enrichment-state:')) return KEY_SCOPES.VARIANT;
        if (key.includes(':inflight:')) return KEY_SCOPES.VARIANT;
        return KEY_SCOPES.USER;
    }
    if (key.startsWith('latest-')) return KEY_SCOPES.TENANT;
    return KEY_SCOPES.GLOBAL;
}

/**
 * Extract email from a user-scoped key
 * Returns null if key is not user-scoped
 */
export function extractEmailFromKey(key) {
    if (!key || !key.startsWith('user:')) return null;
    const secondColon = key.indexOf(':', 5);
    if (secondColon === -1) return null;
    return key.substring(5, secondColon);
}

/**
 * Extract family from any key
 * Returns null if unable to determine
 */
export function extractFamilyFromKey(key) {
    if (!key) return null;
    if (key.startsWith('user:')) {
        const parts = key.split(':');
        if (parts.length < 3) return null;
        // For variant keys, family is parts[2], variant is parts[3]
        // For simple user keys, family is parts[2]
        const family = parts[2];
        return family;
    }
    if (key.startsWith('latest-')) {
        return key.substring(7); // Remove 'latest-' prefix
    }
    return null;
}

// ============================================================================
// EXPORT ALL REGISTRY UTILITIES
// ============================================================================

export const MY_KV_KEYS = {
    // Enums
    FAMILIES: KV_FAMILIES,
    SCOPES: KEY_SCOPES,
    SCHEMA_VERSIONS,

    // TTL and metadata
    getTTL,
    getMetadata,

    // Builder functions
    buildUserKey,
    buildVariantKey,
    buildTenantKey,
    buildOAuthKey,
    buildExtractionLockKey,
    buildMigrationKey,
    buildLastGoodKey,
    buildInflightKey,

    // Analysis functions
    inferScope,
    extractEmailFromKey,
    extractFamilyFromKey,
};

export default MY_KV_KEYS;
