/**
 * Detector timeout + configuration (Phase C5).
 *
 * Centralizes per-detector timeout budgets so we can tune slow detectors
 * without hunting through `insights-engine.mjs`. Previous global 5s budget
 * was too aggressive for AEO/AO detectors that do regex-heavy work over
 * large query sets — the default is lifted to 10s and per-detector
 * overrides live here.
 *
 * Usage:
 *   import { resolveDetectorTimeout } from '../config/detector-config.mjs';
 *   const ms = resolveDetectorTimeout('semantic-cannibalization');
 *
 * @module config/detector-config
 */

/** Default timeout for any detector not explicitly overridden. */
export const DETECTOR_TIMEOUT_MS_DEFAULT = 10000;

/** Threshold above which a detector is flagged 'slow' in telemetry. */
export const DETECTOR_SLOW_THRESHOLD_MS = 4000;

/**
 * Per-detector timeout overrides. Keep this map narrow — only add entries
 * when profiling shows a detector routinely approaches or exceeds the
 * default. Values are in milliseconds.
 */
export const DETECTOR_TIMEOUT_OVERRIDES = Object.freeze({
    // Heavy text-similarity passes over the full query set.
    'semantic-cannibalization': 15000,
    // SERP ownership + momentum run regex + ranking math across all pages.
    'ownership-deterioration': 15000,
    'ownership-momentum': 15000,
    // LLM citation monitor makes external fetches in some paths.
    'llm-citation-monitor': 20000,
    // Brand mention tracker + AI overview citation are external-dependent.
    'brand-mention-tracker': 15000,
    'ai-overview-citation': 20000,
});

/**
 * Resolve the timeout (ms) for a named detector.
 * @param {string} name
 * @returns {number}
 */
export function resolveDetectorTimeout(name) {
    if (name && Object.prototype.hasOwnProperty.call(DETECTOR_TIMEOUT_OVERRIDES, name)) {
        return DETECTOR_TIMEOUT_OVERRIDES[name];
    }
    return DETECTOR_TIMEOUT_MS_DEFAULT;
}

/**
 * Structured status codes for a detector run.
 * @readonly
 */
export const DETECTOR_STATUS = Object.freeze({
    OK: 'ok',
    FAILED: 'failed',
    TIMEOUT: 'timeout',
});
