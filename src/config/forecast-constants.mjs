/**
 * Forecast Constants — numeric thresholds and defaults for the
 * Predictive Analytics Service (Holt-Winters, linear, briefing).
 *
 * Centralises all magic numbers from predictive-analytics.mjs so they
 * can be tuned in one place and referenced consistently.
 *
 * @module config/forecast-constants
 */

// ── Analysis Window Defaults ──────────────────────────────────────────
export const FORECAST_DEFAULTS = Object.freeze({
    /** Default history window in days */
    DAYS: 30,

    /** Default number of days to project forward */
    FORECAST_DAYS: 7,

    /** Base confidence multiplier for prediction intervals */
    CONFIDENCE: 0.85,

    /** Minimum data points required before running trend analysis */
    MIN_DATA_POINTS: 7,
});

// ── Statistical Thresholds ────────────────────────────────────────────
export const FORECAST_THRESHOLDS = Object.freeze({
    /** R² above which a trend is considered "strong" */
    R2_STRONG: 0.6,

    /** R² above which a trend is considered "moderate" */
    R2_MODERATE: 0.3,

    /** Relative slope (slope/average) threshold to classify as increasing/decreasing */
    DIRECTION_NOISE: 0.005,

    /** Z-score for 95% prediction intervals (±1.96σ) */
    Z_SCORE_95: 1.96,

    /** Seasonal period in days (7 = weekly day-of-week cycle) */
    SEASON_LENGTH: 7,
});

// ── SERP Position Thresholds ──────────────────────────────────────────
export const POSITION_THRESHOLDS = Object.freeze({
    /** Top 5 SERP positions */
    TOP5: 5,

    /** First page (positions 1–10) */
    PAGE1: 10,

    /** Second page (positions 11–20) */
    PAGE2: 20,

    /** Upper bound of "striking distance" window (positions 6–15) */
    STRIKING_DISTANCE_HIGH: 15,

    /** Lower bound of "striking distance" window */
    STRIKING_DISTANCE_LOW: 5,
});

// ── Impression Volume Floors ──────────────────────────────────────────
export const IMPRESSION_THRESHOLDS = Object.freeze({
    /** High-volume floor — site is broadly visible */
    HIGH_FLOOR: 1000,

    /** Mid-volume floor — moderate visibility */
    MED_FLOOR: 100,

    /** Minimum meaningful impression count */
    MIN_FLOOR: 50,
});

// ── CTR Thresholds ────────────────────────────────────────────────────
// Mirrors the p10 entry in CTR_BENCHMARKS (insight-constants.mjs).
// Defined here independently for the forecasting/briefing context.
export const CTR_THRESHOLDS = Object.freeze({
    /** CTR at or below this is "low" (≈ p10 industry average) */
    LOW: 0.02,

    /** CTR at or below this is "stagnant" — warrants action */
    STAGNANT: 0.03,
});

// ── Week-over-Week Change Thresholds ──────────────────────────────────
export const WOW_THRESHOLDS = Object.freeze({
    /** Impression WoW% above which a change is significant */
    IMP_SIGNIFICANT: 5,

    /** Impression WoW% above which a change is "major" */
    IMP_MAJOR: 20,

    /** Position WoW change above which to flag in the briefing */
    POS_SIGNAL: 1,

    /** Position WoW% deterioration treated as a risk signal */
    POS_RISK: 2,

    /** CTR WoW% above which to flag in the briefing */
    CTR_SIGNAL: 10,

    /** Position std-dev above which rankings are "unstable" */
    RANKING_INSTABILITY: 5,
});
