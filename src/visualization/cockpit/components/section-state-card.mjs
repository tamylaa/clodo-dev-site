/**
 * Section state cards — reusable empty / locked / hidden renderers.
 *
 * Centralizes the Phase B "default to visible, never silent" UX. Every
 * user-facing empty/locked surface in the cockpit ultimately renders
 * through one of these helpers so copy and styling stay consistent.
 *
 * Design:
 *   - Reason-driven CTAs: `gsc-not-connected` surfaces the "Connect GSC"
 *     flow; `enrichment-idle` tells the user analysis hasn't run yet;
 *     `data-missing` shows a generic "no data yet" message.
 *   - Locked cards expose tier label + upgrade link.
 *   - Hidden state never returns an empty string in DOM; an HTML comment
 *     carries the telemetry so devtools inspection still sees it.
 *   - All copy lives in one `COPY` map for i18n / white-label overrides.
 *
 * @module visualization/cockpit/components/section-state-card
 */

import { esc } from '../utils/escaping.mjs';

// ─────────────────────────────────────────────────────────────────────
// Copy — centralized for i18n / white-label overrides.
// ─────────────────────────────────────────────────────────────────────

const COPY = Object.freeze({
    empty: {
        gscNotConnected: {
            title: 'Connect Google Search Console',
            body: 'This panel needs Search Console data to populate. Connecting takes under a minute and is read-only.',
            cta: 'Connect Search Console',
            ctaHref: '/my',
        },
        enrichmentIdle: {
            title: 'Analysis in progress',
            body: 'We are still running enrichment for this panel. It will populate on the next scheduled run, or you can trigger a refresh.',
            cta: 'Refresh now',
            ctaHref: '/my?refresh=1',
        },
        enrichmentFailed: {
            title: 'Enrichment is temporarily unavailable',
            body: 'The last enrichment pass for this panel returned an error. We will retry automatically — no action required.',
            cta: null,
            ctaHref: null,
        },
        dataMissing: {
            title: 'No data for this view yet',
            body: 'As you accumulate traffic and Search Console history, this panel will fill in.',
            cta: null,
            ctaHref: null,
        },
        firstVisitPaywall: {
            title: 'Available after setup',
            body: 'Finish connecting your data sources and completing the welcome flow — we will unlock this for your first full week.',
            cta: 'Finish setup',
            ctaHref: '/my',
        },
        generic: {
            title: 'Nothing to show yet',
            body: 'Connect a data source or run analysis to populate this panel.',
            cta: null,
            ctaHref: null,
        },
    },
    locked: {
        default: {
            body: (featureLabel, tierLabel) => `${featureLabel} requires a ${tierLabel} plan.`,
            cta: (tierLabel) => `Upgrade to ${tierLabel}`,
            ctaHref: '/my/billing',
        },
    },
});

const REASON_TO_EMPTY_COPY = Object.freeze({
    'gsc-not-connected': COPY.empty.gscNotConnected,
    'enrichment-idle': COPY.empty.enrichmentIdle,
    'enrichment-failed': COPY.empty.enrichmentFailed,
    'data-missing': COPY.empty.dataMissing,
    'first-visit-paywall-hidden': COPY.empty.firstVisitPaywall,
});

/** Section → { tier, label } — mirrors SECTION_TIER_MAP in data-helpers. */
export const SECTION_TIER_MAP = Object.freeze({
    aiContentRewrites: { tier: 'Pro', label: 'AI Content Rewrites' },
    aiForecasts: { tier: 'Pro', label: 'AI Forecasting' },
    aiContentDepth: { tier: 'Pro', label: 'Content Depth Analysis' },
    aiSchemaGenerator: { tier: 'Pro', label: 'Schema Markup Generator' },
});

// ─────────────────────────────────────────────────────────────────────
// Renderers
// ─────────────────────────────────────────────────────────────────────

/**
 * Render an empty-state card. Reason-driven CTA ensures the user always
 * has a visible next action when the panel has no data.
 *
 * @param {string} sectionName
 * @param {string} reason - SECTION_REASON.* code
 * @param {{emptyText?: string, emptyHtml?: string}} [opts]
 * @returns {string} HTML
 */
export function renderEmptyCard(sectionName, reason, opts = {}) {
    if (opts.emptyHtml) {
        return opts.emptyHtml;
    }

    const copy = REASON_TO_EMPTY_COPY[reason] || COPY.empty.generic;
    const title = esc(copy.title);
    const body = esc(opts.emptyText || copy.body);
    const ctaHtml = copy.cta
        ? `<a href="${esc(copy.ctaHref)}" class="empty-cta" data-cta="${esc(reason)}">${esc(copy.cta)}</a>`
        : '';

    return `<div class="section-empty-state" data-section="${esc(sectionName)}" data-reason="${esc(reason)}" role="status">
  <span class="empty-icon" aria-hidden="true">📭</span>
  <h4 class="empty-title">${title}</h4>
  <p class="empty-body">${body}</p>
  ${ctaHtml}
</div>`;
}

/**
 * Render a locked-state card with tier label + upgrade link.
 *
 * @param {string} sectionName
 * @param {string} reason - SECTION_REASON.* code (usually 'plan-locked')
 * @param {{lockedText?: string}} [opts]
 * @returns {string} HTML
 */
export function renderLockedCard(sectionName, reason, opts = {}) {
    const info = SECTION_TIER_MAP[sectionName];
    const featureLabel = info?.label || 'This feature';
    const tierLabel = info?.tier || 'paid';
    const bodyText = opts.lockedText || COPY.locked.default.body(featureLabel, tierLabel);
    const ctaText = COPY.locked.default.cta(tierLabel);
    const ctaHref = COPY.locked.default.ctaHref;

    return `<div class="section-locked-state" data-section="${esc(sectionName)}" data-reason="${esc(reason)}" role="status">
  <span class="locked-icon" aria-hidden="true">🔒</span>
  <p class="locked-body">${esc(bodyText)}</p>
  <a href="${esc(ctaHref)}" class="upgrade-link" data-tier="${esc(tierLabel)}">${esc(ctaText)}</a>
</div>`;
}

/**
 * Render a hidden-state placeholder. Phase B rule: `sectionGate` must
 * never return a raw empty string — even hidden sections emit an HTML
 * comment so the telemetry and DOM inspection tools can see what was
 * suppressed. Zero visible pixels; zero layout cost.
 *
 * @param {string} sectionName
 * @param {string} reason - SECTION_REASON.* code
 * @returns {string} HTML comment
 */
export function renderHiddenMarker(sectionName, reason) {
    // Strip HTML-comment terminators to prevent injection — never trust field values.
    const safeName = String(sectionName || '').replace(/--/g, '-');
    const safeReason = String(reason || 'unknown').replace(/--/g, '-');
    return `<!-- section:${safeName} hidden:${safeReason} -->`;
}
