/**
 * Phase A — Factory emits sectionReasons parallel to sections.
 *
 * Verifies every section's reason is one of the known SECTION_REASON codes,
 * and that each state maps to a reason that is NOT the fallback 'unknown'.
 */

import { describe, it, expect } from 'vitest';
import { buildContracts } from '../../src/contracts/index.mjs';
import { SECTION_REASON } from '../../src/visualization/cockpit/utils/render-telemetry.mjs';

const KNOWN_REASONS = new Set(Object.values(SECTION_REASON));

function expectReasonCoverage(sections, reasons) {
    for (const name of Object.keys(sections)) {
        expect(reasons, `reason for ${name}`).toHaveProperty(name);
        expect(
            KNOWN_REASONS.has(reasons[name]),
            `unknown reason '${reasons[name]}' for ${name}`
        ).toBe(true);
        expect(reasons[name], `${name} must not default to 'unknown'`).not.toBe('unknown');
    }
}

describe('factory: sectionReasons parallel map', () => {
    it('includes sectionReasons for every section key', () => {
        const { appState } = buildContracts(
            {
                consolidatedData: {
                    summary: { totalClicks: 100, totalImpressions: 5000 },
                    gsc: { queries: [{ query: 'x' }], dailyTotals: new Array(14).fill({ clicks: 10 }) },
                    deviceBreakdown: [{ device: 'MOBILE' }],
                    geoBreakdown: [{ country: 'US' }],
                },
            },
            { role: 'user', isAuthenticated: true, subscriptionTier: 'free' }
        );

        expect(appState.sections).toBeDefined();
        expect(appState.sectionReasons).toBeDefined();
        expectReasonCoverage(appState.sections, appState.sectionReasons);
    });

    it('marks no-GSC state as gsc-not-connected (empty, not hidden — Phase B)', () => {
        const { appState } = buildContracts({}, { role: 'user', isAuthenticated: true });
        // Phase B: user-facing panels surface 'empty' with a connect CTA
        // rather than silently hiding when GSC is missing.
        expect(appState.sections.pulseKPIs).toBe('empty');
        expect(appState.sectionReasons.pulseKPIs).toBe(SECTION_REASON.GSC_NOT_CONNECTED);
    });

    it('marks enrichment idle with enrichment-idle reason when GSC present', () => {
        const { appState } = buildContracts(
            { consolidatedData: { summary: { totalClicks: 100 } } },
            { role: 'user', isAuthenticated: true }
        );
        expect(appState.sections.exploreKeywordOpportunityMap).toBe('empty');
        expect(appState.sectionReasons.exploreKeywordOpportunityMap).toBe(
            SECTION_REASON.ENRICHMENT_IDLE
        );
    });

    it('marks admin-only sections with admin-only reason for non-admin', () => {
        const { appState } = buildContracts({}, { role: 'user', isAuthenticated: true });
        expect(appState.sections.adminDiagnostics).toBe('hidden');
        expect(appState.sectionReasons.adminDiagnostics).toBe(SECTION_REASON.ADMIN_ONLY);
    });

    it('marks admin-only sections as rendered for admin', () => {
        const { appState } = buildContracts({}, { role: 'admin', isAuthenticated: true });
        expect(appState.sections.adminDiagnostics).toBe('render');
        expect(appState.sectionReasons.adminDiagnostics).toBe(SECTION_REASON.RENDERED);
    });

    it('marks premium sections as plan-locked for returning free user', () => {
        const { appState } = buildContracts(
            {
                consolidatedData: { summary: { totalClicks: 100 } },
                weeklyMissionState: { completed: ['a'] },
            },
            { role: 'user', isAuthenticated: true, subscriptionTier: 'free' }
        );
        expect(appState.isFirstVisit).toBe(false);
        expect(appState.sections.aiForecasts).toBe('locked');
        expect(appState.sectionReasons.aiForecasts).toBe(SECTION_REASON.PLAN_LOCKED);
    });

    it('marks premium sections as first-visit-paywall-hidden for new free user', () => {
        const { appState } = buildContracts(
            { consolidatedData: { summary: { totalClicks: 100 } } },
            { role: 'user', isAuthenticated: true, subscriptionTier: 'free' }
        );
        expect(appState.isFirstVisit).toBe(true);
        expect(appState.sections.aiForecasts).toBe('empty');
        expect(appState.sectionReasons.aiForecasts).toBe(SECTION_REASON.FIRST_VISIT_PAYWALL_HIDDEN);
    });

    it('marks rendered sections with rendered reason when data present', () => {
        const { appState } = buildContracts(
            {
                consolidatedData: { summary: { totalClicks: 100, totalImpressions: 5000 } },
                anomalyResults: { anomalies: [{ metric: 'ctr' }] },
                opportunities: { items: [{ id: 1 }] },
            },
            { role: 'user', isAuthenticated: true }
        );
        expect(appState.sectionReasons.pulseKPIs).toBe(SECTION_REASON.RENDERED);
        expect(appState.sectionReasons.pulseAlertBanner).toBe(SECTION_REASON.RENDERED);
    });
});
