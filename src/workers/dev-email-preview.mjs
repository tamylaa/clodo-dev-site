// @ts-check
/**
 * Dev-only email preview route handler.
 *
 * Renders any lifecycle email template as a browser-viewable HTML page so that
 * Playwright can screenshot it for visual regression testing.
 *
 * SECURITY: This module is only registered as a route when VISUAL_TEST_MODE === "true".
 * It must not be reachable in production. The guard lives in index-notification.mjs.
 */

import { resolveBrand } from '@internal/cloudflare-wl-platform/brand';
import {
    buildWelcomeEmail,
    buildDay1Email,
    buildDay3Email,
    buildDay7Email,
    buildTrialExpiringEmail,
    buildPlanExpiredEmail,
    buildCreditLowEmail,
    buildMilestoneEmail,
    buildReEngagementEmail,
} from '../notifications/lifecycle-emails.mjs';

// ─── Mock data ────────────────────────────────────────────────────────────────

const COCKPIT_URL = 'https://acmetest.visual-test.invalid/my';
const BILLING_URL = 'https://acmetest.visual-test.invalid/my/billing';
const SETTINGS_URL = 'https://acmetest.visual-test.invalid/my/settings';

/**
 * Build mock data sufficient to render each template type.
 * All URLs use the `.invalid` TLD — they're visual fixtures only.
 *
 * @param {string} template - Template identifier (matches route :template param)
 * @param {Object} brand    - Resolved brand from resolveBrand()
 * @returns {Object} Mock data object for the template builder
 */
function buildMockEmailData(template, brand) {
    const base = {
        email: 'visual-test@acmetest.visual-test.invalid',
        cockpitUrl: COCKPIT_URL,
        billingUrl: BILLING_URL,
        settingsUrl: SETTINGS_URL,
        brand,
    };

    switch (template) {
        case 'welcome':
            return { ...base, trialActivated: true, credits: 20 };

        case 'day1':
        case 'day1_insights':
            return {
                ...base,
                topKeywords: [
                    { query: 'example keyword', clicks: 42, impressions: 1200, position: 3.2 },
                    { query: 'visual test seo', clicks: 18, impressions: 740, position: 5.8 },
                    { query: 'acmetest platform', clicks: 9, impressions: 390, position: 2.1 },
                ],
                totalImpressions: 8500,
            };

        case 'day3':
        case 'day3_tips':
            return { ...base, creditsUsed: 5, creditsRemaining: 15 };

        case 'day7':
        case 'day7_recap':
            return {
                ...base,
                trialDaysLeft: 7,
                creditsRemaining: 12,
                impressionsDelta: 340,
                clicksDelta: 28,
            };

        case 'trial_expiring':
            return { ...base, daysLeft: 3, creditsRemaining: 4, keywordsTracked: 87 };

        case 'plan_expired':
            return { ...base, planName: 'Starter' };

        case 'credit_low':
            return { ...base, creditsRemaining: 3 };

        case 'milestone':
            return { ...base, milestone: '100 keywords tracked', value: 100 };

        case 're_engagement':
            return { ...base };

        default:
            return base;
    }
}

// ─── Template registry ────────────────────────────────────────────────────────

const TEMPLATE_BUILDERS = {
    welcome: buildWelcomeEmail,
    day1: buildDay1Email,
    day1_insights: buildDay1Email,
    day3: buildDay3Email,
    day3_tips: buildDay3Email,
    day7: buildDay7Email,
    day7_recap: buildDay7Email,
    trial_expiring: buildTrialExpiringEmail,
    plan_expired: buildPlanExpiredEmail,
    credit_low: buildCreditLowEmail,
    milestone: buildMilestoneEmail,
    re_engagement: buildReEngagementEmail,
};

/** Exhaustive list of known template keys (for the index page). */
export const KNOWN_EMAIL_TEMPLATES = Object.keys(TEMPLATE_BUILDERS).filter(
    // Deduplicate aliases (day1 / day1_insights etc.)
    (k, i, arr) => arr.indexOf(k) === i
);

// ─── Handler ──────────────────────────────────────────────────────────────────

/**
 * GET /dev/email-preview/:template
 *
 * Renders the named email template with fixture data and the current tenant
 * brand, returning the raw HTML body as a browser page.
 *
 * @param {import('hono').Context} c
 */
export async function handleEmailPreview(c) {
    const template = c.req.param('template');
    const tenant = c.get('tenant');
    const brand = resolveBrand(c.env, tenant);

    const builder = TEMPLATE_BUILDERS[template];
    if (!builder) {
        const available = Object.keys(TEMPLATE_BUILDERS).join(', ');
        return c.html(
            `<h2>Unknown template: <code>${template}</code></h2>` +
            `<p>Available templates: <code>${available}</code></p>`,
            404
        );
    }

    const mockData = buildMockEmailData(template, brand);
    const { html } = builder(mockData);

    // Wrap in a minimal outer shell so Playwright treats it as a full document
    // and can scroll to networkidle reliably.
    return new Response(html, {
        headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
}

/**
 * GET /dev/email-preview
 *
 * Index page listing all available email preview links.
 *
 * @param {import('hono').Context} c
 */
export async function handleEmailPreviewIndex(c) {
    const links = KNOWN_EMAIL_TEMPLATES
        .map((t) => `<li><a href="/dev/email-preview/${t}">${t}</a></li>`)
        .join('\n');
    return c.html(
        `<!DOCTYPE html><html><body>` +
        `<h1>Email Preview — Visual Test Mode</h1>` +
        `<p>Select a template:</p><ul>${links}</ul>` +
        `</body></html>`
    );
}
