/**
 * Recommendation Outcomes Store
 *
 * D1-backed system of record for the recommendation verification loop.
 * Records before/after GSC snapshots for acted-upon recommendations so
 * the scheduled handler can compute impact deltas (Phase F).
 *
 * Table: recommendation_outcomes (see migrations/0020_recommendation_outcomes.sql)
 */

const TABLE = 'recommendation_outcomes';

/** Outcome labels assigned by the scheduled handler after a followup GSC snapshot. */
export const OUTCOME_LABELS = Object.freeze({
    IMPROVED: 'improved',   // position improved ≥2 OR clicks +20%
    FLAT: 'flat',           // ±1 position, ±10% clicks
    DECLINED: 'declined',   // position worsened ≥2 OR clicks -20%
    PENDING: 'pending',     // followup window not yet reached
});

// ── Helpers ──────────────────────────────────────────────────────────────────

function _nowMs() {
    return Date.now();
}

function _safeText(v, max = 200) {
    return typeof v === 'string' ? v.trim().slice(0, max) : '';
}

function _newId(siteId) {
    return `rec_outcome_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function _safeJson(value) {
    if (value == null || value === '') return null;
    if (typeof value === 'object') {
        try { return JSON.stringify(value); } catch { return null; }
    }
    return typeof value === 'string' ? value : null;
}

function _parseJson(value) {
    if (!value) return null;
    if (typeof value === 'object') return value;
    try { return JSON.parse(value); } catch { return null; }
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Record that a recommendation was acted on and save its baseline GSC snapshot.
 *
 * @param {D1Database} db
 * @param {object} opts
 * @param {string} opts.siteId
 * @param {string} opts.recType     — e.g. 'title_rewrite', 'quick_win'
 * @param {string} opts.recKey      — stable identifier for this recommendation
 * @param {string} [opts.actedBy]   — email or auth method of actor
 * @param {object} [opts.baseline]  — current GSC metrics snapshot
 * @returns {Promise<{id: string}>}
 */
export async function recordRecommendationAction(db, { siteId, recType, recKey, actedBy, baseline }) {
    if (!db) throw new Error('D1 database binding is required');
    const id = _newId(siteId);
    const now = _nowMs();
    await db
        .prepare(
            `INSERT INTO ${TABLE}
       (id, site_id, rec_type, rec_key, acted_at, acted_by, baseline_snapshot, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
            id,
            _safeText(siteId, 200),
            _safeText(recType, 100),
            _safeText(recKey, 200),
            now,
            _safeText(actedBy, 200),
            _safeJson(baseline),
            now
        )
        .run();
    return { id };
}

/**
 * Attach a followup GSC snapshot and compute/store the outcome label.
 *
 * @param {D1Database} db
 * @param {string} id             — outcome record id
 * @param {object} followup       — GSC metrics at followup time
 * @returns {Promise<{outcomeLabel: string}>}
 */
export async function recordFollowup(db, id, followup) {
    if (!db || !id) return null;
    const row = await db
        .prepare(`SELECT * FROM ${TABLE} WHERE id = ? LIMIT 1`)
        .bind(id)
        .first();
    if (!row) return null;

    const baseline = _parseJson(row.baseline_snapshot) || {};
    const deltaClicks = (followup.clicks ?? 0) - (baseline.clicks ?? 0);
    const deltaImpressions = (followup.impressions ?? 0) - (baseline.impressions ?? 0);
    const deltaPosition = (followup.position ?? 0) - (baseline.position ?? 0);

    const baseClicks = baseline.clicks ?? 0;
    const clickPct = baseClicks > 0 ? deltaClicks / baseClicks : 0;

    let label = OUTCOME_LABELS.FLAT;
    if (deltaPosition <= -2 || clickPct >= 0.2) {
        label = OUTCOME_LABELS.IMPROVED;
    } else if (deltaPosition >= 2 || clickPct <= -0.2) {
        label = OUTCOME_LABELS.DECLINED;
    }

    const now = _nowMs();
    await db
        .prepare(
            `UPDATE ${TABLE}
       SET followup_snapshot = ?, followup_at = ?,
           delta_clicks = ?, delta_impressions = ?, delta_position = ?,
           outcome_label = ?
       WHERE id = ?`
        )
        .bind(
            _safeJson(followup),
            now,
            deltaClicks,
            deltaImpressions,
            deltaPosition,
            label,
            id
        )
        .run();

    return { outcomeLabel: label };
}

/**
 * List pending outcome records (acted but not yet followed up) older than minAgeMs.
 *
 * @param {D1Database} db
 * @param {string} siteId
 * @param {number} [minAgeMs=7*24*60*60*1000] — default 7 days
 * @returns {Promise<object[]>}
 */
export async function listPendingFollowups(db, siteId, minAgeMs = 7 * 24 * 60 * 60 * 1000) {
    if (!db) return [];
    const cutoff = _nowMs() - minAgeMs;
    const { results } = await db
        .prepare(
            `SELECT id, rec_type, rec_key, acted_at, baseline_snapshot
       FROM ${TABLE}
       WHERE site_id = ? AND followup_at IS NULL AND acted_at < ?
       ORDER BY acted_at ASC
       LIMIT 100`
        )
        .bind(_safeText(siteId, 200), cutoff)
        .all();
    return (results || []).map((r) => ({
        ...r,
        baseline_snapshot: _parseJson(r.baseline_snapshot),
    }));
}

/**
 * Summary statistics for the cockpit impact panel.
 *
 * @param {D1Database} db
 * @param {string} siteId
 * @returns {Promise<{total: number, improved: number, flat: number, declined: number, pending: number, byCategory: object}>}
 */
export async function getOutcomeSummary(db, siteId) {
    if (!db) return { total: 0, improved: 0, flat: 0, declined: 0, pending: 0, byCategory: {} };
    const { results } = await db
        .prepare(
            `SELECT rec_type, outcome_label, COUNT(*) as cnt
       FROM ${TABLE}
       WHERE site_id = ?
       GROUP BY rec_type, outcome_label`
        )
        .bind(_safeText(siteId, 200))
        .all();

    const summary = { total: 0, improved: 0, flat: 0, declined: 0, pending: 0, byCategory: {} };
    for (const row of results || []) {
        const label = row.outcome_label || OUTCOME_LABELS.PENDING;
        const cnt = Number(row.cnt || 0);
        summary.total += cnt;
        if (label in summary) summary[label] += cnt;
        if (!summary.byCategory[row.rec_type]) {
            summary.byCategory[row.rec_type] = { improved: 0, flat: 0, declined: 0, pending: 0 };
        }
        summary.byCategory[row.rec_type][label] = (summary.byCategory[row.rec_type][label] || 0) + cnt;
    }
    return summary;
}
