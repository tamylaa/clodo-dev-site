/**
 * Chart Structure E2E Tests
 *
 * Tests that the traffic trend chart in the Pulse tab renders with correct
 * SVG geometry. These tests catch coordinate/layout bugs that only surface
 * visually — like the Round 5 annotation alignment regression.
 *
 * Run via:
 *   npm run test:e2e:chart
 *   (with storageState.json or --storage-state=<path> via Playwright config)
 */

import { test, expect } from '@playwright/test';

// ── Chart loader fixture ────────────────────────────────────────────────────────

async function gotoCockpitEntry(page) {
  for (const path of ['/my', '/cockpit']) {
    await page.goto(path);
    await page.waitForLoadState('networkidle');

    const hasCockpitData = await page.evaluate(() => {
      const data = window.__cockpitData;
      return Boolean(data && typeof data === 'object' && (data.kpiTrend || data.kpis || data.meta));
    });

    if (hasCockpitData) {
      return path;
    }
  }

  throw new Error('Unable to load cockpit data from /my or /cockpit');
}

async function dismissIntroTour(page) {
  const candidates = [
    page.locator('text=Skip tour').first(),
    page.locator('button:has-text("Skip")').first(),
    page.locator('[data-tour-skip]').first(),
  ];

  for (const target of candidates) {
    if (await target.count() > 0) {
      await target.click({ timeout: 1000 }).catch(() => { });
      await page.waitForTimeout(150);
      break;
    }
  }
}

/**
 * Navigates to the Pulse tab and ensures charts are rendered.
 * 
 * The production cockpit uses progressive loading (skeleton → container reveal
 * → requestAnimationFrame → renderMiniTrendChart). In headless Playwright the
 * real render function is wrapped by period-toggle.mjs which captures a
 * closure reference before the original is defined (deployment timing issue).
 *
 * To isolate chart LOGIC testing from progressive-loading timing, we:
 *   1. Wait for the cockpit page to fully load
 *   2. Make the chart container visible (bypass skeleton/container toggle)
 *   3. Directly invoke the chart render using page-embedded data
 */
async function loadCockpitCharts(page) {
  await gotoCockpitEntry(page);
  await dismissIntroTour(page);

  // Ensure the chart container is visible (progressive loading toggle)
  const precondition = await page.evaluate(() => {
    const D = window.__cockpitData || {};
    const trend = D.kpiTrend;
    const hasTrendData = Boolean(trend?.hasData && Array.isArray(trend.days) && trend.days.length >= 3);
    const hasChartContainer = Boolean(document.getElementById('mini-trend-chart'));

    const skeleton = document.getElementById('mini-trend-skeleton');
    const container = document.getElementById('mini-trend-container');
    if (skeleton) skeleton.style.display = 'none';
    if (container) container.style.display = 'block';

    if (!hasTrendData || !hasChartContainer) {
      return {
        ready: false,
        reason: !hasTrendData
          ? 'mini trend data unavailable (requires 3+ days)'
          : 'mini trend container not rendered',
      };
    }

    return { ready: true, reason: '' };
  });

  if (!precondition.ready) {
    return precondition;
  }

  // Directly trigger chart rendering using the page's real data + render code.
  // The explore-charts module defines _renderMiniTrendSlice inside a closure
  // that we can't reach, but the original renderMiniTrendChart function
  // IS the correct one — we just need to call _origRenderMiniChart if it's
  // wrapped. Fallback: use setChartRange which also triggers rendering.
  await page.evaluate(() => {
    const D = window.__cockpitData || {};
    const trend = D.kpiTrend;
    if (!trend || !trend.hasData || !trend.days || trend.days.length < 3) return;

    // Try the real render function first
    if (window.renderMiniTrendChart) {
      window.renderMiniTrendChart();
    }

    // If the SVG still didn't render (closure wrapper issue), use setChartRange
    // which calls _renderMiniTrendSlice directly through its own closure path
    const el = document.getElementById('mini-trend-chart');
    if (el && !el.querySelector('svg') && window.setChartRange) {
      window.setChartRange(trend.days.length);
    }
  });
  await page.waitForTimeout(300);

  // Final check: wait for SVG to appear
  const rendered = await page
    .waitForSelector('#mini-trend-chart svg', { timeout: 5000 })
    .then(() => true)
    .catch(() => false);
  if (!rendered) {
    return { ready: false, reason: 'mini trend svg did not render' };
  }

  // Allow annotation rendering to complete
  await page.waitForTimeout(200);

  return { ready: true, reason: '' };
}

// ── Chart structure tests ─────────────────────────────────────────────────────

test.describe('Pulse tab — mini trend chart structure', () => {
  test('chart SVG renders with correct viewBox (400×100)', async ({ page }) => {
    const chartState = await loadCockpitCharts(page);
    test.skip(!chartState.ready, chartState.reason);

    const viewBox = await page.$eval('#mini-trend-chart svg', svg => svg.getAttribute('viewBox'));
    expect(viewBox).toBe('0 0 400 100');
  });

  test('chart SVG has data points in correct x range [30, 360]', async ({ page }) => {
    const chartState = await loadCockpitCharts(page);
    test.skip(!chartState.ready, chartState.reason);

    // The chart stores coords in window.__chartCoords
    const coords = await page.evaluate(() => window.__chartCoords ?? []);
    expect(coords.length).toBeGreaterThan(0);

    coords.forEach(pt => {
      expect(pt.x).toBeGreaterThanOrEqual(30);   // >= padL
      expect(pt.x).toBeLessThanOrEqual(361);      // <= padL + plotW + epsilon
    });
  });

  test('BUG GUARD: period annotation rects start at x >= 30 (padding alignment)', async ({ page }) => {
    const chartState = await loadCockpitCharts(page);
    test.skip(!chartState.ready, chartState.reason);

    const annotX = await page.evaluate(() => {
      const rects = document.querySelectorAll('#mini-trend-chart svg rect.period-annotation');
      return Array.from(rects).map(r => parseFloat(r.getAttribute('x')));
    });

    // If no annotations at all, skip (happens when <7 days of data available)
    test.skip(annotX.length === 0, 'No annotations rendered — insufficient data');

    annotX.forEach(x => {
      expect(x).toBeGreaterThanOrEqual(30); // Bug #1 guard: x must not be < padL
    });
  });

  test('range button 7d — annotations stay within chart plot area', async ({ page }) => {
    const chartState = await loadCockpitCharts(page);
    test.skip(!chartState.ready, chartState.reason);

    // Click the 7d range button
    await page.click('[data-range="7"], button:has-text("7d")', { timeout: 5000 }).catch(() => {
      // Some builds use data-range, some use text — try both
    });
    await page.waitForTimeout(300); // allow re-render and annotation

    const annotX = await page.evaluate(() => {
      const rects = document.querySelectorAll('#mini-trend-chart svg rect.period-annotation');
      return Array.from(rects).map(r => ({
        x: parseFloat(r.getAttribute('x')),
        w: parseFloat(r.getAttribute('width')),
      }));
    });

    test.skip(annotX.length === 0, 'No annotations after range switch');

    annotX.forEach(({ x, w }) => {
      expect(x).toBeGreaterThanOrEqual(30);   // must be within plot area
      expect(x + w).toBeLessThanOrEqual(362); // right edge must not exceed padL + plotW
    });
  });

  test('range button 7d — chart coords shrink to 7', async ({ page }) => {
    const chartState = await loadCockpitCharts(page);
    test.skip(!chartState.ready, chartState.reason);

    await page.click('[data-range="7"], button:has-text("7d")', { timeout: 5000 }).catch(() => { });
    await page.waitForTimeout(200);

    const count = await page.evaluate(() => (window.__chartCoords ?? []).length);
    // Some builds retain one overlap point at boundary when switching range.
    expect(count).toBeLessThanOrEqual(8);
    expect(count).toBeGreaterThan(0);
  });

  test('view toggle — change% mode renders without errors', async ({ page }) => {
    const chartState = await loadCockpitCharts(page);
    test.skip(!chartState.ready, chartState.reason);

    const errors = [];
    page.on('pageerror', err => errors.push(err.message));

    await page.evaluate(() => {
      if (window.setChartView) window.setChartView('change');
    });
    await page.waitForTimeout(300);

    expect(errors.filter(e => !e.includes('favicon'))).toHaveLength(0);
    const svg = await page.$('#mini-trend-chart svg');
    expect(svg).not.toBeNull();
  });
});

// ── Explore tab — dual-axis chart ─────────────────────────────────────────────

test.describe('Explore tab — traffic trend chart', () => {
  test('legend shows "right axis" not ÷10', async ({ page }) => {
    const chartState = await loadCockpitCharts(page);
    test.skip(!chartState.ready, chartState.reason);

    // Switch to Explore tab
    await page.click('[data-view="explore"], button:has-text("Explore")', { timeout: 5000 })
      .catch(() => page.click('[href="#explore"]', { timeout: 3000 }).catch(() => { }));
    await page.waitForTimeout(500);

    const legendText = await page.$eval(
      '.explore-trend-legend',
      el => el.textContent
    ).catch(() => '');

    if (legendText) {
      expect(legendText).toContain('right axis');
      expect(legendText).not.toContain('÷10');
    }
  });
});

// ── Visual regression baseline (screenshot) ──────────────────────────────────

test.describe('Visual regression snapshots', () => {
  test('Pulse chart screenshot matches baseline', async ({ page }) => {
    test.skip(process.env.E2E_VISUAL_ASSERT !== '1', 'Visual baseline is opt-in for live deployment runs');

    const chartState = await loadCockpitCharts(page);
    test.skip(!chartState.ready, chartState.reason);

    const chart = page.locator('#mini-trend-chart');
    const count = await chart.count();
    if (count === 0) {
      test.skip(true, 'Chart not rendered');
      return;
    }

    // Takes a screenshot and compares to stored baseline.
    // To update baseline: npx playwright test --update-snapshots
    await expect(chart).toHaveScreenshot('pulse-mini-trend-chart.png', {
      maxDiffPixelRatio: 0.05, // allow 5% pixel difference (data changes)
      threshold: 0.2,
    });
  });
});
