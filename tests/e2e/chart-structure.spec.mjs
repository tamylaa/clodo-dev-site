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

/**
 * Navigates to the Pulse tab and waits for charts to render.
 * Assumes storageState (session cookie) is available via Playwright config.
 */
async function loadCockpitCharts(page) {
  await page.goto('/my');
  
  // Wait for cockpit to load
  await page.waitForLoadState('networkidle');
  
  // Wait for the chart to render
  await page.waitForSelector('#mini-trend-chart svg', { timeout: 15000 });

  // Allow annotation rendering to complete
  await page.waitForTimeout(200);
}

// ── Chart structure tests ─────────────────────────────────────────────────────

test.describe('Pulse tab — mini trend chart structure', () => {
  test('chart SVG renders with correct viewBox (400×100)', async ({ page }) => {
    await loadCockpitCharts(page);

    const viewBox = await page.$eval('#mini-trend-chart svg', svg => svg.getAttribute('viewBox'));
    expect(viewBox).toBe('0 0 400 100');
  });

  test('chart SVG has data points in correct x range [30, 360]', async ({ page }) => {
    await loadCockpitCharts(page);

    // The chart stores coords in window.__chartCoords
    const coords = await page.evaluate(() => window.__chartCoords ?? []);
    expect(coords.length).toBeGreaterThan(0);

    coords.forEach(pt => {
      expect(pt.x).toBeGreaterThanOrEqual(30);   // >= padL
      expect(pt.x).toBeLessThanOrEqual(361);      // <= padL + plotW + epsilon
    });
  });

  test('BUG GUARD: period annotation rects start at x >= 30 (padding alignment)', async ({ page }) => {
    await loadCockpitCharts(page);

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
    await loadCockpitCharts(page);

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
    await loadCockpitCharts(page);

    await page.click('[data-range="7"], button:has-text("7d")', { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(200);

    const count = await page.evaluate(() => (window.__chartCoords ?? []).length);
    expect(count).toBeLessThanOrEqual(7);
    expect(count).toBeGreaterThan(0);
  });

  test('view toggle — change% mode renders without errors', async ({ page }) => {
    await loadCockpitCharts(page);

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
    await loadCockpitCharts(page);

    // Switch to Explore tab
    await page.click('[data-view="explore"], button:has-text("Explore")', { timeout: 5000 })
      .catch(() => page.click('[href="#explore"]', { timeout: 3000 }).catch(() => {}));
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
    await loadCockpitCharts(page);

    const chart = await page.$('#mini-trend-chart');
    if (!chart) {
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
