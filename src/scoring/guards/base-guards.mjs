/**
 * Scoring Guards: Anti-gaming safeguards applied to factors
 */

import { ScoringGuard, FactorAdjustment } from "../scoring-engine.mjs";

/**
 * Quality Gate Guard: Reduce score if quality audits not met
 */
export const QualityGateGuard = new ScoringGuard({
    id: "quality-gate",
    priority: 1, // Run first

    apply(factors, context) {
        const adjustments = [];

        for (const factor of factors) {
            // Check if factor requires audit threshold
            const threshold = 2; // Default: 2 surfaces must be audited for full credit
            const auditCount = (context.qualityAudit?.certified?.length) || 0;
            const activeSurfaces = factor.components?.activeSurfaces || 0;

            // Only apply to factors with audit requirements
            if (
                factor.factorId === "qualification" &&
                (context.registry?.length || 0) >= threshold
            ) {
                if (auditCount < threshold) {
                    // Reduce earned points by 50% if audit threshold not met
                    const reduction = factor.earnedPoints * 0.5;
                    adjustments.push(
                        new FactorAdjustment({
                            factorId: factor.factorId,
                            adjustmentReason: `quality-gate-${threshold}-audit-required`,
                            adjustment: -reduction,
                            confidence: "reduced",
                        })
                    );
                }
            }
        }

        return adjustments;
    },
});

/**
 * Time Decay Guard: Reduce score for stale surfaces (not updated recently)
 */
export const TimeDecayGuard = new ScoringGuard({
    id: "time-decay",
    priority: 2,

    apply(factors, context) {
        const adjustments = [];
        const registry = context.registry || [];

        if (registry.length === 0) return adjustments;

        // Find oldest timestamp across all registries
        const timestamps = registry
            .map((s) => {
                const t = s.updatedAt || s.lastAuditedAt;
                return t ? new Date(t).getTime() : null;
            })
            .filter((t) => t !== null)
            .sort((a, b) => a - b);

        if (timestamps.length === 0) return adjustments;

        const oldestTimestamp = timestamps[0];
        const daysSinceOldestUpdate =
            (Date.now() - oldestTimestamp) / (1000 * 60 * 60 * 24);

        // Apply decay if any data is stale (>30 days)
        if (daysSinceOldestUpdate > 30) {
            for (const factor of factors) {
                // Apply decay proportional to staleness
                const decayFactor = Math.pow(0.5, daysSinceOldestUpdate / 60); // 50% at 60 days
                const minRetention = 0.2;
                const finalFactor = Math.max(minRetention, decayFactor);
                const reduction = factor.earnedPoints * (finalFactor - 1);

                if (Math.abs(reduction) > 0.01) {
                    // Only add adjustment if meaningful
                    adjustments.push(
                        new FactorAdjustment({
                            factorId: factor.factorId,
                            adjustmentReason: `stale-data-decay-${Math.floor(daysSinceOldestUpdate)}-days`,
                            adjustment: reduction,
                            confidence:
                                daysSinceOldestUpdate > 90 ? "low" : "medium",
                        })
                    );
                }
            }
        }

        return adjustments;
    },
});

/**
 * Anti-Double-Count Guard: Prevent surfaces from counting toward multiple factors
 */
export const AntiDoubleCountGuard = new ScoringGuard({
    id: "anti-double-count",
    priority: 3,

    apply(factors, context) {
        const adjustments = [];

        // Map surface types to their PRIMARY factor category
        const surfaceToPrimaryFactor = {
            foundational_platform: "presence",
            owned_properties: "presence",
            partner_integrations: "amplification",
            api_channels: "amplification",
            certified_integrations: "qualification",
        };

        // Track which surface types have been counted
        const surfaceUsage = new Map();

        // Process factors in order
        for (const factor of factors) {
            const components = factor.components || {};

            // Check each component for potential double-counting
            for (const [componentKey, count] of Object.entries(components)) {
                if (typeof count !== "number" || count === 0) continue;

                const primaryFactor = surfaceToPrimaryFactor[componentKey];

                // If this surface should be primary to another factor, don't count it here
                if (
                    primaryFactor &&
                    primaryFactor !== factor.factorId &&
                    surfaceUsage.has(componentKey)
                ) {
                    const priorFactor = surfaceUsage.get(componentKey);
                    adjustments.push(
                        new FactorAdjustment({
                            factorId: factor.factorId,
                            adjustmentReason: `double-count-detected-${componentKey}-primary-in-${priorFactor}`,
                            adjustment: -count,
                            confidence: "excluded",
                        })
                    );
                }

                surfaceUsage.set(componentKey, factor.factorId);
            }
        }

        return adjustments;
    },
});

export default {
    QualityGateGuard,
    TimeDecayGuard,
    AntiDoubleCountGuard,
};
