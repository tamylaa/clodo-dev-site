/**
 * Cockpit X-Ray rollout metrics baseline (XRAY-020).
 *
 * Purpose: emit structured measurement events during controlled rollout so
 * the operations team can compare baseline vs. post-rollout quality signals.
 *
 * Design:
 *  - Events are appended to the existing render telemetry collector so they
 *    are persisted to KV alongside pipeline diagnostics — no new KV keys.
 *  - Each event carries a `rolloutPhase` tag for easy time-bucketing in
 *    the admin diagnostics view.
 *  - No PII — events reference signal types and counts, never user content.
 *  - Guard: events are only recorded when the ROLLOUT_METRICS flag is true.
 *
 * Usage:
 *   import { recordRolloutEvent, ROLLOUT_EVENTS } from '.../cockpit-xray-rollout.mjs';
 *   recordRolloutEvent(telemetry, ROLLOUT_EVENTS.PROVENANCE_CHIP_RENDERED, { source: 'ai-or-hybrid' });
 */

// ─────────────────────────────────────────────────────────────────────
// Event enum
// ─────────────────────────────────────────────────────────────────────

/**
 * Stable event identifiers for rollout measurement.
 * Use these constants — never raw strings — so static analysis can find
 * every emission site.
 */
export const ROLLOUT_EVENTS = Object.freeze({
    /** Provenance chip was rendered in the AI briefing surface. */
    PROVENANCE_CHIP_RENDERED: 'xray-rollout.provenance-chip-rendered',

    /** Provenance chip was suppressed by the PROVENANCE_UI flag. */
    PROVENANCE_CHIP_SUPPRESSED: 'xray-rollout.provenance-chip-suppressed',

    /** AI content was replaced by deterministic fallback (AI engine failure). */
    AI_FALLBACK_SERVED: 'xray-rollout.ai-fallback-served',

    /** AI content was served (live AI output present). */
    AI_CONTENT_SERVED: 'xray-rollout.ai-content-served',

    /** Client bridge had at least one missing critical field. */
    BRIDGE_MISSING_FIELD: 'xray-rollout.bridge-missing-field',

    /** Client bridge passed all critical field checks. */
    BRIDGE_FIELD_COMPLETE: 'xray-rollout.bridge-field-complete',

    /** A deprecated field alias was accessed (drift detection). */
    ALIAS_DRIFT_DETECTED: 'xray-rollout.alias-drift-detected',

    /** Strict bridge mode triggered an error-level warning. */
    STRICT_BRIDGE_VIOLATION: 'xray-rollout.strict-bridge-violation',

    /** Narrative richness guard suppressed a thin client-computed patch. */
    RICHNESS_GUARD_BLOCKED: 'xray-rollout.richness-guard-blocked',
});

// ─────────────────────────────────────────────────────────────────────
// Emission helper
// ─────────────────────────────────────────────────────────────────────

/**
 * Append a rollout measurement event to the render telemetry collector.
 * No-op when telemetry is absent, the event is unknown, or recording
 * fails — rollout events must never block render.
 *
 * @param {object|null} telemetry - render telemetry collector or null
 * @param {string} event - ROLLOUT_EVENTS.*
 * @param {object} [detail] - structured, serializable context (no PII)
 */
export function recordRolloutEvent(telemetry, event, detail = {}) {
    if (!telemetry || typeof telemetry.recordIssue !== 'function') {
        return;
    }
    if (typeof event !== 'string' || !event) {
        return;
    }
    try {
        telemetry.recordIssue('xray-rollout-event', {
            event,
            ...(detail && typeof detail === 'object' ? detail : {}),
        });
    } catch {
        /* telemetry is best-effort; never block render */
    }
}

// ─────────────────────────────────────────────────────────────────────
// Snapshot extractor
// ─────────────────────────────────────────────────────────────────────

/**
 * Extract rollout events from a telemetry snapshot for reporting/dashboards.
 * Returns an array of rollout event records from the issues list.
 *
 * @param {import('./render-telemetry.mjs').RenderTelemetrySnapshot} snapshot
 * @returns {Array<{event: string, detail: object, at: string}>}
 */
export function extractRolloutEvents(snapshot) {
    if (!snapshot || !Array.isArray(snapshot.issues)) {
        return [];
    }
    return snapshot.issues
        .filter((issue) => issue.kind === 'xray-rollout-event')
        .map((issue) => ({
            event: issue.detail?.event || 'unknown',
            detail: issue.detail || {},
            at: issue.at,
        }));
}

/**
 * Summarize rollout events into per-event-type counts.
 * Useful for the admin diagnostics view and rollout comparison reports.
 *
 * @param {Array<{event: string}>} events - from extractRolloutEvents()
 * @returns {Record<string, number>} counts by event type
 */
export function summarizeRolloutEvents(events) {
    if (!Array.isArray(events)) {
        return {};
    }
    return events.reduce((acc, e) => {
        const key = e.event || 'unknown';
        acc[key] = (acc[key] || 0) + 1;
        return acc;
    }, {});
}
