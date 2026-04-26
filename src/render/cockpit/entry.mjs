/**
 * Render entry for the /my user cockpit surface.
 *
 * PURE SSR BOUNDARY — no `env`, no `ctx`, no `request`, no KV, no fetch.
 * All inputs are plain data; the return value is a `Response` plus the
 * telemetry collector so the caller (the API-layer handler) can persist
 * it to KV out-of-band.
 *
 * See docs/MY_EXPERIENCE_SCORECARD_AND_ROADMAP.md §8 (Phase 2 — split
 * user-cockpit.mjs into api-handler + render-entry) for the rationale.
 */

import { buildContracts } from '../../contracts/index.mjs';
import {
    createRenderTelemetry,
    attachRenderTelemetry,
    seedPipelineIssues,
    ISSUE_KIND,
    BOUNDARY_STAGE,
} from '../../visualization/cockpit/utils/render-telemetry.mjs';
import { CONSOLIDATED_CLASSIFICATION } from '../../config/consolidated-cache.mjs';
import { streamRenderCockpit } from '../../visualization/cockpit/cockpit-renderer.mjs';
import { resolveXrayFlags } from '../../config/cockpit-xray-flags.mjs';

/**
 * @typedef {object} RenderUserCockpitInput
 * @property {object} analyticsData             Pre-contract analytics envelope
 * @property {object} authContext               { role, isAuthenticated, email, siteId, pipeline, connectedSources }
 * @property {object|null} [precomputed]        Precomputed insight payload (or null)
 * @property {object|null} [cacheClassification] { classification, schemaVersion } for telemetry
 * @property {string} [consolidatedCacheKey]    KV key associated with the classification
 * @property {object} [headers]                 Response headers to forward to streamRenderCockpit
 * @property {object} [xrayFlags]              Resolved cockpit x-ray feature flags
 */

/**
 * Render the /my user cockpit as a streaming HTML Response.
 *
 * @param {RenderUserCockpitInput} input
 * @returns {{ response: Response, telemetry: object|null, contractData: object }}
 */
export function renderUserCockpit({
    analyticsData,
    authContext,
    precomputed = null,
    cacheClassification = null,
    consolidatedCacheKey = null,
    headers = {},
    xrayFlags = {},
}) {
    // ── Run raw data through the contract factory ────────────────────────
    // Guarantees every field exists with sensible defaults. The contract also
    // derives AppState (section visibility, enrichment status, etc.).
    const { analyticsData: contractData, appState } = buildContracts(
        analyticsData,
        authContext
    );
    contractData.appState = appState;
    // Attach resolved xray flags so SSR components can gate rollout features.
    // resolveXrayFlags merges caller-supplied overrides with static defaults so
    // contractData.xrayFlags is always a complete, usable object.
    contractData.xrayFlags = resolveXrayFlags(xrayFlags);

    // ── Attach render telemetry (Phase A observability) ──────────────────
    // Zero-cost when no issues exist; seeds pipeline signals from the
    // consolidator sourceHealth + insights engine detector stats so the
    // data-health-strip and debug-overlay have something to render.
    let telemetry = null;
    try {
        telemetry = createRenderTelemetry();
        seedPipelineIssues(telemetry, {
            consolidated: analyticsData?.consolidatedData,
            insights: analyticsData?.insightsEngine,
        });

        // Phase C4: surface cache-schema eviction so operators can spot when
        // v1/unversioned payloads were just evicted from the user's slot.
        const cls = cacheClassification?.classification;
        if (
            cls === CONSOLIDATED_CLASSIFICATION.LEGACY_V1 ||
            cls === CONSOLIDATED_CLASSIFICATION.UNVERSIONED
        ) {
            telemetry.recordIssue(ISSUE_KIND.CACHE_V1_EVICTED, {
                key: consolidatedCacheKey,
                classification: cls,
                schemaVersion: cacheClassification?.schemaVersion,
            });
        } else if (cls === CONSOLIDATED_CLASSIFICATION.UNKNOWN_VERSION) {
            telemetry.recordIssue(ISSUE_KIND.CACHE_VARIANT_MISMATCH, {
                key: consolidatedCacheKey,
                schemaVersion: cacheClassification?.schemaVersion,
            });
        }
        attachRenderTelemetry(contractData, telemetry);
        telemetry.recordStage(BOUNDARY_STAGE.CONTRACTS, {
            hasAppState: Boolean(contractData?.appState),
            sourceCount: contractData?.consolidatedData?.metadata?.sourceCount || 0,
        });
    } catch {
        /* telemetry is best-effort; never block render */
    }

    try {
        telemetry?.recordStage(BOUNDARY_STAGE.STREAM, {
            precomputed: Boolean(precomputed),
            hasHeaders: Boolean(headers && Object.keys(headers).length),
        });
    } catch {
        /* best effort */
    }

    const response = streamRenderCockpit(contractData, precomputed, {
        headers,
        enableNonceCsp: true,
    });
    return { response, telemetry, contractData };
}
