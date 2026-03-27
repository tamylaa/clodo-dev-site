/**
 * Rank Tracker — Persists keyword positions from GSC data to D1.
 *
 * Called after each extraction cycle to save daily keyword positions.
 * Provides historical position queries for sparkline rendering and
 * trend analysis beyond the ephemeral R2 window.
 *
 * @module database/rank-tracker
 */

import { QUERIES } from './d1-schema.mjs';

// ── Module-level constants ─────────────────────────────────────────────────────────

const RANK_TRACKER = Object.freeze({
    /** Maximum D1 statements per batch (platform limit). */
    BATCH_SIZE: 100,

    /** Default history window in days for position sparklines. */
    DEFAULT_HISTORY_DAYS: 90,

    /** Default number of top movers to return. */
    DEFAULT_TOP_MOVERS: 20,
});

/**
 * Persist an array of keyword positions for a given site + date.
 * Uses INSERT OR UPDATE to safely handle re-runs on the same day.
 *
 * @param {D1Database} db
 * @param {string} siteId — domain or site identifier
 * @param {string} date — YYYY-MM-DD
 * @param {Array<{query:string, position:number, clicks:number, impressions:number, ctr:number}>} queries
 */
export async function persistKeywordPositions(db, siteId, date, queries) {
    if (!db || !siteId || !date || !queries?.length) { return; }

    const now = Math.floor(Date.now() / 1000);
    // D1 batch limit is RANK_TRACKER.BATCH_SIZE statements per batch
    const BATCH_SIZE = RANK_TRACKER.BATCH_SIZE;

    for (let i = 0; i < queries.length; i += BATCH_SIZE) {
        const batch = queries.slice(i, i + BATCH_SIZE);
        const stmts = batch.map((q) =>
            db.prepare(QUERIES.upsertKeywordPosition).bind(
                siteId,
                q.query,
                date,
                q.position || 0,
                q.clicks || 0,
                q.impressions || 0,
                q.ctr || 0,
                now,
            ),
        );
        await db.batch(stmts);
    }
}

/**
 * Get position history for a single keyword.
 *
 * @param {D1Database} db
 * @param {string} siteId
 * @param {string} query
 * @param {number} [limit=90] — max days to return
 * @returns {Promise<Array<{date:string, position:number, clicks:number, impressions:number, ctr:number}>>}
 */
export async function getKeywordHistory(db, siteId, query, limit = RANK_TRACKER.DEFAULT_HISTORY_DAYS) {
    if (!db || !siteId || !query) { return []; }
    const result = await db.prepare(QUERIES.getKeywordHistory).bind(siteId, query, limit).all();
    return result.results || [];
}

/**
 * Get position history for a keyword within a date range.
 *
 * @param {D1Database} db
 * @param {string} siteId
 * @param {string} query
 * @param {string} startDate — YYYY-MM-DD
 * @param {string} endDate — YYYY-MM-DD
 * @returns {Promise<Array<{date:string, position:number, clicks:number, impressions:number, ctr:number}>>}
 */
export async function getKeywordHistoryRange(db, siteId, query, startDate, endDate) {
    if (!db || !siteId || !query) { return []; }
    const result = await db.prepare(QUERIES.getKeywordHistoryRange).bind(siteId, query, startDate, endDate).all();
    return result.results || [];
}

/**
 * Get the biggest position movers between two dates.
 *
 * @param {D1Database} db
 * @param {string} siteId
 * @param {string} currentDate — YYYY-MM-DD
 * @param {string} previousDate — YYYY-MM-DD
 * @param {number} [limit=20]
 * @returns {Promise<Array<{query:string, current_position:number, previous_position:number, position_change:number}>>}
 */
export async function getTopMovers(db, siteId, currentDate, previousDate, limit = RANK_TRACKER.DEFAULT_TOP_MOVERS) {
    if (!db || !siteId) { return []; }
    const result = await db.prepare(QUERIES.getTopMovers).bind(siteId, currentDate, previousDate, limit).all();
    return result.results || [];
}

/**
 * Delete position data older than the retention window.
 * Called periodically to manage D1 storage within tier limits.
 *
 * @param {D1Database} db
 * @param {string} siteId
 * @param {number} retentionDays — e.g. 90 for starter, 365 for growth
 */
export async function pruneOldPositions(db, siteId, retentionDays) {
    if (!db || !siteId || !retentionDays) { return; }
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - retentionDays);
    const cutoffStr = cutoff.toISOString().slice(0, 10);
    await db.prepare(QUERIES.deleteOldPositions).bind(siteId, cutoffStr).run();
}
