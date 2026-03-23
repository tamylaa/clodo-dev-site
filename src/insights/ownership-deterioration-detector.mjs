/**
 * Ownership Deterioration Detector
 *
 * Detects 7d vs 28d deterioration in answer-surface ownership rollups.
 * Source contract: ownershipTrendline.rollups.{weekly,monthly}.groups.{geo,aeo,aio}
 */

import { loadOwnershipRollupsFromR2 } from './answer-surface-trendline.mjs';
import { OWNERSHIP_DETERIORATION_THRESHOLDS } from '../config/analysis-constants.mjs';

const GROUPS = ['geo', 'aeo', 'aio'];
const CONFIDENCE_RANK = { low: 1, medium: 2, high: 3 };

/**
 * @param {Object} consolidatedData
 * @param {Object} [options]
 * @param {Object} [options.ownershipTrendline]
 * @param {Object} [options.r2Analytics]
 * @param {string} [options.tenantId]
 * @param {string} [options.siteId]
 * @returns {Promise<import('./insights-engine.mjs').InsightResult[]>}
 */
export async function detectOwnershipDeterioration(consolidatedData, options = {}) {
    const trendline = await _resolveTrendline(options);
    if (!trendline?.rollups?.weekly?.groups || !trendline?.rollups?.monthly?.groups) {
        return [];
    }

    const weekly = trendline.rollups.weekly;
    const monthly = trendline.rollups.monthly;

    const candidates = GROUPS.map((group) => {
        const w = weekly.groups[group] || {};
        const m = monthly.groups[group] || {};

        const weeklyShare = Number(w.share || 0);
        const monthlyShare = Number(m.share || 0);
        const drop = Number((weeklyShare - monthlyShare).toFixed(4));
        const weeklySamples = Number(w.samples || 0);
        const confidenceHint = String(w.confidenceHint || m.confidenceHint || 'low');

        return {
            group,
            weeklyShare,
            monthlyShare,
            drop,
            weeklySamples,
            confidenceHint,
        };
    })
        .filter((r) => r.weeklySamples >= OWNERSHIP_DETERIORATION_THRESHOLDS.MIN_WEEKLY_SAMPLES)
        .filter((r) => r.drop <= -OWNERSHIP_DETERIORATION_THRESHOLDS.MIN_DROP_PCT)
        .sort((a, b) => a.drop - b.drop);

    if (candidates.length === 0) {
        return [];
    }

    const confidenceThreshold = CONFIDENCE_RANK[OWNERSHIP_DETERIORATION_THRESHOLDS.MIN_CONFIDENCE] || 2;
    const strongest = candidates[0];
    const strongestConfidence = CONFIDENCE_RANK[strongest.confidenceHint] || 1;

    const hasHighDrop = candidates.some((r) => Math.abs(r.drop) >= OWNERSHIP_DETERIORATION_THRESHOLDS.HIGH_DROP_PCT);
    const severity = hasHighDrop && strongestConfidence >= confidenceThreshold ? 'high' : 'medium';

    const detail = candidates
        .slice(0, 3)
        .map((r) => `${r.group.toUpperCase()} ${_pct(r.weeklyShare)} vs ${_pct(r.monthlyShare)} (${_signedPct(r.drop)})`)
        .join(' · ');

    const projectedImpact = Math.max(
        0,
        Math.round(
            candidates.reduce((sum, r) => sum + (r.weeklySamples * Math.abs(r.drop) * 0.2), 0)
        )
    );

    return [{
        type: 'ownership-deterioration',
        severity,
        title: `Ownership deterioration detected (${weekly.periodKey || '7d'} vs ${monthly.periodKey || '28d'})`,
        description: `Weekly ownership share is deteriorating relative to the monthly baseline on ${candidates.length} surface${candidates.length > 1 ? 's' : ''}. ${detail}`,
        data: {
            signal: 'ownership-deterioration',
            comparison: {
                weeklyPeriod: weekly.periodKey || null,
                monthlyPeriod: monthly.periodKey || null,
                mode: '7d-vs-28d',
            },
            deterioratingSurfaces: candidates,
            strongestDrop: strongest,
        },
        suggestedAction: 'Investigate declining surfaces in Explore, then prioritize answer-format and snippet alignment tasks for the worst-dropping surface first.',
        projectedImpact,
        agentAction: 'investigate_ownership_deterioration',
    }];
}

async function _resolveTrendline(options) {
    if (options?.ownershipTrendline) {
        return options.ownershipTrendline;
    }

    const r2 = options?.r2Analytics;
    const tenantId = options?.tenantId;
    const siteId = options?.siteId;
    if (!r2 || !tenantId || !siteId) {
        return null;
    }

    try {
        return await loadOwnershipRollupsFromR2(r2, {
            tenantId,
            siteId,
            capturedAt: new Date(),
        });
    } catch {
        return null;
    }
}

function _pct(value) {
    return `${Math.round(Number(value || 0) * 100)}%`;
}

function _signedPct(value) {
    const pct = Math.round(Number(value || 0) * 100);
    return pct > 0 ? `+${pct}%` : `${pct}%`;
}
