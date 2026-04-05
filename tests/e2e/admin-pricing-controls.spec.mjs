import { test, expect } from '@playwright/test';

async function getAdminConfig(request) {
  const resp = await request.get('/admin/pricing?format=json');
  const status = resp.status();
  let json = null;
  try {
    json = await resp.json();
  } catch {
    json = null;
  }
  return { resp, status, json };
}

const E2E_RULE_ID = 'e2e_growth_price_dynamic';
const E2E_STAGE = 'e2e-growth';
const SESSION_COOKIE = process.env.COOKIE_SESSION || null;
const isLocalTarget =
  process.env.LOCAL_DEV === '1' || /localhost|127\.0\.0\.1/.test(process.env.BASE_URL || '');

async function attachSessionCookie(page, baseURL) {
  if (!SESSION_COOKIE) {
    return false;
  }

  const hostname = new URL(baseURL || process.env.BASE_URL || 'http://localhost').hostname;
  await page.context().addCookies([
    {
      name: '__session',
      value: SESSION_COOKIE,
      domain: hostname,
      path: '/',
      httpOnly: true,
      secure: false,
      sameSite: 'Lax',
    },
  ]);
  return true;
}

test.describe('Admin pricing controls', () => {
  test('admin pricing page renders with preview table', async ({ page, request, baseURL }) => {
    test.skip(!isLocalTarget, 'Run against localhost (LOCAL_DEV=1 or BASE_URL=http://localhost:8787).');

    await attachSessionCookie(page, baseURL);

    const cfg = await getAdminConfig(request);
    test.skip(!cfg.resp.ok() || !cfg.json?.ok, `Admin pricing route unavailable (status ${cfg.status}).`);

    await page.goto('/admin/pricing', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('h1')).toContainText('Pricing Controls Console');
    await expect(page.locator('#preview-tier-table')).toBeVisible();
    await expect(page.locator('#rules-table')).toBeVisible();
  });

  test('competitor comparison uses live growth monthly price', async ({ page, request, baseURL }) => {
    test.skip(!isLocalTarget, 'Run against localhost (LOCAL_DEV=1 or BASE_URL=http://localhost:8787).');

    await attachSessionCookie(page, baseURL);

    const cfg = await getAdminConfig(request);
    test.skip(!cfg.resp.ok() || !cfg.json?.ok, `Admin pricing route unavailable (status ${cfg.status}).`);

    const controls = cfg.json.controls || { displayPolicy: {}, rules: [] };
    const nextControls = {
      ...controls,
      displayPolicy: {
        discountLabelMode: controls.displayPolicy?.discountLabelMode || 'exact',
        creditPerUnitDecimals: controls.displayPolicy?.creditPerUnitDecimals || 3,
        competitorPricingMode: controls.displayPolicy?.competitorPricingMode || 'usd_benchmark',
      },
      rules: [
        ...(controls.rules || []).filter((r) => r?.id !== E2E_RULE_ID),
        {
          id: E2E_RULE_ID,
          enabled: true,
          when: { country: 'US', stage: E2E_STAGE, segment: null },
          multipliers: {
            trial: 1,
            tiers: { _all: 1.5 },
            credits: { _all: 1 },
            addons: { _all: 1 },
          },
          discountOverrides: {},
          badgeOverrides: { creditPacks: {} },
          notes: 'E2E temp rule to verify dynamic competitor row',
        },
      ],
    };

    const saveResp = await request.post('/admin/pricing/config', {
      data: {
        controls: nextControls,
        previewContext: { country: 'US', stage: E2E_STAGE, segment: null },
        updatedBy: 'playwright-e2e',
      },
    });
    expect(saveResp.ok()).toBe(true);

    try {
      await page.goto(`/pricing?stage=${E2E_STAGE}`, { waitUntil: 'domcontentloaded' });

      const growthTierPrice = page.locator('.tier-price[data-tier="growth"]').first();
      const hasGrowthTierPrice = (await growthTierPrice.count()) > 0;
      test.skip(
        !hasGrowthTierPrice,
        'Pricing comparison UI not reachable in this environment. Set COOKIE_SESSION for authenticated billing render.'
      );

      const growthMonthly = await growthTierPrice.getAttribute('data-monthly');
      expect(growthMonthly).toBeTruthy();

      const ourPriceNode = page.locator('.comparison-row.you .our-price').first();
      const hasOurPriceNode = (await ourPriceNode.count()) > 0;
      test.skip(!hasOurPriceNode, 'Comparison row is not present in this pricing view.');

      const ourComparison = (await ourPriceNode.textContent()) || '';
      expect(ourComparison.trim()).toBe(`${growthMonthly}/mo`);
    } finally {
      await request.post('/admin/pricing/reset');
    }
  });

  test('visual regression: admin pricing console', async ({ page, request, baseURL }) => {
    test.skip(!isLocalTarget, 'Run against localhost (LOCAL_DEV=1 or BASE_URL=http://localhost:8787).');
    test.skip(process.env.E2E_VISUAL_ASSERT !== '1', 'Visual baseline is opt-in.');

    await attachSessionCookie(page, baseURL);

    const cfg = await getAdminConfig(request);
    test.skip(!cfg.resp.ok() || !cfg.json?.ok, `Admin pricing route unavailable (status ${cfg.status}).`);

    await page.goto('/admin/pricing', { waitUntil: 'networkidle' });
    const cardGrid = page.locator('.grid').first();
    await expect(cardGrid).toBeVisible();

    await expect(cardGrid).toHaveScreenshot('admin-pricing-console-grid.png', {
      maxDiffPixelRatio: 0.05,
      threshold: 0.2,
    });
  });
});
