/**
 * Enrichment Step Registry — Declarative step definitions
 *
 * Each enrichment step is a self-describing unit with:
 *   - id         — unique identifier (matches KV key pattern)
 *   - label      — human-readable name
 *   - depends    — IDs of steps that must complete first
 *   - reads      — KV keys this step reads
 *   - writes     — KV keys this step writes
 *   - cost       — 'light' | 'medium' | 'heavy' | 'external'
 *   - requiresAPI — which external APIs are needed (if any)
 *   - run()      — async executor fn(ctx) → result
 *
 * Steps are pure data objects. The workflow runner resolves the DAG
 * and executes steps in dependency order, parallelizing independent
 * branches.
 *
 * @module workflows/step-registry
 */

import { TTL } from '../config/ttl.mjs';

// ═══════════════════════════════════════════════════════════════════
// STEP SHAPE
// ═══════════════════════════════════════════════════════════════════

/**
 * @typedef {'light'|'medium'|'heavy'|'external'} StepCost
 */

/**
 * @typedef {Object} EnrichmentStep
 * @property {string} id               - Unique step ID
 * @property {string} label            - Human-readable label
 * @property {string[]} depends        - IDs of prerequisite steps
 * @property {string[]} reads          - KV keys this step needs to read
 * @property {string[]} writes         - KV keys this step writes
 * @property {StepCost} cost           - Execution cost classification
 * @property {string[]} requiresAPI    - External API names needed ('gsc', 'ai-engine', 'pagespeed', etc.)
 * @property {string[]} [softDepends]  - Steps to wait for IF they're in the same workflow (not transitively resolved)
 * @property {(ctx: StepContext) => Promise<*>} run - Executor function
 */

/**
 * @typedef {Object} StepContext
 * @property {Object} env               - Cloudflare environment bindings
 * @property {Object|null} tenant       - TenantContext for multi-tenant scoping
 * @property {Object} results           - Map of step-id → result from completed steps
 * @property {Object|null} consolidated - Consolidated data (set after 'consolidate' step)
 * @property {Object} params            - Workflow-level parameters (contacts, flags, etc.)
 * @property {Object|null} customerConfig - Site-specific configuration
 * @property {Function} kvGet           - Tenant-scoped KV_ANALYTICS get
 * @property {Function} kvPut           - Tenant-scoped KV_ANALYTICS put
 * @property {Function} historyGet      - Tenant-scoped KV_HISTORY get
 * @property {Function} historyPut      - Tenant-scoped KV_HISTORY put
 * @property {Function} historyList     - Tenant-scoped KV_HISTORY list
 */


// ═══════════════════════════════════════════════════════════════════
// STEP DEFINITIONS
// ═══════════════════════════════════════════════════════════════════

/** @type {EnrichmentStep[]} */
const STEPS = [

  // ── Extraction & Consolidation ─────────────────────────────────

  {
    id: 'extract',
    label: 'Data Extraction',
    depends: [],
    reads: [],
    writes: [],
    cost: 'external',
    requiresAPI: ['gsc', 'bing', 'cloudflare'],
    run: async (ctx) => {
      const orch = await _getOrchestrator(ctx);
      return orch.runExtraction(ctx.params);
    },
  },

  {
    id: 'extract-quick',
    label: 'Quick Extraction',
    depends: [],
    reads: [],
    writes: [],
    cost: 'external',
    requiresAPI: ['gsc', 'bing', 'cloudflare'],
    run: async (ctx) => {
      const orch = await _getOrchestrator(ctx);
      return orch.runQuickExtraction(ctx.params);
    },
  },

  {
    id: 'consolidate',
    label: 'Data Consolidation',
    depends: [],
    softDepends: ['extract', 'extract-quick'],  // Wait for extraction IF present in the same workflow
    reads: [],
    writes: ['latest-consolidated'],
    cost: 'light',
    requiresAPI: [],
    run: async (ctx) => {
      const orch = await _getOrchestrator(ctx);
      // Use extraction result from whichever extraction step ran
      const extractResult = ctx.results['extract'] || ctx.results['extract-quick'];
      if (!extractResult) {
        // Fallback: read existing consolidated data from KV
        return await ctx.kvGet('latest-consolidated', 'json') || {};
      }
      const consolidated = await orch.runConsolidation(extractResult);
      // Persist to KV so downstream workflows (analysis-only) can pick it up
      try {
        await ctx.kvPut('latest-consolidated', JSON.stringify(consolidated), { expirationTtl: TTL.CONSOLIDATED_DATA });
      } catch (err) {
        console.warn('[Consolidate] Failed to store consolidated data to KV:', err.message);
      }
      return consolidated;
    },
  },

  // ── Core Analysis ──────────────────────────────────────────────

  {
    id: 'deep-analysis',
    label: 'Deep Analysis (clusters, opportunities, trends)',
    depends: ['consolidate'],
    reads: [],
    writes: ['latest-consolidated', 'latest-clusters', 'latest-opportunities', 'latest-trends'],
    cost: 'heavy',
    requiresAPI: ['ai-engine'],
    run: async (ctx) => {
      const orch = await _getOrchestrator(ctx);
      return orch.runDeepAnalysis(ctx.consolidated);
    },
  },

  {
    id: 'anomaly-detection',
    label: 'Anomaly Detection',
    depends: ['consolidate'],
    reads: ['previous-consolidated'],
    writes: ['latest-anomalies', 'previous-consolidated'],
    cost: 'medium',
    requiresAPI: ['ai-engine'],
    run: async (ctx) => {
      const orch = await _getOrchestrator(ctx);
      return orch.runAnomalyDetection(ctx.consolidated);
    },
  },

  {
    id: 'predictive-analysis',
    label: 'Predictive Analysis (traffic forecasts)',
    depends: ['consolidate'],
    reads: [],
    writes: ['latest-predictions'],
    cost: 'medium',
    requiresAPI: [],
    run: async (ctx) => {
      const orch = await _getOrchestrator(ctx);
      return orch.runPredictiveAnalysis();
    },
  },

  // ── Competitive Intelligence ───────────────────────────────────

  {
    id: 'intent-classification',
    label: 'Search Intent Classification',
    depends: ['consolidate'],
    reads: [],
    writes: ['latest-intent-analysis'],
    cost: 'medium',
    requiresAPI: ['ai-engine'],
    run: async (ctx) => {
      const orch = await _getOrchestrator(ctx);
      return orch.runIntentClassification(ctx.consolidated);
    },
  },

  {
    id: 'serp-analysis',
    label: 'SERP Competitor Analysis',
    depends: ['consolidate', 'intent-classification'],
    reads: [],
    writes: ['latest-serp-analysis'],
    cost: 'external',
    requiresAPI: ['serp'],
    run: async (ctx) => {
      const orch = await _getOrchestrator(ctx);
      return orch.runSERPAnalysis(ctx.consolidated, ctx.results['intent-classification']);
    },
  },

  {
    id: 'indexing-inspection',
    label: 'Indexing Status (URL Inspection API)',
    depends: ['consolidate'],
    reads: [],
    writes: [],
    cost: 'external',
    requiresAPI: ['gsc-inspection'],
    run: async (ctx) => {
      const orch = await _getOrchestrator(ctx);
      return orch.runIndexingInspection(ctx.consolidated);
    },
  },

  // ── Technical / Performance ────────────────────────────────────

  {
    id: 'pagespeed-audit',
    label: 'PageSpeed Insights (Core Web Vitals)',
    depends: ['consolidate'],
    reads: [],
    writes: ['latest-pagespeed', 'pagespeed-history'],
    cost: 'external',
    requiresAPI: ['pagespeed'],
    run: async (ctx) => {
      const orch = await _getOrchestrator(ctx);
      return orch.runPageSpeedAudit(ctx.consolidated);
    },
  },

  {
    id: 'backlink-analysis',
    label: 'Backlink Profile Analysis',
    depends: ['consolidate'],
    reads: [],
    writes: ['latest-backlinks', 'backlink-trends'],
    cost: 'external',
    requiresAPI: ['ahrefs'],
    run: async (ctx) => {
      const orch = await _getOrchestrator(ctx);
      return orch.runBacklinkAnalysis(ctx.consolidated);
    },
  },

  // ── AI Recommendations ─────────────────────────────────────────

  {
    id: 'ai-recommendations',
    label: 'AI Recommendation Generation',
    depends: ['deep-analysis'],
    reads: ['latest-pagespeed', 'latest-content-audit'],
    writes: ['latest-ai-result', 'recommendations:batch-*'],
    cost: 'external',
    requiresAPI: ['ai-engine'],
    run: async (ctx) => {
      const orch = await _getOrchestrator(ctx);
      return orch.runAnalysis(
        ctx.consolidated,
        ctx.results['predictive-analysis'] || null,
        ctx.results['deep-analysis'] || null,
        {
          indexing: ctx.results['indexing-inspection'] || null,
          anomalies: ctx.results['anomaly-detection'] || null,
          intentAnalysis: ctx.results['intent-classification'] || null,
          serpAnalysis: ctx.results['serp-analysis'] || null,
          pageSpeed: ctx.results['pagespeed-audit'] || null,
          backlinks: ctx.results['backlink-analysis'] || null,
        }
      );
    },
  },

  // ── Content Intelligence ───────────────────────────────────────

  {
    id: 'content-briefs',
    label: 'Content Brief Generation',
    depends: ['deep-analysis'],
    reads: ['latest-content-audit'],
    writes: ['latest-content-briefs'],
    cost: 'medium',
    requiresAPI: [],
    run: async (ctx) => {
      const orch = await _getOrchestrator(ctx);
      return orch.runContentBriefGeneration(
        ctx.consolidated,
        ctx.results['deep-analysis'] || null,
        ctx.results['intent-classification'] || null,
        ctx.results['serp-analysis'] || null
      );
    },
  },

  {
    id: 'content-rewrites',
    label: 'AI Content Rewrites',
    depends: ['consolidate'],
    reads: ['latest-content-audit'],
    writes: ['latest-content-rewrites'],
    cost: 'external',
    requiresAPI: ['ai-engine'],
    run: async (ctx) => {
      const orch = await _getOrchestrator(ctx);
      return orch.runContentRewrites(ctx.consolidated);
    },
  },

  // ── Feedback & Tracking ────────────────────────────────────────

  {
    id: 'improvement-tracking',
    label: 'Improvement Tracking',
    depends: ['consolidate'],
    reads: [],
    writes: [],
    cost: 'light',
    requiresAPI: [],
    run: async (ctx) => {
      const orch = await _getOrchestrator(ctx);
      const extractResult = ctx.results['extract'] || ctx.results['extract-quick'] || null;
      return orch.runImprovementTracking(extractResult, ctx.consolidated);
    },
  },

  {
    id: 'feedback-loop',
    label: 'Feedback Loop (impact → learning)',
    depends: ['consolidate'],
    reads: [],
    writes: ['improvement-patterns'],
    cost: 'medium',
    requiresAPI: [],
    run: async (ctx) => {
      const orch = await _getOrchestrator(ctx);
      return orch.runFeedbackLoop(ctx.consolidated);
    },
  },

  {
    id: 'notifications',
    label: 'Send Notifications',
    depends: ['ai-recommendations'],
    reads: [],
    writes: [],
    cost: 'external',
    requiresAPI: ['email', 'slack', 'whatsapp'],
    run: async (ctx) => {
      const orch = await _getOrchestrator(ctx);
      return orch.runNotifications(
        ctx.results['ai-recommendations'],
        ctx.consolidated,
        ctx.params.contacts
      );
    },
  },
];


// ═══════════════════════════════════════════════════════════════════
// REGISTRY API
// ═══════════════════════════════════════════════════════════════════

/** Map of step-id → step definition */
const _stepMap = new Map(STEPS.map(s => [s.id, s]));

/**
 * Get all registered step definitions.
 * @returns {EnrichmentStep[]}
 */
export function getAllSteps() {
  return [...STEPS];
}

/**
 * Get a step by ID.
 * @param {string} id
 * @returns {EnrichmentStep|undefined}
 */
export function getStep(id) {
  return _stepMap.get(id);
}

/**
 * Get all step IDs.
 * @returns {string[]}
 */
export function getStepIds() {
  return STEPS.map(s => s.id);
}

/**
 * Get the direct dependencies of a step.
 * @param {string} id
 * @returns {string[]}
 */
export function getDependencies(id) {
  return _stepMap.get(id)?.depends || [];
}

/**
 * Resolve the full transitive dependency set for a list of step IDs.
 * Returns a topologically sorted list of ALL steps needed (including
 * the requested ones and all their transitive dependencies).
 *
 * @param {string[]} requestedStepIds
 * @returns {string[]} Topologically sorted step IDs
 */
export function resolveSteps(requestedStepIds) {
  const visited = new Set();
  const order = [];

  function visit(id) {
    if (visited.has(id)) {return;}
    const step = _stepMap.get(id);
    if (!step) {return;} // Skip unknown steps
    visited.add(id);
    for (const dep of step.depends) {
      visit(dep);
    }
    order.push(id);
  }

  for (const id of requestedStepIds) {
    visit(id);
  }
  return order;
}

/**
 * Given a set of step IDs, return groups that can be executed in parallel.
 * Each group contains steps whose dependencies are all satisfied by
 * previous groups.
 *
 * @param {string[]} stepIds - Topologically sorted step IDs
 * @returns {string[][]} Array of parallel execution groups
 */
export function computeParallelGroups(stepIds) {
  const stepSet = new Set(stepIds);
  const completed = new Set();
  const groups = [];

  while (completed.size < stepIds.length) {
    const group = [];
    for (const id of stepIds) {
      if (completed.has(id)) {continue;}
      const step = _stepMap.get(id);
      if (!step) { completed.add(id); continue; }
      // Check hard deps
      const depsReady = step.depends.every(dep => !stepSet.has(dep) || completed.has(dep));
      if (!depsReady) {continue;}
      // Check soft deps: if the soft-dep step is in this workflow, treat it like a hard dep
      const softDeps = step.softDepends || [];
      const softReady = softDeps.every(dep => !stepSet.has(dep) || completed.has(dep));
      if (!softReady) {continue;}
      group.push(id);
    }
    if (group.length === 0) {break;} // Avoid infinite loop on circular deps
    for (const id of group) {completed.add(id);}
    groups.push(group);
  }

  return groups;
}


// ═══════════════════════════════════════════════════════════════════
// INTERNAL HELPERS
// ═══════════════════════════════════════════════════════════════════

/**
 * Lazily get an AnalyticsOrchestrator instance from the step context.
 * Re-uses the cached instance on ctx._orchestrator.
 *
 * @param {StepContext} ctx
 * @returns {Promise<import('../ai/analytics-orchestrator.mjs').AnalyticsOrchestrator>}
 */
async function _getOrchestrator(ctx) {
  if (ctx._orchestrator) {return ctx._orchestrator;}
  const { AnalyticsOrchestrator } = await import('../ai/analytics-orchestrator.mjs');
  ctx._orchestrator = new AnalyticsOrchestrator(ctx.env, ctx.customerConfig, ctx.tenant);
  return ctx._orchestrator;
}

