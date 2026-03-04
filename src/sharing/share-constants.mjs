/**
 * Share Constants — Configuration for the micro-share system.
 *
 * All limits, roles, scopes, expiry windows, and KV key patterns
 * for cockpit share links. Frozen for immutability.
 *
 * @module sharing/share-constants
 */

// ── Task Lifecycle Phases ──────────────────────────────────────────────
// Canonical phase values for task lifecycle state.
// Used by both client-side buildTaskContext() and server-side share-cockpit.

export const TASK_PHASES = Object.freeze({
  READY:       'ready',
  VIEWED:      'viewed',
  IN_PROGRESS: 'in-progress',
  COMPLETED:   'completed',
  DISMISSED:   'dismissed',
});

/** Map raw task status strings to canonical lifecycle phases. */
export const LIFECYCLE_PHASE_MAP = Object.freeze({
  'ready':       TASK_PHASES.READY,
  'viewed':      TASK_PHASES.VIEWED,
  'acted':       TASK_PHASES.IN_PROGRESS,
  'in-progress': TASK_PHASES.IN_PROGRESS,
  'completed':   TASK_PHASES.COMPLETED,
  'dismissed':   TASK_PHASES.DISMISSED,
});

/**
 * Resolve a raw task status to a canonical lifecycle phase.
 * @param {string} status — Raw status from ranked item or recStatusMap
 * @returns {string} — One of TASK_PHASES values
 */
export function resolveLifecyclePhase(status) {
  return LIFECYCLE_PHASE_MAP[status] || TASK_PHASES.READY;
}

// ── Share Context Schema ──────────────────────────────────────────────
// Version and type constants for the structured JSON context envelope.
// Must stay in sync between client-side (actions.mjs) and server-side (share-cockpit.mjs).

export const SHARE_CONTEXT_SCHEMA = '2.0';
export const SHARE_CONTEXT_TYPE = 'task-lifecycle-context';

// ── Share Scopes ──────────────────────────────────────────────────────
// Each scope maps to a cockpit view or subset thereof.
// Scopes can be combined: ['pulse', 'action'] = recipient sees two tabs.

export const SHARE_SCOPES = Object.freeze({
  PULSE:   'pulse',     // Weekly headline, key metrics, trend direction
  ACTION:  'action',    // Priority tasks with steps, progress tracking
  EXPLORE: 'explore',   // Full data tables, charts, keyword/page drilldowns
  AI:      'ai',        // AI-powered analysis panel
  REPORT:  'report',    // Print-optimized read-only summary (Pulse + metrics)
});

/** All valid scope values. */
export const VALID_SCOPES = Object.freeze(Object.values(SHARE_SCOPES));

// ── Share Roles ───────────────────────────────────────────────────────
// What the recipient can DO within the scoped view.

export const SHARE_ROLES = Object.freeze({
  /** See scoped data. Can't modify anything. */
  VIEWER:       'viewer',
  /** See scoped data + mark action steps as done + add progress notes. */
  COLLABORATOR: 'collaborator',
  /** All above + trigger content crawl + interact with AI tab. */
  CONTRIBUTOR:  'contributor',
});

export const VALID_ROLES = Object.freeze(Object.values(SHARE_ROLES));

/** Role hierarchy — higher index = more permissions. */
export const ROLE_HIERARCHY = Object.freeze(['viewer', 'collaborator', 'contributor']);

// ── Share Status ──────────────────────────────────────────────────────

export const SHARE_STATUS = Object.freeze({
  ACTIVE:  'active',
  PAUSED:  'paused',
  REVOKED: 'revoked',
  EXPIRED: 'expired',
});

// ── Expiry Windows ────────────────────────────────────────────────────
// Seconds-based TTLs matching the platform's TTL pattern.

export const SHARE_EXPIRY = Object.freeze({
  /** 7 days in seconds. */
  SHORT:     7 * 24 * 60 * 60,
  /** 30 days in seconds. */
  MEDIUM:    30 * 24 * 60 * 60,
  /** 90 days in seconds. */
  LONG:      90 * 24 * 60 * 60,
  /** 365 days in seconds (Pro/Agency only). */
  PERMANENT: 365 * 24 * 60 * 60,
});

/** Human-readable expiry labels keyed by seconds value. */
export const SHARE_EXPIRY_LABELS = Object.freeze({
  [SHARE_EXPIRY.SHORT]:     '7 days',
  [SHARE_EXPIRY.MEDIUM]:    '30 days',
  [SHARE_EXPIRY.LONG]:      '90 days',
  [SHARE_EXPIRY.PERMANENT]: '1 year',
});

// ── Tier Limits ───────────────────────────────────────────────────────
// How many active share links each subscription tier can maintain,
// which scopes are available, which roles, and max expiry.

export const SHARE_TIER_LIMITS = Object.freeze({
  free: Object.freeze({
    maxActiveShares:   1,
    allowedScopes:     Object.freeze(['pulse']),
    allowedRoles:      Object.freeze(['viewer']),
    maxExpirySec:      SHARE_EXPIRY.SHORT,
    brandedShares:     false,
  }),
  starter: Object.freeze({
    maxActiveShares:   3,
    allowedScopes:     Object.freeze(['pulse', 'action']),
    allowedRoles:      Object.freeze(['viewer']),
    maxExpirySec:      SHARE_EXPIRY.MEDIUM,
    brandedShares:     false,
  }),
  growth: Object.freeze({
    maxActiveShares:   10,
    allowedScopes:     Object.freeze(['pulse', 'action', 'explore', 'ai']),
    allowedRoles:      Object.freeze(['viewer', 'collaborator']),
    maxExpirySec:      SHARE_EXPIRY.LONG,
    brandedShares:     false,
  }),
  pro: Object.freeze({
    maxActiveShares:   50,
    allowedScopes:     Object.freeze(['pulse', 'action', 'explore', 'ai', 'report']),
    allowedRoles:      Object.freeze(['viewer', 'collaborator', 'contributor']),
    maxExpirySec:      SHARE_EXPIRY.PERMANENT,
    brandedShares:     true,
  }),
});

// ── KV Key Patterns ───────────────────────────────────────────────────
// All share-related KV keys. Centralized here to avoid magic strings.

export const SHARE_KV_KEYS = Object.freeze({
  /** Individual share token data. Value: ShareRecord JSON. */
  token:       (token)  => `share:${token}`,
  /** Index of all share tokens owned by a user. Value: string[] JSON. */
  byOwner:     (email)  => `shares-by-user:${email}`,
  /** Per-share access log (last N accesses). Value: AccessEntry[] JSON. */
  accessLog:   (token)  => `share-access:${token}`,
});

// ── Token Format ──────────────────────────────────────────────────────

/** Token prefix for share links (like `vk_` for API keys). */
export const SHARE_TOKEN_PREFIX = 'vs_';

/** Token byte length (32 bytes = 64 hex chars). */
export const SHARE_TOKEN_BYTES = 16;

// ── Access Tracking ───────────────────────────────────────────────────

/** Maximum access log entries stored per share link. */
export const MAX_ACCESS_LOG_ENTRIES = 50;

// ── Marketing Events ─────────────────────────────────────────────────

export const SHARE_EVENTS = Object.freeze({
  CREATED:      'share.created',
  VIEWED:       'share.viewed',
  ENGAGED:      'share.engaged',
  CTA_CLICKED:  'share.cta_clicked',
  CONVERTED:    'share.converted',
  REVOKED:      'share.revoked',
});

// ── Validation Constraints ────────────────────────────────────────────

/** Maximum label length for a share link. */
export const SHARE_LABEL_MAX_LENGTH = 100;

/** Maximum number of scopes per share link. */
export const SHARE_MAX_SCOPES = 5;

// ── Route Paths ───────────────────────────────────────────────────────

export const SHARE_ROUTES = Object.freeze({
  /** Public share view. */
  VIEW:    '/s',
  /** Share management API (user-facing). */
  API:     '/my/shares',
  /** Share action tracking (collaborator). */
  ACTION:  '/s',    // POST /s/{token}/actions/{actionId}/done
});
