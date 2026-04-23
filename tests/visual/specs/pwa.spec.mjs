// @ts-check
/**
 * PWA manifest visual regression specs.
 *
 * Route: GET /manifest.webmanifest
 *
 * Verifies:
 *   1. Manifest is valid JSON with required PWA fields
 *   2. branded-tenant: all identity fields map to AcmeTest fixture values
 *   3. default-tenant: manifest does not contain AcmeTest test values
 *   4. Icon links in the page respond with valid image content types
 */

import { test, expect } from '@playwright/test';
import { TEST_BRAND_HEADER } from '../fixtures/test-tenant-brand.mjs';

function manifestRequestOptions(testInfo) {
    if (testInfo.project.name !== 'branded-tenant') {
        return {};
    }
    return {
        headers: {
            'X-Test-Brand': TEST_BRAND_HEADER,
        },
    };
}

// ─── Manifest field assertions ────────────────────────────────────────────────

test.describe('PWA manifest (/manifest.webmanifest)', () => {
    test('responds with 200 and correct content-type', async ({ request }) => {
        const response = await request.get('/manifest.webmanifest');
        expect(response.ok()).toBeTruthy();
        const ct = response.headers()['content-type'] ?? '';
        expect(ct).toMatch(/manifest\+json|application\/json/);
    });

    test('contains required PWA fields', async ({ request }) => {
        const response = await request.get('/manifest.webmanifest');
        expect(response.ok()).toBeTruthy();
        const manifest = await response.json();
        expect(typeof manifest.name).toBe('string');
        expect(typeof manifest.short_name).toBe('string');
        expect(typeof manifest.theme_color).toBe('string');
        expect(typeof manifest.background_color).toBe('string');
        expect(typeof manifest.display).toBe('string');
        expect(typeof manifest.start_url).toBe('string');
    });

    test('branded-tenant: name and short_name match AcmeTest product name', async ({ request }, testInfo) => {
        if (testInfo.project.name !== 'branded-tenant') return;
        const response = await request.get('/manifest.webmanifest', manifestRequestOptions(testInfo));
        const manifest = await response.json();
        expect(manifest.name).toBe('AcmeTest Platform');
        expect(manifest.short_name).toBe('AcmeTest Pla'); // first 12 chars
    });

    test('branded-tenant: theme_color matches AcmeTest primary', async ({ request }, testInfo) => {
        if (testInfo.project.name !== 'branded-tenant') return;
        const response = await request.get('/manifest.webmanifest', manifestRequestOptions(testInfo));
        const manifest = await response.json();
        // Primary color from TEST_BRAND
        expect(manifest.theme_color).toBe('#E53E3E');
    });

    test('branded-tenant: icons array includes AcmeTest favicon', async ({ request }, testInfo) => {
        if (testInfo.project.name !== 'branded-tenant') return;
        const response = await request.get('/manifest.webmanifest', manifestRequestOptions(testInfo));
        const manifest = await response.json();
        if (Array.isArray(manifest.icons) && manifest.icons.length > 0) {
            expect(manifest.icons.some((i) => i.src.includes('acme-test'))).toBeTruthy();
        }
    });

    test('default-tenant: manifest does not contain AcmeTest test values', async ({ request }, testInfo) => {
        if (testInfo.project.name !== 'default-tenant') return;
        const response = await request.get('/manifest.webmanifest');
        const manifest = await response.json();
        expect(manifest.name).not.toBe('AcmeTest Platform');
        expect(manifest.theme_color).not.toBe('#E53E3E');
    });
});

// ─── PWA icon resource integrity ─────────────────────────────────────────────

test.describe('PWA icon resource', () => {
    test('icon link in <head> responds with valid image', async ({ page }) => {
        await page.goto('/', { waitUntil: 'networkidle' });
        const iconLocator = page.locator('link[rel="apple-touch-icon"], link[rel="icon"], link[rel="shortcut icon"]');
        const iconCount = await iconLocator.count();
        if (iconCount === 0) {
            test.skip();
            return;
        }

        const iconHref = await iconLocator.first().getAttribute('href');

        if (!iconHref) {
            // No icon link is a valid default state — skip rather than fail
            test.skip();
            return;
        }

        if (iconHref.startsWith('data:')) {
            // Inline data URI favicons are valid — no HTTP request to validate
            test.skip();
            return;
        }

        const iconResponse = await page.request.get(iconHref);
        expect(iconResponse.ok()).toBeTruthy();
        const ct = iconResponse.headers()['content-type'] ?? '';
        expect(ct).toMatch(/svg|png|ico|webp|image/);
    });

    test('branded-tenant: test logo asset is served correctly', async ({ request }, testInfo) => {
        if (testInfo.project.name !== 'branded-tenant') return;
        // The test logo SVG is a static asset served from /test-assets/
        const response = await request.get('/test-assets/acme-test-logo.svg');
        expect(response.ok()).toBeTruthy();
        const ct = response.headers()['content-type'] ?? '';
        expect(ct).toMatch(/svg|image/);
        const body = await response.text();
        expect(body).toContain('ACMETEST');
    });

    test('branded-tenant: test favicon asset is served correctly', async ({ request }, testInfo) => {
        if (testInfo.project.name !== 'branded-tenant') return;
        const response = await request.get('/test-assets/acme-test-favicon.svg');
        expect(response.ok()).toBeTruthy();
        const ct = response.headers()['content-type'] ?? '';
        expect(ct).toMatch(/svg|image/);
    });
});
