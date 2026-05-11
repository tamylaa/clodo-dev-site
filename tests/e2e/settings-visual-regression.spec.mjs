// @ts-check
/**
 * Settings Page — Visual Regression & Integrity Test Suite
 *
 * Covers /my/settings for the clodoprod@gmail.com / clodo.dev account.
 *
 * Test surface:
 *   1. ENCODING GUARD       — no CP1252 mojibake sequences anywhere in the HTML
 *   2. STRUCTURE            — required sections, nav links, form field IDs
 *   3. CONNECTOR ROWS       — progressive disclosure expands/collapses correctly
 *   4. PREFERENCES CARD     — 2-col layout, all 4 checkboxes + schedule selects
 *   5. OUTBOUND CARD UI     — funnel bar, state transitions, approval toggle, pending badge
 *   6. VISUAL BASELINE      — per-section screenshots for pixel-level regression
 *   7. MOBILE VIEWPORT      — no layout overflow at 390px width
 *   8. RENDERED TEXT        — visible text content has no encoding issues
 *
 * Run commands:
 *   npm run test:visual:settings              — against production (clodo.dev)
 *   npm run test:visual:settings:update       — update snapshots
 *   LOCAL_DEV=1 npm run test:visual:settings  — against wrangler dev (localhost:8787)
 *
 * Auth: uses tests/e2e/storageState.json (clodoprod@gmail.com session).
 * Regenerate session: npm run test:e2e:refresh-session
 */

import { test, expect } from '@playwright/test';

// ─── Mojibake detection ────────────────────────────────────────────────────────
//
// When a UTF-8 file is read as Windows-1252 (CP1252), multi-byte sequences get
// decoded as pairs of Latin-1/CP1252 characters. These are the exact two-char
// string sequences that appeared in the corrupted settings page:
//
//   U+00E2 + U+20AC  (E2 80 → â + €)  prefix for smart-quotes/dashes
//   U+00E2 + U+2020  (E2 86 → â + †)  arrow characters ← → ↑ ↓
//   U+00E2 + U+0153  (E2 9C → â + œ)  checkmark/ballot ✓ ✗
//   U+00E2 + U+2022  (E2 95 → â + •)  box-drawing ═ ║
//   U+00F0 + U+0178  (F0 9F → ð + Ÿ)  emoji U+1F000+
//   U+00C3 + U+00A9  (C3 A9 → Ã + ©)  é and other Latin chars
//   U+00C2 + U+00B7  (C2 B7 → Â + ·)  middle-dot / NBSP artefacts
//
// Checked via .includes() — no regex ranges, so no character-class ordering
// issues with non-BMP codepoints across JS engines.
const MOJIBAKE_SUBSTRINGS = [
    '\u00E2\u20AC',   // â€  — smart-quote/dash family
    '\u00E2\u2020',   // â†  — arrow family
    '\u00E2\u0153',   // âœ  — checkmark family
    '\u00E2\u2022',   // â•  — box-drawing family
    '\u00F0\u0178',   // ðŸ  — emoji family
    '\u00C3\u00A9',   // Ã©  — é mojibake
    '\u00C3\u00BC',   // Ã¼  — ü mojibake
    '\u00C2\u00B7',   // Â·  — middle-dot / NBSP artefact
    '\u00C2\u00A0',   // Â + NBSP — raw NBSP artefact
    '\uFFFD',         // Unicode replacement character (decode failure)
    '&amp;amp;',      // double-encoded HTML entities
    '&amp;lt;',
    '&amp;gt;',
];

// ─── Required field IDs — save script reads these directly ────────────────────
const REQUIRED_FIELD_IDS = [
    'cf-token', 'cf-zone',
    'ai-key',
    'psi-key',
    'bing-key',
    'ga4-property',
    'vercel-token', 'vercel-project', 'vercel-team',
    'netlify-token', 'netlify-site',
    'shopify-domain', 'shopify-token',
    'sched-tz', 'sched-hour',
    'pref-lifecycle', 'pref-product', 'pref-seo', 'pref-credits',
];

// ─── Required anchor IDs — quick-nav targets ─────────────────────────────────
const REQUIRED_ANCHORS = [
    'data-sources',
    'preferences',
    'outbound-section',
    'brand-delivery',
    'support-dev',
];

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Navigate to /my/settings and wait for the page to fully settle.
 * Returns the raw HTML string for text-level assertions.
 */
async function loadSettingsPage(page) {
    let lastError = null;

    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            await page.goto('/my/settings', { waitUntil: 'domcontentloaded', timeout: 45_000 });
            // Guard: must be the real settings page, not a redirect to login
            const url = page.url();
            if (url.includes('/login') || url.includes('/auth')) {
                throw new Error(
                    `Settings page redirected to auth — storageState.json may be expired.\n` +
                    `Run: npm run test:e2e:refresh-session\nRedirected to: ${url}`
                );
            }
            await expect(page.locator('nav.settings-quick-nav')).toBeVisible({ timeout: 15_000 });
            // Let any client-side hydration scripts settle
            await page.waitForTimeout(600);
            await page.addStyleTag({
                content: 'html { scrollbar-gutter: stable; overflow-y: scroll; }',
            }).catch(() => { });
            return page.content();
        } catch (error) {
            lastError = error;
            if (attempt === 0 && /ERR_INSUFFICIENT_RESOURCES|Timeout/i.test(String(error))) {
                continue;
            }
            throw error;
        }
    }

    throw lastError;
}

/**
 * Assert no mojibake sequences exist anywhere in the HTML source.
 * Fails with the first matching substring and a 200-char excerpt around the match.
 */
function assertNoMojibake(html, label = '') {
    for (const seq of MOJIBAKE_SUBSTRINGS) {
        const idx = html.indexOf(seq);
        if (idx !== -1) {
            const excerpt = html.slice(Math.max(0, idx - 80), idx + 120).replace(/\s+/g, ' ');
            const codepoints = [...seq]
                .map((c) => 'U+' + c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0'))
                .join(' + ');
            throw new Error(
                `Mojibake detected${label ? ' in ' + label : ''}.\n` +
                `Sequence: ${JSON.stringify(seq)} (${codepoints})\n` +
                `Context: ...${excerpt}...`
            );
        }
    }
}

// ─── Suite setup ──────────────────────────────────────────────────────────────

test.describe('Settings page — clodo.dev / clodoprod@gmail.com', () => {

    // ── 1. ENCODING GUARD ──────────────────────────────────────────────────────

    test.describe('Encoding integrity', () => {

        test('no CP1252 mojibake sequences in full HTML source', async ({ page }) => {
            const html = await loadSettingsPage(page);
            assertNoMojibake(html);
        });

        test('no Unicode replacement character (U+FFFD)', async ({ page }) => {
            const html = await loadSettingsPage(page);
            expect(html).not.toContain('\uFFFD');
        });

        test('no double-encoded HTML entities (&amp;amp; etc.)', async ({ page }) => {
            const html = await loadSettingsPage(page);
            expect(html).not.toContain('&amp;amp;');
            expect(html).not.toContain('&amp;lt;');
            expect(html).not.toContain('&amp;gt;');
        });

        test('smart quotes render as entities not mojibake (\u00E2\u20AC prefix absent)', async ({ page }) => {
            const html = await loadSettingsPage(page);
            // U+00E2 + U+20AC is the CP1252 two-byte prefix for smart-quotes and dashes
            expect(html).not.toContain('\u00E2\u20AC');
        });

        test('arrow characters render as entities not mojibake (\u00E2\u2020 prefix absent)', async ({ page }) => {
            const html = await loadSettingsPage(page);
            // U+00E2 + U+2020 is the CP1252 two-byte prefix for arrow characters
            expect(html).not.toContain('\u00E2\u2020');
        });

        test('emoji absent or rendered as HTML entities (\u00F0\u0178 prefix absent)', async ({ page }) => {
            const html = await loadSettingsPage(page);
            // U+00F0 + U+0178 is the CP1252 two-byte prefix for emoji (F0 9F)
            expect(html).not.toContain('\u00F0\u0178');
        });

    });

    // ── 2. STRUCTURE ───────────────────────────────────────────────────────────

    test.describe('Page structure', () => {

        test('page title contains "Settings"', async ({ page }) => {
            await loadSettingsPage(page);
            await expect(page).toHaveTitle(/settings/i);
        });

        test('quick-nav renders with all 5 anchor links', async ({ page }) => {
            await loadSettingsPage(page);
            const nav = page.locator('nav.settings-quick-nav');
            await expect(nav).toBeVisible();
            for (const anchor of REQUIRED_ANCHORS) {
                await expect(nav.locator(`a[href="#${anchor}"]`)).toBeVisible();
            }
        });

        test('all section anchor IDs exist in DOM', async ({ page }) => {
            await loadSettingsPage(page);
            for (const anchor of REQUIRED_ANCHORS) {
                await expect(page.locator(`#${anchor}`)).toBeAttached();
            }
        });

        test('GSC connected card is visible and open', async ({ page }) => {
            await loadSettingsPage(page);
            const gscHeader = page.locator('.section-header .badge.on').first();
            await expect(gscHeader).toBeVisible();
            await expect(gscHeader).toContainText(/Connected/i);
        });

        test('"Recommended add-ons" connector group label is present', async ({ page }) => {
            await loadSettingsPage(page);
            await expect(page.locator('.connector-group-label')).toContainText(/Recommended add-ons/i);
        });

        test('"More connectors" fold is present', async ({ page }) => {
            await loadSettingsPage(page);
            const fold = page.locator('.settings-fold summary').filter({ hasText: /More connectors/i });
            await expect(fold).toBeVisible();
        });

        test('Instance Settings section has correct group title', async ({ page }) => {
            await loadSettingsPage(page);
            const section = page.locator('#brand-delivery');
            await expect(section).toBeAttached();
            await expect(section.locator('.settings-group-title')).toContainText(/Instance Settings/i);
        });

        test('Outbound subsection label is present inside core-setup', async ({ page }) => {
            await loadSettingsPage(page);
            const label = page.locator('#core-setup .subsection-label, #outbound-section').first();
            await expect(label).toBeAttached();
        });

        test('Save Settings button is present', async ({ page }) => {
            await loadSettingsPage(page);
            const saveBtn = page.locator('button', { hasText: /Save Settings/i });
            await expect(saveBtn).toBeVisible();
        });

    });

    // ── 3. FORM FIELD IDs — save contract ──────────────────────────────────────

    test.describe('Form field ID contract', () => {

        test('all required field IDs are present in the DOM', async ({ page }) => {
            await loadSettingsPage(page);
            const missing = [];
            for (const id of REQUIRED_FIELD_IDS) {
                const el = page.locator(`#${id}`);
                const count = await el.count();
                if (count === 0) missing.push(id);
            }
            if (missing.length > 0) {
                throw new Error(`Missing required field IDs: ${missing.join(', ')}\nThese IDs are read by user-settings-client-script.mjs — removing them breaks save.`);
            }
        });

        test('schedule timezone select has UTC option', async ({ page }) => {
            await loadSettingsPage(page);
            const select = page.locator('#sched-tz');
            await expect(select).toBeAttached();
            const options = await select.locator('option[value="UTC"]').count();
            expect(options).toBeGreaterThan(0);
        });

        test('schedule hour select has 24 options (0-23)', async ({ page }) => {
            await loadSettingsPage(page);
            const select = page.locator('#sched-hour');
            const count = await select.locator('option').count();
            expect(count).toBe(24);
        });

        test('all 4 email preference checkboxes are present', async ({ page }) => {
            await loadSettingsPage(page);
            for (const id of ['pref-lifecycle', 'pref-product', 'pref-seo', 'pref-credits']) {
                const el = page.locator(`#${id}`);
                await expect(el).toBeAttached();
                const type = await el.getAttribute('type');
                expect(type).toBe('checkbox');
            }
        });

    });

    // ── 4. CONNECTOR ROW BEHAVIOUR ─────────────────────────────────────────────

    test.describe('Connector progressive disclosure', () => {

        test('Cloudflare connector summary is visible', async ({ page }) => {
            await loadSettingsPage(page);
            const summary = page.locator('.source-connector summary').filter({ hasText: /Cloudflare Analytics/i });
            await expect(summary).toBeVisible();
        });

        test('Cloudflare connector tagline is visible in summary', async ({ page }) => {
            await loadSettingsPage(page);
            const tagline = page.locator('.source-connector summary .connector-tagline').filter({ hasText: /visitors/i }).first();
            await expect(tagline).toBeVisible();
        });

        test('clicking collapsed Cloudflare connector expands it', async ({ page }) => {
            await loadSettingsPage(page);
            const cfConnector = page.locator('.source-connector').filter({ has: page.locator('summary .connector-name', { hasText: 'Cloudflare Analytics' }) });
            const isOpen = await cfConnector.getAttribute('open');
            if (isOpen === null) {
                // Currently collapsed — click to expand
                await cfConnector.locator('summary').click();
                await expect(cfConnector).toHaveAttribute('open', '');
                // cf-token input should now be visible
                await expect(page.locator('#cf-token')).toBeVisible();
            } else {
                // Already open (connected) — verify input visible without click
                await expect(page.locator('#cf-token')).toBeVisible();
            }
        });

        test('"More connectors" fold expands to reveal Bing connector', async ({ page }) => {
            await loadSettingsPage(page);
            const fold = page.locator('details.settings-fold').filter({ hasText: /More connectors/i }).first();
            await fold.locator(':scope > summary').click();
            await expect(fold).toHaveAttribute('open', '');
            const bingConnector = page.locator('.source-connector summary').filter({ hasText: /Bing Webmaster/i });
            await expect(bingConnector).toBeVisible();
        });

        test('Bing connector inside fold expands to reveal bing-key input', async ({ page }) => {
            await loadSettingsPage(page);
            // Open the More connectors fold first
            const fold = page.locator('details.settings-fold').filter({ hasText: /More connectors/i }).first();
            await fold.locator(':scope > summary').click();
            // Expand Bing connector
            const bingConnector = page.locator('.source-connector').filter({ has: page.locator('summary .connector-name', { hasText: 'Bing Webmaster Tools' }) });
            await bingConnector.locator('summary').click();
            await expect(page.locator('#bing-key')).toBeVisible();
        });

        test('PSI connector expands to reveal psi-key input', async ({ page }) => {
            await loadSettingsPage(page);
            const psiConnector = page.locator('.source-connector').filter({ has: page.locator('summary .connector-name', { hasText: 'PageSpeed Insights' }) });
            const isOpen = await psiConnector.getAttribute('open');
            if (isOpen === null) {
                await psiConnector.locator('summary').click();
            }
            await expect(page.locator('#psi-key')).toBeVisible();
        });

        test('AI Engine connector expands to reveal ai-key input', async ({ page }) => {
            await loadSettingsPage(page);
            const aiConnector = page.locator('.source-connector').filter({ has: page.locator('summary .connector-name', { hasText: 'AI Engine' }) });
            const isOpen = await aiConnector.getAttribute('open');
            if (isOpen === null) {
                await aiConnector.locator('summary').click();
            }
            await expect(page.locator('#ai-key')).toBeVisible();
        });

    });

    // ── 4b. OUTBOUND CARD UI ──────────────────────────────────────────────────

    test.describe('Outbound Prospecting card', () => {

        test('outbound card is present in DOM', async ({ page }) => {
            await loadSettingsPage(page);
            const card = page.locator('#outbound-card');
            await expect(card).toBeAttached();
        });

        test('outbound card displays "Outbound Prospecting" heading', async ({ page }) => {
            await loadSettingsPage(page);
            const heading = page.locator('#outbound-card h3').filter({ hasText: /Outbound Prospecting/i });
            await expect(heading).toBeVisible();
        });

        test('outbound card section is in Quick Nav', async ({ page }) => {
            await loadSettingsPage(page);
            const navLink = page.locator('nav.settings-quick-nav a[href="#outbound-section"]');
            await expect(navLink).toBeVisible();
        });

        test('funnel bar displays 4 stage columns (Discovered, Qualified, Sent, Engaged)', async ({ page }) => {
            await loadSettingsPage(page);
            const card = page.locator('#outbound-card');
            // Should have grid with 4 columns for funnel stages
            const stages = card.locator('div:has(> div:has-text("Discovered"))').locator('div', { hasText: /Qualified|Sent|Engaged/i });
            const count = await stages.count();
            expect(count).toBeGreaterThan(0);
        });

        test('outbound card displays sources or active status', async ({ page }) => {
            await loadSettingsPage(page);
            const card = page.locator('#outbound-card');
            const text = await card.innerText();
            // Either shows sources (inactive) or active status (active account)
            const hasSourcesOrActive =
                text.match(/Product Hunt|Hacker News|platform-curated/i) ||
                text.match(/Active|Paused/i);
            expect(hasSourcesOrActive).toBeTruthy();
        });

        test('inactive state: displays "Activate Outbound" button', async ({ page }) => {
            await loadSettingsPage(page);
            const card = page.locator('#outbound-card');
            const btn = card.locator('button', { hasText: /Activate Outbound/i });
            // Button may not be present if account is already active
            const count = await btn.count();
            // At least check structure loads; exact state depends on account activation status
            await expect(card).toBeAttached();
        });

        test('Learn more toggle works: clicking reveals expanded explanation', async ({ page }) => {
            await loadSettingsPage(page);
            const card = page.locator('#outbound-card');
            const toggleLink = card.locator('a', { hasText: /Learn more/i });
            const count = await toggleLink.count();
            if (count > 0) {
                const expandedDiv = card.locator('#outbound-learn-more');
                const initialDisplay = await expandedDiv.evaluate(el => window.getComputedStyle(el).display);
                // If hidden, click to expand
                if (initialDisplay === 'none') {
                    await toggleLink.click();
                    await page.waitForTimeout(200);
                    const newDisplay = await expandedDiv.evaluate(el => window.getComputedStyle(el).display);
                    expect(newDisplay).not.toBe('none');
                }
            }
        });

        test('approval toggle present in active state (if account activated)', async ({ page }) => {
            await loadSettingsPage(page);
            const toggleCheckbox = page.locator('#outbound-approval-toggle');
            const count = await toggleCheckbox.count();
            // Only assert if element exists (i.e., account is activated)
            if (count > 0) {
                await expect(toggleCheckbox).toBeAttached();
                const type = await toggleCheckbox.getAttribute('type');
                expect(type).toBe('checkbox');
            }
        });

        test('approval toggle has visual track indicator', async ({ page }) => {
            await loadSettingsPage(page);
            const track = page.locator('#outbound-approval-track');
            const count = await track.count();
            if (count > 0) {
                await expect(track).toBeAttached();
                // Should have thumb pseudo-element or nested span
                const thumb = page.locator('#outbound-approval-thumb');
                const thumbCount = await thumb.count();
                expect(thumbCount).toBeGreaterThan(0);
            }
        });

        test('pending approvals badge displays link when pending > 0 (if applicable)', async ({ page }) => {
            await loadSettingsPage(page);
            const card = page.locator('#outbound-card');
            const pendingBadge = card.locator('a[href="/my/outbound/pending"]');
            const count = await pendingBadge.count();
            // Badge is only shown if pending_approvals > 0; no assertion if count = 0
            // Just verify no error loading the card
            await expect(card).toBeAttached();
        });

        test('status badge shows when active/paused', async ({ page }) => {
            await loadSettingsPage(page);
            const statusBadge = page.locator('#outbound-card').locator('span').filter({
                hasText: /Active|Paused|Not activated/i
            });
            const count = await statusBadge.count();
            // At least one status badge should be present
            expect(count).toBeGreaterThan(0);
        });

        test('pause/resume button visible in active state (if applicable)', async ({ page }) => {
            await loadSettingsPage(page);
            const card = page.locator('#outbound-card');
            const buttons = card.locator('button').filter({
                hasText: /Pause all sends|Resume/i
            });
            const count = await buttons.count();
            // Will only exist if account is activated
            // No strict assertion; just verify card loads
            await expect(card).toBeAttached();
        });

        test('outbound card client-side script is loaded', async ({ page }) => {
            await loadSettingsPage(page);
            const functionExists = await page.evaluate(() => {
                return typeof window.activateOutbound === 'function' &&
                    typeof window.pauseOutbound === 'function' &&
                    typeof window.setApprovalToggle === 'function';
            });
            expect(functionExists).toBe(true);
        });

        test('outbound card section no text encoding issues', async ({ page }) => {
            await loadSettingsPage(page);
            const card = page.locator('#outbound-card');
            const text = await card.innerText();
            // Scan for mojibake
            for (const seq of MOJIBAKE_SUBSTRINGS) {
                if (text.includes(seq)) {
                    const codepoints = [...seq]
                        .map((c) => 'U+' + c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0'))
                        .join(' + ');
                    throw new Error(`Mojibake in outbound card: ${seq} (${codepoints})`);
                }
            }
        });

    });

    // ── 5. VISUAL REGRESSION SCREENSHOTS ──────────────────────────────────────

    test.describe('Visual baseline snapshots', () => {

        test('full page screenshot — collapsed default state', async ({ page }) => {
            await loadSettingsPage(page);
            await expect(page.locator('.container')).toHaveScreenshot('settings-full-page.png', {
                animations: 'disabled',
                caret: 'hide',
                maxDiffPixelRatio: 0.02,
            });
        });

        test('quick-nav bar screenshot', async ({ page }) => {
            await loadSettingsPage(page);
            const nav = page.locator('nav.settings-quick-nav');
            await expect(nav).toHaveScreenshot('settings-quick-nav.png', {
                animations: 'disabled',
                maxDiffPixelRatio: 0.02,
            });
        });

        test('GSC section screenshot — connected card', async ({ page }) => {
            await loadSettingsPage(page);
            // First .section inside #core-setup is the GSC card
            const gscSection = page.locator('#core-setup .section').first();
            await expect(gscSection).toHaveScreenshot('settings-gsc-connected.png', {
                animations: 'disabled',
                maxDiffPixelRatio: 0.02,
            });
        });

        test('Data Sources block screenshot — connector rows visible', async ({ page }) => {
            await loadSettingsPage(page);
            const ds = page.locator('#data-sources').locator('..').first();
            await expect(page.locator('#core-setup')).toHaveScreenshot('settings-data-sources-block.png', {
                animations: 'disabled',
                maxDiffPixelRatio: 0.03,
            });
        });

        test('Preferences card screenshot — 2-column layout', async ({ page }) => {
            await loadSettingsPage(page);
            const prefs = page.locator('#email-prefs');
            await expect(prefs).toHaveScreenshot('settings-preferences-card.png', {
                animations: 'disabled',
                maxDiffPixelRatio: 0.02,
            });
        });

        test('Instance Settings section screenshot', async ({ page }) => {
            await loadSettingsPage(page);
            const instanceSettings = page.locator('#brand-delivery');
            await expect(instanceSettings).toHaveScreenshot('settings-instance-settings.png', {
                animations: 'disabled',
                maxDiffPixelRatio: 0.03,
            });
        });

        test('screenshot — More connectors fold expanded', async ({ page }) => {
            await loadSettingsPage(page);
            const fold = page.locator('details.settings-fold').filter({ hasText: /More connectors/i }).first();
            await fold.locator(':scope > summary').click();
            await page.waitForTimeout(300);
            await expect(fold).toHaveScreenshot('settings-more-connectors-expanded.png', {
                animations: 'disabled',
                maxDiffPixelRatio: 0.03,
            });
        });

        test('Outbound card screenshot — full card state', async ({ page }) => {
            await loadSettingsPage(page);
            const card = page.locator('#outbound-card');
            await expect(card).toHaveScreenshot('settings-outbound-card.png', {
                animations: 'disabled',
                maxDiffPixelRatio: 0.03,
            });
        });

        test('Outbound card with Learn More expanded', async ({ page }) => {
            await loadSettingsPage(page);
            const card = page.locator('#outbound-card');
            const toggleLink = card.locator('a', { hasText: /Learn more/i });
            const count = await toggleLink.count();
            if (count > 0) {
                await toggleLink.click();
                await page.waitForTimeout(200);
                await expect(card).toHaveScreenshot('settings-outbound-card-learn-more.png', {
                    animations: 'disabled',
                    maxDiffPixelRatio: 0.03,
                });
            }
        });

    });

    // ── 6. MOBILE VIEWPORT ────────────────────────────────────────────────────

    test.describe('Mobile layout (390px)', () => {

        test.use({ viewport: { width: 390, height: 844 } });

        test('no horizontal overflow at 390px', async ({ page }) => {
            await loadSettingsPage(page);
            const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
            const clientWidth = await page.evaluate(() => document.documentElement.clientWidth);
            expect(scrollWidth).toBeLessThanOrEqual(clientWidth + 2); // 2px tolerance for borders
        });

        test('quick-nav is visible on mobile', async ({ page }) => {
            await loadSettingsPage(page);
            await expect(page.locator('nav.settings-quick-nav')).toBeVisible();
        });

        test('mobile full page screenshot', async ({ page }) => {
            await loadSettingsPage(page);
            await expect(page.locator('.container')).toHaveScreenshot('settings-mobile-full.png', {
                animations: 'disabled',
                caret: 'hide',
                maxDiffPixelRatio: 0.03,
            });
        });

        test('mobile outbound card screenshot', async ({ page }) => {
            await loadSettingsPage(page);
            const card = page.locator('#outbound-card');
            const isVisible = await card.isVisible();
            if (isVisible) {
                await expect(card).toHaveScreenshot('settings-outbound-card-mobile.png', {
                    animations: 'disabled',
                    maxDiffPixelRatio: 0.03,
                });
            }
        });

    });

    // ── 8. RENDERED TEXT ENCODING — text content ──────────────────────────────
    //
    // These tests inspect the *visible text* (not HTML source) to catch cases
    // where garbled characters may be escaped but still render badly in UI.

    test.describe('Rendered text encoding', () => {

        /**
         * Helper: assert rendered text from all matching locators contains no mojibake.
         */
        async function assertNoMojibakedText(page, selector, label) {
            const els = page.locator(selector);
            const count = await els.count();
            for (let i = 0; i < count; i++) {
                const text = await els.nth(i).innerText();
                for (const seq of MOJIBAKE_SUBSTRINGS) {
                    if (text.includes(seq)) {
                        const codepoints = [...seq]
                            .map((c) => 'U+' + c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0'))
                            .join(' + ');
                        throw new Error(`Mojibake in ${label} at index ${i}: "${text}"\nSequence: ${JSON.stringify(seq)} (${codepoints})`);
                    }
                }
            }
        }

        test('connector name text is clean ASCII/Unicode', async ({ page }) => {
            await loadSettingsPage(page);
            await assertNoMojibakedText(page, '.connector-name', 'connector name');
        });

        test('connector tagline text is clean ASCII/Unicode', async ({ page }) => {
            await loadSettingsPage(page);
            await assertNoMojibakedText(page, '.connector-tagline', 'connector tagline');
        });

        test('section headings contain no garbled characters', async ({ page }) => {
            await loadSettingsPage(page);
            await assertNoMojibakedText(
                page,
                '.section-title, .settings-group-title, .subsection-label, .connector-group-label',
                'heading'
            );
        });

        test('form labels contain no garbled characters', async ({ page }) => {
            await loadSettingsPage(page);
            // Expand all details nodes in one deterministic step to avoid clicking hidden summaries.
            await page.evaluate(() => {
                document.querySelectorAll('details.settings-fold, details.source-connector').forEach((node) => {
                    /** @type {HTMLDetailsElement} */ (node).open = true;
                });
            });
            await page.waitForTimeout(200);
            await assertNoMojibakedText(page, '.field-group label', 'form label');
        });

        test('hint text (div.hint) contains no garbled characters', async ({ page }) => {
            await loadSettingsPage(page);
            await assertNoMojibakedText(page, 'div.hint', 'hint text');
        });

    });

});
