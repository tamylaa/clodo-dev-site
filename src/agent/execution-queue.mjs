/**
 * Agent Execution Queue — KV-backed queue for agent-proposed actions.
 *
 * Manages the lifecycle of proposed fixes from insight detection through
 * approval, execution, and impact measurement. Each queue item tracks
 * its full history for audit and learning purposes.
 *
 * Storage layout (KV_ANALYTICS):
 *   exec:{scope}:{id}         — individual queue item (JSON)
 *   exec-index:{scope}        — array of active item IDs (JSON)
 *   exec-ledger:{scope}       — array of measured outcome summaries (JSON)
 *   exec-run:{scope}:{ts}     — orchestrator run metadata (JSON)
 */

import { TTL } from '../config/ttl.mjs';
import {
    EXECUTION_STATUS,
    QUEUE_KV_PREFIX,
    QUEUE_LIMITS,
    TERMINAL_STATUSES,
    ACTIVE_STATUSES,
    isTerminalStatus,
    isActionableStatus,
} from '../config/agent-execution-constants.mjs';
import { createLogger } from '../platform/logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';

const log = createLogger({ service: SERVICE_NAMES.AGENT_QUEUE, component: 'execution-queue' });

// ── KV key builders ──────────────────────────────────────────────────────

function _safeScope(scope = 'default') {
    return String(scope || 'default')
        .toLowerCase()
        .replace(/[^a-z0-9:@._-]/g, '_');
}

function _itemKey(scope, id) {
    return `${QUEUE_KV_PREFIX.ITEM}:${_safeScope(scope)}:${id}`;
}

function _indexKey(scope) {
    return `${QUEUE_KV_PREFIX.INDEX}:${_safeScope(scope)}`;
}

function _ledgerKey(scope) {
    return `${QUEUE_KV_PREFIX.LEDGER}:${_safeScope(scope)}`;
}

function _runKey(scope, timestamp) {
    return `${QUEUE_KV_PREFIX.RUN}:${_safeScope(scope)}:${timestamp}`;
}

// ── ID generation ────────────────────────────────────────────────────────

function _generateId() {
    const ts = Date.now().toString(36);
    const rand = Math.random().toString(36).slice(2, 8);
    return `${ts}-${rand}`;
}

// ── Queue item factory ───────────────────────────────────────────────────

/**
 * Creates a new queue item from an insight + auto-fix pair.
 *
 * @param {object} params
 * @param {string} params.scope — tenant/user scope (e.g. email or siteId)
 * @param {string} params.agentAction — the agentAction string from the detector
 * @param {string} params.title — human-readable action title
 * @param {string} params.description — what the fix does
 * @param {object} params.fix — the auto-fix payload (JSON-LD, checklist, etc.)
 * @param {string} params.insightType — the detector type that triggered this
 * @param {string} params.severity — insight severity
 * @param {number} [params.projectedImpact] — estimated monthly click gain
 * @param {string} params.riskLevel — from RISK_LEVEL enum
 * @param {string} params.origin — from EXECUTION_ORIGIN enum
 * @param {string[]} [params.affectedPages] — URLs that will be changed
 * @param {string[]} [params.affectedKeywords] — keywords involved
 * @returns {object} queue item
 */
export function createQueueItem({
    scope,
    agentAction,
    title,
    description,
    fix,
    insightType,
    severity,
    projectedImpact = 0,
    riskLevel,
    origin,
    affectedPages = [],
    affectedKeywords = [],
}) {
    const now = Date.now();
    return {
        id: _generateId(),
        scope: _safeScope(scope),
        status: EXECUTION_STATUS.PROPOSED,
        agentAction,
        title,
        description,
        fix,
        insightType,
        severity,
        projectedImpact,
        riskLevel,
        origin,
        affectedPages: affectedPages.slice(0, 20),
        affectedKeywords: affectedKeywords.slice(0, 20),
        rollbackId: null,
        contractId: null,
        outcome: null,
        timeline: [{ status: EXECUTION_STATUS.PROPOSED, at: now }],
        createdAt: now,
        updatedAt: now,
        expiresAt: now + QUEUE_LIMITS.STALE_AFTER_DAYS * 86400 * 1000,
    };
}

// ── Core queue operations ────────────────────────────────────────────────

/**
 * Enqueue a new item. Enforces active-item limits and dedup.
 *
 * @param {object} kv — KV_ANALYTICS binding
 * @param {object} item — queue item from createQueueItem()
 * @returns {{ success: boolean, item?: object, reason?: string }}
 */
export async function enqueue(kv, item) {
    const index = await _getIndex(kv, item.scope);

    if (index.length >= QUEUE_LIMITS.MAX_ACTIVE_ITEMS) {
        return { success: false, reason: 'limit_reached' };
    }

    // Dedup: don't re-propose the same agentAction within the window
    const existing = await _findByAgentAction(kv, item.scope, index, item.agentAction);
    if (existing && !isTerminalStatus(existing.status)) {
        return { success: false, reason: 'duplicate' };
    }

    await kv.put(_itemKey(item.scope, item.id), JSON.stringify(item), {
        expirationTtl: TTL.EXECUTION_QUEUE_ITEM,
    });

    index.push(item.id);
    await _putIndex(kv, item.scope, index);

    log.info(`Enqueued: ${item.id} [${item.agentAction}] for ${item.scope}`);
    return { success: true, item };
}

/**
 * Transition a queue item to a new status with validation.
 */
export async function transitionStatus(kv, scope, itemId, newStatus, meta = {}) {
    const item = await getItem(kv, scope, itemId);
    if (!item) {
        return { success: false, reason: 'not_found' };
    }

    if (isTerminalStatus(item.status)) {
        return { success: false, reason: 'already_terminal' };
    }

    const now = Date.now();
    item.status = newStatus;
    item.updatedAt = now;
    item.timeline.push({ status: newStatus, at: now, ...meta });

    if (meta.rollbackId) {
        item.rollbackId = meta.rollbackId;
    }
    if (meta.contractId) {
        item.contractId = meta.contractId;
    }
    if (meta.outcome) {
        item.outcome = meta.outcome;
    }

    await kv.put(_itemKey(scope, itemId), JSON.stringify(item), {
        expirationTtl: TTL.EXECUTION_QUEUE_ITEM,
    });

    // Remove from active index if terminal
    if (isTerminalStatus(newStatus)) {
        await _removeFromIndex(kv, scope, itemId);

        // If measured with outcome, append to ledger
        if (newStatus === EXECUTION_STATUS.MEASURED && item.outcome) {
            await _appendToLedger(kv, scope, {
                id: item.id,
                title: item.title,
                agentAction: item.agentAction,
                insightType: item.insightType,
                outcome: item.outcome,
                projectedImpact: item.projectedImpact,
                completedAt: now,
            });
        }
    }

    log.info(`Transitioned ${itemId}: → ${newStatus}`);
    return { success: true, item };
}

/**
 * Get a single queue item.
 */
export async function getItem(kv, scope, itemId) {
    const raw = await kv.get(_itemKey(_safeScope(scope), itemId), 'json');
    return raw || null;
}

/**
 * List all active (non-terminal) queue items for a scope.
 */
export async function listActive(kv, scope) {
    const index = await _getIndex(kv, _safeScope(scope));
    const items = await Promise.all(index.map((id) => getItem(kv, scope, id)));
    return items.filter(Boolean);
}

/**
 * List items pending user approval.
 */
export async function listPendingApproval(kv, scope) {
    const active = await listActive(kv, scope);
    return active.filter((item) => item.status === EXECUTION_STATUS.PENDING_APPROVAL);
}

/**
 * List items currently in flight (approved/executing/completed).
 */
export async function listInFlight(kv, scope) {
    const active = await listActive(kv, scope);
    return active.filter((item) =>
        [
            EXECUTION_STATUS.AUTO_APPROVED,
            EXECUTION_STATUS.APPROVED,
            EXECUTION_STATUS.EXECUTING,
            EXECUTION_STATUS.COMPLETED,
        ].includes(item.status)
    );
}

/**
 * Get the wins ledger — measured outcomes sorted by most recent.
 */
export async function getLedger(kv, scope) {
    const raw = await kv.get(_ledgerKey(_safeScope(scope)), 'json');
    return raw || [];
}

/**
 * Compute cumulative impact from the wins ledger.
 */
export function computeCumulativeImpact(ledger) {
    let totalClicks = 0;
    let positiveCount = 0;
    let neutralCount = 0;
    let negativeCount = 0;

    for (const entry of ledger) {
        if (entry.outcome?.classification === 'positive') {
            positiveCount++;
            totalClicks += entry.outcome?.actualDelta ?? 0;
        } else if (entry.outcome?.classification === 'neutral') {
            neutralCount++;
            totalClicks += entry.outcome?.actualDelta ?? 0;
        } else {
            negativeCount++;
        }
    }

    return {
        totalEntries: ledger.length,
        positiveCount,
        neutralCount,
        negativeCount,
        totalClicksGained: totalClicks,
        successRate: ledger.length > 0 ? positiveCount / ledger.length : 0,
    };
}

/**
 * Expire stale items that have been pending too long.
 */
export async function expireStaleItems(kv, scope) {
    const active = await listActive(kv, scope);
    const now = Date.now();
    let expired = 0;

    for (const item of active) {
        if (now > item.expiresAt && isActionableStatus(item.status)) {
            await transitionStatus(kv, scope, item.id, EXECUTION_STATUS.EXPIRED, {
                reason: 'stale',
            });
            expired++;
        }
    }

    return { expired };
}

/**
 * Record an orchestrator run for audit.
 */
export async function recordRun(kv, scope, runData) {
    const ts = Date.now();
    await kv.put(_runKey(_safeScope(scope), ts), JSON.stringify({ ...runData, ts }), {
        expirationTtl: TTL.EXECUTION_RUN,
    });
}

// ── Internal helpers ─────────────────────────────────────────────────────

async function _getIndex(kv, scope) {
    const raw = await kv.get(_indexKey(_safeScope(scope)), 'json');
    return Array.isArray(raw) ? raw : [];
}

async function _putIndex(kv, scope, index) {
    await kv.put(_indexKey(_safeScope(scope)), JSON.stringify(index), {
        expirationTtl: TTL.EXECUTION_INDEX,
    });
}

async function _removeFromIndex(kv, scope, itemId) {
    const index = await _getIndex(kv, scope);
    const filtered = index.filter((id) => id !== itemId);
    await _putIndex(kv, scope, filtered);
}

async function _findByAgentAction(kv, scope, index, agentAction) {
    for (const id of index) {
        const item = await getItem(kv, scope, id);
        if (item && item.agentAction === agentAction) {
            return item;
        }
    }
    return null;
}

async function _appendToLedger(kv, scope, entry) {
    const ledger = await getLedger(kv, scope);
    ledger.unshift(entry);

    // Keep ledger bounded
    const trimmed = ledger.slice(0, 200);

    await kv.put(_ledgerKey(_safeScope(scope)), JSON.stringify(trimmed), {
        expirationTtl: TTL.EXECUTION_LEDGER,
    });
}
