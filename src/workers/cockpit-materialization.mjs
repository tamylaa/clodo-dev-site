/**
 * Canonical cockpit materialization for refresh/API responses.
 *
 * Produces a stable envelope that includes both legacy raw fields and
 * materialized state (ranked + appState) so clients and SSR stay consistent.
 */

import { buildContracts } from '../contracts/index.mjs';
import { computeCockpitData } from '../visualization/cockpit/cockpit-renderer.mjs';

const MATERIALIZATION_SCHEMA_VERSION = 'cockpit-materialized-v1';

/**
 * Build a canonical user cockpit payload for API consumers.
 *
 * @param {object} input
 * @param {object} input.consolidatedData
 * @param {object|null} input.aiResult
 * @param {object|null} input.trends
 * @param {string} input.siteUrl
 * @param {string} input.siteDomain
 * @param {number} input.days
 * @param {boolean} input.cached
 * @param {string} input.email
 * @returns {object}
 */
export function buildUserCockpitApiPayload(input) {
    const {
        consolidatedData,
        aiResult,
        trends,
        siteUrl,
        siteDomain,
        days,
        cached,
        email,
    } = input;

    const analyticsData = {
        consolidatedData,
        aiResult,
        trends,
        recommendationBatches: aiResult?.recommendations?.length
            ? [{ recommendations: aiResult.recommendations, generatedAt: aiResult.timestamp || null }]
            : [],
        tenantInfo: {
            siteId: 'user-oauth',
            domain: siteDomain,
            displayName: siteDomain,
            selectedPropertyDomain: siteDomain,
            selectedPropertySiteUrl: siteUrl,
        },
        authContext: {
            isAuthenticated: true,
        },
    };

    const { analyticsData: contractData, appState } = buildContracts(analyticsData, {
        role: 'user',
        isAuthenticated: true,
        email,
        siteId: 'user-oauth',
        pipeline: 'user-oauth',
    });

    let computed = {};
    try {
        computed = computeCockpitData(contractData) || {};
    } catch {
        // Materialized derived fields are optional for API compatibility.
        // Never fail the endpoint when secondary compute paths error.
        computed = {};
    }
    const timestamp = new Date().toISOString();

    return {
        consolidatedData,
        aiResult,
        trends,
        ranked: Array.isArray(computed?.ranked) ? computed.ranked : [],
        appState,
        materialization: {
            schemaVersion: MATERIALIZATION_SCHEMA_VERSION,
            generatedAt: timestamp,
            source: {
                siteUrl,
                days,
                cached,
            },
        },
        meta: {
            siteDomain,
            siteUrl,
            timestamp,
            cached,
        },
    };
}
