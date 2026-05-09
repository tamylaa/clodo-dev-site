/**
 * Authority Decision Log
 *
 * Persists authority contract decision records to KV for operational audit,
 * observability, and governance forensics.
 *
 * KV key:  gov:decisions:{yyyy-mm-dd}
 * Value:   JSON array of decision records (capped at MAX_PER_DAY)
 * TTL:     8 days
 *
 * Each record contains sufficient context to understand what was evaluated,
 * what the enforcement outcome was, and which tenant/source was involved.
 *
 * This is intentionally KV-only for Phase 1.  A D1 migration for a durable
 * `governance_decisions` table (migration 0022) backs a dual-write path so
 * every decision is persisted to both KV (fast ephemeral) and D1 (durable).
 */

import { generateDecisionId } from './authority-contract.mjs';

const MAX_PER_DAY = 500;
const TTL_SECONDS = 8 * 86400;

// Lazy import so that environments without D1 (test, KV-only workers) are unaffected.
let _persistGovernanceDecision;
async function _getD1Writer() {
    if (!_persistGovernanceDecision) {
        const mod = await import('./governance-decisions-store.mjs');
        _persistGovernanceDecision = mod.persistGovernanceDecision;
    }
    return _persistGovernanceDecision;
}

/**
 * Build a loggable decision record from an `evaluateAuthorityContract` result.
 *
 * @param {object} decision - Return value of evaluateAuthorityContract().
 * @param {string} [source] - Human label for the call site ('backfill_sweep', 'enrichment_emit', 'tracking_ingress', etc.)
 * @returns {object}
 */
export function buildDecisionRecord(decision = {}, source = 'unknown') {
    const fallbackDecisionId = decision.decisionId || generateDecisionId();
    return {
        // Always persist a traceable decisionId, even for observed gaps with no contract.
        decisionId: decision.contract?.decisionId || fallbackDecisionId,
        ts: new Date().toISOString(),
        source,
        allowed: decision.allowed,
        enforcement: decision.enforcement,
        mode: decision.mode,
        reason: decision.reason || null,
        actorTenantId: decision.contract?.actorTenantId || null,
        targetTenantId: decision.contract?.targetTenantId || null,
        authorityMode: decision.contract?.authorityMode || null,
        policyVersion: decision.contract?.policyVersion || null,
        consentMode: decision.contract?.consentMode || null,
        errors: decision.validation?.errors || [],
    };
}

/**
 * Append a decision record to the daily KV bucket.
 * Non-fatal — any KV failure is caught and logged to console only.
 *
 * @param {object} env - Worker env with KV_ANALYTICS.
 * @param {object} decision - Return value of evaluateAuthorityContract().
 * @param {string} [source] - Call-site label.
 */
export async function logAuthorityDecision(env, decision, source = 'unknown') {
    if (!env?.KV_ANALYTICS) return;

    const record = buildDecisionRecord(decision, source);
    const dateKey = new Date().toISOString().slice(0, 10);
    const kvKey = `gov:decisions:${dateKey}`;

    try {
        const existing = await env.KV_ANALYTICS.get(kvKey, 'json').catch(() => null);
        const records = Array.isArray(existing) ? existing : [];
        records.push(record);
        const capped = records.length > MAX_PER_DAY ? records.slice(-MAX_PER_DAY) : records;
        await env.KV_ANALYTICS.put(kvKey, JSON.stringify(capped), {
            expirationTtl: TTL_SECONDS,
        });
    } catch (err) {
        // Non-fatal — governance log failure must not disrupt outbound pipeline.
        console.warn('[DecisionLog] Failed to persist authority decision:', err?.message);
    }

    // Dual-write to D1 for durable, queryable governance history (non-fatal).
    if (env?.DB && record.decisionId) {
        try {
            const persist = await _getD1Writer();
            await persist(env, record);
        } catch (err) {
            console.warn('[DecisionLog] D1 dual-write failed:', err?.message);
        }
    }
}

/**
 * Retrieve decision records for a given date (defaults to today).
 * Returns an empty array when the key does not exist or on error.
 *
 * @param {object} env
 * @param {string} [date] - ISO date string (yyyy-mm-dd). Defaults to today.
 * @returns {Promise<object[]>}
 */
export async function getDecisionLog(env, date) {
    if (!env?.KV_ANALYTICS) return [];
    const dateKey = date || new Date().toISOString().slice(0, 10);
    try {
        const data = await env.KV_ANALYTICS.get(`gov:decisions:${dateKey}`, 'json');
        return Array.isArray(data) ? data : [];
    } catch {
        return [];
    }
}

/**
 * Summarise decision log records for admin observability.
 * Returns aggregate counts by enforcement outcome.
 *
 * @param {object[]} records
 * @returns {{ total: number, passed: number, observed_violation: number, blocked: number, bypassed: number, sources: Record<string,number> }}
 */
export function summarizeDecisionLog(records = []) {
    const summary = { total: records.length, passed: 0, observed_violation: 0, blocked: 0, bypassed: 0, sources: {} };
    for (const r of records) {
        const e = r.enforcement || 'unknown';
        if (e === 'passed') summary.passed++;
        else if (e === 'observed_violation') summary.observed_violation++;
        else if (e === 'blocked') summary.blocked++;
        else if (e === 'bypassed') summary.bypassed++;
        summary.sources[r.source] = (summary.sources[r.source] || 0) + 1;
    }
    return summary;
}

/**
 * Backfill missing decision IDs in historical KV buckets and optionally dual-write to D1.
 *
 * @param {object} env
 * @param {{ daysBack?: number, dryRun?: boolean, persistD1?: boolean }} [options]
 * @returns {Promise<{ scannedKeys:number, scannedRecords:number, patchedRecords:number, d1Persisted:number, dryRun:boolean }>} 
 */
export async function backfillAuthorityDecisionIds(env, options = {}) {
    if (!env?.KV_ANALYTICS) {
        return {
            scannedKeys: 0,
            scannedRecords: 0,
            patchedRecords: 0,
            d1Persisted: 0,
            dryRun: !!options.dryRun,
        };
    }

    const daysBack = Math.max(1, Math.min(Number(options.daysBack) || 8, 90));
    const dryRun = !!options.dryRun;
    const persistD1 = options.persistD1 !== false;

    let scannedKeys = 0;
    let scannedRecords = 0;
    let patchedRecords = 0;
    let d1Persisted = 0;

    const today = new Date();

    for (let offset = 0; offset < daysBack; offset++) {
        const d = new Date(today);
        d.setUTCDate(today.getUTCDate() - offset);
        const dateKey = d.toISOString().slice(0, 10);
        const kvKey = `gov:decisions:${dateKey}`;

        let records;
        try {
            const raw = await env.KV_ANALYTICS.get(kvKey, 'json');
            records = Array.isArray(raw) ? raw : null;
        } catch {
            records = null;
        }
        if (!records || records.length === 0) {
            continue;
        }

        scannedKeys++;
        scannedRecords += records.length;

        let changed = false;
        for (const r of records) {
            if (!r.decisionId) {
                r.decisionId = generateDecisionId();
                changed = true;
                patchedRecords++;
            }
        }

        if (changed && !dryRun) {
            try {
                await env.KV_ANALYTICS.put(kvKey, JSON.stringify(records), {
                    expirationTtl: TTL_SECONDS,
                });
            } catch (err) {
                console.warn('[DecisionLog] Backfill KV write failed:', err?.message);
            }
        }

        if (persistD1 && env?.DB) {
            try {
                const persist = await _getD1Writer();
                for (const r of records) {
                    if (!r.decisionId) continue;
                    await persist(env, r);
                    d1Persisted++;
                }
            } catch (err) {
                console.warn('[DecisionLog] Backfill D1 persist failed:', err?.message);
            }
        }
    }

    return { scannedKeys, scannedRecords, patchedRecords, d1Persisted, dryRun };
}
