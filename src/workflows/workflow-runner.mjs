/**
 * Workflow Runner — Executes enrichment workflows
 *
 * Given a profile (or custom step list), the runner:
 *   1. Resolves transitive dependencies into a full step list
 *   2. Groups independent steps for parallel execution
 *   3. Builds a shared StepContext with tenant-scoped KV helpers
 *   4. Executes groups sequentially, steps within a group in parallel
 *   5. Tracks timing, errors, and step results
 *   6. Returns a WorkflowResult with full execution trace
 *
 * Error strategy: by default, a step failure logs the error and
 * continues (other steps may still succeed). The failed step's
 * result slot is set to `null` so dependents can fallback gracefully.
 *
 * @module workflows/workflow-runner
 */

import { getStep, resolveSteps, computeParallelGroups } from './step-registry.mjs';
import { getProfile } from './profiles.mjs';
import {
  evaluateAutomationPolicy,
  isAutomationPolicyGateEnabled,
  resolveAutomationPolicySiteId,
} from '../platform/automation-policy.mjs';


// ═══════════════════════════════════════════════════════════════════
// RESULT SHAPE
// ═══════════════════════════════════════════════════════════════════

/**
 * @typedef {Object} StepResult
 * @property {string} id           - Step ID
 * @property {'success'|'error'|'skipped'|'not-reached'} status
 * @property {number} durationMs   - Execution time
 * @property {*} data              - Step return value (null on error)
 * @property {string|null} error   - Error message if failed
 */

/**
 * @typedef {Object} WorkflowResult
 * @property {string} profileId        - Which profile was executed
 * @property {'success'|'partial'|'error'} status
 * @property {number} totalDurationMs  - Total wall-clock time
 * @property {StepResult[]} steps      - Per-step results
 * @property {Object} data             - Map of step-id → result data
 * @property {string[]} errors         - All error messages
 * @property {Object|null} consolidated - Consolidated data (for downstream use)
 */


// ═══════════════════════════════════════════════════════════════════
// RUNNER
// ═══════════════════════════════════════════════════════════════════

/**
 * Execute a workflow by profile name or custom options.
 *
 * @param {string|Object} profileOrOptions
 *   - string: predefined profile name ('full-analytics', 'quick-analysis', etc.)
 *   - object: { steps: string[], options?: {...} }
 * @param {Object} runContext
 * @param {Object} runContext.env          - Cloudflare environment bindings
 * @param {Object|null} [runContext.tenant]  - TenantContext for multi-tenant scoping
 * @param {Object} [runContext.params={}]    - Workflow params (contacts, flags)
 * @param {Object|null} [runContext.customerConfig] - Site-specific configuration
 * @returns {Promise<WorkflowResult>}
 */
export async function executeWorkflow(profileOrOptions, runContext) {
  const startTime = Date.now();
  const { env, tenant = null, params = {}, customerConfig = null } = runContext;

  // ── Resolve profile ─────────────────────────────────────────────
  let profileId, requestedSteps, options;

  if (typeof profileOrOptions === 'string') {
    const profile = getProfile(profileOrOptions);
    if (!profile) {
      return _errorResult(profileOrOptions, startTime, `Unknown profile: ${profileOrOptions}`);
    }
    profileId = profile.id;
    requestedSteps = profile.steps;
    options = profile.options || {};
  } else {
    profileId = profileOrOptions.id || 'custom';
    requestedSteps = profileOrOptions.steps || [];
    options = profileOrOptions.options || {};
  }

  const {
    parallelize = true,
    continueOnError = true,
    timeoutMs = 120000,
  } = options;

  // Optional central policy gate (FF_AUTOMATION_POLICY_GATE).
  // Additive behavior: when disabled, workflow execution is unchanged.
  if (isAutomationPolicyGateEnabled(env) && runContext?.skipPolicyGate !== true) {
    const siteId = resolveAutomationPolicySiteId({
      tenant,
      env,
      explicitSiteId: params?.siteId,
    });
    const decision = await evaluateAutomationPolicy(env, {
      siteId,
      workflow: profileId,
      actionType: 'workflow',
      metadata: { source: 'workflow-runner' },
    });

    if (!decision.allowed) {
      const totalDurationMs = Date.now() - startTime;
      return {
        profileId,
        status: 'error',
        totalDurationMs,
        steps: [],
        data: {
          policy: {
            decisionId: decision.decisionId,
            reason: decision.reason,
            siteId: decision.siteId,
            allowed: false,
          },
        },
        errors: [`automation-policy:${decision.reason}`],
        consolidated: null,
      };
    }
  }

  // ── Resolve dependencies → topological order ────────────────────
  const resolvedIds = resolveSteps(requestedSteps);
  const groups = parallelize
    ? computeParallelGroups(resolvedIds)
    : resolvedIds.map(id => [id]); // Sequential fallback

  // ── Build shared step context ───────────────────────────────────
  const ctx = _buildContext(env, tenant, params, customerConfig);

  // Allow caller to pre-seed the orchestrator (avoids re-creation)
  if (runContext._orchestrator) {
    ctx._orchestrator = runContext._orchestrator;
  }

  // ── Execute ─────────────────────────────────────────────────────
  /** @type {StepResult[]} */
  const stepResults = [];
  const errors = [];
  let aborted = false;

  // Flatten all step IDs for tracking (so unstarted ones get recorded)
  const allStepIds = groups.flat();
  /** @type {Set<string>} */
  const executedStepIds = new Set();

  for (const group of groups) {
    if (aborted) { break; }

    // Check timeout
    if (Date.now() - startTime > timeoutMs) {
      const msg = `Workflow timeout after ${timeoutMs}ms`;
      console.error(`[WorkflowRunner] ${msg}`);
      errors.push(msg);
      // Mark current group as skipped
      for (const id of group) {
        stepResults.push({ id, status: 'skipped', durationMs: 0, data: null, error: msg });
        executedStepIds.add(id);
      }
      break;
    }

    // Execute all steps in this group in parallel
    const groupPromises = group.map(async (stepId) => {
      const step = getStep(stepId);
      if (!step) {
        return { id: stepId, status: 'skipped', durationMs: 0, data: null, error: `Unknown step: ${stepId}` };
      }

      // Check if dependencies have all succeeded or are available
      const depsMet = step.depends.every(dep => {
        // Dependency met if: (a) not in our resolved list (external), or (b) completed
        return !resolvedIds.includes(dep) || ctx.results[dep] !== undefined;
      });
      // Also check soft dependencies (only enforced when present in this workflow)
      const softDeps = step.softDepends || [];
      const softMet = softDeps.every(dep => {
        return !resolvedIds.includes(dep) || ctx.results[dep] !== undefined;
      });

      if (!depsMet || !softMet) {
        return { id: stepId, status: 'skipped', durationMs: 0, data: null, error: 'Dependencies not met' };
      }

      const stepStart = Date.now();
      try {
        const result = await step.run(ctx);

        // Store result for downstream steps
        ctx.results[stepId] = result;

        // If this is the consolidation step, make consolidated data available
        if (stepId === 'consolidate') {
          ctx.consolidated = result;
        }

        return { id: stepId, status: 'success', durationMs: Date.now() - stepStart, data: result, error: null };
      } catch (err) {
        const errMsg = err?.message || String(err);
        console.error(`[WorkflowRunner] Step "${stepId}" failed: ${errMsg}`);
        ctx.results[stepId] = null; // Null result so dependents can fallback
        return { id: stepId, status: 'error', durationMs: Date.now() - stepStart, data: null, error: errMsg };
      }
    });

    const groupResults = await Promise.all(groupPromises);
    stepResults.push(...groupResults);
    for (const r of groupResults) { executedStepIds.add(r.id); }

    // Check for fatal errors (abort if not continueOnError)
    const groupErrors = groupResults.filter(r => r.status === 'error');
    if (groupErrors.length > 0) {
      errors.push(...groupErrors.map(r => `${r.id}: ${r.error}`));
      if (!continueOnError) {
        aborted = true;
      }
    }
  }

  // ── Mark any steps that were never reached ────────────────────────
  for (const stepId of allStepIds) {
    if (!executedStepIds.has(stepId)) {
      stepResults.push({
        id: stepId,
        status: 'not-reached',
        durationMs: 0,
        data: null,
        error: 'Workflow ended before this step was reached',
      });
    }
  }
  // ── Build result ────────────────────────────────────────────────
  const totalDurationMs = Date.now() - startTime;
  const successes = stepResults.filter(r => r.status === 'success').length;
  const failures = stepResults.filter(r => r.status === 'error').length;
  const notReached = stepResults.filter(r => r.status === 'not-reached').length;

  let status = 'success';
  if (failures > 0 && successes > 0) { status = 'partial'; }
  if (failures > 0 && successes === 0) { status = 'error'; }
  if (notReached > 0 && status === 'success') { status = 'partial'; }

  return {
    profileId,
    status,
    totalDurationMs,
    steps: stepResults,
    data: { ...ctx.results },
    errors,
    consolidated: ctx.consolidated,
  };
}


// ═══════════════════════════════════════════════════════════════════
// CONVENIENCE: Run a single step in isolation
// ═══════════════════════════════════════════════════════════════════

/**
 * Execute a single enrichment step (with dependency resolution).
 *
 * @param {string} stepId
 * @param {Object} runContext - Same as executeWorkflow
 * @param {Object} [preloadedResults={}] - Pre-populated step results (e.g. consolidated data)
 * @returns {Promise<StepResult>}
 */
export async function executeSingleStep(stepId, runContext, preloadedResults = {}) {
  const result = await executeWorkflow(
    { id: `single:${stepId}`, steps: [stepId], options: { parallelize: false, continueOnError: false } },
    { ...runContext, _preloadedResults: preloadedResults }
  );

  return result.steps.find(s => s.id === stepId) || {
    id: stepId, status: 'error', durationMs: 0, data: null, error: 'Step not found in results',
  };
}


// ═══════════════════════════════════════════════════════════════════
// INTERNAL HELPERS
// ═══════════════════════════════════════════════════════════════════

/**
 * Build the shared StepContext with tenant-scoped KV helpers.
 *
 * @param {Object} env
 * @param {Object|null} tenant
 * @param {Object} params
 * @param {Object|null} customerConfig
 * @returns {import('./step-registry.mjs').StepContext}
 */
function _buildContext(env, tenant, params, customerConfig) {
  return {
    env,
    tenant,
    params: params || {},
    customerConfig,
    results: {},
    consolidated: null,
    _orchestrator: null,  // Lazily populated by step-registry._getOrchestrator

    // Tenant-scoped KV helpers
    kvGet: tenant
      ? (key, type) => tenant.kvGet(key, type)
      : (key, type) => env.KV_ANALYTICS.get(key, type),

    kvPut: tenant
      ? (key, val, opts) => tenant.kvPut(key, val, opts)
      : (key, val, opts) => env.KV_ANALYTICS.put(key, val, opts),

    historyGet: tenant
      ? (key, type) => tenant.historyGet(key, type)
      : (key, type) => env.KV_HISTORY.get(key, type),

    historyPut: tenant
      ? (key, val, opts) => tenant.historyPut(key, val, opts)
      : (key, val, opts) => env.KV_HISTORY.put(key, val, opts),

    historyList: tenant
      ? (opts) => tenant.historyList(opts)
      : (opts) => env.KV_HISTORY.list(opts),
  };
}

/**
 * Create an error result when the workflow can't even start.
 */
function _errorResult(profileId, startTime, errorMsg) {
  return {
    profileId,
    status: 'error',
    totalDurationMs: Date.now() - startTime,
    steps: [],
    data: {},
    errors: [errorMsg],
    consolidated: null,
  };
}

