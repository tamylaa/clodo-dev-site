/**
 * Migration Tracker
 *
 * Detects and monitors site migration impact by comparing traffic before
 * and after a migration date. Identifies traffic recovery status, URL losses,
 * and redirect effectiveness.
 *
 * Algorithm:
 *   1. Detect potential migration via sudden traffic cliff (>30% drop in 3 days)
 *   2. Or use explicitly configured migration date
 *   3. Compare pre-migration baseline with post-migration performance
 *   4. Track daily recovery percentage toward pre-migration levels
 *   5. Identify top URL losses and recovery winners
 *
 * Use case: founders who redesign/rebrand need to prove "did traffic recover?"
 * This fills a gap that tools like Jarno Bobbink's GSC Wizard address with
 * cross-property before/after comparison.
 *
 * Data sources:
 *   - consolidatedData.pageDateSeries (page × date from gsc-fetcher)
 *   - consolidatedData.dailyTrends (daily aggregate totals)
 *   - options.migrationDate (explicit migration date, if known)
 */

/** Minimum daily impressions to detect a cliff */
const MIN_DAILY_IMPRESSIONS = 50;

/** Traffic drop threshold to auto-detect migration cliff */
const CLIFF_THRESHOLD = 0.30; // 30% drop day-over-day

/** Minimum days post-migration to generate insights */
const MIN_POST_MIGRATION_DAYS = 3;

/** Recovery percentage thresholds */
const RECOVERY_GOOD = 0.90;  // 90%+ = healthy recovery
const RECOVERY_WARN = 0.70;  // 70-90% = slow recovery
// Below 70% = critical

/**
 * @param {Object} consolidatedData - Output of consolidateData()
 * @param {Object} [options]
 * @param {string} [options.migrationDate] - ISO date string (YYYY-MM-DD)
 * @returns {import('./insights-engine.mjs').InsightResult[]}
 */
export function detectMigrationImpact(consolidatedData, options = {}) {
    const dailyTrends = consolidatedData?.dailyTrends || [];
    const pageDateSeries = consolidatedData?.gsc?.pageDateSeries || consolidatedData?.pageDateSeries || [];

    if (dailyTrends.length < 10 && pageDateSeries.length === 0) { return []; }

    // ── Step 1: Determine migration date ──────────────────────────────
    let migrationDate = options.migrationDate || null;

    // Auto-detect migration cliff from daily trends
    if (!migrationDate && dailyTrends.length >= 7) {
        const sorted = [...dailyTrends].sort((a, b) => (a.date || '').localeCompare(b.date || ''));

        for (let i = 1; i < sorted.length; i++) {
            const prev = sorted[i - 1];
            const curr = sorted[i];
            const prevImpressions = prev.impressions || 0;
            const currImpressions = curr.impressions || 0;

            if (prevImpressions < MIN_DAILY_IMPRESSIONS) { continue; }

            const dropRate = (prevImpressions - currImpressions) / prevImpressions;
            if (dropRate >= CLIFF_THRESHOLD) {
                migrationDate = curr.date;
                break;
            }
        }
    }

    // No migration detected or configured
    if (!migrationDate) { return []; }

    // ── Step 2: Split data into pre/post migration ────────────────────
    const sortedTrends = [...dailyTrends].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const preMigration = sortedTrends.filter(d => d.date < migrationDate);
    const postMigration = sortedTrends.filter(d => d.date >= migrationDate);

    if (preMigration.length < 7 || postMigration.length < MIN_POST_MIGRATION_DAYS) { return []; }

    // ── Step 3: Calculate aggregate metrics ───────────────────────────
    const preAvgClicks = _avg(preMigration, 'clicks');
    const postAvgClicks = _avg(postMigration, 'clicks');
    const preAvgImpressions = _avg(preMigration, 'impressions');
    const postAvgImpressions = _avg(postMigration, 'impressions');

    const clickRecovery = preAvgClicks > 0 ? postAvgClicks / preAvgClicks : 0;
    const impressionRecovery = preAvgImpressions > 0 ? postAvgImpressions / preAvgImpressions : 0;

    const daysSinceMigration = postMigration.length;

    // ── Step 4: Track daily recovery curve ────────────────────────────
    const recoveryCurve = postMigration.map(d => ({
        date: d.date,
        clicks: d.clicks || 0,
        impressions: d.impressions || 0,
        clickRecoveryPct: preAvgClicks > 0 ? Math.round(((d.clicks || 0) / preAvgClicks) * 100) : 0,
        impressionRecoveryPct: preAvgImpressions > 0 ? Math.round(((d.impressions || 0) / preAvgImpressions) * 100) : 0,
    }));

    // Latest recovery percentage
    const latestRecovery = recoveryCurve.length > 0 ? recoveryCurve[recoveryCurve.length - 1] : null;
    const latestRecoveryPct = latestRecovery ? latestRecovery.clickRecoveryPct / 100 : 0;

    // ── Step 5: Page-level analysis ───────────────────────────────────
    const byPage = _groupBy(pageDateSeries, 'page');
    const pageLosses = [];
    const pageWins = [];

    for (const [page, entries] of Object.entries(byPage)) {
        const sorted = entries.sort((a, b) => a.date.localeCompare(b.date));
        const preDays = sorted.filter(d => d.date < migrationDate);
        const postDays = sorted.filter(d => d.date >= migrationDate);
        if (preDays.length < 3 || postDays.length < 3) { continue; }

        const prePageClicks = _avg(preDays, 'clicks');
        const postPageClicks = _avg(postDays, 'clicks');

        if (prePageClicks < 0.5 && postPageClicks < 0.5) { continue; }

        const delta = postPageClicks - prePageClicks;
        const monthlyDelta = Math.round(delta * 30);

        if (delta < -0.5) {
            pageLosses.push({ page, preAvg: prePageClicks, postAvg: postPageClicks, monthlyDelta });
        } else if (delta > 0.5) {
            pageWins.push({ page, preAvg: prePageClicks, postAvg: postPageClicks, monthlyDelta });
        }
    }

    pageLosses.sort((a, b) => a.monthlyDelta - b.monthlyDelta);  // Most negative first
    pageWins.sort((a, b) => b.monthlyDelta - a.monthlyDelta);    // Most positive first

    // ── Step 6: Generate insights ─────────────────────────────────────
    /** @type {import('./insights-engine.mjs').InsightResult[]} */
    const insights = [];

    // Overall recovery status
    const overallSeverity = latestRecoveryPct >= RECOVERY_GOOD ? 'info'
        : latestRecoveryPct >= RECOVERY_WARN ? 'medium'
            : 'high';

    const recoveryLabel = latestRecoveryPct >= RECOVERY_GOOD ? 'Healthy'
        : latestRecoveryPct >= RECOVERY_WARN ? 'Slow'
            : 'Critical';

    const monthlyClickDelta = Math.round((postAvgClicks - preAvgClicks) * 30);

    insights.push({
        type: 'migration-tracker',
        severity: overallSeverity,
        title: `Migration recovery: ${Math.round(latestRecoveryPct * 100)}% (${recoveryLabel})`,
        description: `${daysSinceMigration} days after migration (${migrationDate}), traffic is at ${Math.round(clickRecovery * 100)}% of pre-migration levels. Impressions at ${Math.round(impressionRecovery * 100)}%. ${monthlyClickDelta >= 0 ? '+' : ''}${monthlyClickDelta} clicks/month vs baseline.`,
        data: {
            migrationDate,
            daysSinceMigration,
            clickRecoveryPct: Math.round(clickRecovery * 100),
            impressionRecoveryPct: Math.round(impressionRecovery * 100),
            preAvgClicks: Math.round(preAvgClicks * 10) / 10,
            postAvgClicks: Math.round(postAvgClicks * 10) / 10,
            monthlyClickDelta,
            recoveryLabel,
            recoveryCurve: recoveryCurve.slice(-14), // Last 14 days for chart
            topLosses: pageLosses.slice(0, 5).map(p => ({
                page: p.page,
                monthlyDelta: p.monthlyDelta,
            })),
            topWins: pageWins.slice(0, 5).map(p => ({
                page: p.page,
                monthlyDelta: p.monthlyDelta,
            })),
            pagesLost: pageLosses.length,
            pagesGained: pageWins.length,
        },
        suggestedAction: overallSeverity === 'info'
            ? `Traffic has recovered to ${Math.round(latestRecoveryPct * 100)}% of pre-migration levels. The migration appears successful. Continue monitoring for 2-4 weeks to confirm stability.`
            : overallSeverity === 'medium'
                ? `Traffic is recovering slowly (${Math.round(latestRecoveryPct * 100)}%). Check the ${pageLosses.length} pages that lost traffic — look for broken redirects, missing pages, or canonical issues.`
                : `Traffic recovery is critical — only ${Math.round(latestRecoveryPct * 100)}% of pre-migration levels after ${daysSinceMigration} days. Urgent: check redirect chains, 404s, crawl errors, and canonical tags. ${pageLosses.length} pages losing traffic.`,
        projectedImpact: Math.abs(monthlyClickDelta),
    });

    // Top page losses
    if (pageLosses.length > 0) {
        insights.push({
            type: 'migration-tracker',
            severity: 'medium',
            title: `${pageLosses.length} pages lost traffic after migration`,
            description: `${pageLosses.length} pages are performing worse than pre-migration. Biggest loss: ${_shortPath(pageLosses[0].page)} (${pageLosses[0].monthlyDelta} clicks/month).`,
            data: {
                pagesLost: pageLosses.length,
                topLosses: pageLosses.slice(0, 5).map(p => ({
                    page: p.page,
                    preAvg: Math.round(p.preAvg * 10) / 10,
                    postAvg: Math.round(p.postAvg * 10) / 10,
                    monthlyDelta: p.monthlyDelta,
                })),
            },
            suggestedAction: `Check the top losing pages for redirect issues (301 chains, 302 instead of 301), missing content, broken internal links, or canonical misconfigurations.`,
            projectedImpact: Math.abs(pageLosses.reduce((s, p) => s + p.monthlyDelta, 0)),
            agentAction: `inspect_url:${pageLosses[0].page}`,
        });
    }

    // Top page wins (recovery successes)
    if (pageWins.length > 0) {
        insights.push({
            type: 'migration-tracker',
            severity: 'info',
            title: `${pageWins.length} pages gained traffic after migration`,
            description: `${pageWins.length} pages are performing better post-migration. Top: ${_shortPath(pageWins[0].page)} (+${pageWins[0].monthlyDelta} clicks/month).`,
            data: {
                pagesGained: pageWins.length,
                topWins: pageWins.slice(0, 5).map(p => ({
                    page: p.page,
                    preAvg: Math.round(p.preAvg * 10) / 10,
                    postAvg: Math.round(p.postAvg * 10) / 10,
                    monthlyDelta: p.monthlyDelta,
                })),
            },
            suggestedAction: `These pages benefited from the migration. Analyze what changed (new design, better content, improved internal linking) and replicate for the losing pages.`,
            projectedImpact: pageWins.reduce((s, p) => s + p.monthlyDelta, 0),
        });
    }

    return insights;
}

// ── Helpers ──────────────────────────────────────────────────────────────

function _groupBy(arr, key) {
    const result = {};
    for (const item of arr) {
        const k = item[key];
        if (!result[k]) { result[k] = []; }
        result[k].push(item);
    }
    return result;
}

function _avg(arr, key) {
    if (arr.length === 0) { return 0; }
    return arr.reduce((s, item) => s + (item[key] || 0), 0) / arr.length;
}

function _shortPath(url) {
    try {
        return new URL(url).pathname;
    } catch {
        return url.length > 60 ? url.slice(0, 57) + '...' : url;
    }
}
