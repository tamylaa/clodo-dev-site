/**
 * Workflow Profiles — Predefined step compositions
 *
 * Each profile is a named list of step IDs that defines which
 * enrichment modules to run. The workflow runner resolves
 * transitive dependencies automatically.
 *
 * Profiles encode the "what" — the runner handles the "how."
 *
 * @module workflows/profiles
 */

// ═══════════════════════════════════════════════════════════════════
// PROFILE SHAPE
// ═══════════════════════════════════════════════════════════════════

/**
 * @typedef {Object} WorkflowProfile
 * @property {string} id             - Unique profile name
 * @property {string} label          - Human-readable description
 * @property {string[]} steps        - Step IDs to execute (dependencies auto-resolved)
 * @property {Object} [options]      - Profile-specific options
 * @property {boolean} [options.parallelize=true]  - Allow parallel execution
 * @property {boolean} [options.continueOnError=true] - Continue after step failure
 * @property {number} [options.timeoutMs=120000] - Max total execution time
 */

// ═══════════════════════════════════════════════════════════════════
// PREDEFINED PROFILES
// ═══════════════════════════════════════════════════════════════════

/** @type {Record<string, WorkflowProfile>} */
const PROFILES = {
  // ── Full admin cron pipeline — everything ──────────────────────
  'full-analytics': {
    id: 'full-analytics',
    label: 'Full Analytics Pipeline (admin cron)',
    steps: [
      'extract',
      'consolidate',
      'deep-analysis',
      'predictive-analysis',
      'anomaly-detection',
      'indexing-inspection',
      'intent-classification',
      'serp-analysis',
      'pagespeed-audit',
      'backlink-analysis',
      'ai-recommendations',
      'content-briefs',
      'content-rewrites',
      'improvement-tracking',
      'feedback-loop',
      'notifications',
    ],
    options: {
      parallelize: true,
      continueOnError: true,
      timeoutMs: 180000, // 3 minutes
    },
  },

  // ── Quick analysis — fast GSC refresh + core analysis ──────────
  'quick-analysis': {
    id: 'quick-analysis',
    label: 'Quick Analysis (extract + fast enrichments)',
    steps: [
      'extract-quick',
      'consolidate',
      'deep-analysis',
      'predictive-analysis',
      'anomaly-detection',
      'intent-classification',
      'serp-analysis',
      'indexing-inspection',
      'pagespeed-audit',
      'backlink-analysis',
      'ai-recommendations',
      'improvement-tracking',
      // Phase C7: impact-tracker must run on every refresh so scheduled
      // measurements + check-ins stay in sync with the latest consolidated
      // data. Previously only the admin `full-analytics` cron ran this;
      // user-triggered refreshes silently skipped feedback-loop, leaving
      // impact records stale and "check in" notifications unsent.
      'feedback-loop',
      'notifications',
    ],
    options: {
      parallelize: true,
      continueOnError: true,
      timeoutMs: 120000, // 2 minutes (more steps)
    },
  },

  // ── Refresh only — fastest possible data update ────────────────
  'refresh-only': {
    id: 'refresh-only',
    label: 'Refresh Only (extract + consolidate)',
    steps: ['extract-quick', 'consolidate'],
    options: {
      parallelize: false,
      continueOnError: false,
      timeoutMs: 55000, // 55 seconds (extraction ~25s + consolidation ~10s + buffer)
    },
  },

  // ── Analysis only — works on cached data (no extraction) ───────
  'analysis-only': {
    id: 'analysis-only',
    label: 'Analysis Only (from cached consolidated data)',
    steps: [
      'consolidate', // Will load from KV since no extract step
      'deep-analysis',
      'predictive-analysis',
      'anomaly-detection',
      'intent-classification',
      'serp-analysis',
      'indexing-inspection',
      'pagespeed-audit',
      'backlink-analysis',
      'ai-recommendations',
      'improvement-tracking',
    ],
    options: {
      parallelize: true,
      continueOnError: true,
      timeoutMs: 120000,
    },
  },

  // ── User-light — enrichments a user OAuth pipeline can afford ──
  // No external API calls beyond GSC. Designed for waitUntil budget.
  'user-enrichment': {
    id: 'user-enrichment',
    label: 'User Enrichment (lightweight, no external APIs)',
    steps: [
      'consolidate',
      'deep-analysis',
      'anomaly-detection',
      'intent-classification',
      'improvement-tracking',
    ],
    options: {
      parallelize: true,
      continueOnError: true,
      timeoutMs: 45000,
    },
  },

  // ── Intelligence-only — just the competitive intel steps ────────
  intelligence: {
    id: 'intelligence',
    label: 'Competitive Intelligence Module',
    steps: [
      'consolidate',
      'intent-classification',
      'serp-analysis',
      'indexing-inspection',
      'pagespeed-audit',
      'backlink-analysis',
    ],
    options: {
      parallelize: true,
      continueOnError: true,
      timeoutMs: 90000,
    },
  },

  // ── Content pipeline — content audit + AI rewrites + briefs ────
  content: {
    id: 'content',
    label: 'Content Intelligence Pipeline',
    steps: [
      'consolidate',
      'deep-analysis',
      'intent-classification',
      'serp-analysis',
      'content-briefs',
      'content-rewrites',
    ],
    options: {
      parallelize: true,
      continueOnError: true,
      timeoutMs: 90000,
    },
  },
};

// ═══════════════════════════════════════════════════════════════════
// PROFILE API
// ═══════════════════════════════════════════════════════════════════

/**
 * Get a predefined workflow profile by name.
 * @param {string} name
 * @returns {WorkflowProfile|undefined}
 */
export function getProfile(name) {
  return PROFILES[name];
}

/**
 * Get all available profile names.
 * @returns {string[]}
 */
export function getProfileNames() {
  return Object.keys(PROFILES);
}

/**
 * List all profiles with their metadata (no step details).
 * @returns {Array<{id: string, label: string, stepCount: number}>}
 */
export function listProfiles() {
  return Object.values(PROFILES).map((p) => ({
    id: p.id,
    label: p.label,
    stepCount: p.steps.length,
  }));
}

/**
 * Create a custom profile from a list of step IDs.
 *
 * @param {string} id - Profile ID
 * @param {string[]} stepIds - Step IDs to include
 * @param {Object} [options] - Optional overrides
 * @returns {WorkflowProfile}
 */
export function createCustomProfile(id, stepIds, options = {}) {
  return {
    id,
    label: options.label || `Custom profile: ${id}`,
    steps: [...stepIds],
    options: {
      parallelize: true,
      continueOnError: true,
      timeoutMs: 120000,
      ...options,
    },
  };
}
