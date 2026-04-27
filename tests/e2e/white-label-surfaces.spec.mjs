import { test, expect } from '@playwright/test';
import { serveAuthGatePage } from '../../src/render/shared/auth-gate-entry.mjs';
import { buildBillingPage } from '../../src/render/marketing/billing-entry.mjs';
import {
    buildFirstRunBanner,
    buildSetupStatusBanner,
    buildSupportFooter,
} from '../../src/assets/cockpit-ui-components.mjs';

function makePricing() {
    return {
        currency: 'USD',
        currencyConfig: { code: 'USD', symbol: '$', subunits: 100 },
        fxRate: 1,
        pppFactor: 1,
        countryCode: 'US',
        trial: { amount: 100, currency: 'usd', display: '$1.00' },
        tiers: {
            free: {
                name: 'Free',
                tagline: 'Get started',
                prices: {
                    monthly: { amount: 0, display: '$0', months: 1, days: 30, discount: 0 },
                    quarterly: { amount: 0, display: '$0', months: 3, days: 90, discount: 0.15 },
                    annual: { amount: 0, display: '$0', months: 12, days: 360, discount: 0.35 },
                },
            },
            starter: {
                name: 'Starter',
                tagline: 'For hobbyists',
                prices: {
                    monthly: { amount: 600, display: '$6.00', months: 1, days: 30, discount: 0 },
                    quarterly: { amount: 1530, display: '$15.30', months: 3, days: 90, discount: 0.15 },
                    annual: { amount: 4680, display: '$46.80', months: 12, days: 360, discount: 0.35 },
                },
            },
            growth: {
                name: 'Growth',
                tagline: 'For growing sites',
                prices: {
                    monthly: { amount: 1600, display: '$16.00', months: 1, days: 30, discount: 0, perMonth: '$16.00/mo' },
                    quarterly: { amount: 4080, display: '$40.80', months: 3, days: 90, discount: 0.15, perMonth: '$13.60/mo' },
                    annual: { amount: 12480, display: '$124.80', months: 12, days: 360, discount: 0.35, perMonth: '$10.40/mo' },
                },
            },
            pro: {
                name: 'Pro',
                tagline: 'Full power',
                prices: {
                    monthly: { amount: 3000, display: '$30.00', months: 1, days: 30, discount: 0, perMonth: '$30.00/mo' },
                    quarterly: { amount: 7650, display: '$76.50', months: 3, days: 90, discount: 0.15, perMonth: '$25.50/mo' },
                    annual: { amount: 23400, display: '$234.00', months: 12, days: 360, discount: 0.35, perMonth: '$19.50/mo' },
                },
            },
        },
        periods: {
            monthly: { amount: 500, months: 1, days: 30, discount: 0 },
            quarterly: { amount: 1300, months: 3, days: 90, discount: 0.15 },
            annual: { amount: 4200, months: 12, days: 360, discount: 0.35 },
        },
        creditPacks: {
            micro: { credits: 5, pricing: { amount: 100, display: '$1.00' } },
        },
        integrations: {},
        addons: { integrations: {}, features: {} },
    };
}

test.describe('White-label surfaces', () => {
    test('auth gate uses branded metadata, favicon, and custom script hooks', async ({ page }) => {
        const response = serveAuthGatePage(new Request('https://app.clientbrand.com/my'), {
            brand: {
                productName: 'ClientBrand Portal',
                tagline: 'Partner SEO command centre',
                faviconUrl: 'https://cdn.clientbrand.com/favicon.png',
                ogImageUrl: 'https://cdn.clientbrand.com/og-card.png',
                supportEmail: 'support@clientbrand.com',
                allowUnsafeCustomJs: true,
                customJs: "document.documentElement.setAttribute('data-brand-hook','auth-ready');",
            },
            errorMessage: 'Session expired',
        });

        await page.setContent(await response.text(), { waitUntil: 'domcontentloaded' });

        await expect(page).toHaveTitle(/ClientBrand Portal/i);
        await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', /clientbrand\.com\/favicon/i);
        await expect(page.locator('meta[property="og:image"]')).toHaveAttribute('content', /clientbrand\.com\/og-card/i);
        await expect(page.getByText('Session expired')).toBeVisible();
        await expect(page.locator('html')).toHaveAttribute('data-brand-hook', 'auth-ready');
    });

    test('billing page surfaces partner-managed billing and branded action paths', async ({ page }) => {
        const html = buildBillingPage({
            workerUrl: 'https://app.clientbrand.com',
            email: 'owner@clientbrand.com',
            pricing: makePricing(),
            gateways: ['razorpay'],
            subStatus: null,
            siteUrl: 'sc-domain:clientbrand.com',
            paymentResult: null,
            brand: {
                productName: 'ClientBrand',
                supportEmail: 'support@clientbrand.com',
                faviconUrl: 'https://cdn.clientbrand.com/favicon.png',
                allowUnsafeCustomJs: true,
                customJs: "document.body.setAttribute('data-brand-billing','ready');",
            },
            billingResellerSummary: {
                portal: {
                    mode: 'external',
                    ready: true,
                    whiteLabeled: true,
                    partnerPortalUrl: 'https://billing.clientbrand.com',
                    partnerSupportEmail: 'billing@clientbrand.com',
                },
                margins: { enabled: true },
                usageReporting: { enabled: true },
                riskFlags: [],
                nextSteps: [],
            },
        });

        await page.setContent(html, { waitUntil: 'domcontentloaded' });

        await expect(page).toHaveTitle(/ClientBrand/i);
        await expect(page.locator('.partner-billing-card')).toBeVisible();
        await expect(page.getByText(/partner-managed billing|billing support/i)).toBeVisible();
        await expect(page.getByRole('link', { name: /Open partner billing portal/i })).toHaveAttribute(
            'href',
            'https://billing.clientbrand.com'
        );
        await expect(page.locator('body')).toHaveAttribute('data-brand-billing', 'ready');
    });

    test('cockpit onboarding support banners honor custom white-label copy and dismissal', async ({ page }) => {
        const banner = buildSetupStatusBanner(
            'https://app.clientbrand.com',
            'https://clientbrand.com',
            'owner@clientbrand.com',
            { gsc: false, bing: false, cloudflare: true, ai: false, pageSpeed: false, contentAudit: false },
            {
                productName: 'ClientBrand',
            },
            {
                inApp: {
                    bannerStyle: 'minimal',
                    setupBannerTitle: 'Complete your ClientBrand setup',
                    setupBannerBody: 'Connect your final data source to go live.',
                    supportCtaLabel: 'Need help?',
                    welcomeHeadline: 'Welcome to ClientBrand Ops',
                    dismissLabel: 'Close intro',
                },
            }
        );
        const firstRun = buildFirstRunBanner('Traffic is rising this week', 'ClientBrand', {
            inApp: {
                welcomeHeadline: 'Welcome to ClientBrand Ops',
                dismissLabel: 'Close intro',
            },
        });
        const footer = buildSupportFooter('https://app.clientbrand.com', 'https://clientbrand.com', {
            supportEmail: 'support@clientbrand.com',
            supportPortalUrl: 'https://support.clientbrand.com',
        });

        const runtimeHarness = `<script>
window.dismissSetupBanner = function() {
    var banner = document.getElementById('setup-status-banner');
    if (banner) {
        banner.style.display = 'none';
    }
    try { sessionStorage.setItem('setup-banner-dismissed', '1'); } catch (e) {}
};
window.dismissFirstRunBanner = function() {
    var banner = document.getElementById('first-run-banner');
    if (banner) {
        banner.style.display = 'none';
    }
};
document.addEventListener('click', function(event) {
    var el = event.target && event.target.closest ? event.target.closest('[data-action]') : null;
    if (!el) return;
    var action = el.getAttribute('data-action');
    if (action === 'dismissSetupBanner' && typeof window.dismissSetupBanner === 'function') {
        window.dismissSetupBanner();
        return;
    }
    if (action === 'dismissFirstRunBanner' && typeof window.dismissFirstRunBanner === 'function') {
        window.dismissFirstRunBanner();
    }
});
</script>`;

        await page.setContent(`<!DOCTYPE html><html><body>${runtimeHarness}${banner}${firstRun}${footer}</body></html>`, {
            waitUntil: 'domcontentloaded',
        });

        await expect(page.locator('#setup-status-banner')).toContainText('Complete your ClientBrand setup');
        await expect(page.locator('#setup-status-banner')).toContainText('Need help?');
        await expect(page.locator('#first-run-banner')).toContainText('Welcome to ClientBrand Ops');
        await expect(page.getByRole('link', { name: /Help Centre/i })).toHaveAttribute(
            'href',
            'https://support.clientbrand.com'
        );

        await page.locator('#setup-status-banner .setup-banner-dismiss').click();
        await expect(page.locator('#setup-status-banner')).toBeHidden();

        await page.getByRole('button', { name: 'Close intro' }).click();
        await expect(page.locator('#first-run-banner')).toBeHidden();
    });
});
