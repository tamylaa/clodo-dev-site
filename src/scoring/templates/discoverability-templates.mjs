/**
 * Scoring Engine Templates: Pre-configured engines for different segments
 */

import ScoringEngine from "../scoring-engine.mjs";
import {
    PresenceFactor,
    AmplificationFactor,
    QualificationFactor,
} from "../factors/discoverability-factors.mjs";
import {
    QualityGateGuard,
    TimeDecayGuard,
    AntiDoubleCountGuard,
} from "../guards/base-guards.mjs";

/**
 * Early-Stage SaaS Template
 * Focus: Building presence and initial reach
 * Weights: Presence 40% | Amplification 40% | Qualification 20%
 * Cadence: Monthly calibration
 */
export function createEarlyStageDiscoverabilityEngine() {
    const presenceFactor = Object.create(PresenceFactor);
    presenceFactor.maxPoints = 4;
    presenceFactor.weightPercentage = 40;

    const amplificationFactor = Object.create(AmplificationFactor);
    amplificationFactor.maxPoints = 4;
    amplificationFactor.weightPercentage = 40;

    const qualificationFactor = Object.create(QualificationFactor);
    qualificationFactor.maxPoints = 2;
    qualificationFactor.weightPercentage = 20;
    qualificationFactor.confidenceGates = {
        dataComplexity: "moderate",
        auditRequiredThreshold: 1, // Less strict for early stage
    };

    const engine = new ScoringEngine({
        engineId: "discoverability-early-stage-saas",
        factors: [presenceFactor, amplificationFactor, qualificationFactor],
        guards: [QualityGateGuard, TimeDecayGuard, AntiDoubleCountGuard],
        calibrationCadence: "monthly",
        auditTrailRetention: 60,
    });

    return engine;
}

/**
 * Mature Ecommerce Template
 * Focus: Optimizing reach and quality at scale
 * Weights: Presence 20% | Amplification 50% | Qualification 30%
 * Cadence: Quarterly calibration
 */
export function createMatureEcommerceDiscoverabilityEngine() {
    const presenceFactor = Object.create(PresenceFactor);
    presenceFactor.maxPoints = 3;
    presenceFactor.weightPercentage = 20;
    presenceFactor.timeDecayConfig = {
        enabled: true,
        halfLifeDays: 120, // Longer decay window for mature ops
        minRetention: 0.1,
    };

    const amplificationFactor = Object.create(AmplificationFactor);
    amplificationFactor.maxPoints = 5;
    amplificationFactor.weightPercentage = 50;
    amplificationFactor.timeDecayConfig = {
        enabled: true,
        halfLifeDays: 90,
        minRetention: 0.2,
    };

    const qualificationFactor = Object.create(QualificationFactor);
    qualificationFactor.maxPoints = 2;
    qualificationFactor.weightPercentage = 30;
    qualificationFactor.confidenceGates = {
        dataComplexity: "complex",
        auditRequiredThreshold: 3, // Strict quality bar
    };

    const engine = new ScoringEngine({
        engineId: "discoverability-mature-ecommerce",
        factors: [presenceFactor, amplificationFactor, qualificationFactor],
        guards: [QualityGateGuard, TimeDecayGuard, AntiDoubleCountGuard],
        calibrationCadence: "quarterly",
        auditTrailRetention: 180,
    });

    return engine;
}

/**
 * Generic Discoverability Engine (Starter)
 * Balanced weights for general-purpose use
 * Weights: Equal distribution (30/50/20 as per original design)
 */
export function createGeneralDiscoverabilityEngine() {
    const engine = new ScoringEngine({
        engineId: "discoverability-general",
        factors: [PresenceFactor, AmplificationFactor, QualificationFactor],
        guards: [QualityGateGuard, TimeDecayGuard, AntiDoubleCountGuard],
        calibrationCadence: "monthly",
        auditTrailRetention: 90,
    });

    return engine;
}

/**
 * Factory: Create appropriate engine based on context
 */
export function createDiscoverabilityEngine(segment = "general", industryType = null) {
    switch (segment) {
        case "early-stage":
            return createEarlyStageDiscoverabilityEngine();
        case "mature-ecommerce":
            return createMatureEcommerceDiscoverabilityEngine();
        case "general":
        default:
            return createGeneralDiscoverabilityEngine();
    }
}

export default {
    createEarlyStageDiscoverabilityEngine,
    createMatureEcommerceDiscoverabilityEngine,
    createGeneralDiscoverabilityEngine,
    createDiscoverabilityEngine,
};
