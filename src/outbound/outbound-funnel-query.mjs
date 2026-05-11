/**
 * Outbound Funnel Query — per-tenant prospect funnel counts and config.
 *
 * Pure data layer. No routing or rendering.
 * Called by:
 *   src/api/user-outbound-handler.mjs  (GET /my/outbound/summary)
 *   src/api/user-settings-handler.mjs  (to pre-load card data into settings page)
 *
 * @module outbound/outbound-funnel-query
 */

import { PROSPECT_STATUS } from '../config/outbound-constants.mjs';

// ── Funnel counts ──────────────────────────────────────────────────────

/**
 * Returns per-tenant funnel counts and global pool availability.
 *
 * Architecture:
 *   lead_sources  — global prospect pool (site_id = NULL). Pool-level statuses:
 *                   new | enriched | qualified.
 *   lead_claims   — tenant earmarks. Tenant-level statuses:
 *                   reserved | sent | engaged | converted | rejected.
 *
 * Pre-opt-in anchor: tenants see global pool qualified count before they claim
 * anything, so the value proposition is visible before commitment.
 *
 * Post-claim funnel: counts flow through lead_claims scoped to this tenant.
 *
 * @param {D1Database} db
 * @param {string} siteId
 * @returns {Promise<{
 *   pool_qualified: number,
 *   discovered: number,
 *   qualified: number,
 *   sent: number,
 *   engaged: number,
 *   converted: number
 * }>}
 */
export async function getOutboundFunnelCounts(db, siteId) {
    const [poolRow, claimRows] = await Promise.all([
        // Global pool: how many qualified prospects are available to any tenant
        db.prepare(
            `SELECT COUNT(*) AS cnt FROM lead_sources WHERE status = 'qualified' AND site_id IS NULL`
        ).first(),
        // Tenant funnel: counts via earmarks only
        db.prepare(
            `SELECT lc.status AS claim_status, COUNT(*) AS count
             FROM lead_claims lc
             WHERE lc.site_id = ?
             GROUP BY lc.status`
        ).bind(siteId).all(),
    ]);

    const claims = Object.fromEntries(
        (claimRows?.results ?? []).map((r) => [r.claim_status, r.count])
    );

    return {
        pool_qualified: poolRow?.cnt ?? 0,
        discovered: (claims['reserved'] ?? 0),
        qualified: (claims['reserved'] ?? 0),   // reserved claims are by definition qualified (pool pre-filters)
        sent: claims['sent'] ?? 0,
        engaged: claims['engaged'] ?? 0,
        converted: claims['converted'] ?? 0,
    };
}

// ── Tenant outbound config ─────────────────────────────────────────────

/**
 * Returns the tenant's outbound config row. Returns defaults if no row exists.
 *
 * @param {D1Database} db
 * @param {string} siteId
 * @returns {Promise<{ status: string, discovery_mode: string, activated_at: string|null }>}
 */
export async function getOutboundTenantConfig(db, siteId) {
    const row = await db
        .prepare(
            `SELECT status, discovery_mode, activated_at, require_approval
       FROM outbound_tenant_config
       WHERE site_id = ?`
        )
        .bind(siteId)
        .first();

    return row ?? { status: 'inactive', discovery_mode: 'default', activated_at: null, require_approval: 0 };
}

/**
 * Activate outbound for a tenant (idempotent).
 * Sets status = 'active', records activated_at on first activation only.
 *
 * @param {D1Database} db
 * @param {string} siteId
 * @param {string} [discoveryMode='default']
 */
export async function activateOutbound(db, siteId, discoveryMode = 'default') {
    const now = new Date().toISOString();
    await db
        .prepare(
            `INSERT INTO outbound_tenant_config (site_id, status, discovery_mode, activated_at, updated_at)
       VALUES (?, 'active', ?, ?, ?)
       ON CONFLICT(site_id) DO UPDATE SET
         status         = 'active',
         discovery_mode = excluded.discovery_mode,
         activated_at   = COALESCE(outbound_tenant_config.activated_at, excluded.activated_at),
         updated_at     = excluded.updated_at`
        )
        .bind(siteId, discoveryMode, now, now)
        .run();
}

/**
 * Update discovery mode without changing active/paused status.
 * Creates a config row if it does not exist yet.
 *
 * @param {D1Database} db
 * @param {string} siteId
 * @param {string} discoveryMode
 */
export async function setDiscoveryMode(db, siteId, discoveryMode = 'default') {
    const mode = discoveryMode === 'global_pool' || discoveryMode === 'custom' ? discoveryMode : 'default';
    const now = new Date().toISOString();
    await db
        .prepare(
            `INSERT INTO outbound_tenant_config (site_id, discovery_mode, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(site_id) DO UPDATE SET
         discovery_mode = excluded.discovery_mode,
         updated_at     = excluded.updated_at`
        )
        .bind(siteId, mode, now)
        .run();
}

/**
 * Pause outbound for a tenant. Pipeline state is preserved; no leads are lost.
 *
 * @param {D1Database} db
 * @param {string} siteId
 */
export async function pauseOutbound(db, siteId) {
    const now = new Date().toISOString();
    await db
        .prepare(
            `INSERT INTO outbound_tenant_config (site_id, status, updated_at)
       VALUES (?, 'paused', ?)
       ON CONFLICT(site_id) DO UPDATE SET
         status     = 'paused',
         updated_at = excluded.updated_at`
        )
        .bind(siteId, now)
        .run();
}

/**
 * Toggle require_approval for a tenant.
 * When enabled (1), the sweep stages prospects into outbound_approval_queue
 * instead of emitting them directly to the marketing pipeline.
 *
 * @param {D1Database} db
 * @param {string} siteId
 * @param {boolean} requireApproval
 */
export async function setRequireApproval(db, siteId, requireApproval) {
    const now = new Date().toISOString();
    const val = requireApproval ? 1 : 0;
    await db
        .prepare(
            `INSERT INTO outbound_tenant_config (site_id, require_approval, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(site_id) DO UPDATE SET
         require_approval = excluded.require_approval,
         updated_at       = excluded.updated_at`
        )
        .bind(siteId, val, now)
        .run();
}

// ── Approval queue ─────────────────────────────────────────────────────

/**
 * Stage a prospect into the approval queue (require_approval mode).
 * Idempotent — ignores conflict if already queued.
 *
 * @param {D1Database} db
 * @param {string} siteId
 * @param {object} prospect  — lead_sources row fields
 */
export async function enqueueForApproval(db, siteId, prospect) {
    await db
        .prepare(
            `INSERT INTO outbound_approval_queue
         (site_id, lead_source_id, domain, company_name, contact_email, contact_name,
          contact_title, score, industry, employee_range, tech_stack)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(site_id, lead_source_id) DO NOTHING`
        )
        .bind(
            siteId,
            prospect.id,
            prospect.domain ?? '',
            prospect.company_name ?? null,
            prospect.contact_email ?? null,
            prospect.contact_name ?? null,
            prospect.contact_title ?? null,
            prospect.score ?? 0,
            prospect.industry ?? null,
            prospect.employee_range ?? null,
            prospect.tech_stack ? JSON.stringify(prospect.tech_stack) : null
        )
        .run();
}

/**
 * Return pending approval queue items for a tenant, newest first.
 *
 * @param {D1Database} db
 * @param {string} siteId
 * @param {{ limit?: number, offset?: number }} options
 * @returns {Promise<{ items: object[], total: number }>}
 */
export async function getPendingApprovals(db, siteId, { limit = 25, offset = 0 } = {}) {
    const [rows, countRow] = await Promise.all([
        db.prepare(
            `SELECT id, lead_source_id, domain, company_name, contact_email,
                    contact_name, contact_title, score, industry, employee_range,
                    tech_stack, queued_at
             FROM outbound_approval_queue
             WHERE site_id = ? AND status = 'pending'
             ORDER BY score DESC, queued_at DESC
             LIMIT ? OFFSET ?`
        ).bind(siteId, limit, offset).all(),
        db.prepare(
            `SELECT COUNT(*) AS total FROM outbound_approval_queue
             WHERE site_id = ? AND status = 'pending'`
        ).bind(siteId).first(),
    ]);
    return {
        items: rows?.results ?? [],
        total: countRow?.total ?? 0,
    };
}

/**
 * Approve a queued prospect — marks it approved and returns the row
 * so the caller can emit OUTBOUND_PROSPECT_ENRICHED.
 *
 * @param {D1Database} db
 * @param {number} queueId
 * @param {string} siteId — scope guard: only affects rows for this tenant
 * @returns {Promise<object|null>} the updated row, or null if not found
 */
export async function approveQueuedProspect(db, queueId, siteId) {
    const now = new Date().toISOString();
    const row = await db
        .prepare(
            `UPDATE outbound_approval_queue
             SET status = 'approved', reviewed_at = ?
             WHERE id = ? AND site_id = ? AND status = 'pending'
             RETURNING *`
        )
        .bind(now, queueId, siteId)
        .first();
    return row ?? null;
}

/**
 * Reject a queued prospect — marks it rejected (suppressed from pipeline).
 *
 * @param {D1Database} db
 * @param {number} queueId
 * @param {string} siteId
 */
export async function rejectQueuedProspect(db, queueId, siteId) {
    const now = new Date().toISOString();
    await db
        .prepare(
            `UPDATE outbound_approval_queue
             SET status = 'rejected', reviewed_at = ?
             WHERE id = ? AND site_id = ? AND status = 'pending'`
        )
        .bind(now, queueId, siteId)
        .run();
}

/**
 * Mark an approved queue row as emitted.
 * Called after OUTBOUND_PROSPECT_ENRICHED successfully fires.
 *
 * @param {D1Database} db
 * @param {number} queueId
 */
export async function markApprovalEmitted(db, queueId) {
    const now = new Date().toISOString();
    await db
        .prepare(
            `UPDATE outbound_approval_queue SET emitted_at = ? WHERE id = ?`
        )
        .bind(now, queueId)
        .run();
}

// ── Combined summary ───────────────────────────────────────────────────

/**
 * Returns everything the outbound card needs in one call.
 *
 * @param {D1Database} db
 * @param {string} siteId
 * @returns {Promise<{ status, discovery_mode, activated_at, discovered, qualified, sent, engaged, converted }>}
 */
export async function getOutboundSummary(db, siteId) {
    const [config, funnel, pendingCount] = await Promise.all([
        getOutboundTenantConfig(db, siteId),
        getOutboundFunnelCounts(db, siteId),
        db.prepare(
            `SELECT COUNT(*) AS total FROM outbound_approval_queue
             WHERE site_id = ? AND status = 'pending'`
        ).bind(siteId).first().then((r) => r?.total ?? 0).catch(() => 0),
    ]);
    return { ...config, ...funnel, pending_approvals: pendingCount };
}
