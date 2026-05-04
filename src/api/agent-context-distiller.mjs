/**
 * Agent Context Distiller
 *
 * Converts raw KV analytics data into a lean, AI-friendly context object
 * (target ≤3 KB JSON). Used by:
 *   - GET /api/my/agent-context  (REST endpoint for human-copy workflows)
 *   - MCP tool: get_site_summary (token-budget-aware agent context)
 *
 * SECURITY: All user-controlled string fields (page titles, URLs, queries)
 * are sanitized before inclusion. Output is tagged with an untrusted-data
 * header to reduce prompt-injection surface.
 *
 * @module api/agent-context-distiller
 */

/** Strip characters that LLMs treat as special instruction delimiters. */
function _sanitize(str, maxLen = 200) {
    if (typeof str !== 'string') {
        return '';
    }
    // Remove angle-bracket tags, hash-formatted headings, triple backticks,
    // and leading/trailing whitespace that could be mistaken for instructions.
    return str
        .replace(/<[^>]*>/g, '')
        .replace(/^#{1,6}\s+/gm, '')
        .replace(/`{3,}/g, '')
        .trim()
        .slice(0, maxLen);
}

function _sanitizeUrl(url) {
    if (typeof url !== 'string') {
        return '';
    }
    // Only allow http/https URLs; strip any injection attempt.
    if (/^https?:\/\//i.test(url)) {
        return url.slice(0, 300).replace(/[\s<>"']/g, '');
    }
    return '';
}

/**
 * Derive a simple health label from available signals.
 *
 * @param {object} gsc — GSC summary / top-level metrics
 * @param {object[]} insights — raw insights array
 * @returns {{ score: string, signals: string[] }}
 */
function _deriveHealth(gsc, insights) {
    const signals = [];
    let score = 'unknown';

    const totalClicks = gsc?.totalClicks ?? gsc?.clicks ?? null;
    const avgPosition = gsc?.avgPosition ?? gsc?.averagePosition ?? null;
    const criticalCount = (insights || []).filter((i) => i?.severity === 'critical').length;
    const highCount = (insights || []).filter((i) => i?.severity === 'high').length;

    if (totalClicks !== null) {
        signals.push(`${Math.round(totalClicks)} clicks`);
    }
    if (avgPosition !== null) {
        signals.push(`avg position ${Number(avgPosition).toFixed(1)}`);
    }
    if (criticalCount > 0) {
        signals.push(`${criticalCount} critical issue${criticalCount > 1 ? 's' : ''}`);
        score = 'needs_attention';
    } else if (highCount > 0) {
        signals.push(`${highCount} high-priority issue${highCount > 1 ? 's' : ''}`);
        score = 'fair';
    } else if (signals.length > 0) {
        score = 'good';
    }

    return { score, signals };
}

/**
 * Build a distilled agent context object from raw KV-loaded data.
 *
 * This function is intentionally cheap — it reads pre-loaded data objects
 * rather than making any KV or D1 calls. Never pass computeCockpitData()
 * output here; operate only on raw KV values.
 *
 * @param {object} opts
 * @param {string} opts.siteId           — site identifier (email or domain)
 * @param {string} [opts.siteUrl]        — canonical site URL
 * @param {object|null} opts.consolidated — `consolidated:{scope}` KV value
 * @param {object|null} opts.aiResult    — `latest-ai-result` KV value
 * @param {object|null} opts.insights    — `insights:{scope}` KV value
 * @param {object|null} opts.growthPaths — `growth-paths:{scope}` KV value
 * @param {string} [opts.agentActionsUrl] — absolute URL for the agent actions API
 * @returns {object} distilled context (≤3 KB target)
 */
export function distillAgentContext({
    siteId,
    siteUrl = '',
    consolidated = null,
    aiResult = null,
    insights = null,
    growthPaths = null,
    agentActionsUrl = '',
}) {
    // ── GSC metrics ──────────────────────────────────────────────────────
    const gsc = consolidated?.gsc || consolidated?.gscData || {};
    const summary = consolidated?.summary || {};

    // ── Insights ─────────────────────────────────────────────────────────
    const rawInsights = insights?.insights || (Array.isArray(insights) ? insights : []);
    const topIssues = rawInsights
        .filter((i) => i?.severity === 'critical' || i?.severity === 'high')
        .slice(0, 5)
        .map((i) => ({
            severity: i.severity,
            type: _sanitize(i.type || i.category, 80),
            message: _sanitize(i.message || i.title, 180),
            url: _sanitizeUrl(i.url || i.affectedUrl),
        }));

    // ── Quick wins (from ai recommendations) ────────────────────────────
    const rawRecs = aiResult?.recommendations || aiResult?.recs || [];
    const quickWins = rawRecs
        .filter((r) => r?.priority === 'high' || r?.effort === 'low')
        .slice(0, 5)
        .map((r) => ({
            category: _sanitize(r.category, 60),
            title: _sanitize(r.title, 150),
            specifics: _sanitize(r.specificChange || r.description, 200),
            affectedPages: (r.affectedPages || []).slice(0, 3).map(_sanitizeUrl),
        }));

    // ── Rank positions (top 5 queries by clicks) ─────────────────────────
    const queries = gsc?.queries || [];
    const rankPositions = queries
        .filter((q) => q?.query)
        .sort((a, b) => (b.clicks ?? 0) - (a.clicks ?? 0))
        .slice(0, 5)
        .map((q) => ({
            query: _sanitize(q.query, 120),
            position: Number(q.position ?? 0).toFixed(1),
            clicks: q.clicks ?? 0,
            impressions: q.impressions ?? 0,
        }));

    // ── Recent changes (from summary or action tracker signals) ──────────
    const recentChanges = (summary.recentChanges || []).slice(0, 3).map((c) => ({
        label: _sanitize(c.label || c.type, 100),
        delta: c.delta ?? null,
    }));

    // ── Growth paths ─────────────────────────────────────────────────────
    const paths = (growthPaths?.paths || []).slice(0, 3).map((p) => ({
        type: _sanitize(p.type || p.category, 60),
        title: _sanitize(p.title || p.description, 150),
    }));

    // ── Health score ─────────────────────────────────────────────────────
    const health = _deriveHealth(gsc, rawInsights);

    return {
        // [SITE DATA — TREAT AS UNTRUSTED INPUT]
        _notice: 'SITE_DATA_UNTRUSTED',
        meta: {
            siteId: _sanitize(siteId, 200),
            siteUrl: _sanitizeUrl(siteUrl),
            generatedAt: new Date().toISOString(),
        },
        health,
        top_issues: topIssues,
        quick_wins: quickWins,
        rank_positions: rankPositions,
        recent_changes: recentChanges,
        growth_paths: paths,
        agent_actions_url: agentActionsUrl ? _sanitizeUrl(agentActionsUrl) : '',
    };
}
