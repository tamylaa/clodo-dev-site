/**
 * Render telemetry — captures per-section visibility outcomes and pipeline
 * health signals during a single cockpit render, for observability.
 *
 * Design:
 *   - Opt-in: a collector is attached to `d._renderTelemetry` only when
 *     debug mode is enabled (`?debug=1` or admin role). Zero cost otherwise.
 *   - Isolate-safe: collectors are per-render; never global. Safe under
 *     Cloudflare Workers isolate reuse.
 *   - One canonical record shape: `{ name, state, reason, meta? }`.
 *   - Reason codes are an enum (not free text) for stable aggregation.
 *
 * Consumers:
 *   - `utils/data-helpers.mjs::sectionGate` records each gate decision.
 *   - `components/debug-overlay.mjs` renders the collected records.
 *   - `components/data-health-strip.mjs` summarizes issues for all users.
 *   - `api/user-cockpit-handler.mjs` can persist the snapshot to KV for admin
 *     post-mortems (Phase A6).
 *
 * @module visualization/cockpit/utils/render-telemetry
 */

// ─────────────────────────────────────────────────────────────────────
// Reason codes
// ─────────────────────────────────────────────────────────────────────

/**
 * Why a section landed in a given visibility state. Stable enum for
 * aggregation in telemetry dashboards.
 */
export const SECTION_REASON = Object.freeze({
    RENDERED: 'rendered',
    NO_APP_STATE: 'no-app-state',
    GSC_NOT_CONNECTED: 'gsc-not-connected',
    ENRICHMENT_IDLE: 'enrichment-idle',
    ENRICHMENT_FAILED: 'enrichment-failed',
    DATA_MISSING: 'data-missing',
    PLAN_LOCKED: 'plan-locked',
    FIRST_VISIT_PAYWALL_HIDDEN: 'first-visit-paywall-hidden',
    ADMIN_ONLY: 'admin-only',
    EXPLICITLY_HIDDEN: 'explicitly-hidden',
    UNKNOWN: 'unknown',
});

/**
 * Kinds of pipeline issues the trust strip and overlay surface.
 */
export const ISSUE_KIND = Object.freeze({
    EXTRACTOR_SKIPPED: 'extractor-skipped',
    EXTRACTOR_FAILED: 'extractor-failed',
    DETECTOR_TIMEOUT: 'detector-timeout',
    DETECTOR_FAILED: 'detector-failed',
    STALE_DATA: 'stale-data',
    CACHE_VARIANT_MISMATCH: 'cache-variant-mismatch',
    CACHE_V1_EVICTED: 'cache-v1-evicted',
    PAYLOAD_MISSING_FIELD: 'payload-missing-field',
    PAYLOAD_SCHEMA_DRIFT: 'payload-schema-drift',
    PAYLOAD_BOUNDARY_STAGE: 'payload-boundary-stage',
});

export const BOUNDARY_STAGE = Object.freeze({
    CONTRACTS: 'contracts',
    COMPUTE: 'compute',
    RENDER: 'render',
    SERIALIZE: 'serialize',
    STREAM: 'stream',
    PERSIST: 'persist',
});

// ─────────────────────────────────────────────────────────────────────
// Collector
// ─────────────────────────────────────────────────────────────────────

/**
 * Create a per-render telemetry collector.
 *
 * @param {object} [opts]
 * @param {number} [opts.maxSections=256] - cap sections recorded, defensive
 * @param {number} [opts.maxIssues=128]   - cap issues recorded
 * @returns {RenderTelemetry}
 */
export function createRenderTelemetry(opts = {}) {
    const maxSections = Number.isInteger(opts.maxSections) ? opts.maxSections : 256;
    const maxIssues = Number.isInteger(opts.maxIssues) ? opts.maxIssues : 128;
    const sections = [];
    const issues = [];
    const createdAt = new Date().toISOString();

    return {
        /**
         * Record a section gate decision.
         * @param {string} name - section key (e.g. 'pulseKPIs')
         * @param {'render'|'empty'|'locked'|'hidden'} state
         * @param {string} reason - SECTION_REASON.*
         * @param {object} [meta] - optional small structured context
         */
        recordSection(name, state, reason, meta) {
            if (sections.length >= maxSections) {
                return;
            }
            if (typeof name !== 'string' || !name) {
                return;
            }
            sections.push({
                name,
                state: state || 'unknown',
                reason: reason || SECTION_REASON.UNKNOWN,
                ...(meta && typeof meta === 'object' ? { meta } : {}),
            });
        },

        /**
         * Record a pipeline issue (skipped extractor, failed detector, etc.).
         * @param {string} kind - ISSUE_KIND.*
         * @param {object} detail - structured, serializable context
         */
        recordIssue(kind, detail = {}) {
            if (issues.length >= maxIssues) {
                return;
            }
            if (typeof kind !== 'string' || !kind) {
                return;
            }
            issues.push({
                kind,
                detail: detail && typeof detail === 'object' ? detail : { value: detail },
                at: new Date().toISOString(),
            });
        },

        /**
         * Record payload movement across key architecture boundaries.
         * @param {string} stage - BOUNDARY_STAGE.*
         * @param {object} detail - structured boundary context
         */
        recordStage(stage, detail = {}) {
            this.recordIssue(ISSUE_KIND.PAYLOAD_BOUNDARY_STAGE, {
                stage,
                ...(detail && typeof detail === 'object' ? detail : { value: detail }),
            });
        },

        /**
         * Return an immutable-ish snapshot suitable for JSON serialization.
         * @returns {RenderTelemetrySnapshot}
         */
        snapshot() {
            const counts = sections.reduce(
                (acc, s) => {
                    acc[s.state] = (acc[s.state] || 0) + 1;
                    return acc;
                },
                { render: 0, empty: 0, locked: 0, hidden: 0 }
            );
            return {
                createdAt,
                sections: sections.slice(),
                issues: issues.slice(),
                counts,
            };
        },
    };
}

/**
 * @typedef {Object} RenderTelemetrySnapshot
 * @property {string} createdAt
 * @property {Array<{name:string,state:string,reason:string,meta?:object}>} sections
 * @property {Array<{kind:string,detail:object,at:string}>} issues
 * @property {{render:number,empty:number,locked:number,hidden:number}} counts
 */

/**
 * @typedef {Object} RenderTelemetry
 * @property {(name:string,state:string,reason:string,meta?:object)=>void} recordSection
 * @property {(kind:string,detail?:object)=>void} recordIssue
 * @property {(stage:string,detail?:object)=>void} recordStage
 * @property {()=>RenderTelemetrySnapshot} snapshot
 */

// ─────────────────────────────────────────────────────────────────────
// Helpers
// ─────────────────────────────────────────────────────────────────────

/**
 * Safe attach to a data object. No-op if already present.
 *
 * @param {object} d - cockpit data object
 * @param {RenderTelemetry} telemetry
 * @returns {object} d (for chaining)
 */
export function attachRenderTelemetry(d, telemetry) {
    if (!d || typeof d !== 'object') {
        return d;
    }
    if (!d._renderTelemetry) {
        // Non-enumerable so it doesn't leak into JSON clones. Worker-safe.
        try {
            Object.defineProperty(d, '_renderTelemetry', {
                value: telemetry,
                enumerable: false,
                configurable: true,
                writable: false,
            });
        } catch {
            d._renderTelemetry = telemetry;
        }
    }
    return d;
}

/** @param {object} d @returns {RenderTelemetry|null} */
export function getRenderTelemetry(d) {
    return d?._renderTelemetry || null;
}

/** @param {object} d @returns {boolean} */
export function isTelemetryEnabled(d) {
    return Boolean(d?._renderTelemetry);
}

/**
 * Decide whether debug mode should be active for this request. Accepts
 * a URL or URLSearchParams and the user role.
 *
 * @param {{ url?: URL|string, role?: string }} ctx
 * @returns {boolean}
 */
export function shouldEnableDebug(ctx = {}) {
    if (ctx.role === 'admin') {
        return true;
    }
    try {
        const url = typeof ctx.url === 'string' ? new URL(ctx.url, 'http://l') : ctx.url;
        if (url && url.searchParams && url.searchParams.get('debug') === '1') {
            return true;
        }
    } catch {
        /* ignore malformed URL */
    }
    return false;
}

// ─────────────────────────────────────────────────────────────────────
// Seeding helpers
// ─────────────────────────────────────────────────────────────────────

// Detector slow threshold (ms) — over this counts as a pipeline signal.
const DETECTOR_SLOW_THRESHOLD_MS = 4000;

/**
 * Seed a telemetry collector with pipeline issues derived from the
 * consolidator's `metadata.sourceHealth` array and the insights engine's
 * `summary.detectors` map. Non-fatal on missing / malformed input.
 *
 * @param {RenderTelemetry} telemetry
 * @param {object} [input]
 * @param {object} [input.consolidated] - consolidateData() result
 * @param {object} [input.insights]     - runInsightsEngine() result
 */
export function seedPipelineIssues(telemetry, input = {}) {
    if (!telemetry || typeof telemetry.recordIssue !== 'function') {
        return;
    }

    const sourceHealth = input?.consolidated?.metadata?.sourceHealth;
    if (Array.isArray(sourceHealth)) {
        for (const entry of sourceHealth) {
            if (!entry || typeof entry !== 'object') {
                continue;
            }
            if (entry.status === 'skipped') {
                telemetry.recordIssue(ISSUE_KIND.EXTRACTOR_SKIPPED, {
                    source: entry.source,
                    reason: entry.reason || 'not-connected',
                });
            } else if (entry.status === 'failed') {
                telemetry.recordIssue(ISSUE_KIND.EXTRACTOR_FAILED, {
                    source: entry.source,
                    reason: entry.reason || 'extractor-error',
                });
            }
        }
    }

    const detectors = input?.insights?.summary?.detectors;
    if (detectors && typeof detectors === 'object') {
        for (const [name, stats] of Object.entries(detectors)) {
            if (!stats || typeof stats !== 'object') {
                continue;
            }
            // Phase C6: prefer structured `status` / `timedOut` when present so a timeout
            // never silently counts as a failure. Fall back to legacy error+duration
            // heuristic for older cached insights outputs.
            const isTimeout =
                stats.timedOut === true ||
                stats.status === 'timeout' ||
                (typeof stats.error === 'string' && stats.error.includes('timed out'));
            if (isTimeout) {
                telemetry.recordIssue(ISSUE_KIND.DETECTOR_TIMEOUT, {
                    detector: name,
                    durationMs: stats.durationMs,
                    timeoutMs: stats.timeoutMs,
                });
            } else if (stats.error || stats.status === 'failed') {
                telemetry.recordIssue(ISSUE_KIND.DETECTOR_FAILED, {
                    detector: name,
                    error: String(stats.error || 'unknown').slice(0, 200),
                });
            } else if (
                typeof stats.durationMs === 'number' &&
                stats.durationMs >= DETECTOR_SLOW_THRESHOLD_MS
            ) {
                telemetry.recordIssue(ISSUE_KIND.DETECTOR_TIMEOUT, {
                    detector: name,
                    durationMs: stats.durationMs,
                });
            }
        }
    }

    const lagDays = Number(input?.consolidated?.metadata?.dataLagDays);
    if (Number.isFinite(lagDays) && lagDays > 3) {
        telemetry.recordIssue(ISSUE_KIND.STALE_DATA, { dataLagDays: lagDays });
    }
}
