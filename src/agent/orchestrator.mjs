/**
 * Agent Orchestrator — connects insight detection to execution.
 *
 * This is the "missing middle" that turns the existing pipes into an
 * automated system:
 *
 *   Insights Engine → Auto-Fix Generator → Policy Gate → Queue →
 *   Execute (with rollback) → Action Contract → Impact Measurement
 *
 * Called from the analytics orchestrator cron (Phase 5) or on demand
 * via the admin API.
 */

import {
    EXECUTION_STATUS,
    EXECUTION_ORIGIN,
    APPROVAL_MODE,
    RISK_LEVEL,
    AGENT_ACTION_RISK_MAP,
    QUEUE_LIMITS,
} from '../config/agent-execution-constants.mjs';
import { TTL } from '../config/ttl.mjs';
import { createLogger } from '../platform/logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';
import {
    createQueueItem,
    enqueue,
    transitionStatus,
    listActive,
    listInFlight,
    expireStaleItems,
    recordRun,
} from './execution-queue.mjs';

const log = createLogger({
    service: SERVICE_NAMES.AGENT_ORCHESTRATOR,
    component: 'orchestrator',
});

// ── Risk classification ──────────────────────────────────────────────────

/**
 * Classify the risk level of an agentAction string.
 * Matches on prefix — first match wins.
 */
export function classifyRisk(agentAction) {
    if (!agentAction) {
        return RISK_LEVEL.MEDIUM;
    }
    const action = String(agentAction).toLowerCase();
    for (const [prefix, level] of Object.entries(AGENT_ACTION_RISK_MAP)) {
        if (action.startsWith(prefix.toLowerCase())) {
            return level;
        }
    }
    return RISK_LEVEL.MEDIUM;
}

/**
 * Determine whether an item can be auto-approved given the approval mode
 * and the item's risk level.
 */
export function canAutoApprove(approvalMode, riskLevel) {
    if (approvalMode === APPROVAL_MODE.FULL_AUTO) {
        return true;
    }
    if (approvalMode === APPROVAL_MODE.SEMI_AUTO && riskLevel === RISK_LEVEL.LOW) {
        return true;
    }
    return false;
}

// ── Insight → Queue Item conversion ──────────────────────────────────────

/**
 * Convert insights with agentAction fields into queue items with auto-fixes.
 *
 * @param {object[]} insights — from insights engine
 * @param {function} generateAutoFix — from auto-fix-generator.mjs
 * @param {object} context — { scope, siteUrl, siteName }
 * @returns {object[]} queue items ready for enqueue()
 */
export function insightsToQueueItems(insights, generateAutoFix, context) {
    const items = [];

    for (const insight of insights) {
        if (!insight.agentAction) {
            continue;
        }

        const fix = generateAutoFix(insight, context);
        if (!fix || fix.warning) {
            continue;
        }

        const riskLevel = classifyRisk(insight.agentAction);

        const item = createQueueItem({
            scope: context.scope,
            agentAction: insight.agentAction,
            title: insight.title || insight.suggestedAction || insight.agentAction,
            description: insight.description || insight.suggestedAction || '',
            fix,
            insightType: insight.type,
            severity: insight.severity,
            projectedImpact: insight.projectedImpact || 0,
            riskLevel,
            origin: EXECUTION_ORIGIN.INSIGHTS_ENGINE,
            affectedPages: insight.data?.affectedPages || insight.data?.pages?.map((p) => p.page) || [],
            affectedKeywords:
                insight.data?.affectedKeywords || insight.data?.queries?.map((q) => q.query) || [],
        });

        items.push(item);
    }

    return items;
}

// ── Policy evaluation wrapper ────────────────────────────────────────────

/**
 * Evaluate automation policy for a proposed action.
 * Returns { allowed, approvalMode, reason }.
 *
 * Wraps the existing automation-policy module with graceful fallback.
 */
async function _evaluatePolicy(env, scope, agentAction) {
    try {
        const { evaluateAutomationPolicy, getAutomationPolicy } =
            await import('../platform/automation-policy.mjs');

        const policy = await getAutomationPolicy(env, {
            siteId: scope,
            createIfMissing: false,
        });

        if (!policy || !policy.enabled) {
            return {
                allowed: true,
                approvalMode: APPROVAL_MODE.MANUAL,
                reason: 'policy_not_configured',
            };
        }

        const decision = await evaluateAutomationPolicy(env, {
            siteId: scope,
            workflow: 'agent_execution',
            actionType: agentAction,
        });

        return {
            allowed: decision.allowed,
            approvalMode: policy.approvalMode || APPROVAL_MODE.MANUAL,
            reason: decision.reason,
        };
    } catch (err) {
        log.warn('Policy evaluation failed, defaulting to manual approval:', err.message);
        return {
            allowed: true,
            approvalMode: APPROVAL_MODE.MANUAL,
            reason: 'policy_error_fallback',
        };
    }
}

// ── Execute an approved action ───────────────────────────────────────────

/**
 * Execute an approved queue item:
 *   1. Create rollback snapshot
 *   2. Mark as EXECUTING
 *   3. Record the apply via action tracker
 *   4. Create action contract for measurement
 *   5. Mark as COMPLETED
 *
 * The actual site mutation is recorded but not performed — the consumer
 * (CMS integration, Shopify app, etc.) reads the fix payload and applies it.
 */
export async function executeItem(env, kv, scope, item) {
    try {
        // 1. Create rollback snapshot
        const { snapshotBeforeApply } = await import('../ai/auto-apply-rollback.mjs');
        const rollbackId = await snapshotBeforeApply(kv, {
            recommendationId: item.id,
            shopId: scope,
            field: item.agentAction,
            previousValue: null,
            newValue: item.fix,
            metadata: {
                insightType: item.insightType,
                origin: item.origin,
                riskLevel: item.riskLevel,
            },
        });

        // 2. Mark as EXECUTING
        await transitionStatus(kv, scope, item.id, EXECUTION_STATUS.EXECUTING, {
            rollbackId,
        });

        // 3. Record in action tracker
        try {
            const { createActionTracker } = await import('../ai/action-tracker.mjs');
            const tracker = createActionTracker(env);
            await tracker.trackActionTaken(item.id, {
                type: 'agent_auto_execute',
                description: item.title,
                agentAction: item.agentAction,
            });
        } catch (trackerErr) {
            log.warn('Action tracker recording failed (non-critical):', trackerErr.message);
        }

        // 4. Create action contract for measurement
        let contractId = null;
        try {
            const { ActionContractEngine } = await import('../ai/action-contract.mjs');
            const contractEngine = new ActionContractEngine(env, { tenant: { siteId: scope } });
            const contract = await contractEngine.createContract({
                actionId: item.id,
                hypothesis: `${item.title} will improve ${item.severity === 'critical' || item.severity === 'high' ? 'clicks' : 'impressions'}`,
                kpi: item.severity === 'critical' || item.severity === 'high' ? 'clicks' : 'impressions',
                targetDelta: Math.max(1, Math.round(item.projectedImpact * 0.5)),
                windowDays: 14,
            });
            contractId = contract?.id || null;
        } catch (contractErr) {
            log.warn('Contract creation failed (non-critical):', contractErr.message);
        }

        // 5. Emit platform event for downstream consumers (Shopify app, etc.)
        try {
            const { emitPlatformEvent } = await import('../platform/event-bus.mjs');
            await emitPlatformEvent(env, 'agent.action.executed', {
                itemId: item.id,
                agentAction: item.agentAction,
                title: item.title,
                scope,
                riskLevel: item.riskLevel,
                fix: item.fix,
                rollbackId,
                contractId,
            }, { siteId: scope });
        } catch (eventErr) {
            log.warn('Event emission failed (non-critical):', eventErr.message);
        }

        // 6. Mark as COMPLETED
        await transitionStatus(kv, scope, item.id, EXECUTION_STATUS.COMPLETED, {
            rollbackId,
            contractId,
        });

        return { success: true, rollbackId, contractId };
    } catch (err) {
        log.error(`Execution failed for ${item.id}:`, err);
        await transitionStatus(kv, scope, item.id, EXECUTION_STATUS.FAILED, {
            error: err.message,
        });
        return { success: false, error: err.message };
    }
}

// ── Main orchestrator run ────────────────────────────────────────────────

/**
 * Run the full orchestration cycle:
 *
 *   1. Load latest insights
 *   2. Filter to those with agentAction
 *   3. Generate auto-fixes
 *   4. Evaluate policy for each
 *   5. Auto-approve or queue for approval
 *   6. Execute auto-approved items
 *   7. Expire stale items
 *   8. Record run metadata
 *
 * @param {object} env — Cloudflare env bindings
 * @param {object} options
 * @param {string} options.scope — tenant scope (email or siteId)
 * @param {object} [options.insights] — pre-loaded insights (skip KV read)
 * @param {string} [options.siteUrl] — site URL for context
 * @param {string} [options.siteName] — site name for context
 * @returns {object} run summary
 */
export async function runOrchestrator(env, { scope, insights, siteUrl, siteName }) {
    const kv = env.KV_ANALYTICS;
    const runStart = Date.now();

    const summary = {
        proposed: 0,
        autoApproved: 0,
        pendingApproval: 0,
        policyDenied: 0,
        executed: 0,
        failed: 0,
        skippedDuplicate: 0,
        skippedNoFix: 0,
        expired: 0,
        durationMs: 0,
    };

    try {
        // 1. Load insights if not provided
        let insightData = insights;
        if (!insightData) {
            const raw = await kv.get(`user:${scope}:latest-insights-engine`, 'json');
            insightData = raw?.insights || [];
        }

        // 2. Filter to agent-actionable
        const actionable = insightData.filter((i) => i.agentAction);
        if (actionable.length === 0) {
            log.info(`No actionable insights for ${scope}`);
            await recordRun(kv, scope, { ...summary, durationMs: Date.now() - runStart });
            return summary;
        }

        // 3. Generate auto-fixes
        const { generateAutoFix } = await import('../insights/auto-fix-generator.mjs');
        const context = { scope, siteUrl: siteUrl || '', siteName: siteName || '' };
        const queueItems = insightsToQueueItems(actionable, generateAutoFix, context);
        summary.skippedNoFix = actionable.length - queueItems.length;

        // 4–6. Process each item through policy gate and enqueue
        const itemsToProcess = queueItems.slice(0, QUEUE_LIMITS.MAX_ITEMS_PER_RUN);

        for (const item of itemsToProcess) {
            // Enqueue (handles dedup + limits)
            const enqueueResult = await enqueue(kv, item);
            if (!enqueueResult.success) {
                if (enqueueResult.reason === 'duplicate') {
                    summary.skippedDuplicate++;
                }
                continue;
            }

            summary.proposed++;

            // Evaluate policy
            const policy = await _evaluatePolicy(env, scope, item.agentAction);

            if (!policy.allowed) {
                await transitionStatus(kv, scope, item.id, EXECUTION_STATUS.POLICY_DENIED, {
                    reason: policy.reason,
                });
                summary.policyDenied++;
                continue;
            }

            // Determine approval path
            const riskLevel = classifyRisk(item.agentAction);
            if (canAutoApprove(policy.approvalMode, riskLevel)) {
                await transitionStatus(kv, scope, item.id, EXECUTION_STATUS.AUTO_APPROVED);
                summary.autoApproved++;

                // Execute immediately
                const result = await executeItem(env, kv, scope, item);
                if (result.success) {
                    summary.executed++;
                } else {
                    summary.failed++;
                }
            } else {
                await transitionStatus(kv, scope, item.id, EXECUTION_STATUS.PENDING_APPROVAL);
                summary.pendingApproval++;
            }
        }

        // 7. Expire stale items
        const expiry = await expireStaleItems(kv, scope);
        summary.expired = expiry.expired;

        // 8. Record run metadata
        summary.durationMs = Date.now() - runStart;
        await recordRun(kv, scope, summary);

        log.info(
            `Orchestrator run for ${scope}: ` +
            `${summary.proposed} proposed, ${summary.autoApproved} auto-approved, ` +
            `${summary.pendingApproval} pending, ${summary.executed} executed, ` +
            `${summary.expired} expired (${summary.durationMs}ms)`
        );

        return summary;
    } catch (err) {
        log.error('Orchestrator run failed:', err);
        summary.durationMs = Date.now() - runStart;
        await recordRun(kv, scope, { ...summary, error: err.message });
        return summary;
    }
}

/**
 * Approve a pending item and optionally execute it.
 *
 * @param {object} env
 * @param {object} kv — KV_ANALYTICS
 * @param {string} scope
 * @param {string} itemId
 * @param {object} [options]
 * @param {boolean} [options.autoExecute=true] — execute immediately after approval
 * @returns {{ success: boolean, item?: object, execution?: object }}
 */
export async function approveItem(env, kv, scope, itemId, { autoExecute = true } = {}) {
    const result = await transitionStatus(kv, scope, itemId, EXECUTION_STATUS.APPROVED, {
        approvedBy: 'user',
    });
    if (!result.success) {
        return result;
    }

    if (autoExecute) {
        const execution = await executeItem(env, kv, scope, result.item);
        return { success: true, item: result.item, execution };
    }

    return { success: true, item: result.item };
}

/**
 * Reject a pending item.
 */
export async function rejectItem(kv, scope, itemId, reason = '') {
    return transitionStatus(kv, scope, itemId, EXECUTION_STATUS.REJECTED, {
        reason,
        rejectedBy: 'user',
    });
}

/**
 * Rollback an executed item.
 */
export async function rollbackItem(env, kv, scope, itemId) {
    const item = await import('./execution-queue.mjs').then((m) => m.getItem(kv, scope, itemId));
    if (!item || !item.rollbackId) {
        return { success: false, reason: 'no_rollback_available' };
    }

    try {
        const { executeRollback } = await import('../ai/auto-apply-rollback.mjs');
        const rollbackResult = await executeRollback(kv, item.rollbackId, async () => {
            // Consumer-side rollback — the CMS integration reads this
        });

        if (rollbackResult.success) {
            await transitionStatus(kv, scope, itemId, EXECUTION_STATUS.ROLLED_BACK, {
                rollbackId: item.rollbackId,
            });
        }

        return rollbackResult;
    } catch (err) {
        log.error(`Rollback failed for ${itemId}:`, err);
        return { success: false, error: err.message };
    }
}
