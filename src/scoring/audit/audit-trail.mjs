/**
 * Scoring Audit Trail: Persistence and drill-down utilities
 */

/**
 * Store and retrieve audit entries (in-memory for now; plug in KV/DB later)
 */
export class AuditTrailStore {
    constructor() {
        this.entries = [];
        this.maxEntries = 10000; // Memory limit
    }

    /**
     * Add audit entry
     */
    add(entry) {
        this.entries.push(entry);

        // Trim if exceeded max
        if (this.entries.length > this.maxEntries) {
            this.entries = this.entries.slice(-this.maxEntries);
        }

        return entry;
    }

    /**
     * Query audit entries
     */
    query(filters = {}) {
        return this.entries.filter((entry) => {
            if (filters.userId && entry.userId !== filters.userId) return false;
            if (filters.engineId && entry.engineId !== filters.engineId)
                return false;
            if (filters.type && entry.type !== filters.type) return false;
            if (filters.reason && entry.reason !== filters.reason) return false;
            if (filters.from && entry.timestamp < filters.from) return false;
            if (filters.to && entry.timestamp > filters.to) return false;
            return true;
        });
    }

    /**
     * Get entries for user, sorted by date descending
     */
    getUserHistory(userId, limit = 50) {
        return this.query({ userId })
            .sort((a, b) => b.timestamp - a.timestamp)
            .slice(0, limit);
    }

    /**
     * Get calibration history
     */
    getCalibrationHistory(engineId, limit = 10) {
        return this.query({ engineId, type: "calibration" })
            .sort((a, b) => b.timestamp - a.timestamp)
            .slice(0, limit);
    }

    /**
     * Get score change delta
     */
    getScoreDelta(userId, engineId, intervalHours = 24) {
        const now = Date.now();
        const from = now - intervalHours * 60 * 60 * 1000;

        const entries = this.query({
            userId,
            engineId,
            type: "calculation",
            from,
            to: now,
        })
            .sort((a, b) => a.timestamp - b.timestamp);

        if (entries.length < 2) return null;

        const first = entries[0].finalScore;
        const last = entries[entries.length - 1].finalScore;

        return {
            priorScore: first?.score || 0,
            currentScore: last?.score || 0,
            delta: (last?.score || 0) - (first?.score || 0),
            intervalHours,
            entries: entries.length,
        };
    }

    /**
     * Clear old entries
     */
    pruneOlderThan(daysAgo) {
        const cutoff = Date.now() - daysAgo * 24 * 60 * 60 * 1000;
        const count = this.entries.length;
        this.entries = this.entries.filter((e) => e.timestamp >= cutoff);
        return { removed: count - this.entries.length, remaining: this.entries.length };
    }

    /**
     * Export for backup
     */
    export() {
        return JSON.stringify(this.entries);
    }

    /**
     * Import from backup
     */
    import(jsonString) {
        try {
            this.entries = JSON.parse(jsonString);
            return { success: true, count: this.entries.length };
        } catch (e) {
            return { success: false, error: e.message };
        }
    }
}

/**
 * Drill-down utilities for factor analysis
 */
export class FactorDrilldown {
    /**
     * Get detailed breakdown for a single factor across all user's scores
     */
    static getFactorTimeline(auditStore, userId, engineId, factorId, limit = 20) {
        const entries = auditStore
            .query({ userId, engineId, type: "calculation" })
            .sort((a, b) => b.timestamp - a.timestamp)
            .slice(0, limit);

        return entries.map((entry) => {
            const factorScore = entry.guardedScores?.find(
                (fs) => fs.factorId === factorId
            );

            return {
                timestamp: entry.timestamp,
                factorId,
                earned: factorScore?.earnedPoints || 0,
                max: factorScore?.maxPoints || 0,
                percentage: factorScore
                    ? Math.round((factorScore.earnedPoints / factorScore.maxPoints) * 100)
                    : 0,
                confidence: factorScore?.confidence || "unknown",
                components: factorScore?.components || {},
                auditNotes: factorScore?.auditNotes || "",
            };
        });
    }

    /**
     * Get improvement opportunities for a factor
     * Note: accepts both earnedPoints/maxPoints and earned/max field names
     */
    static getImprovementOpportunities(factorScore, registryData) {
        const opportunities = [];
        const { factorId, components } = factorScore;
        // Normalize field names: accept both earnedPoints and earned
        const earned = factorScore.earnedPoints ?? factorScore.earned ?? 0;
        const max = factorScore.maxPoints ?? factorScore.max ?? 1;

        if (earned >= max) {
            return [
                {
                    description: "Factor at maximum score",
                    type: "info",
                    priority: "low",
                },
            ];
        }

        const gap = max - earned;

        switch (factorId) {
            case "presence":
                const activeCount = components?.activeSurfaces || 0;
                const partialCount = components?.partialSurfaces || 0;
                const pendingOnlyCount = components?.pendingOnlySurfaces || 0;
                const confidenceWeight = Number(components?.confidenceWeight || 1);
                const inactiveCount =
                    (registryData?.length || 0) - activeCount - partialCount;

                if (partialCount > 0) {
                    opportunities.push({
                        description: `Activate ${partialCount} partial surface(s) for +${partialCount * 0.5} points`,
                        type: "action",
                        priority: "high",
                        action: "activate-partials",
                        potential: partialCount * 0.5,
                    });
                }

                if (inactiveCount > 0) {
                    opportunities.push({
                        description: `Add ${Math.ceil(gap)} new active surface(s) for full +${gap} points`,
                        type: "action",
                        priority: "high",
                        action: "add-surfaces",
                        potential: gap,
                    });
                }

                if (pendingOnlyCount > 0) {
                    opportunities.push({
                        description: `Verify ${pendingOnlyCount} pending proof-backed surface(s) to unlock confidence-weighted points`,
                        type: "action",
                        priority: "high",
                        action: "verify-pending-proofs",
                        potential: Number(Math.min(gap, pendingOnlyCount * 0.4).toFixed(2)),
                    });
                }

                if (confidenceWeight < 0.95 && partialCount === 0 && inactiveCount === 0) {
                    opportunities.push({
                        description: "Increase verification confidence (more verified links or API-backed evidence) to recover weighted points",
                        type: "action",
                        priority: "medium",
                        action: "improve-evidence-confidence",
                        potential: Number(Math.min(gap, 0.8).toFixed(2)),
                    });
                }
                break;

            case "amplification":
                const totalApiConnections = components?.totalApiConnections || 0;
                const dataComprehensionScore = Number(components?.dataComprehensionScore || 0);
                const reachPillarScore = Number(components?.reachPillarScore || 0);
                const messageComprehensivenessScore = Number(components?.messageComprehensivenessScore || 0);
                const uniqueHostCount = Number(components?.uniqueHostCount || 0);
                const verifiedProofCount = Number(components?.verifiedProofCount || 0);
                const totalChannels = Number(components?.totalChannels || 0);
                const traditionalChannels = Number(components?.traditionalChannels || 0);
                const nonTraditionalChannels = Number(components?.nonTraditionalChannels || 0);
                const ownedChannels = Number(components?.ownedChannels || 0);
                const evidenceBackedChannels = Number(components?.evidenceBackedChannels || 0);
                const missingProvisionChannels = Number(components?.missingProvisionChannels || 0);
                const dataProvisionCoverage = Number(components?.dataProvisionCoverage || 0);
                const channelMixCoverage = Number(components?.channelMixCoverage || 0);
                const messageLibraryCoverage = Number(components?.messageLibraryCoverage || 0);
                const messageFormatCoverage = Number(components?.messageFormatCoverage || 0);
                const needed = Math.ceil(
                    Math.max(
                        4,
                        missingProvisionChannels > 0 ? missingProvisionChannels : gap * 5
                    )
                );

                const pillars = [
                    {
                        id: "data",
                        score: dataComprehensionScore,
                        description:
                            "Strengthen data comprehension by filling telemetry gaps and improving confidence across active channels",
                        type: "action",
                        priority: "high",
                        action: "improve-data-comprehension",
                        potential: Number(Math.min(gap, Math.max(0.8, gap * 0.45)).toFixed(2)),
                        details: `Provisioned channels ${evidenceBackedChannels}/${Math.max(1, totalChannels)} (${Math.round(dataProvisionCoverage * 100)}%), unique hosts ${uniqueHostCount}, verified signals ${verifiedProofCount}`,
                    },
                    {
                        id: "reach",
                        score: reachPillarScore,
                        description: `Expand reach across traditional and non-traditional channels with ~${needed} additional channel signals for +${Number(gap.toFixed(1))} points`,
                        type: "action",
                        priority: "high",
                        action: "expand-api-reach",
                        potential: Number(Math.min(gap, Math.max(1.0, gap * 0.5)).toFixed(2)),
                        details: `Traditional ${traditionalChannels}, non-traditional ${nonTraditionalChannels}, owned ${ownedChannels}; mix coverage ${Math.round(channelMixCoverage * 100)}%`,
                    },
                    {
                        id: "message",
                        score: messageComprehensivenessScore,
                        description:
                            "Increase message comprehensiveness with short-form, long-form, and personalized variants per channel",
                        type: "action",
                        priority: "high",
                        action: "improve-message-comprehensiveness",
                        potential: Number(Math.min(gap, Math.max(0.8, gap * 0.4)).toFixed(2)),
                        details: `Message library coverage ${Math.round(messageLibraryCoverage * 100)}%, format coverage ${Math.round(messageFormatCoverage * 100)}%, API links ${totalApiConnections}`,
                    },
                ];

                pillars
                    .sort((left, right) => left.score - right.score)
                    .forEach((pillar) => {
                        if (pillar.score >= 0.85) {
                            return;
                        }
                        opportunities.push(pillar);
                    });

                if (opportunities.length === 0) {
                    opportunities.push({
                        description:
                            "Keep amplification balanced across data comprehension, reach breadth/depth, and message comprehensiveness",
                        type: "action",
                        priority: "medium",
                        action: "maintain-amplification-balance",
                        potential: Number(Math.min(gap, 0.6).toFixed(2)),
                    });
                }
                break;

            case "qualification":
                const qualifiedCount = components?.qualifiedSurfaces || 0;
                if (qualifiedCount === 0) {
                    opportunities.push({
                        description: `Get first surface quality-audited for +${max} points`,
                        type: "action",
                        priority: "high",
                        action: "audit-first-surface",
                        potential: max,
                    });
                } else {
                    opportunities.push({
                        description: `Audit additional surfaces for distribution quality coverage`,
                        type: "action",
                        priority: "medium",
                        action: "audit-more-surfaces",
                        potential: gap,
                    });
                }
                break;

            default:
                break;
        }

        return opportunities;
    }

    /**
     * Get next milestone and steps to reach it
     */
    static getNextMilestone(currentScore, maxScore = 100) {
        const milestones = [
            { score: 25, label: "Starter", description: "Basic presence established" },
            { score: 50, label: "Growing", description: "Solid presence and initial reach" },
            { score: 75, label: "Mature", description: "Strong reach with quality focus" },
            { score: 100, label: "Optimized", description: "Maximum discoverability achieved" },
        ];

        const nextMilestone = milestones.find((m) => m.score > currentScore);

        if (!nextMilestone) {
            return {
                current: "Optimized",
                next: null,
                pointsRemaining: 0,
            };
        }

        return {
            current: milestones
                .filter((m) => m.score <= currentScore)
                .pop()?.label || "Starting",
            next: nextMilestone.label,
            nextDescription: nextMilestone.description,
            nextScore: nextMilestone.score,
            pointsRemaining: nextMilestone.score - Math.round(currentScore),
        };
    }
}

// Global audit store instance (will be replaced with persistent store later)
export const globalAuditStore = new AuditTrailStore();

export default {
    AuditTrailStore,
    FactorDrilldown,
    globalAuditStore,
};
