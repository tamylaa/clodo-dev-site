/**
 * Index Quality Detector
 *
 * Builds an index quality ratio from URL Inspection output and flags index-bloat
 * risk when the non-indexed portion is high or dominated by blocking reasons.
 */

import {
    INDEX_QUALITY_THRESHOLDS,
    INDEX_QUALITY_SEVERITY,
} from '../config/analysis-constants.mjs';

/**
 * @param {Object} consolidatedData
 * @param {Object} [options]
 * @param {Object} [options.indexingResults]
 * @returns {import('./insights-engine.mjs').InsightResult[]}
 */
export function detectIndexQuality(consolidatedData, options = {}) {
    const report = options.indexingResults;
    const rows = report?.results || [];
    if (!Array.isArray(rows) || rows.length < INDEX_QUALITY_THRESHOLDS.MIN_INSPECTED_URLS) {
        return [];
    }

    const pageImpressions = _buildPageImpressionLookup(consolidatedData);
    const indexedRows = [];
    const nonIndexedRows = [];

    for (const row of rows) {
        if (!row?.url) { continue; }
        if (_isIndexed(row)) {
            indexedRows.push(row);
        } else {
            nonIndexedRows.push(row);
        }
    }

    const inspected = indexedRows.length + nonIndexedRows.length;
    if (inspected === 0) { return []; }

    const indexedRatio = indexedRows.length / inspected;
    const nonIndexedRatio = nonIndexedRows.length / inspected;

    const nonIndexedWithImpressions = nonIndexedRows
        .map(r => ({
            url: r.url,
            path: _normPath(r.url),
            indexingState: r.indexingState || r.coverageState || r.verdict || 'UNKNOWN',
            impressions: pageImpressions[_normPath(r.url)] || 0,
        }))
        .sort((a, b) => b.impressions - a.impressions);

    const recoverableImpressions = nonIndexedWithImpressions
        .reduce((s, r) => s + (r.impressions || 0), 0);

    const reasonCounts = _countReasons(nonIndexedRows);
    const blockingRatio = _blockingRatio(reasonCounts, nonIndexedRows.length);

    const severity = nonIndexedRatio >= INDEX_QUALITY_THRESHOLDS.HIGH_NON_INDEXED_RATIO
        ? INDEX_QUALITY_SEVERITY.HIGH
        : nonIndexedRatio >= INDEX_QUALITY_THRESHOLDS.WARN_NON_INDEXED_RATIO
            ? INDEX_QUALITY_SEVERITY.WARN
            : INDEX_QUALITY_SEVERITY.HEALTHY;

    const insights = [];

    insights.push({
        type: 'index-quality',
        severity,
        title: `Index quality ratio: ${Math.round(indexedRatio * 100)}% indexed (${indexedRows.length}/${inspected})`,
        description: nonIndexedRows.length > 0
            ? `${nonIndexedRows.length} inspected URL${nonIndexedRows.length !== 1 ? 's are' : ' is'} not indexed. A high non-indexed ratio often indicates index-bloat, crawl gating, or low-value URL inventory.`
            : 'All inspected URLs are indexed. Continue monitoring to catch regressions early.',
        data: {
            inspected,
            indexed: indexedRows.length,
            notIndexed: nonIndexedRows.length,
            indexedRatio: Number(indexedRatio.toFixed(3)),
            nonIndexedRatio: Number(nonIndexedRatio.toFixed(3)),
            recoverableImpressions,
            topNonIndexedPages: nonIndexedWithImpressions.slice(0, 10),
            reasonBreakdown: reasonCounts,
        },
        suggestedAction: nonIndexedRows.length > 0
            ? 'Prioritize non-indexed pages that already have impressions. Resolve indexing states by intent: canonical/noindex cleanup, crawl unblock, and duplicate consolidation.'
            : 'Keep URL inventory disciplined and continue periodic URL Inspection sampling.',
        projectedImpact: Math.round(recoverableImpressions * 0.03),
    });

    if (blockingRatio >= INDEX_QUALITY_THRESHOLDS.BLOCKING_REASON_RATIO_WARN) {
        insights.push({
            type: 'index-quality',
            severity: INDEX_QUALITY_SEVERITY.WARN,
            title: `${Math.round(blockingRatio * 100)}% of non-indexed URLs are crawl-blocked or excluded`,
            description: 'A material share of non-indexed URLs are blocked by robots, noindex, or fetch/crawl constraints. This points to technical hygiene issues rather than normal recency lag.',
            data: {
                blockingRatio: Number(blockingRatio.toFixed(3)),
                reasonBreakdown: reasonCounts,
            },
            suggestedAction: 'Audit robots/noindex directives and canonical targets for blocked URLs. Keep intentional exclusions, and unblock URLs that should rank.',
            projectedImpact: Math.round(recoverableImpressions * 0.015),
        });
    }

    return insights;
}

function _isIndexed(row) {
    const verdict = String(row.verdict || '').toUpperCase();
    const coverage = String(row.indexingState || row.coverageState || '').toUpperCase();
    if (verdict === 'PASS') { return true; }
    if (!coverage) { return false; }
    return coverage.includes('INDEXED') && !coverage.includes('NOT_INDEXED');
}

function _countReasons(nonIndexedRows) {
    const counts = {};
    for (const row of nonIndexedRows) {
        const reason = String(row.indexingState || row.coverageState || row.verdict || 'UNKNOWN').toUpperCase();
        counts[reason] = (counts[reason] || 0) + 1;
    }
    return Object.fromEntries(
        Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 8)
    );
}

function _blockingRatio(reasonCounts, totalNonIndexed) {
    if (!totalNonIndexed) { return 0; }
    const blockingKeywords = ['ROBOTS', 'NOINDEX', 'FETCH', 'BLOCK', 'CRAWL'];
    let blocking = 0;
    for (const [reason, count] of Object.entries(reasonCounts)) {
        if (blockingKeywords.some(k => reason.includes(k))) {
            blocking += count;
        }
    }
    return blocking / totalNonIndexed;
}

function _buildPageImpressionLookup(consolidatedData) {
    const lookup = {};
    const qpm = consolidatedData?.gsc?.queryPageMap || [];
    for (const row of qpm) {
        const path = _normPath(row.page);
        if (!path) { continue; }
        lookup[path] = (lookup[path] || 0) + (row.impressions || 0);
    }
    return lookup;
}

function _normPath(url) {
    if (!url) { return ''; }
    try {
        const parsed = new URL(url);
        const path = parsed.pathname.replace(/\/+$/, '');
        return path || '/';
    } catch {
        const raw = String(url).split('?')[0].split('#')[0].replace(/\/+$/, '');
        return raw || '/';
    }
}
