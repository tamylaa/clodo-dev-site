/**
 * Tenant site_id Backfill Utilities
 *
 * Migration-safe helpers for legacy rows created before tenant scoping columns
 * were enforced. This supports progressive tightening toward strict-not-null
 * tenant columns without breaking historical data.
 */

const LEGACY_TABLES = ['lead_sources', 'audit_leads', 'agent_api_keys'];

/**
 * Count rows with missing/blank site_id across legacy tables.
 *
 * @param {object} env - Worker env with DB
 * @returns {Promise<{ tables: Record<string, number>, total: number }>}
 */
export async function getMissingSiteIdCounts(env) {
    if (!env?.DB) return { tables: {}, total: 0 };

    const out = { tables: {}, total: 0 };

    for (const table of LEGACY_TABLES) {
        try {
            const row = await env.DB.prepare(
                `SELECT COUNT(*) AS cnt
           FROM ${table}
          WHERE site_id IS NULL OR TRIM(site_id) = ''`
            ).first();
            const cnt = Number(row?.cnt || 0);
            out.tables[table] = cnt;
            out.total += cnt;
        } catch {
            // Table might not exist in partial/local environments.
            out.tables[table] = 0;
        }
    }

    return out;
}

/**
 * Backfill missing site_id values with the provided tenant siteId.
 *
 * @param {object} env - Worker env with DB
 * @param {{ siteId: string, dryRun?: boolean }} opts
 * @returns {Promise<{ siteId: string, dryRun: boolean, updates: Record<string, number>, totalUpdated: number }>}
 */
export async function backfillMissingSiteIds(env, opts = {}) {
    if (!env?.DB) {
        return {
            siteId: '',
            dryRun: !!opts.dryRun,
            updates: {},
            totalUpdated: 0,
        };
    }

    const siteId = String(opts.siteId || '').trim();
    if (!siteId) {
        throw new Error('siteId is required for tenant backfill');
    }

    const dryRun = !!opts.dryRun;
    const updates = {};
    let totalUpdated = 0;

    for (const table of LEGACY_TABLES) {
        try {
            const row = await env.DB.prepare(
                `SELECT COUNT(*) AS cnt
           FROM ${table}
          WHERE site_id IS NULL OR TRIM(site_id) = ''`
            ).first();
            const cnt = Number(row?.cnt || 0);
            updates[table] = cnt;

            if (!dryRun && cnt > 0) {
                await env.DB.prepare(
                    `UPDATE ${table}
              SET site_id = ?
            WHERE site_id IS NULL OR TRIM(site_id) = ''`
                )
                    .bind(siteId)
                    .run();
            }

            totalUpdated += cnt;
        } catch {
            updates[table] = 0;
        }
    }

    return {
        siteId,
        dryRun,
        updates,
        totalUpdated,
    };
}
