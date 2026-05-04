/**
 * Site Snapshot Store
 * D1-backed persistence for periodic distilled site-health snapshots.
 *
 * Schema: site_snapshots (see migrations/0021_site_snapshots.sql)
 *
 * Key design choices:
 * - One snapshot per site per UTC day (idempotent via UNIQUE index on site_id+day_bucket).
 * - Stores only the distilled context (not raw analyticsData) to stay within D1 row limits.
 * - All writes are best-effort; callers should wrap in try/catch.
 */

// ─── Helpers ────────────────────────────────────────────────────────────────

function dayBucket(ts = Date.now()) {
    return new Date(ts).toISOString().slice(0, 10); // YYYY-MM-DD
}

function safeJson(val) {
    if (val == null) return null;
    try { return JSON.stringify(val); } catch { return null; }
}

function parseRow(row) {
    if (!row) return null;
    return {
        id: row.id,
        siteId: row.site_id,
        snapshotAt: row.snapshot_at,
        dayBucket: row.day_bucket,
        schemaVersion: row.schema_version,
        summary: row.summary,
        topIssues: row.top_issues ? JSON.parse(row.top_issues) : null,
        quickWins: row.quick_wins ? JSON.parse(row.quick_wins) : null,
        healthScore: row.health_score,
        impressions28d: row.impressions_28d,
        clicks28d: row.clicks_28d,
        top3Count: row.top_3_count,
        top10Count: row.top_10_count,
        createdAt: row.created_at,
    };
}

// ─── Exports ─────────────────────────────────────────────────────────────────

/**
 * Upsert a snapshot for today's day bucket.
 * Extracts relevant fields from distilledContext and gscSummary.
 *
 * @param {D1Database} db
 * @param {string} siteId
 * @param {object} distilledContext - output of distillAgentContext()
 * @param {object} [gscSummary]     - raw GSC summary (gsc.summary field from consolidated)
 */
export async function saveSiteSnapshot(db, siteId, distilledContext, gscSummary = {}) {
    const now = Date.now();
    const bucket = dayBucket(now);
    const id = crypto.randomUUID();

    const summary = distilledContext?.summary || distilledContext?.overview || '';
    const topIssues = safeJson(distilledContext?.topIssues || distilledContext?.issues || null);
    const quickWins = safeJson(distilledContext?.quickWins || null);
    const healthScore = typeof distilledContext?.healthScore === 'number' ? distilledContext.healthScore : null;
    const impressions28d = typeof gscSummary?.totalImpressions === 'number' ? gscSummary.totalImpressions : null;
    const clicks28d = typeof gscSummary?.totalClicks === 'number' ? gscSummary.totalClicks : null;
    const top3Count = typeof gscSummary?.top3Count === 'number' ? gscSummary.top3Count : null;
    const top10Count = typeof gscSummary?.top10Count === 'number' ? gscSummary.top10Count : null;

    await db
        .prepare(
            `INSERT INTO site_snapshots
        (id, site_id, snapshot_at, day_bucket, schema_version, summary, top_issues, quick_wins,
         health_score, impressions_28d, clicks_28d, top_3_count, top_10_count, created_at)
       VALUES (?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(site_id, day_bucket) DO UPDATE SET
         snapshot_at    = excluded.snapshot_at,
         summary        = excluded.summary,
         top_issues     = excluded.top_issues,
         quick_wins     = excluded.quick_wins,
         health_score   = excluded.health_score,
         impressions_28d = excluded.impressions_28d,
         clicks_28d     = excluded.clicks_28d,
         top_3_count    = excluded.top_3_count,
         top_10_count   = excluded.top_10_count`
        )
        .bind(
            id, siteId, now, bucket,
            summary, topIssues, quickWins,
            healthScore, impressions28d, clicks28d, top3Count, top10Count,
            now
        )
        .run();

    return { id, dayBucket: bucket };
}

/**
 * Retrieve historical snapshots for a site within a rolling window.
 *
 * @param {D1Database} db
 * @param {string} siteId
 * @param {{ days?: number, limit?: number }} [opts]
 * @returns {Promise<Array>}
 */
export async function getSiteHistory(db, siteId, { days = 90, limit = 90 } = {}) {
    const since = Date.now() - days * 24 * 60 * 60 * 1000;
    const { results } = await db
        .prepare(
            `SELECT * FROM site_snapshots
       WHERE site_id = ? AND snapshot_at >= ?
       ORDER BY snapshot_at DESC
       LIMIT ?`
        )
        .bind(siteId, since, Math.min(limit, 365))
        .all();
    return (results || []).map(parseRow);
}

/**
 * Get the single most recent snapshot for a site.
 *
 * @param {D1Database} db
 * @param {string} siteId
 * @returns {Promise<object|null>}
 */
export async function getLatestSnapshot(db, siteId) {
    const row = await db
        .prepare(
            `SELECT * FROM site_snapshots
       WHERE site_id = ?
       ORDER BY snapshot_at DESC
       LIMIT 1`
        )
        .bind(siteId)
        .first();
    return parseRow(row);
}
