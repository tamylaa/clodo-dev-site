/**
 * Governance Decisions Store
 *
 * D1-backed persistent store for governance decision records.
 * Complements the ephemeral KV daily-bucket log with durable, queryable storage
 * suitable for long-term operator forensics and compliance reporting.
 *
 * Table: governance_decisions (created by migration 0022)
 *
 * All writes are non-fatal — a D1 failure must never disrupt the outbound pipeline.
 * Reads return empty arrays on any error.
 */

/**
 * Persist a single decision record to D1.
 * No-ops when DB is unavailable or the record has no decisionId.
 *
 * @param {object} env - Worker env with DB.
 * @param {object} record - Output of buildDecisionRecord().
 * @returns {Promise<void>}
 */
export async function persistGovernanceDecision(env, record) {
    if (!env?.DB || !record?.decisionId) return;

    try {
        await env.DB.prepare(
            `INSERT OR IGNORE INTO governance_decisions
         (id, ts, source, allowed, enforcement, mode, reason,
          actor_tenant_id, target_tenant_id, authority_mode,
          policy_version, consent_mode, errors)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
            .bind(
                record.decisionId,
                record.ts,
                record.source || 'unknown',
                record.allowed ? 1 : 0,
                record.enforcement || 'unknown',
                record.mode || 'observe',
                record.reason ?? null,
                record.actorTenantId ?? null,
                record.targetTenantId ?? null,
                record.authorityMode ?? null,
                record.policyVersion ?? null,
                record.consentMode ?? null,
                Array.isArray(record.errors) ? JSON.stringify(record.errors) : null
            )
            .run();
    } catch (err) {
        // Non-fatal — D1 failure must not disrupt the outbound pipeline.
        console.warn('[GovernanceStore] Failed to persist governance decision:', err?.message);
    }
}

/**
 * Query recent governance decisions with optional filters.
 *
 * @param {object} env - Worker env with DB.
 * @param {object} [opts]
 * @param {string} [opts.source]       - Filter by source label.
 * @param {string} [opts.enforcement]  - Filter by enforcement outcome.
 * @param {string} [opts.actorTenantId] - Filter by actor tenant.
 * @param {string} [opts.decisionId]   - Filter by decision id.
 * @param {string} [opts.since]        - ISO lower bound (inclusive).
 * @param {string} [opts.until]        - ISO upper bound (inclusive date or timestamp).
 * @param {number} [opts.limit]        - Max rows to return (default 100, max 500).
 * @returns {Promise<object[]>}
 */
export async function queryGovernanceDecisions(env, opts = {}) {
    if (!env?.DB) return [];

    const { source, enforcement, actorTenantId, decisionId, since, until, limit = 100 } = opts;
    const cap = Math.min(Number(limit) || 100, 500);

    const clauses = [];
    const params = [];

    if (source) {
        clauses.push('source = ?');
        params.push(source);
    }
    if (enforcement) {
        clauses.push('enforcement = ?');
        params.push(enforcement);
    }
    if (actorTenantId) {
        clauses.push('actor_tenant_id = ?');
        params.push(actorTenantId);
    }
    if (decisionId) {
        clauses.push('id = ?');
        params.push(decisionId);
    }
    if (since) {
        clauses.push('ts >= ?');
        params.push(since);
    }
    if (until) {
        const untilIso = until.includes('T') ? until : `${until}T23:59:59.999Z`;
        clauses.push('ts <= ?');
        params.push(untilIso);
    }

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    params.push(cap);

    try {
        const { results } = await env.DB.prepare(
            `SELECT id, ts, source, allowed, enforcement, mode, reason,
              actor_tenant_id, target_tenant_id, authority_mode,
              policy_version, consent_mode, errors
         FROM governance_decisions
         ${where}
         ORDER BY ts DESC
         LIMIT ?`
        )
            .bind(...params)
            .all();

        return (results || []).map(_normalizeRow);
    } catch (err) {
        console.warn('[GovernanceStore] Failed to query governance decisions:', err?.message);
        return [];
    }
}

/**
 * Summarize governance decisions from D1 for a given date range.
 *
 * @param {object} env
 * @param {object} [opts]
 * @param {string} [opts.since] - ISO-8601 date string lower bound (inclusive).
 * @param {string} [opts.until] - ISO-8601 date string upper bound (inclusive).
 * @returns {Promise<{total:number, passed:number, observed_violation:number, blocked:number, bypassed:number, sources:object}>}
 */
export async function summarizeGovernanceDecisions(env, opts = {}) {
    if (!env?.DB) return _emptySummary();

    const { since, until } = opts;
    const clauses = [];
    const params = [];

    if (since) {
        clauses.push('ts >= ?');
        params.push(since);
    }
    if (until) {
        clauses.push('ts <= ?');
        params.push(`${until}T23:59:59.999Z`);
    }

    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

    try {
        const { results } = await env.DB.prepare(
            `SELECT enforcement, source, COUNT(*) AS cnt
         FROM governance_decisions
         ${where}
         GROUP BY enforcement, source`
        )
            .bind(...params)
            .all();

        const summary = _emptySummary();
        for (const row of results || []) {
            summary.total += row.cnt;
            const e = row.enforcement || 'unknown';
            if (e === 'passed') summary.passed += row.cnt;
            else if (e === 'observed_violation') summary.observed_violation += row.cnt;
            else if (e === 'blocked') summary.blocked += row.cnt;
            else if (e === 'bypassed') summary.bypassed += row.cnt;
            summary.sources[row.source] = (summary.sources[row.source] || 0) + row.cnt;
        }
        return summary;
    } catch (err) {
        console.warn('[GovernanceStore] Failed to summarize governance decisions:', err?.message);
        return _emptySummary();
    }
}

// ── Private helpers ───────────────────────────────────────────────────

function _normalizeRow(row) {
    return {
        decisionId: row.id,
        ts: row.ts,
        source: row.source,
        allowed: row.allowed === 1,
        enforcement: row.enforcement,
        mode: row.mode,
        reason: row.reason ?? null,
        actorTenantId: row.actor_tenant_id ?? null,
        targetTenantId: row.target_tenant_id ?? null,
        authorityMode: row.authority_mode ?? null,
        policyVersion: row.policy_version ?? null,
        consentMode: row.consent_mode ?? null,
        errors: _parseErrors(row.errors),
    };
}

function _parseErrors(raw) {
    if (!raw) return [];
    try {
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function _emptySummary() {
    return { total: 0, passed: 0, observed_violation: 0, blocked: 0, bypassed: 0, sources: {} };
}
