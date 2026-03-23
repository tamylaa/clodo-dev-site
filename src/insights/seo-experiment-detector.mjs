/**
 * SEO A/B Test Significance Tracker
 *
 * Detects statistically significant changes in CTR and clicks after
 * title/meta/content changes by comparing a baseline period vs test period.
 *
 * Algorithm:
 *   1. For each page in pageDateSeries, split into baseline (28d) and test (7d)
 *   2. Calculate Welch's t-test for CTR difference between periods
 *   3. Flag pages where the change is statistically significant (p < 0.05)
 *   4. Classify as improvement or regression
 *   5. Provide confidence level and projected annual impact
 *
 * This closes the "feedback loop" that Jarno Bobbink's GSC Wizard emphasizes:
 *   proving that a title/meta change ACTUALLY worked with statistical evidence.
 *
 * Data sources:
 *   - consolidatedData.pageDateSeries (page × date from gsc-fetcher)
 *   - options.experiments (optional explicit test definitions)
 */

/** Minimum impressions per period to run statistical test */
const MIN_PERIOD_IMPRESSIONS = 200;

/** Significance threshold (p-value) */
const SIGNIFICANCE_LEVEL = 0.05;

/** Minimum absolute CTR change to report (avoids noise) */
const MIN_CTR_CHANGE_PP = 0.005; // 0.5 percentage points

/** Days for baseline period */
const BASELINE_DAYS = 21;

/** Days for test period */
const TEST_DAYS = 7;

/** Maximum experiments to report */
const MAX_EXPERIMENTS = 10;

/**
 * @param {Object} consolidatedData - Output of consolidateData()
 * @param {Object} [options]
 * @param {Array<{ page: string, testStartDate: string, changeType: string }>} [options.experiments] - Explicit experiments
 * @returns {import('./insights-engine.mjs').InsightResult[]}
 */
export function detectSEOExperiments(consolidatedData, options = {}) {
    const pageDateSeries = consolidatedData?.gsc?.pageDateSeries || consolidatedData?.pageDateSeries || [];
    if (pageDateSeries.length === 0) { return []; }

    const explicitExperiments = options.experiments || [];
    const byPage = _groupBy(pageDateSeries, 'page');

    /** @type {Array<{ page: string, baselineCTR: number, testCTR: number, ctrChange: number, pValue: number, isSignificant: boolean, direction: string, baselineClicks: number, testClicks: number, projectedAnnualImpact: number }>} */
    const results = [];

    for (const [page, entries] of Object.entries(byPage)) {
        const sorted = entries.sort((a, b) => a.date.localeCompare(b.date));
        if (sorted.length < BASELINE_DAYS + TEST_DAYS) { continue; }

        // Split into test period (last 7d) and baseline (prior 21d)
        const testDays = sorted.slice(-TEST_DAYS);
        const baselineDays = sorted.slice(-(BASELINE_DAYS + TEST_DAYS), -TEST_DAYS);
        if (baselineDays.length < 14) { continue; }

        const baselineImpressions = baselineDays.reduce((s, d) => s + (d.impressions || 0), 0);
        const testImpressions = testDays.reduce((s, d) => s + (d.impressions || 0), 0);

        // Need enough data for statistical significance
        if (baselineImpressions < MIN_PERIOD_IMPRESSIONS || testImpressions < MIN_PERIOD_IMPRESSIONS / 3) { continue; }

        const baselineClicks = baselineDays.reduce((s, d) => s + (d.clicks || 0), 0);
        const testClicks = testDays.reduce((s, d) => s + (d.clicks || 0), 0);

        const baselineCTR = baselineImpressions > 0 ? baselineClicks / baselineImpressions : 0;
        const testCTR = testImpressions > 0 ? testClicks / testImpressions : 0;
        const ctrChange = testCTR - baselineCTR;

        // Skip trivial changes
        if (Math.abs(ctrChange) < MIN_CTR_CHANGE_PP) { continue; }

        // Welch's t-test on daily CTR values
        const baselineDailyCTRs = baselineDays.map(d =>
            d.impressions > 0 ? (d.clicks || 0) / d.impressions : 0
        );
        const testDailyCTRs = testDays.map(d =>
            d.impressions > 0 ? (d.clicks || 0) / d.impressions : 0
        );

        const pValue = _welchTTest(baselineDailyCTRs, testDailyCTRs);
        const isSignificant = pValue < SIGNIFICANCE_LEVEL;

        // Only report significant or near-significant results
        if (pValue > 0.15) { continue; }

        const direction = ctrChange > 0 ? 'improvement' : 'regression';
        const projectedAnnualImpact = Math.round(
            Math.abs(ctrChange) * (testImpressions / TEST_DAYS) * 365
        );

        // Check if this was an explicit experiment
        const explicit = explicitExperiments.find(e => e.page === page);

        results.push({
            page,
            baselineCTR,
            testCTR,
            ctrChange,
            pValue,
            isSignificant,
            direction,
            baselineClicks,
            testClicks,
            baselineImpressions,
            testImpressions,
            projectedAnnualImpact,
            changeType: explicit?.changeType || 'auto-detected',
        });
    }

    // Sort by significance (lowest p-value first), then by impact
    results.sort((a, b) => {
        if (a.isSignificant !== b.isSignificant) { return a.isSignificant ? -1 : 1; }
        return b.projectedAnnualImpact - a.projectedAnnualImpact;
    });

    /** @type {import('./insights-engine.mjs').InsightResult[]} */
    const insights = [];

    for (const r of results.slice(0, MAX_EXPERIMENTS)) {
        const severity = r.isSignificant
            ? (r.direction === 'regression' ? 'high' : 'medium')
            : 'info';

        const confidenceLabel = r.pValue < 0.01 ? 'Very high (p < 0.01)'
            : r.pValue < 0.05 ? 'High (p < 0.05)'
                : r.pValue < 0.10 ? 'Moderate (p < 0.10)'
                    : 'Low (inconclusive)';

        const ctrChangePP = (r.ctrChange * 100).toFixed(2);
        const arrow = r.direction === 'improvement' ? '↑' : '↓';

        insights.push({
            type: 'seo-experiment',
            severity,
            title: `${_shortPath(r.page)} CTR ${arrow} ${Math.abs(Number(ctrChangePP))}pp`,
            description: `CTR changed from ${(r.baselineCTR * 100).toFixed(2)}% to ${(r.testCTR * 100).toFixed(2)}% (${arrow}${Math.abs(Number(ctrChangePP))}pp). Confidence: ${confidenceLabel}. Projected annual impact: ${r.projectedAnnualImpact} clicks.`,
            data: {
                page: r.page,
                baselineCTR: Math.round(r.baselineCTR * 10000) / 100,
                testCTR: Math.round(r.testCTR * 10000) / 100,
                ctrChangePP: Number(ctrChangePP),
                pValue: Math.round(r.pValue * 1000) / 1000,
                isSignificant: r.isSignificant,
                direction: r.direction,
                confidenceLabel,
                baselineClicks: r.baselineClicks,
                testClicks: r.testClicks,
                baselineImpressions: r.baselineImpressions,
                testImpressions: r.testImpressions,
                projectedAnnualImpact: r.projectedAnnualImpact,
                changeType: r.changeType,
            },
            suggestedAction: r.isSignificant
                ? r.direction === 'improvement'
                    ? `The CTR improvement on ${_shortPath(r.page)} is statistically significant. Keep the current title/meta — it's working. Consider applying a similar pattern to other pages.`
                    : `The CTR regression on ${_shortPath(r.page)} is statistically significant. Revert the recent title/meta change or test a new variation. The current version is underperforming.`
                : `The CTR change on ${_shortPath(r.page)} is not yet statistically significant. Wait for more data (aim for ${MIN_PERIOD_IMPRESSIONS}+ test impressions) before drawing conclusions.`,
            projectedImpact: r.projectedAnnualImpact,
            agentAction: r.isSignificant && r.direction === 'regression'
                ? `rewrite_meta:${r.page}`
                : undefined,
        });
    }

    // Summary insight
    const significant = results.filter(r => r.isSignificant);
    const improvements = significant.filter(r => r.direction === 'improvement');
    const regressions = significant.filter(r => r.direction === 'regression');

    if (results.length > 1) {
        const totalAnnualImpact = improvements.reduce((s, r) => s + r.projectedAnnualImpact, 0);
        insights.unshift({
            type: 'seo-experiment',
            severity: regressions.length > 0 ? 'high' : improvements.length > 0 ? 'medium' : 'info',
            title: `${results.length} SEO experiments detected`,
            description: `${significant.length} statistically significant changes found: ${improvements.length} improvement${improvements.length !== 1 ? 's' : ''}, ${regressions.length} regression${regressions.length !== 1 ? 's' : ''}. ${results.length - significant.length} still inconclusive.`,
            data: {
                totalExperiments: results.length,
                significant: significant.length,
                improvements: improvements.length,
                regressions: regressions.length,
                inconclusive: results.length - significant.length,
                totalAnnualImpact,
            },
            suggestedAction: regressions.length > 0
                ? `${regressions.length} page${regressions.length > 1 ? 's' : ''} showing statistically significant CTR drops. Investigate and revert recent changes on these pages immediately.`
                : improvements.length > 0
                    ? `${improvements.length} page${improvements.length > 1 ? 's' : ''} showing confirmed CTR improvements. Document what changed and replicate the pattern across similar pages.`
                    : `No statistically significant results yet. Continue monitoring — most experiments need 2-4 weeks of data.`,
            projectedImpact: totalAnnualImpact,
        });
    }

    return insights;
}

// ── Statistical Helpers ─────────────────────────────────────────────────

/**
 * Welch's t-test (two-sample, unequal variance).
 * Returns approximate two-tailed p-value.
 *
 * @param {number[]} a - Sample A values
 * @param {number[]} b - Sample B values
 * @returns {number} p-value (0 to 1)
 */
function _welchTTest(a, b) {
    const n1 = a.length;
    const n2 = b.length;
    if (n1 < 2 || n2 < 2) { return 1; }

    const mean1 = a.reduce((s, v) => s + v, 0) / n1;
    const mean2 = b.reduce((s, v) => s + v, 0) / n2;

    const var1 = a.reduce((s, v) => s + (v - mean1) ** 2, 0) / (n1 - 1);
    const var2 = b.reduce((s, v) => s + (v - mean2) ** 2, 0) / (n2 - 1);

    const se1 = var1 / n1;
    const se2 = var2 / n2;
    const se = Math.sqrt(se1 + se2);

    if (se === 0) { return 1; }

    const t = Math.abs(mean1 - mean2) / se;

    // Welch-Satterthwaite degrees of freedom
    const df = (se1 + se2) ** 2 / (
        (se1 ** 2) / (n1 - 1) + (se2 ** 2) / (n2 - 1)
    );

    // Approximate p-value using Student's t-distribution
    // Using regularized incomplete beta function approximation
    return _tDistPValue(t, Math.max(1, Math.round(df)));
}

/**
 * Approximate two-tailed p-value for t-distribution.
 * Uses the series expansion for small df and normal approximation for large df.
 *
 * @param {number} t - t-statistic (absolute value)
 * @param {number} df - degrees of freedom
 * @returns {number} two-tailed p-value
 */
function _tDistPValue(t, df) {
    if (df <= 0 || !isFinite(t)) { return 1; }

    // For large df, approximate with normal distribution
    if (df > 100) {
        return 2 * _normalCDF(-Math.abs(t));
    }

    // Regularized incomplete beta function approach
    const x = df / (df + t * t);
    const a = df / 2;
    const b = 0.5;

    // Simple series approximation of I_x(a, b)
    const betaIncomplete = _regularizedBeta(x, a, b);
    return Math.min(1, Math.max(0, betaIncomplete));
}

/**
 * Approximate regularized incomplete beta function I_x(a, b)
 * using continued fraction expansion (Lentz's algorithm).
 */
function _regularizedBeta(x, a, b) {
    if (x <= 0) { return 0; }
    if (x >= 1) { return 1; }

    // Use the continued fraction for better convergence
    const lnBeta = _lnGamma(a) + _lnGamma(b) - _lnGamma(a + b);
    const front = Math.exp(Math.log(x) * a + Math.log(1 - x) * b - lnBeta);

    // Lentz's continued fraction
    let f = 1;
    let c = 1;
    let d = 1 - (a + b) * x / (a + 1);
    if (Math.abs(d) < 1e-30) { d = 1e-30; }
    d = 1 / d;
    f = d;

    for (let m = 1; m <= 100; m++) {
        // Even step
        let numerator = m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m));
        d = 1 + numerator * d;
        if (Math.abs(d) < 1e-30) { d = 1e-30; }
        c = 1 + numerator / c;
        if (Math.abs(c) < 1e-30) { c = 1e-30; }
        d = 1 / d;
        f *= d * c;

        // Odd step
        numerator = -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1));
        d = 1 + numerator * d;
        if (Math.abs(d) < 1e-30) { d = 1e-30; }
        c = 1 + numerator / c;
        if (Math.abs(c) < 1e-30) { c = 1e-30; }
        d = 1 / d;
        const delta = d * c;
        f *= delta;

        if (Math.abs(delta - 1) < 1e-8) { break; }
    }

    return front * f / a;
}

/**
 * Log-gamma function (Stirling's approximation for larger values,
 * Lanczos approximation for smaller).
 */
function _lnGamma(z) {
    if (z <= 0) { return 0; }
    // Lanczos approximation (g=7)
    const c = [
        0.99999999999980993, 676.5203681218851, -1259.1392167224028,
        771.32342877765313, -176.61502916214059, 12.507343278686905,
        -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
    ];
    let x = c[0];
    for (let i = 1; i < 9; i++) {
        x += c[i] / (z + i - 1);
    }
    const t = z + 6.5;
    return 0.5 * Math.log(2 * Math.PI) + (z - 0.5) * Math.log(t) - t + Math.log(x);
}

/**
 * Standard normal CDF approximation (Abramowitz and Stegun).
 */
function _normalCDF(x) {
    const a1 = 0.254829592;
    const a2 = -0.284496736;
    const a3 = 1.421413741;
    const a4 = -1.453152027;
    const a5 = 1.061405429;
    const p = 0.3275911;

    const sign = x < 0 ? -1 : 1;
    const absX = Math.abs(x);
    const t = 1 / (1 + p * absX);
    const y = 1 - (((((a5 * t + a4) * t) + a3) * t + a2) * t + a1) * t * Math.exp(-absX * absX / 2);

    return 0.5 * (1 + sign * y);
}

// ── General Helpers ─────────────────────────────────────────────────

function _groupBy(arr, key) {
    const result = {};
    for (const item of arr) {
        const k = item[key];
        if (!result[k]) { result[k] = []; }
        result[k].push(item);
    }
    return result;
}

function _shortPath(url) {
    try {
        return new URL(url).pathname;
    } catch {
        return url.length > 60 ? url.slice(0, 57) + '...' : url;
    }
}
