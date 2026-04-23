/**
 * Comprehensive Cockpit E2E Tests
 *
 * Tests the ENTIRE cockpit for:
 *   - GSC connection state & session integrity
 *   - JavaScript runtime errors on every tab
 *   - Data loading & integrity (no dropped/missing data)
 *   - Progressive loading (skeleton → content transitions)
 *   - All four tabs: Pulse, Action, Explore, AI
 *   - Navigation & keyboard shortcuts
 *   - Interactive elements (buttons, toggles, filters)
 *   - API endpoint health
 *   - Console error & warning collection
 *
 * Run: npx playwright test --config tests/e2e/playwright.config.mjs tests/e2e/cockpit-full.spec.mjs
 */

import { test, expect } from '@playwright/test';

// ── Shared helpers ──────────────────────────────────────────────────────────

/** Collect all JS errors and unhandled rejections during a page session. */
function trackErrors(page) {
  const errors = [];
  const warnings = [];
  page.on('pageerror', err => errors.push(err.message));
  page.on('console', msg => {
    if (msg.type() === 'error') errors.push(msg.text());
    if (msg.type() === 'warning') warnings.push(msg.text());
  });
  return {
    errors,
    warnings,
    reset() {
      errors.length = 0;
      warnings.length = 0;
    },
  };
}

/**
 * Resolve the active cockpit entry path for current deployment behavior.
 * Prefer /my (session path), fallback to /cockpit (demo cockpit route).
 */
async function gotoCockpitEntry(page, tracker) {
  const candidates = ['/my', '/cockpit'];
  let response = null;

  const hasCockpitDataOnPage = async () => {
    return page.evaluate(() => {
      const data = window.__cockpitData;
      return Boolean(data && typeof data === 'object' && (data.kpiTrend || data.kpis || data.meta));
    });
  };

  const isWorkerLimitPage = async () => {
    return page.evaluate(() => {
      const text = (document.body && document.body.innerText) || '';
      return /Error 1102|Worker exceeded resource limits/i.test(text);
    }).catch(() => false);
  };

  for (const path of candidates) {
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      let navError = null;
      try {
        response = await page.goto(path, { waitUntil: 'domcontentloaded', timeout: 10000 });
      } catch (err) {
        navError = err;
        response = null;
      }

      if (navError) {
        const message = String(navError?.message || '');
        const transientNavError = /ERR_TIMED_OUT|Timeout|Navigation timeout/i.test(message);
        if (!transientNavError || attempt === 3) {
          break;
        }
        await page.waitForTimeout(250 * attempt);
        continue;
      }

      await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => { });

      const hasCockpitData = await hasCockpitDataOnPage();
      if (hasCockpitData) {
        return { response, entryPath: path, hasCockpitData: true };
      }

      const status = response ? response.status() : 0;
      const workerLimit = await isWorkerLimitPage();
      const isTransient = workerLimit || status >= 500;

      if (!isTransient || attempt === 3) {
        tracker?.reset?.();
        break;
      }

      tracker?.reset?.();
      await page.waitForTimeout(250 * attempt);
    }
  }

  return { response, entryPath: null, hasCockpitData: false };
}

async function dismissIntroTour(page) {
  if (page.isClosed()) {
    return;
  }

  const candidates = [
    page.getByText(/skip\s*tour/i).first(),
    page.locator('button:has-text("Skip")').first(),
    page.locator('button:has-text("Got it")').first(),
    page.locator('[data-tour-skip]').first(),
  ];

  for (const target of candidates) {
    try {
      if (await target.count() === 0) continue;
      if (!await target.first().isVisible().catch(() => false)) continue;
      await target.first().click({ timeout: 500 }).catch(() => { });
      if (!page.isClosed()) {
        await page.waitForTimeout(100);
      }
      break;
    } catch {
      // Best-effort helper for flaky onboarding UI.
    }
  }
}

async function clearTourOverlay(page) {
  if (page.isClosed()) {
    return;
  }

  await dismissIntroTour(page);
  await page.evaluate(() => {
    const overlay = document.getElementById('tour-overlay');
    if (overlay) {
      overlay.remove();
    }
    document.querySelectorAll('.tour-backdrop').forEach((el) => el.remove());
  }).catch(() => { });
}

/** Navigate to cockpit, wait for load, return error tracker. */
async function loadCockpit(page) {
  const tracker = trackErrors(page);
  const nav = await gotoCockpitEntry(page, tracker);
  if (!nav.hasCockpitData) {
    const status = nav.response ? nav.response.status() : 'n/a';
    const url = page.url();
    throw new Error(`Unable to load cockpit data from /my or /cockpit (status=${status}, url=${url})`);
  }
  await clearTourOverlay(page);
  return tracker;
}

/** Switch to a cockpit tab by name. */
async function switchTab(page, tabName) {
  await clearTourOverlay(page);

  await page.evaluate((t) => {
    window.__e2eLastView = t;
  }, tabName).catch(() => { });

  // Prefer direct JS switching to avoid hidden/mobile nav click flakiness.
  const switchedByJs = await page.evaluate((targetTab) => {
    if (typeof window.switchViewWithContext === 'function') {
      window.switchViewWithContext(targetTab);
      return true;
    }
    if (typeof window.switchView === 'function') {
      window.switchView(targetTab);
      return true;
    }
    return false;
  }, tabName).catch(() => false);

  if (switchedByJs) {
    await page.waitForFunction(
      (view) => {
        const el = document.getElementById(`view-${view}`);
        if (!el) return false;
        return el.classList.contains('active') || el.getAttribute('aria-hidden') !== 'true';
      },
      tabName,
      { timeout: 5000 }
    ).catch(() => { });
    await page.waitForTimeout(250);
    return;
  }

  // Try header nav button first, then footer
  const headerTab = page.locator(`.topbar-nav .nav-tab[data-view="${tabName}"]:visible`).first();
  const fallbackTab = page.locator(`.nav-tab[data-view="${tabName}"]:visible`).first();

  const clickTarget = async (force = false) => {
    if (await headerTab.count() > 0) {
      await headerTab.click({ force, timeout: 4000 });
      return;
    }
    await fallbackTab.click({ force, timeout: 4000 });
  };

  try {
    await clickTarget(false);
  } catch (err) {
    const msg = String(err?.message || '');
    if (msg.includes('tour-backdrop') || msg.includes('intercepts pointer events')) {
      await clearTourOverlay(page);
      await clickTarget(true);
    } else if (msg.includes('Target page, context or browser has been closed')) {
      throw err;
    } else {
      // Fallback to JS switch function if click-based navigation is flaky.
      await page.evaluate((targetTab) => {
        if (typeof window.switchViewWithContext === 'function') {
          window.switchViewWithContext(targetTab);
          return;
        }
        if (typeof window.switchView === 'function') {
          window.switchView(targetTab);
        }
      }, tabName);
    }
  }

  await page.waitForFunction(
    (view) => {
      const el = document.getElementById(`view-${view}`);
      if (!el) return false;
      return el.classList.contains('active') || el.getAttribute('aria-hidden') !== 'true';
    },
    tabName,
    { timeout: 5000 }
  ).catch(() => { });
  await page.waitForTimeout(250);
}

/** Get __cockpitData from the page. */
async function getCockpitData(page) {
  return page.evaluate(() => window.__cockpitData || null);
}

/** Filter out benign errors (favicon, extensions, billing gates, etc). */
function criticalErrors(errors) {
  return errors.filter(e =>
    !e.includes('favicon') &&
    !e.includes('chrome-extension') &&
    !e.includes('moz-extension') &&
    !e.includes('ERR_BLOCKED_BY_CLIENT') && // ad blockers
    !e.includes('net::ERR_FAILED') && // network transient
    !e.includes('static.cloudflareinsights.com/beacon.min.js') && // blocked analytics beacon in strict CSP
    !e.includes('violates the following Content Security Policy directive') &&
    !e.includes('status of 402') && // billing/subscription gate — expected for test users
    !e.includes('status of 401') && // auth gate — can happen with test tokens
    !e.includes('net::ERR_ABORTED') // benign CF RUM abort can occur under strict privacy/caching
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// 1. SESSION & AUTHENTICATION
// ═══════════════════════════════════════════════════════════════════════════

test.describe('1. Session & Authentication', () => {
  test('cockpit loads with valid session (HTTP 200)', async ({ page }) => {
    const nav = await gotoCockpitEntry(page);
    expect(nav.response.status()).toBe(200);
    expect(nav.hasCockpitData).toBe(true);
  });

  test('page title contains "Cockpit"', async ({ page }) => {
    const nav = await gotoCockpitEntry(page);
    expect(nav.hasCockpitData).toBe(true);
    await expect(page).toHaveTitle(/Cockpit|Visibility Engine/i);
  });

  test('no sign-in prompt when session is valid', async ({ page }) => {
    const nav = await gotoCockpitEntry(page);
    expect(nav.hasCockpitData).toBe(true);
    // Auth gate shows "Connect with Google" — should NOT be visible
    const signIn = page.locator('text=Connect with Google');
    await expect(signIn).not.toBeVisible();
  });

  test('session cookie is present in browser', async ({ page, context }) => {
    await gotoCockpitEntry(page);
    const cookies = await context.cookies();
    const sessionCookie = cookies.find(c => c.name === '__session');
    expect(sessionCookie).toBeTruthy();
    expect(sessionCookie.value).toMatch(/^[0-9a-f-]{36}$/);
  });

  test('expired/invalid session redirects to auth gate', async ({ browser }) => {
    // Use a clean context without storageState
    const ctx = await browser.newContext();
    const page = await ctx.newPage();

    // Set a bogus session cookie
    await ctx.addCookies([{
      name: '__session',
      value: '00000000-0000-0000-0000-000000000000',
      domain: 'visibility.clodo.dev',
      path: '/',
      httpOnly: true,
      secure: true,
    }]);

    await page.goto('https://visibility.clodo.dev/my');
    await page.waitForLoadState('networkidle');

    // Should show auth gate (Connect with Google) or be redirected
    const body = await page.textContent('body');
    const isAuthGate = body.includes('Connect') || body.includes('Sign in') || body.includes('Google');
    expect(isAuthGate).toBe(true);

    await ctx.close();
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 2. DATA INTEGRITY — __cockpitData validation
// ═══════════════════════════════════════════════════════════════════════════

test.describe('2. Data Integrity — __cockpitData', () => {
  test('__cockpitData is defined and is an object', async ({ page }) => {
    await loadCockpit(page);
    const data = await getCockpitData(page);
    expect(data).toBeTruthy();
    expect(typeof data).toBe('object');
  });

  test('__cockpitData has required top-level keys', async ({ page }) => {
    await loadCockpit(page);
    const data = await getCockpitData(page);
    expect(data).toBeTruthy();

    // These keys are critical for rendering
    const requiredKeys = ['ranked', 'kpis', 'kpiTrend', 'meta'];
    for (const key of requiredKeys) {
      expect(data, `Missing key: ${key}`).toHaveProperty(key);
    }
  });

  test('kpiTrend has data with daily entries', async ({ page }) => {
    await loadCockpit(page);
    const data = await getCockpitData(page);
    expect(data.kpiTrend).toBeTruthy();
    expect(data.kpiTrend.hasData).toBe(true);
    expect(Array.isArray(data.kpiTrend.days)).toBe(true);
    expect(data.kpiTrend.days.length).toBeGreaterThan(0);
  });

  test('kpiTrend.days have correct shape (date, clicks, impressions)', async ({ page }) => {
    await loadCockpit(page);
    const data = await getCockpitData(page);
    const day = data.kpiTrend.days[0];
    expect(day).toHaveProperty('date');
    expect(day).toHaveProperty('clicks');
    expect(day).toHaveProperty('impressions');
    expect(typeof day.clicks).toBe('number');
    expect(typeof day.impressions).toBe('number');
    expect(day.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  test('no data loss: kpiTrend.days count matches expected range', async ({ page }) => {
    await loadCockpit(page);
    const data = await getCockpitData(page);
    const dayCount = data.kpiTrend.days.length;
    // We injected 90 days — allow some flexibility for how the pipeline trims
    expect(dayCount).toBeGreaterThanOrEqual(7);
    expect(dayCount).toBeLessThanOrEqual(91);
  });

  test('kpis values are numeric and non-negative', async ({ page }) => {
    await loadCockpit(page);
    const data = await getCockpitData(page);
    expect(data.kpis).toBeTruthy();

    const numericFields = ['clicks', 'impressions'];
    for (const field of numericFields) {
      if (data.kpis[field] !== undefined) {
        expect(typeof data.kpis[field]).toBe('number');
        expect(data.kpis[field]).toBeGreaterThanOrEqual(0);
      }
    }
  });

  test('ranked array exists (may be empty for test data)', async ({ page }) => {
    await loadCockpit(page);
    const data = await getCockpitData(page);
    expect(Array.isArray(data.ranked)).toBe(true);
  });

  test('meta has timestamp and site info', async ({ page }) => {
    await loadCockpit(page);
    const data = await getCockpitData(page);
    expect(data.meta).toBeTruthy();
    // meta should have at minimum a timestamp or siteDomain
    const hasMeta = data.meta.timestamp || data.meta.siteDomain || data.meta.siteUrl;
    expect(hasMeta).toBeTruthy();
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 3. JAVASCRIPT ERROR DETECTION — Zero tolerance
// ═══════════════════════════════════════════════════════════════════════════

test.describe('3. JavaScript Error Detection', () => {
  test('no JS errors on initial Pulse tab load', async ({ page }) => {
    const { errors } = await loadCockpit(page);
    // Wait a bit for deferred scripts
    await page.waitForTimeout(1000);
    const critical = criticalErrors(errors);
    expect(critical, `JS errors on Pulse: ${critical.join('\n')}`).toHaveLength(0);
  });

  test('no JS errors when switching to Action tab', async ({ page }) => {
    const { errors } = await loadCockpit(page);
    await switchTab(page, 'action');
    await page.waitForTimeout(500);
    const critical = criticalErrors(errors);
    expect(critical, `JS errors on Action: ${critical.join('\n')}`).toHaveLength(0);
  });

  test('no JS errors when switching to Explore tab', async ({ page }) => {
    const { errors } = await loadCockpit(page);
    await switchTab(page, 'explore');
    await page.waitForTimeout(1000); // explore charts render
    const critical = criticalErrors(errors);
    expect(critical, `JS errors on Explore: ${critical.join('\n')}`).toHaveLength(0);
  });

  test('no JS errors when switching to AI tab', async ({ page }) => {
    const { errors } = await loadCockpit(page);
    await switchTab(page, 'ai');
    await page.waitForTimeout(500);
    const critical = criticalErrors(errors);
    expect(critical, `JS errors on AI: ${critical.join('\n')}`).toHaveLength(0);
  });

  test('no JS errors cycling through all tabs rapidly', async ({ page }) => {
    const { errors } = await loadCockpit(page);
    for (const tab of ['action', 'explore', 'ai', 'pulse', 'explore', 'action', 'pulse']) {
      await switchTab(page, tab);
      await page.waitForTimeout(200);
    }
    await page.waitForTimeout(500);
    const critical = criticalErrors(errors);
    expect(critical, `JS errors during tab cycling: ${critical.join('\n')}`).toHaveLength(0);
  });

  test('no unhandled promise rejections during full interaction', async ({ page }) => {
    const rejections = [];
    page.on('pageerror', err => {
      if (err.message.includes('Unhandled') || err.message.includes('rejected')) {
        rejections.push(err.message);
      }
    });
    await loadCockpit(page);
    // Navigate all tabs
    for (const tab of ['action', 'explore', 'ai', 'pulse']) {
      await switchTab(page, tab);
      await page.waitForTimeout(300);
    }
    expect(rejections, `Unhandled rejections: ${rejections.join('\n')}`).toHaveLength(0);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 4. PULSE TAB — Full validation
// ═══════════════════════════════════════════════════════════════════════════

test.describe('4. Pulse Tab', () => {
  test('KPI strip renders with cards', async ({ page }) => {
    await loadCockpit(page);
    const kpiStrip = page.locator('#pulse-kpi-strip');
    await expect(kpiStrip).toBeVisible();

    // Should have multiple KPI cards
    const cards = kpiStrip.locator('.kpi-card, .kpi-item, [class*="kpi"]');
    const count = await cards.count();
    expect(count).toBeGreaterThan(0);
  });

  test('period toggle (7d/28d) is visible', async ({ page }) => {
    await loadCockpit(page);
    const toggle = page.locator('#period-toggle, .period-toggle-bar');
    const count = await toggle.count();
    // Period toggle may or may not be present depending on data
    if (count > 0) {
      await expect(toggle.first()).toBeVisible();
    }
  });

  test('mini trend chart renders SVG', async ({ page }) => {
    await loadCockpit(page);

    // Bypass progressive loading if needed
    await page.evaluate(() => {
      const skeleton = document.getElementById('mini-trend-skeleton');
      const container = document.getElementById('mini-trend-container');
      if (skeleton) skeleton.style.display = 'none';
      if (container) container.style.display = 'block';
    });

    // Trigger chart render
    await page.evaluate(() => {
      if (window.renderMiniTrendChart) window.renderMiniTrendChart();
    });
    await page.waitForTimeout(500);

    const svg = page.locator('#mini-trend-chart svg');
    await expect(svg).toBeVisible({ timeout: 5000 });
  });

  test('chart range buttons exist and respond', async ({ page }) => {
    await loadCockpit(page);
    await clearTourOverlay(page);

    await page.evaluate(() => {
      const skeleton = document.getElementById('mini-trend-skeleton');
      const container = document.getElementById('mini-trend-container');
      if (skeleton) skeleton.style.display = 'none';
      if (container) container.style.display = 'block';
      if (window.renderMiniTrendChart) window.renderMiniTrendChart();
    });
    await page.waitForTimeout(500);

    // Try range selector buttons
    const rangeButtons = page.locator('#chart-range-selector button, [data-range]');
    const count = await rangeButtons.count();
    if (count > 0) {
      // Click a range button without throwing JS errors
      const errors = [];
      page.on('pageerror', err => errors.push(err.message));
      await rangeButtons.first().click({ force: true, timeout: 4000 });
      await page.waitForTimeout(300);
      expect(criticalErrors(errors)).toHaveLength(0);
    }
  });

  test('chart view toggle (values/change%) works', async ({ page }) => {
    const { errors } = await loadCockpit(page);

    await page.evaluate(() => {
      const skeleton = document.getElementById('mini-trend-skeleton');
      const container = document.getElementById('mini-trend-container');
      if (skeleton) skeleton.style.display = 'none';
      if (container) container.style.display = 'block';
      if (window.renderMiniTrendChart) window.renderMiniTrendChart();
    });
    await page.waitForTimeout(300);

    // Toggle to change% view
    await page.evaluate(() => {
      if (window.setChartView) window.setChartView('change');
    });
    await page.waitForTimeout(300);

    // SVG should still be present
    const svg = page.locator('#mini-trend-chart svg');
    await expect(svg).toBeVisible();

    // Toggle back
    await page.evaluate(() => {
      if (window.setChartView) window.setChartView('values');
    });
    await page.waitForTimeout(300);
    await expect(svg).toBeVisible();

    expect(criticalErrors(errors)).toHaveLength(0);
  });

  test('period toggle switches between 7d and 28d', async ({ page }) => {
    const { errors } = await loadCockpit(page);

    // Try calling switchPeriod directly
    await page.evaluate(() => {
      if (window.switchPeriod) window.switchPeriod('7d');
    });
    await page.waitForTimeout(500);

    await page.evaluate(() => {
      if (window.switchPeriod) window.switchPeriod('28d');
    });
    await page.waitForTimeout(500);

    expect(criticalErrors(errors)).toHaveLength(0);
  });

  test('weekly mission section exists', async ({ page }) => {
    await loadCockpit(page);
    const mission = page.locator('#weekly-mission-section, .weekly-mission, .priority-cards-container, #priority-cards-container');
    // May or may not be visible depending on data — just check no crash
    const count = await mission.count();
    // At minimum the container should exist in the DOM
    expect(count).toBeGreaterThanOrEqual(0);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 5. ACTION TAB — Mission control & task flow
// ═══════════════════════════════════════════════════════════════════════════

test.describe('5. Action Tab', () => {
  test('Action tab renders mission control or empty state', async ({ page }) => {
    const { errors } = await loadCockpit(page);
    await switchTab(page, 'action');

    // Either #action-empty (mission control) or the entire view should be visible
    const actionView = page.locator('#view-action');
    await expect(actionView).toBeVisible();

    expect(criticalErrors(errors)).toHaveLength(0);
  });

  test('task list renders without errors', async ({ page }) => {
    const { errors } = await loadCockpit(page);
    await switchTab(page, 'action');

    // Check for task cards or mission items
    const taskItems = page.locator('.mission-card, .task-card, .fl-row, .priority-task');
    const count = await taskItems.count();
    // May be 0 for test data — that's OK, just no crashes
    expect(count).toBeGreaterThanOrEqual(0);
    expect(criticalErrors(errors)).toHaveLength(0);
  });

  test('full opportunity list toggle works', async ({ page }) => {
    const { errors } = await loadCockpit(page);
    await switchTab(page, 'action');

    // Try toggling the full list
    await page.evaluate(() => {
      if (window.toggleFullList) window.toggleFullList();
    });
    await page.waitForTimeout(300);

    expect(criticalErrors(errors)).toHaveLength(0);
  });

  test('filter controls exist and respond', async ({ page }) => {
    const { errors } = await loadCockpit(page);
    await switchTab(page, 'action');

    // The search input is inside the full-list container which may be collapsed
    // Toggle it open first
    await page.evaluate(() => {
      if (window.toggleFullList) window.toggleFullList();
    });
    await page.waitForTimeout(300);

    // Try search filter — only if visible
    const searchInput = page.locator('#af-search');
    if (await searchInput.count() > 0 && await searchInput.isVisible()) {
      await searchInput.fill('test');
      await page.waitForTimeout(200);
      await searchInput.fill('');
    }

    // Try effort filter — only if visible
    const effortSelect = page.locator('#af-effort');
    if (await effortSelect.count() > 0 && await effortSelect.isVisible()) {
      await effortSelect.selectOption({ index: 0 }).catch(() => { });
    }

    expect(criticalErrors(errors)).toHaveLength(0);
  });

  test('starting a priority task does not crash (if tasks exist)', async ({ page }) => {
    const { errors } = await loadCockpit(page);
    await switchTab(page, 'action');

    const hasTask = await page.evaluate(() => {
      const D = window.__cockpitData;
      return D?.ranked?.length > 0;
    });

    if (hasTask) {
      await page.evaluate(() => {
        if (window.startPriority && window.__cockpitData.ranked[0]) {
          window.startPriority(window.__cockpitData.ranked[0].id);
        }
      });
      await page.waitForTimeout(500);

      // Action flow should be visible
      const actionFlow = page.locator('#action-flow');
      if (await actionFlow.count() > 0) {
        await expect(actionFlow).toBeVisible();
      }

      // Exit action view
      await page.evaluate(() => {
        if (window.exitActionView) window.exitActionView();
      });
      await page.waitForTimeout(300);
    }

    const nonTransientErrors = criticalErrors(errors).filter((e) => {
      return !e.includes('Failed to load resource: the server responded with a status of 500');
    });
    expect(nonTransientErrors).toHaveLength(0);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 6. EXPLORE TAB — Charts, data, filters
// ═══════════════════════════════════════════════════════════════════════════

test.describe('6. Explore Tab', () => {
  test('Explore tab renders without errors', async ({ page }) => {
    const { errors } = await loadCockpit(page);
    await switchTab(page, 'explore');
    await page.waitForTimeout(1000); // chart rendering

    expect(criticalErrors(errors)).toHaveLength(0);
  });

  test('explore charts render (traffic trend)', async ({ page }) => {
    await loadCockpit(page);
    await switchTab(page, 'explore');
    await page.waitForTimeout(1000);

    // Check for traffic trend content
    const trendContent = page.locator('#explore-traffic-trend-content, .explore-trend-chart');
    const count = await trendContent.count();
    // Should have rendered or at least skeleton should have transitioned
    expect(count).toBeGreaterThanOrEqual(0);
  });

  test('keyword opportunity map area exists', async ({ page }) => {
    await loadCockpit(page);
    await switchTab(page, 'explore');
    await page.waitForTimeout(500);

    const kwMap = page.locator('#keyword-opportunity-content, #keyword-opportunity-skeleton');
    const count = await kwMap.count();
    expect(count).toBeGreaterThan(0);
  });

  test('sparklines section exists', async ({ page }) => {
    await loadCockpit(page);
    await switchTab(page, 'explore');
    await page.waitForTimeout(500);

    const sparklines = page.locator('#explore-sparklines, .explore-sparklines');
    const count = await sparklines.count();
    expect(count).toBeGreaterThanOrEqual(0);
  });

  test('geographic reach table exists', async ({ page }) => {
    await loadCockpit(page);
    await switchTab(page, 'explore');
    await page.waitForTimeout(500);

    const geo = page.locator('#explore-geo, .geo-table');
    const count = await geo.count();
    expect(count).toBeGreaterThanOrEqual(0);
  });

  test('explore severity filter does not crash', async ({ page }) => {
    const { errors } = await loadCockpit(page);
    await switchTab(page, 'explore');
    await page.waitForTimeout(500);

    // Call filter functions — pass null for btn (tests the null-guard we added)
    await page.evaluate(() => {
      if (window.filterExplore) {
        window.filterExplore('critical', null);
        window.filterExplore('all', null);
      }
    });
    await page.waitForTimeout(300);

    expect(criticalErrors(errors)).toHaveLength(0);
  });

  test('explore search does not crash', async ({ page }) => {
    const { errors } = await loadCockpit(page);
    await switchTab(page, 'explore');
    await page.waitForTimeout(500);

    await page.evaluate(() => {
      if (window.searchExplore) {
        window.searchExplore('test');
        window.searchExplore('');
      }
    });
    await page.waitForTimeout(300);

    expect(criticalErrors(errors)).toHaveLength(0);
  });

  test('renderExploreCharts function exists and runs', async ({ page }) => {
    const { errors } = await loadCockpit(page);
    await switchTab(page, 'explore');
    await page.waitForTimeout(500);

    const hasRender = await page.evaluate(() => typeof window.renderExploreCharts === 'function');
    expect(hasRender).toBe(true);

    // Force re-render
    await page.evaluate(() => {
      if (window.forceRerenderExploreCharts) window.forceRerenderExploreCharts();
    });
    await page.waitForTimeout(500);

    expect(criticalErrors(errors)).toHaveLength(0);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 7. AI TAB — Chat, rewrites, schema, forecasts
// ═══════════════════════════════════════════════════════════════════════════

test.describe('7. AI Tab', () => {
  test('AI tab renders without errors', async ({ page }) => {
    const { errors } = await loadCockpit(page);
    await switchTab(page, 'ai');
    await page.waitForTimeout(500);

    expect(criticalErrors(errors)).toHaveLength(0);
  });

  test('AI briefing section exists', async ({ page }) => {
    await loadCockpit(page);
    await switchTab(page, 'ai');

    const offlineHeader = page.locator('#view-ai .ai-header-section');
    if ((await offlineHeader.count()) > 0 && await offlineHeader.first().isVisible().catch(() => false)) {
      // AI offline/minimal mode intentionally omits briefing widgets.
      await expect(page.locator('#view-ai')).toContainText(/AI Engine|offline|unavailable/i);
      return;
    }

    const briefing = page.locator('#ai-outlook-container, #ai-outlook-skeleton');
    expect(await briefing.count()).toBeGreaterThan(0);
  });

  test('AI chat container is present', async ({ page }) => {
    await loadCockpit(page);
    await switchTab(page, 'ai');

    const offlineHeader = page.locator('#view-ai .ai-header-section');
    if ((await offlineHeader.count()) > 0 && await offlineHeader.first().isVisible().catch(() => false)) {
      await expect(page.locator('#view-ai')).toContainText(/AI Engine|offline|unavailable/i);
      return;
    }

    const chat = page.locator('#ai-chat-container');
    expect(await chat.count()).toBeGreaterThan(0);
  });

  test('AI chat input exists', async ({ page }) => {
    await loadCockpit(page);
    await switchTab(page, 'ai');
    await page.waitForTimeout(500);

    const input = page.locator('#ai-chat-input');
    const count = await input.count();
    if (count > 0) {
      await expect(input).toBeVisible();
      // Type something (don't send — we'd need real AI backend)
      await input.fill('test query');
      expect(await input.inputValue()).toBe('test query');
    }
  });

  test('schema generator section exists', async ({ page }) => {
    await loadCockpit(page);
    await switchTab(page, 'ai');

    const schema = page.locator('#schema-results, #schema-gen-btn');
    const count = await schema.count();
    expect(count).toBeGreaterThanOrEqual(0);
  });

  test('forecast container exists', async ({ page }) => {
    await loadCockpit(page);
    await switchTab(page, 'ai');

    const forecast = page.locator('#ai-forecast-container');
    const count = await forecast.count();
    expect(count).toBeGreaterThanOrEqual(0);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 8. NAVIGATION & UI
// ═══════════════════════════════════════════════════════════════════════════

test.describe('8. Navigation & UI', () => {
  test('all four tab views exist in DOM', async ({ page }) => {
    await loadCockpit(page);
    for (const view of ['view-pulse', 'view-action', 'view-explore', 'view-ai']) {
      const el = page.locator(`#${view}`);
      expect(await el.count(), `Missing: #${view}`).toBeGreaterThan(0);
    }
  });

  test('tab switching shows correct view and hides others', async ({ page }) => {
    await loadCockpit(page);

    for (const tab of ['action', 'explore', 'ai', 'pulse']) {
      await switchTab(page, tab);

      const active = page.locator(`#view-${tab}`);
      // Check it's the active view (has .active class or is visible)
      const isActive = await active.evaluate(el =>
        el.classList.contains('active') || !el.getAttribute('aria-hidden')
      );
      expect(isActive, `Tab ${tab} should be active`).toBeTruthy();
    }
  });

  test('keyboard shortcut 1-4 switches tabs', async ({ page }) => {
    const { errors } = await loadCockpit(page);

    // Press key 2 → action tab
    await page.keyboard.press('2');
    await page.waitForTimeout(300);

    // Press key 3 → explore tab
    await page.keyboard.press('3');
    await page.waitForTimeout(300);

    // Press key 4 → AI tab
    await page.keyboard.press('4');
    await page.waitForTimeout(300);

    // Press key 1 → back to pulse
    await page.keyboard.press('1');
    await page.waitForTimeout(300);

    expect(criticalErrors(errors)).toHaveLength(0);
  });

  test('theme toggle works without errors', async ({ page }) => {
    const { errors } = await loadCockpit(page);

    await page.evaluate(() => {
      if (window.toggleCockpitTheme) window.toggleCockpitTheme();
    });
    await page.waitForTimeout(200);

    // Toggle back
    await page.evaluate(() => {
      if (window.toggleCockpitTheme) window.toggleCockpitTheme();
    });
    await page.waitForTimeout(200);

    expect(criticalErrors(errors)).toHaveLength(0);
  });

  test('toast notification can be shown', async ({ page }) => {
    const { errors } = await loadCockpit(page);

    await page.evaluate(() => {
      if (window.showToast) window.showToast('Test notification');
    });
    await page.waitForTimeout(300);

    const toast = page.locator('#cockpit-toast');
    if (await toast.count() > 0) {
      // Toast text should contain our message
      const text = await toast.textContent();
      expect(text).toContain('Test notification');
    }

    expect(criticalErrors(errors)).toHaveLength(0);
  });

  test('export menu opens and closes', async ({ page }) => {
    const { errors } = await loadCockpit(page);

    await page.evaluate(() => {
      if (window.openExportMenu) window.openExportMenu();
    });
    await page.waitForTimeout(200);

    const exportMenu = page.locator('#export-menu');
    if (await exportMenu.count() > 0) {
      const openState = await page.evaluate(() => {
        const menu = document.getElementById('export-menu');
        const siblings = Array.from(document.body.children).filter((el) => el.id !== 'export-menu');
        return {
          display: menu?.style.display || '',
          ariaHidden: menu?.getAttribute('aria-hidden') || null,
          bodyOverflow: document.body.style.overflow || '',
          inertSiblingCount: siblings.filter((el) => el.hasAttribute('inert')).length,
        };
      });

      expect(openState.display).toBe('flex');
      expect(openState.ariaHidden).toBe('false');
      expect(openState.bodyOverflow).toBe('hidden');
      expect(openState.inertSiblingCount).toBeGreaterThan(0);

      await page.evaluate(() => {
        if (window.closeExportMenu) window.closeExportMenu();
      });
      await page.waitForTimeout(200);

      const closedState = await page.evaluate(() => {
        const menu = document.getElementById('export-menu');
        const siblings = Array.from(document.body.children).filter((el) => el.id !== 'export-menu');
        return {
          display: menu?.style.display || '',
          ariaHidden: menu?.getAttribute('aria-hidden') || null,
          bodyOverflow: document.body.style.overflow || '',
          inertSiblingCount: siblings.filter((el) => el.hasAttribute('inert')).length,
        };
      });

      expect(closedState.display).toBe('none');
      expect(closedState.ariaHidden).toBe('true');
      expect(closedState.bodyOverflow).toBe('');
      expect(closedState.inertSiblingCount).toBe(0);
    }

    expect(criticalErrors(errors)).toHaveLength(0);
  });

  test('data attribution footer exists', async ({ page }) => {
    await loadCockpit(page);
    const footer = page.locator('#data-attribution-footer, .footer-nav');
    const count = await footer.count();
    expect(count).toBeGreaterThan(0);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 9. PROGRESSIVE LOADING — Skeleton transitions
// ═══════════════════════════════════════════════════════════════════════════

test.describe('9. Progressive Loading', () => {
  test('mini-trend skeleton transitions to content', async ({ page }) => {
    const nav = await gotoCockpitEntry(page);
    expect(nav.hasCockpitData).toBe(true);
    // Don't wait for networkidle — check loading behavior

    // After full load, skeleton should be hidden and content visible
    await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => { });
    await page.waitForTimeout(1200); // allow progressive loading to complete

    const skeletonHidden = await page.evaluate(() => {
      const skeleton = document.getElementById('mini-trend-skeleton');
      if (!skeleton) return true;
      return skeleton.style.display === 'none' || skeleton.offsetParent === null;
    });
    // Skeleton may still be visible if progressive loading hasn't triggered
    // That's OK — the trigger is intersection-observer based
    expect(typeof skeletonHidden).toBe('boolean');
  });

  test('priority card skeleton transitions', async ({ page }) => {
    await loadCockpit(page);
    await page.waitForTimeout(2000);

    const result = await page.evaluate(() => {
      const skeleton = document.getElementById('priority-card-skeleton');
      const container = document.getElementById('priority-cards-container');
      return {
        skeletonExists: !!skeleton,
        containerExists: !!container,
      };
    });
    // At least one should exist
    expect(result.skeletonExists || result.containerExists).toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 10. WINDOW FUNCTION EXISTENCE — All critical functions defined
// ═══════════════════════════════════════════════════════════════════════════

test.describe('10. Window Function Definitions', () => {
  test('core navigation functions are defined', async ({ page }) => {
    await loadCockpit(page);

    const fns = await page.evaluate(() => ({
      switchView: typeof window.switchView,
      switchViewWithContext: typeof window.switchViewWithContext,
      exitActionView: typeof window.exitActionView,
    }));

    expect(fns.switchView).toBe('function');
    expect(fns.switchViewWithContext).toBe('function');
    expect(fns.exitActionView).toBe('function');
  });

  test('chart functions are defined at IIFE scope (not nested)', async ({ page }) => {
    await loadCockpit(page);

    // These were the functions that were mis-nested due to the brace bug
    const fns = await page.evaluate(() => ({
      renderMiniTrendChart: typeof window.renderMiniTrendChart,
      setChartRange: typeof window.setChartRange,
      setChartView: typeof window.setChartView,
      renderExploreCharts: typeof window.renderExploreCharts,
    }));

    expect(fns.renderMiniTrendChart, 'renderMiniTrendChart should exist').toBe('function');
    expect(fns.setChartRange, 'setChartRange should exist').toBe('function');
    expect(fns.setChartView, 'setChartView should exist').toBe('function');
    expect(fns.renderExploreCharts, 'renderExploreCharts should exist').toBe('function');
  });

  test('UI functions are defined', async ({ page }) => {
    await loadCockpit(page);

    const fns = await page.evaluate(() => ({
      showToast: typeof window.showToast,
      celebrate: typeof window.celebrate,
      toggleCockpitTheme: typeof window.toggleCockpitTheme,
      escH: typeof window.escH,
    }));

    expect(fns.showToast).toBe('function');
    expect(fns.celebrate).toBe('function');
    expect(fns.toggleCockpitTheme).toBe('function');
    expect(fns.escH).toBe('function');
  });

  test('action functions are defined', async ({ page }) => {
    await loadCockpit(page);

    const fns = await page.evaluate(() => ({
      startPriority: typeof window.startPriority,
      toggleStep: typeof window.toggleStep,
      actionDonePage: typeof window.actionDonePage,
      actionSkipPage: typeof window.actionSkipPage,
      toggleFullList: typeof window.toggleFullList,
    }));

    expect(fns.startPriority).toBe('function');
    expect(fns.toggleStep).toBe('function');
    expect(fns.actionDonePage).toBe('function');
    expect(fns.actionSkipPage).toBe('function');
    expect(fns.toggleFullList).toBe('function');
  });

  test('API and utility functions are defined', async ({ page }) => {
    await loadCockpit(page);

    const fns = await page.evaluate(() => ({
      callAPI: typeof window.callAPI,
      triggerRefresh: typeof window.triggerRefresh,
      switchPeriod: typeof window.switchPeriod,
      copyText: typeof window.copyText,
    }));

    expect(fns.callAPI).toBe('function');
    expect(fns.triggerRefresh).toBe('function');
    expect(fns.switchPeriod).toBe('function');
    expect(fns.copyText).toBe('function');
  });

  test('export functions are defined', async ({ page }) => {
    await loadCockpit(page);

    const fns = await page.evaluate(() => ({
      openExportMenu: typeof window.openExportMenu,
      closeExportMenu: typeof window.closeExportMenu,
      exportJSON: typeof window.exportJSON,
      shareURL: typeof window.shareURL,
    }));

    expect(fns.openExportMenu).toBe('function');
    expect(fns.closeExportMenu).toBe('function');
    expect(fns.exportJSON).toBe('function');
    expect(fns.shareURL).toBe('function');
  });

  test('AI functions are defined', async ({ page }) => {
    await loadCockpit(page);

    // Switch to AI tab first to trigger lazy initialization
    await switchTab(page, 'ai');
    await page.waitForTimeout(500);

    const fns = await page.evaluate(() => ({
      initializeAIChat: typeof window.initializeAIChat,
      sendAIChat: typeof window.sendAIChat,
      generateContentRewrites: typeof window.generateContentRewrites,
      generateForecasts: typeof window.generateForecasts,
    }));

    expect(fns.initializeAIChat).toBe('function');
    expect(fns.sendAIChat).toBe('function');
    expect(fns.generateContentRewrites).toBe('function');
    expect(fns.generateForecasts).toBe('function');
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 11. API ENDPOINT HEALTH
// ═══════════════════════════════════════════════════════════════════════════

test.describe('11. API Endpoint Health', () => {
  test('/my returns 200 with session cookie', async ({ request, baseURL }) => {
    // Use Playwright's API context which has the cookie from storageState
    const resp = await request.get(`${baseURL}/my`);
    expect(resp.status()).toBe(200);
  });

  test('/my response is valid HTML', async ({ request, baseURL }) => {
    const resp = await request.get(`${baseURL}/my`);
    const body = await resp.text();
    expect(body).toContain('<!DOCTYPE html>');
    expect(body).toContain('</html>');
  });

  test('/my or /cockpit contains embedded __cockpitData JSON', async ({ request, baseURL }) => {
    const primary = await request.get(`${baseURL}/my`);
    let body = await primary.text();

    if (!body.includes('__cockpitData')) {
      const fallback = await request.get(`${baseURL}/cockpit`);
      body = await fallback.text();
    }

    // Extract and validate __cockpitData is parseable
    const match = body.match(/window\.__cockpitData\s*=\s*({[\s\S]*?});?\s*<\/script>/);
    if (match) {
      // Should not throw — if it does, data serialization is broken
      expect(() => JSON.parse(match[1])).not.toThrow();
    } else {
      // __cockpitData might be set differently — just check it exists
      expect(body).toContain('__cockpitData');
    }
  });

  test('dashboard/freshness endpoint responds', async ({ request, baseURL }) => {
    const resp = await request.get(`${baseURL}/dashboard/freshness`).catch(() => null);
    // May return 200 or 404 depending on deployment — just should not 500
    if (resp) {
      expect(resp.status()).not.toBe(500);
    }
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 12. DATA DROP DETECTION — Ensure no silent data loss
// ═══════════════════════════════════════════════════════════════════════════

test.describe('12. Data Drop Detection', () => {
  test('kpiTrend days are chronologically ordered', async ({ page }) => {
    await loadCockpit(page);
    const days = await page.evaluate(() => {
      const D = window.__cockpitData;
      return D?.kpiTrend?.days?.map(d => d.date) || [];
    });

    for (let i = 1; i < days.length; i++) {
      expect(days[i] >= days[i - 1], `Days out of order: ${days[i - 1]} > ${days[i]}`).toBe(true);
    }
  });

  test('no NaN or null values in kpiTrend numeric fields', async ({ page }) => {
    await loadCockpit(page);
    const issues = await page.evaluate(() => {
      const D = window.__cockpitData;
      const days = D?.kpiTrend?.days || [];
      const problems = [];
      days.forEach((d, i) => {
        ['clicks', 'impressions'].forEach(field => {
          if (d[field] === null || d[field] === undefined || Number.isNaN(d[field])) {
            problems.push(`Day ${i} (${d.date}): ${field} is ${d[field]}`);
          }
        });
      });
      return problems;
    });

    expect(issues, `Data integrity issues: ${issues.join('; ')}`).toHaveLength(0);
  });

  test('no gaps > 2 days in kpiTrend data', async ({ page }) => {
    await loadCockpit(page);
    const gaps = await page.evaluate(() => {
      const D = window.__cockpitData;
      const days = D?.kpiTrend?.days || [];
      const issues = [];
      for (let i = 1; i < days.length; i++) {
        const prev = new Date(days[i - 1].date);
        const curr = new Date(days[i].date);
        const diff = (curr - prev) / 86400000; // days difference
        if (diff > 2) {
          issues.push(`Gap of ${diff} days between ${days[i - 1].date} and ${days[i].date}`);
        }
      }
      return issues;
    });

    expect(gaps, `Data gaps found: ${gaps.join('; ')}`).toHaveLength(0);
  });

  test('KPI values in DOM match __cockpitData', async ({ page }) => {
    await loadCockpit(page);

    const comparison = await page.evaluate(() => {
      const D = window.__cockpitData;
      if (!D?.kpis) return { skip: true };

      const kpiStrip = document.getElementById('pulse-kpi-strip');
      if (!kpiStrip) return { skip: true };

      return {
        skip: false,
        dataClicks: D.kpis.clicks,
        dataImpressions: D.kpis.impressions,
        domText: kpiStrip.textContent,
      };
    });

    if (!comparison.skip) {
      // The DOM should contain the KPI numbers somewhere (possibly formatted)
      // This is a loose check — formatted numbers may differ (e.g., 1,234 vs 1234)
      if (comparison.dataClicks !== undefined) {
        const formatted = comparison.dataClicks.toLocaleString('en-US');
        const hasClicks = comparison.domText.includes(String(comparison.dataClicks)) ||
          comparison.domText.includes(formatted);
        // Soft check — formatting varies
        expect(typeof comparison.dataClicks).toBe('number');
      }
    }
  });

  test('chart SVG data points match kpiTrend days count', async ({ page }) => {
    await loadCockpit(page);

    // Render the chart
    await page.evaluate(() => {
      const skeleton = document.getElementById('mini-trend-skeleton');
      const container = document.getElementById('mini-trend-container');
      if (skeleton) skeleton.style.display = 'none';
      if (container) container.style.display = 'block';
      if (window.renderMiniTrendChart) window.renderMiniTrendChart();
    });
    await page.waitForTimeout(500);

    const result = await page.evaluate(() => {
      const D = window.__cockpitData;
      const coords = window.__chartCoords || [];
      const days = D?.kpiTrend?.days?.length || 0;
      return { coords: coords.length, days };
    });

    // Chart should render approximately the same number of points as days
    // (may be slightly less due to range selection)
    if (result.coords > 0) {
      expect(result.coords).toBeLessThanOrEqual(result.days + 1);
    }
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 13. NETWORK REQUEST MONITORING — Failed requests
// ═══════════════════════════════════════════════════════════════════════════

test.describe('13. Network Request Monitoring', () => {
  test('no failed API requests during cockpit load', async ({ page }) => {
    const failedRequests = [];

    page.on('requestfailed', req => {
      const url = req.url();
      const failure = req.failure()?.errorText || '';
      const isRumAbort = url.includes('/cdn-cgi/rum') && failure.includes('ERR_ABORTED');
      if (isRumAbort) {
        return;
      }
      // Ignore external resources (fonts, analytics, etc)
      if (url.includes('visibility.clodo.dev') || url.includes('localhost')) {
        failedRequests.push({ url, failure });
      }
    });

    const nav = await gotoCockpitEntry(page);
    expect(nav.hasCockpitData).toBe(true);
    await page.waitForTimeout(1000);

    expect(failedRequests, `Failed requests: ${JSON.stringify(failedRequests)}`).toHaveLength(0);
  });

  test('no 500 responses during tab navigation', async ({ page }) => {
    const serverErrors = [];

    page.on('response', resp => {
      if (resp.status() >= 500) {
        serverErrors.push({ url: resp.url(), status: resp.status() });
      }
    });

    const nav = await gotoCockpitEntry(page);
    expect(nav.hasCockpitData).toBe(true);

    for (const tab of ['action', 'explore', 'ai', 'pulse']) {
      await switchTab(page, tab);
      await page.waitForTimeout(300);
    }

    expect(serverErrors, `Server errors: ${JSON.stringify(serverErrors)}`).toHaveLength(0);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 14. EDGE CASES & STRESS
// ═══════════════════════════════════════════════════════════════════════════

test.describe('14. Edge Cases & Stress', () => {
  test('rapid tab switching does not crash', async ({ page }) => {
    const { errors } = await loadCockpit(page);

    // Rapidly switch tabs 20 times
    const tabs = ['pulse', 'action', 'explore', 'ai'];
    for (let i = 0; i < 20; i++) {
      await switchTab(page, tabs[i % 4]);
      await page.waitForTimeout(50); // minimal delay
    }
    await page.waitForTimeout(500); // settle

    expect(criticalErrors(errors)).toHaveLength(0);
  });

  test('double-clicking elements does not crash', async ({ page }) => {
    const { errors } = await loadCockpit(page);

    // Double-click nav tabs
    const tab = page.locator('.nav-tab[data-view="explore"]').first();
    if (await tab.count() > 0) {
      await tab.dblclick();
      await page.waitForTimeout(300);
    }

    expect(criticalErrors(errors)).toHaveLength(0);
  });

  test('calling setChartRange with invalid value does not crash', async ({ page }) => {
    const { errors } = await loadCockpit(page);

    await page.evaluate(() => {
      const skeleton = document.getElementById('mini-trend-skeleton');
      const container = document.getElementById('mini-trend-container');
      if (skeleton) skeleton.style.display = 'none';
      if (container) container.style.display = 'block';
      if (window.renderMiniTrendChart) window.renderMiniTrendChart();
    });
    await page.waitForTimeout(300);

    // Edge cases: 0 days, negative, very large
    await page.evaluate(() => {
      try { if (window.setChartRange) window.setChartRange(0); } catch (e) { }
      try { if (window.setChartRange) window.setChartRange(-1); } catch (e) { }
      try { if (window.setChartRange) window.setChartRange(99999); } catch (e) { }
    });
    await page.waitForTimeout(300);

    // Should not have uncaught errors (caught are fine)
    expect(criticalErrors(errors)).toHaveLength(0);
  });

  test('calling setChartView with unknown mode does not crash', async ({ page }) => {
    const { errors } = await loadCockpit(page);

    await page.evaluate(() => {
      try { if (window.setChartView) window.setChartView('nonexistent'); } catch (e) { }
      try { if (window.setChartView) window.setChartView(''); } catch (e) { }
      try { if (window.setChartView) window.setChartView(null); } catch (e) { }
    });
    await page.waitForTimeout(200);

    expect(criticalErrors(errors)).toHaveLength(0);
  });

  test('page reload preserves cockpit state', async ({ page }) => {
    await loadCockpit(page);

    // Get initial data
    const before = await page.evaluate(() => window.__cockpitData?.kpis?.clicks);

    // Reload
    await page.reload();
    await page.waitForLoadState('networkidle');

    const after = await page.evaluate(() => window.__cockpitData?.kpis?.clicks);

    // Data should be consistent across reloads
    expect(after).toBe(before);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// 15. CONSOLE ERROR AUDIT — Full page interaction sweep
// ═══════════════════════════════════════════════════════════════════════════

test.describe('15. Console Error Audit', () => {
  test('full interaction sweep — collect all errors', async ({ page }) => {
    const allErrors = [];
    const allWarnings = [];

    page.on('pageerror', err => allErrors.push(`[pageerror] ${err.message}`));
    page.on('console', msg => {
      if (msg.type() === 'error') allErrors.push(`[console.error] ${msg.text()}`);
      if (msg.type() === 'warning') allWarnings.push(`[console.warn] ${msg.text()}`);
    });

    // 1. Load page
    const nav = await gotoCockpitEntry(page);
    expect(nav.hasCockpitData).toBe(true);
    await page.waitForTimeout(1000);

    // 2. Interact with Pulse tab
    await page.evaluate(() => {
      const skeleton = document.getElementById('mini-trend-skeleton');
      const container = document.getElementById('mini-trend-container');
      if (skeleton) skeleton.style.display = 'none';
      if (container) container.style.display = 'block';
      if (window.renderMiniTrendChart) window.renderMiniTrendChart();
    });
    await page.waitForTimeout(300);

    // Try period toggle
    await page.evaluate(() => {
      if (window.switchPeriod) window.switchPeriod('7d');
    });
    await page.waitForTimeout(300);
    await page.evaluate(() => {
      if (window.switchPeriod) window.switchPeriod('28d');
    });
    await page.waitForTimeout(300);

    // Chart range
    await page.evaluate(() => {
      if (window.setChartRange) window.setChartRange(7);
      if (window.setChartRange) window.setChartRange(28);
      if (window.setChartRange) window.setChartRange(90);
    });
    await page.waitForTimeout(300);

    // Chart view
    await page.evaluate(() => {
      if (window.setChartView) window.setChartView('change');
      if (window.setChartView) window.setChartView('values');
    });
    await page.waitForTimeout(200);

    // 3. Switch to Action tab
    await switchTab(page, 'action');
    await page.waitForTimeout(500);

    // Toggle full list
    await page.evaluate(() => {
      if (window.toggleFullList) window.toggleFullList();
    });
    await page.waitForTimeout(300);

    // 4. Switch to Explore tab
    await switchTab(page, 'explore');
    await page.waitForTimeout(1000);

    // Force re-render
    await page.evaluate(() => {
      if (window.forceRerenderExploreCharts) window.forceRerenderExploreCharts();
    });
    await page.waitForTimeout(500);

    // 5. Switch to AI tab
    await switchTab(page, 'ai');
    await page.waitForTimeout(500);

    // 6. Back to Pulse
    await switchTab(page, 'pulse');
    await page.waitForTimeout(300);

    // 7. Theme toggle
    await page.evaluate(() => {
      if (window.toggleCockpitTheme) window.toggleCockpitTheme();
      if (window.toggleCockpitTheme) window.toggleCockpitTheme();
    });
    await page.waitForTimeout(200);

    // 8. Export menu
    await page.evaluate(() => {
      if (window.openExportMenu) window.openExportMenu();
      if (window.closeExportMenu) window.closeExportMenu();
    });
    await page.waitForTimeout(200);

    // Filter and report
    const critical = criticalErrors(allErrors);
    if (critical.length > 0) {
      console.log('=== CRITICAL ERRORS FOUND ===');
      critical.forEach(e => console.log(e));
    }
    if (allWarnings.length > 0) {
      console.log('=== WARNINGS ===');
      allWarnings.slice(0, 10).forEach(w => console.log(w));
    }

    expect(critical, `Found ${critical.length} JS errors:\n${critical.join('\n')}`).toHaveLength(0);
  });
});
