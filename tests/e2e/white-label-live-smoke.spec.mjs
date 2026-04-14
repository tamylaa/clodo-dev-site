import { test, expect } from '@playwright/test';

const LIVE_SMOKE_ENABLED = process.env.WHITE_LABEL_LIVE_SMOKE === '1';
const EXPECTED_BRAND = (process.env.WHITE_LABEL_EXPECTED_BRAND || '').trim();
const EXPECTED_SUPPORT_EMAIL = (process.env.WHITE_LABEL_EXPECTED_SUPPORT_EMAIL || '').trim();
const EXPECTED_BILLING_URL = (process.env.WHITE_LABEL_EXPECTED_BILLING_URL || '').trim();
const ADMIN_BEARER_TOKEN = (process.env.ADMIN_BEARER_TOKEN || process.env.ADMIN_TOKEN || '').trim();
const SESSION_COOKIE = (process.env.COOKIE_SESSION || '').trim();
const ASSERT_NO_VENDOR_LEAKS = process.env.WHITE_LABEL_ASSERT_NO_VENDOR_LEAKS === '1';

function escapeRegExp(value = '') {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function maybeBrandRegex() {
    return EXPECTED_BRAND ? new RegExp(escapeRegExp(EXPECTED_BRAND), 'i') : null;
}

async function attachSessionCookie(page, baseURL) {
    if (!SESSION_COOKIE) {
        return false;
    }

    const url = new URL(baseURL || 'https://visibility.clodo.dev');
    await page.context().addCookies([
        {
            name: '__session',
            value: SESSION_COOKIE,
            domain: url.hostname,
            path: '/',
            httpOnly: true,
            secure: url.protocol === 'https:',
            sameSite: 'Lax',
        },
    ]);
    return true;
}

test.describe('White-label live smoke', () => {
    test.beforeEach(async ({ page, baseURL }) => {
        test.skip(
            !LIVE_SMOKE_ENABLED,
            'Set WHITE_LABEL_LIVE_SMOKE=1 and BASE_URL=<staging-url> to run live white-label smoke checks.'
        );
        await attachSessionCookie(page, baseURL);
    });

    test('public auth entry renders expected branded identity', async ({ page }) => {
        await page.goto('/my', { waitUntil: 'domcontentloaded' });

        const brandRegex = maybeBrandRegex();
        if (brandRegex) {
            await expect(page).toHaveTitle(brandRegex);
            await expect(page.locator('body')).toContainText(brandRegex);
        } else {
            // When no brand is expected, just verify page loaded (title starts with dash or contains tagline)
            const title = await page.title();
            expect(title.length).toBeGreaterThan(0);
        }

        if (EXPECTED_SUPPORT_EMAIL) {
            await expect(page.locator('body')).toContainText(EXPECTED_SUPPORT_EMAIL);
        }

        if (ASSERT_NO_VENDOR_LEAKS) {
            const bodyText = (await page.locator('body').textContent()) || '';
            expect(bodyText).not.toMatch(/workers\.dev|wetechfounders|clodo\.dev/i);
        }
    });

    test('pricing surface exposes partner-safe branding and billing path', async ({ page }) => {
        await page.goto('/pricing', { waitUntil: 'domcontentloaded' });

        const brandRegex = maybeBrandRegex();
        if (brandRegex) {
            await expect(page).toHaveTitle(brandRegex);
            await expect(page.locator('body')).toContainText(brandRegex);
        } else {
            // When no brand is expected, just verify page loaded
            const title = await page.title();
            expect(title.toLowerCase().includes('pricing')).toBe(true);
        }

        if (EXPECTED_BILLING_URL) {
            const billingLink = page.locator(`a[href="${EXPECTED_BILLING_URL}"]`).first();
            await expect(billingLink).toBeVisible();
        }

        if (EXPECTED_SUPPORT_EMAIL) {
            await expect(page.locator('body')).toContainText(EXPECTED_SUPPORT_EMAIL);
        }
    });

    test('admin pricing JSON exposes reseller guidance when credentials are provided', async ({ request }) => {
        test.skip(
            !ADMIN_BEARER_TOKEN && !SESSION_COOKIE,
            'Provide ADMIN_BEARER_TOKEN or COOKIE_SESSION to validate authenticated white-label admin surfaces.'
        );

        const response = await request.get('/admin/pricing?format=json', {
            headers: ADMIN_BEARER_TOKEN ? { Authorization: `Bearer ${ADMIN_BEARER_TOKEN}` } : {},
        });

        expect(response.ok()).toBe(true);

        const body = await response.json();
        expect(body.resellerGuidance).toBeDefined();
        expect(body.resellerGuidance.recommendedEndpoint).toBe('/api/tenants/:id/billing-reseller');
        expect(Array.isArray(body.resellerGuidance.principles)).toBe(true);
    });
});
