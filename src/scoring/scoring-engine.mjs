/**
 * Scoring Engine: Core orchestrator for composable, extensible scoring systems
 * Handles factor computation, guard application, aggregation, calibration, and audit trails
 */

// ============================================================================
// Type Definitions
// ============================================================================

/**
 * Factor: A single scoring dimension (e.g., Presence, Amplification, Qualification)
 */
export class Factor {
    constructor(config) {
        this.id = config.id;
        this.category = config.category;
        this.maxPoints = config.maxPoints;
        this.weightPercentage = config.weightPercentage ?? 0;
        this.statusMultipliers = config.statusMultipliers ?? {
            active: 1.0,
            partial: 0.5,
            not_active: 0,
        };
        this.confidenceGates = config.confidenceGates ?? {
            dataComplexity: "simple",
        };
        this.timeDecayConfig = config.timeDecayConfig;
        this.compute = config.compute;
    }
}

/**
 * FactorScore: Output from factor computation
 */
export class FactorScore {
    constructor({
        factorId,
        earnedPoints,
        maxPoints,
        multiplier = 1.0,
        confidence = "medium",
        components = {},
        auditNotes = "",
    }) {
        this.factorId = factorId;
        this.earnedPoints = earnedPoints;
        this.maxPoints = maxPoints;
        this.multiplier = multiplier;
        this.confidence = confidence;
        this.components = components;
        this.auditNotes = auditNotes;
    }
}

/**
 * ScoringGuard: Anti-gaming safeguard applied to factors
 */
export class ScoringGuard {
    constructor(config) {
        this.id = config.id;
        this.priority = config.priority;
        this.apply = config.apply;
    }
}

/**
 * FactorAdjustment: Result of guard application
 */
export class FactorAdjustment {
    constructor({
        factorId,
        adjustmentReason,
        adjustment = 0,
        confidence = "medium",
    }) {
        this.factorId = factorId;
        this.adjustmentReason = adjustmentReason;
        this.adjustment = adjustment;
        this.confidence = confidence;
    }
}

/**
 * ScoringResult: Final aggregated score
 */
export class ScoringResult {
    constructor({
        score = 0,
        maxScore = 100,
        breakdown = {},
        factorScores = [],
        overallConfidence = "medium",
        timestamp = Date.now(),
    }) {
        this.score = score;
        this.maxScore = maxScore;
        this.breakdown = breakdown;
        this.factorScores = factorScores;
        this.overallConfidence = overallConfidence;
        this.timestamp = timestamp;
    }
}

/**
 * ScoringAuditEntry: Immutable record of scoring event
 */
export class ScoringAuditEntry {
    constructor({
        timestamp = Date.now(),
        engineId,
        userId,
        type = "calculation",
        reason = "routine_calculation",
        input = null,
        factorScores = [],
        guardedScores = [],
        finalScore = null,
        priorWeights = null,
        newWeights = null,
        signals = [],
        adjustmentNotes = "",
    }) {
        this.timestamp = timestamp;
        this.engineId = engineId;
        this.userId = userId;
        this.type = type;
        this.reason = reason;
        this.input = input;
        this.factorScores = factorScores;
        this.guardedScores = guardedScores;
        this.finalScore = finalScore;
        this.priorWeights = priorWeights;
        this.newWeights = newWeights;
        this.signals = signals;
        this.adjustmentNotes = adjustmentNotes;
    }
}

// ============================================================================
// Scoring Engine: Core Orchestrator
// ============================================================================

export class ScoringEngine {
    constructor(config = {}) {
        this.engineId = config.engineId || "default";
        this.factors = new Map();
        this.guards = new Map();
        this.auditTrail = [];
        this.calibrationCadence = config.calibrationCadence || "monthly";
        this.auditTrailRetention = config.auditTrailRetention || 90;

        // Register factors
        if (config.factors) {
            for (const factor of config.factors) {
                this.registerFactor(factor);
            }
        }

        // Register guards
        if (config.guards) {
            for (const guard of config.guards) {
                this.registerGuard(guard);
            }
        }
    }

    /**
     * Register a factor with the engine
     */
    registerFactor(factor) {
        if (!factor.id) throw new Error("Factor must have an id");
        if (!factor.compute) throw new Error("Factor must have a compute function");
        this.factors.set(factor.id, factor);
    }

    /**
     * Register a guard with the engine
     */
    registerGuard(guard) {
        if (!guard.id) throw new Error("Guard must have an id");
        if (!guard.priority) throw new Error("Guard must have a priority");
        if (!guard.apply) throw new Error("Guard must have an apply function");
        this.guards.set(guard.id, guard);
    }

    /**
     * Main scoring pipeline: compute → guard → aggregate → audit
     */
    computeScore(input) {
        const {
            userId,
            factorInput,
            guardContext = {},
            weights = null,
            reason = "routine_calculation",
        } = input;

        // 1. Compute per-factor scores
        const factorScores = Array.from(this.factors.values()).map((factor) =>
            factor.compute(factorInput)
        );

        // 2. Apply guards in priority order
        const guardedScores = this.applyGuards(factorScores, guardContext);

        // 3. Aggregate with weights
        const aggregated = this.aggregate(guardedScores, weights);

        // 4. Record audit trail
        this.recordAudit(
            new ScoringAuditEntry({
                timestamp: Date.now(),
                engineId: this.engineId,
                userId,
                type: "calculation",
                reason,
                input,
                factorScores,
                guardedScores,
                finalScore: aggregated,
            })
        );

        return aggregated;
    }

    /**
     * Apply guards in priority order
     */
    applyGuards(scores, context) {
        let adjusted = [...scores];

        // Sort guards by priority (ascending)
        const sortedGuards = Array.from(this.guards.values()).sort(
            (a, b) => a.priority - b.priority
        );

        for (const guard of sortedGuards) {
            const result = guard.apply(adjusted, context);

            if (!Array.isArray(result)) continue;
            if (result.length === 0) continue;

            // Guard returned explicit factor adjustments.
            if (result[0] instanceof FactorAdjustment) {
                adjusted = this.applyAdjustments(adjusted, result);
                continue;
            }

            // Guard returned a full replacement score list.
            adjusted = result;
        }

        return adjusted;
    }

    /**
     * Apply factor adjustments from guards
     */
    applyAdjustments(scores, adjustments) {
        const adjusted = new Map(scores.map((s) => [s.factorId, s]));

        for (const adj of adjustments) {
            const score = adjusted.get(adj.factorId);
            if (score) {
                const newEarned = Math.max(
                    0,
                    Math.min(score.maxPoints, score.earnedPoints + adj.adjustment)
                );
                score.earnedPoints = newEarned;
                score.confidence = adj.confidence || score.confidence;
                score.auditNotes =
                    (score.auditNotes || "") +
                    (score.auditNotes ? "\n" : "") +
                    `[${adj.adjustmentReason}]`;
            }
        }

        return Array.from(adjusted.values());
    }

    /**
     * Aggregate factor scores into final score
     */
    aggregate(scores, weights = null) {
        if (!scores || scores.length === 0) {
            return new ScoringResult({
                score: 0,
                maxScore: 100,
                breakdown: {},
                factorScores: [],
                overallConfidence: "low",
                timestamp: Date.now(),
            });
        }

        let totalPercentage = 0;
        const breakdown = {};
        let confidenceSum = 0;
        const confidenceMap = { high: 3, medium: 2, low: 1 };

        for (const score of scores) {
            // Get weight percentage (default to factor's maxPoints as proportion)
            const weight = weights?.[score.factorId] ?? (score.maxPoints / 10);
            const scorePercentage = score.earnedPoints / score.maxPoints;

            breakdown[score.factorId] = {
                earned: score.earnedPoints,
                max: score.maxPoints,
                percentage: Math.round(scorePercentage * 100),
                weight,
                confidence: score.confidence,
            };

            totalPercentage += scorePercentage * weight;
            confidenceSum += confidenceMap[score.confidence] || 2;
        }

        // Normalize to 0-100 scale
        const totalWeight = Object.values(weights || {}).reduce((a, b) => a + b, 0) ||
            scores.reduce((a, s) => a + (s.maxPoints / 10), 0) || 10;
        const finalScore = (totalPercentage / totalWeight) * 100;

        const overallConfidence = this.labelConfidence(
            confidenceSum / scores.length
        );

        return new ScoringResult({
            score: Math.round(Math.max(0, Math.min(100, finalScore))),
            maxScore: 100,
            breakdown,
            factorScores: scores,
            overallConfidence,
            timestamp: Date.now(),
        });
    }

    /**
     * Calibrate factor weights
     */
    calibrateWeights(observedOutcomes, newWeights) {
        // Validate weights sum to 100
        const sum = Object.values(newWeights).reduce((a, b) => a + b, 0);
        if (Math.abs(sum - 100) > 0.1) {
            throw new Error(`Weights must sum to 100, got ${sum}`);
        }

        // Record calibration audit
        const priorWeights = this.getCurrentWeights();
        this.recordAudit(
            new ScoringAuditEntry({
                timestamp: Date.now(),
                engineId: this.engineId,
                type: "calibration",
                reason: "scheduled_recalibration",
                priorWeights,
                newWeights,
                signals: observedOutcomes,
            })
        );

        // Update factors
        for (const [factorId, weight] of Object.entries(newWeights)) {
            const factor = this.factors.get(factorId);
            if (factor) {
                factor.weightPercentage = weight;
            }
        }

        return {
            success: true,
            priorWeights,
            newWeights,
            calibrationTimestamp: Date.now(),
        };
    }

    /**
     * Get audit trail with optional filters
     */
    getAuditTrail(filters = {}) {
        return this.auditTrail.filter((entry) => {
            if (filters.userId && entry.userId !== filters.userId) return false;
            if (filters.from && entry.timestamp < filters.from) return false;
            if (filters.to && entry.timestamp > filters.to) return false;
            if (filters.type && entry.type !== filters.type) return false;
            return true;
        });
    }

    /**
     * Record audit entry and prune old entries
     */
    recordAudit(entry) {
        this.auditTrail.push(entry);

        // Prune old entries
        const retentionMs = this.auditTrailRetention * 24 * 60 * 60 * 1000;
        this.auditTrail = this.auditTrail.filter(
            (e) => Date.now() - e.timestamp < retentionMs
        );
    }

    /**
     * Get current factor weights
     */
    getCurrentWeights() {
        const weights = {};
        for (const [id, factor] of this.factors) {
            weights[id] = factor.weightPercentage || 0;
        }
        return weights;
    }

    /**
     * Get factor breakdown detail
     */
    getFactorBreakdown(score) {
        return score.factorScores.map((fs) => ({
            factorId: fs.factorId,
            earned: fs.earnedPoints,
            max: fs.maxPoints,
            percentage: Math.round((fs.earnedPoints / fs.maxPoints) * 100),
            confidence: fs.confidence,
            components: fs.components,
            auditNotes: fs.auditNotes,
        }));
    }

    /**
     * Get drill-down for specific factor
     */
    getFactorDrilldown(factorId, registryData, qualityAudit = null) {
        const factor = this.factors.get(factorId);
        if (!factor) return null;

        const factorScore = factor.compute({
            registryData,
            qualityAudit,
            lastUpdatedAt: new Date(),
        });

        return {
            factorId,
            factorName: this.friendlyFactorName(factorId),
            currentScore: factorScore,
            breakdown: this.getFactorBreakdown(new ScoringResult({ factorScores: [factorScore] })),
            maxPoints: factor.maxPoints,
            weight: factor.weightPercentage,
        };
    }

    /**
     * Convert confidence score to label
     */
    labelConfidence(score) {
        if (score >= 2.5) return "high";
        if (score >= 1.5) return "medium";
        return "low";
    }

    /**
     * Friendly factor name for UI
     */
    friendlyFactorName(factorId) {
        const names = {
            presence: "Presence",
            amplification: "Amplification",
            qualification: "Qualification",
            coverage: "Coverage",
            freshness: "Freshness",
            quality: "Quality",
        };
        return names[factorId] || factorId;
    }

    /**
     * Export scoring configuration
     */
    exportConfig() {
        return {
            engineId: this.engineId,
            factors: Array.from(this.factors.values()).map((f) => ({
                id: f.id,
                category: f.category,
                maxPoints: f.maxPoints,
                weightPercentage: f.weightPercentage,
                confidenceGates: f.confidenceGates,
            })),
            guards: Array.from(this.guards.values()).map((g) => ({
                id: g.id,
                priority: g.priority,
            })),
            calibrationCadence: this.calibrationCadence,
            auditTrailRetention: this.auditTrailRetention,
        };
    }
}

export default ScoringEngine;
