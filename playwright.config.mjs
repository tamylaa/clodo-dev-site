// @ts-check
/**
 * Playwright configuration for visual regression / brand-correctness testing.
 *
 * This config is separate from tests/e2e/playwright.config.mjs.
 * It runs against a local wrangler dev server in the `visual-test` env,
 * which has VISUAL_TEST_MODE=true and accepts the X-Test-Brand header bypass.
 *
 * Two projects:
 *   default-tenant  — no X-Test-Brand header → platform defaults
 *   branded-tenant  — X-Test-Brand header set → AcmeTest fixture brand
 *
 * Run:
 *   npm run test:visual              (verify against existing baselines)
 *   npm run test:visual:update       (regenerate baselines — commit result)
 *   npm run test:visual:report       (open HTML report)
 */

import { defineConfig } from '@playwright/test';

// Resolve TEST_BRAND_HEADER from the fixture file at config-load time.
// Falls back to '' (empty) which means no X-Test-Brand header is sent.
let TEST_BRAND_HEADER = process.env.TEST_BRAND_HEADER ?? '';

if (!TEST_BRAND_HEADER) {
    process.stderr.write(
        '[playwright.config] TEST_BRAND_HEADER not set - branded-tenant project will use empty header.\n' +
        '[playwright.config] Run via `npm run test:visual` to set it automatically.\n'
    );
}

/** @type {import('@playwright/test').ReporterDescription[]} */
const reporters = [
    ['list'],
    ['html', { outputFolder: 'tests/visual/output/report', open: 'never' }],
];

if (process.env.CI) {
    reporters.push(['github']);
}

export default defineConfig({
    testDir: 'tests/visual/specs',
    outputDir: 'tests/visual/output',
    snapshotDir: 'tests/visual/snapshots',
    snapshotPathTemplate: '{snapshotDir}/{testFilePath}/{arg}-{projectName}{ext}',

    // Retry once in CI to guard against race conditions in wrangler startup
    retries: process.env.CI ? 1 : 0,

    // Parallel: each file can run independently; tests within branded-tenant are sequential
    // to avoid partial state bleed from wrangler's in-process KV.
    fullyParallel: true,

    reporter: reporters,

    use: {
        baseURL: 'http://localhost:8788',
        headless: true,
        viewport: { width: 1280, height: 800 },
        // Tight timeouts — local wrangler dev should respond quickly
        navigationTimeout: 15_000,
        actionTimeout: 10_000,
        // Record trace on first retry so CI failures are diagnosable
        trace: 'on-first-retry',
        screenshot: 'only-on-failure',
        video: 'off',
    },

    // Run wrangler dev before the test suite.
    // reuseExistingServer=true when not in CI lets you keep a dev server running.
    webServer: {
        command: 'npx wrangler dev --config config/wrangler.toml --env visual-test --port 8788 --local',
        url: 'http://localhost:8788/health',
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
        stdout: 'ignore',
        stderr: 'pipe',
    },

    projects: [
        {
            name: 'default-tenant',
            use: {
                // No X-Test-Brand header — worker uses its normal tenant resolution.
                // Verifies that platform defaults show through when no brand is configured.
                extraHTTPHeaders: {},
            },
        },
        {
            name: 'branded-tenant',
            use: {
                // X-Test-Brand header bypasses KV tenant lookup and injects the AcmeTest fixture brand.
                extraHTTPHeaders: {
                    'X-Test-Brand': TEST_BRAND_HEADER,
                },
            },
        },
    ],

    expect: {
        toHaveScreenshot: {
            maxDiffPixels: 100,   // tight — brand changes should be pixel-precise
            threshold: 0.1,
            animations: 'disabled',
        },
    },
});
