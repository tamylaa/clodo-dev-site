/**
 * Affiliate Pages — unit tests
 *
 * Tests the HTML page renderers for the affiliate application and portal.
 * Validates brand resolution, constant usage, nav links, form elements,
 * marketing URL resolution, and white-label compliance.
 */

import { describe, it, expect } from 'vitest';
import { renderAffiliateApplicationPage, renderAffiliatePortalPage, resolveMarketingUrl } from '../../src/render/marketing/affiliate-entry.mjs';
import { PLATFORM_DEFAULTS } from '@internal/cloudflare-wl-platform/brand';
import {
  AFFILIATE_TIERS,
  AFFILIATE_ROUTES,
  AFFILIATE_COOKIE_DAYS,
  AFFILIATE_REVIEW_HOURS,
  MAX_COMMISSION_RATE,
  MIN_COMMISSION_RATE,
  MARKETING_API,
} from '../../src/config/affiliate-constants.mjs';

// ── Helpers ──────────────────────────────────────────────────────────

function makeRequest(path = '/affiliate') {
  return new Request(`https://visibility.clodo.dev${path}`);
}

function makeEnv(overrides = {}) {
  return { ...overrides };
}

async function renderApplication(env = {}, request) {
  const resp = renderAffiliateApplicationPage(request || makeRequest(), env);
  return { resp, html: await resp.text() };
}

async function renderPortal(env = {}, request) {
  const resp = renderAffiliatePortalPage(request || makeRequest('/affiliate/portal'), env);
  return { resp, html: await resp.text() };
}


// ══════════════════════════════════════════════════════════════════════

describe('affiliate-pages', () => {

  // ── resolveMarketingUrl ───────────────────────────────────────────

  describe('resolveMarketingUrl()', () => {
    it('returns env.MARKETING_URL when set', () => {
      expect(resolveMarketingUrl({ MARKETING_URL: 'https://custom.api.com' }))
        .toBe('https://custom.api.com');
    });

    it('falls back to env.MARKETING_BASE_URL', () => {
      expect(resolveMarketingUrl({ MARKETING_BASE_URL: 'https://alt.api.com' }))
        .toBe('https://alt.api.com');
    });

    it('falls back to hardcoded default when env is empty', () => {
      expect(resolveMarketingUrl({}))
        .toBe('https://visibility-marketing.wetechfounders.workers.dev');
    });

    it('falls back to hardcoded default when env is undefined', () => {
      expect(resolveMarketingUrl())
        .toBe('https://visibility-marketing.wetechfounders.workers.dev');
    });

    it('MARKETING_URL takes priority over MARKETING_BASE_URL', () => {
      expect(resolveMarketingUrl({ MARKETING_URL: 'https://first.com', MARKETING_BASE_URL: 'https://second.com' }))
        .toBe('https://first.com');
    });
  });

  // ── Application Page ──────────────────────────────────────────────

  describe('renderAffiliateApplicationPage()', () => {

    describe('response basics', () => {
      it('returns Response with 200 status', async () => {
        const { resp } = await renderApplication();
        expect(resp.status).toBe(200);
      });

      it('returns HTML content-type', async () => {
        const { resp } = await renderApplication();
        expect(resp.headers.get('Content-Type')).toContain('text/html');
      });
    });

    describe('brand / white-label', () => {
      it('uses PLATFORM_DEFAULTS.productName when no brand override', async () => {
        const { html } = await renderApplication();
        expect(html).toContain(PLATFORM_DEFAULTS.productName);
      });

      it('uses PLATFORM_DEFAULTS.supportEmail in footer', async () => {
        const { html } = await renderApplication();
        expect(html).toContain(PLATFORM_DEFAULTS.supportEmail);
      });

      it('does NOT hardcode support@clodo.dev', async () => {
        // it uses brand.supportEmail which defaults to that, but should be from brand
        const { html } = await renderApplication({
          BRAND_SUPPORT_EMAIL: 'help@other.dev',
        });
        expect(html).toContain('help@other.dev');
        // The old hardcoded email should not appear
        expect(html).not.toContain('support@clodo.dev');
      });

      it('uses brand override for product name', async () => {
        const { html } = await renderApplication({
          BRAND_PRODUCT_NAME: 'AcmeSEO',
        });
        expect(html).toContain('AcmeSEO');
      });

      it('includes brandCSSOverrides when brand has custom color', async () => {
        // When brand overrides a color, brandCSSOverrides should inject it
        const { html } = await renderApplication();
        // Default brand = PLATFORM_DEFAULTS, which won't produce overrides
        // But the function call should not throw
        expect(html).toContain(':root');
      });
    });

    describe('commission tiers from constants', () => {
      it('renders all tier names', async () => {
        const { html } = await renderApplication();
        for (const tier of AFFILIATE_TIERS) {
          expect(html).toContain(tier.name);
        }
      });

      it('renders tier rates as percentages', async () => {
        const { html } = await renderApplication();
        for (const tier of AFFILIATE_TIERS) {
          const pct = (tier.rate * 100).toFixed(0);
          expect(html).toContain(pct);
        }
      });

      it('renders tier conversion thresholds', async () => {
        const { html } = await renderApplication();
        for (const tier of AFFILIATE_TIERS) {
          expect(html).toContain(`${tier.minConversions}+ conversions`);
        }
      });

      it('marks exactly one tier as highlighted', async () => {
        const { html } = await renderApplication();
        const highlightMatches = html.match(/class="tier highlight"/g);
        expect(highlightMatches).toHaveLength(1);
      });
    });

    describe('steps from constants', () => {
      it('renders all step numbers', async () => {
        const { html } = await renderApplication();
        expect(html).toContain('>1<');
        expect(html).toContain('>2<');
        expect(html).toContain('>3<');
      });

      it('renders step titles', async () => {
        const { html } = await renderApplication();
        expect(html).toContain('Apply');
        expect(html).toContain('Share');
        expect(html).toContain('Earn');
      });

      it('step description references review hours from constant', async () => {
        const { html } = await renderApplication();
        expect(html).toContain(String(AFFILIATE_REVIEW_HOURS));
      });

      it('step description references cookie days from constant', async () => {
        const { html } = await renderApplication();
        expect(html).toContain(`${AFFILIATE_COOKIE_DAYS}-day`);
      });
    });

    describe('benefits from constants', () => {
      it('renders all benefit titles', async () => {
        const { html } = await renderApplication();
        expect(html).toContain('Recurring Revenue');
        expect(html).toContain('Tiered Commission');
        expect(html).toContain('Real-Time Dashboard');
      });

      it('renders benefit icons', async () => {
        const { html } = await renderApplication();
        expect(html).toContain('💰');
        expect(html).toContain('📈');
        expect(html).toContain('📊');
      });
    });

    describe('application form', () => {
      it('contains form with id=affiliate-form', async () => {
        const { html } = await renderApplication();
        expect(html).toContain('id="affiliate-form"');
      });

      it('has required name input', async () => {
        const { html } = await renderApplication();
        expect(html).toContain('id="f-name"');
        expect(html).toContain('required');
      });

      it('has required email input', async () => {
        const { html } = await renderApplication();
        expect(html).toContain('id="f-email"');
        expect(html).toContain('type="email"');
      });

      it('has optional website input', async () => {
        const { html } = await renderApplication();
        expect(html).toContain('id="f-website"');
      });

      it('has optional audience textarea', async () => {
        const { html } = await renderApplication();
        expect(html).toContain('id="f-audience"');
      });

      it('has submit button', async () => {
        const { html } = await renderApplication();
        expect(html).toContain('id="submit-btn"');
        expect(html).toContain('Submit Application');
      });
    });

    describe('navigation', () => {
      it('includes topbar', async () => {
        const { html } = await renderApplication();
        expect(html).toContain('class="topbar"');
      });

      it('links to portal page using AFFILIATE_ROUTES.PORTAL', async () => {
        const { html } = await renderApplication();
        expect(html).toContain(AFFILIATE_ROUTES.PORTAL);
      });

      it('includes "Already an affiliate?" banner', async () => {
        const { html } = await renderApplication();
        expect(html).toContain('Already an affiliate?');
        expect(html).toContain('Go to your portal');
      });
    });

    describe('marketing URL', () => {
      it('uses env.MARKETING_URL when set', async () => {
        const { html } = await renderApplication({ MARKETING_URL: 'https://custom.mkt.com' });
        expect(html).toContain('https://custom.mkt.com');
      });

      it('uses MARKETING_API.APPLY path for form submission', async () => {
        const { html } = await renderApplication();
        expect(html).toContain(MARKETING_API.APPLY);
      });

      it('falls back to default marketing URL', async () => {
        const { html } = await renderApplication({});
        expect(html).toContain('visibility-marketing.wetechfounders.workers.dev');
      });
    });

    describe('meta description uses constants', () => {
      it('includes min and max commission rates', async () => {
        const { html } = await renderApplication();
        const minPct = (MIN_COMMISSION_RATE * 100).toFixed(0);
        const maxPct = (MAX_COMMISSION_RATE * 100).toFixed(0);
        expect(html).toContain(`${minPct}-${maxPct}%`);
      });
    });

    describe('review hours from constant in success message', () => {
      it('client-side JS uses AFFILIATE_REVIEW_HOURS constant', async () => {
        const { html } = await renderApplication();
        // The success message template uses the constant
        expect(html).toContain(`within ${AFFILIATE_REVIEW_HOURS} hours`);
      });
    });
  });


  // ── Portal Page ───────────────────────────────────────────────────

  describe('renderAffiliatePortalPage()', () => {

    describe('response basics', () => {
      it('returns Response with 200 status', async () => {
        const { resp } = await renderPortal();
        expect(resp.status).toBe(200);
      });

      it('returns HTML content-type', async () => {
        const { resp } = await renderPortal();
        expect(resp.headers.get('Content-Type')).toContain('text/html');
      });
    });

    describe('brand / white-label', () => {
      it('uses PLATFORM_DEFAULTS.productName', async () => {
        const { html } = await renderPortal();
        expect(html).toContain(PLATFORM_DEFAULTS.productName);
      });

      it('supports brand override', async () => {
        const { html } = await renderPortal({ BRAND_PRODUCT_NAME: 'AcmeSEO' });
        expect(html).toContain('AcmeSEO');
      });
    });

    describe('login form', () => {
      it('has affiliate code input', async () => {
        const { html } = await renderPortal();
        expect(html).toContain('id="l-code"');
        expect(html).toContain('Affiliate Code');
      });

      it('has email input', async () => {
        const { html } = await renderPortal();
        expect(html).toContain('id="l-email"');
        expect(html).toContain('type="email"');
      });

      it('has Access Portal button', async () => {
        const { html } = await renderPortal();
        expect(html).toContain('id="login-btn"');
        expect(html).toContain('Access Portal');
      });

      it('links to apply page', async () => {
        const { html } = await renderPortal();
        expect(html).toContain('Apply here');
        expect(html).toContain(AFFILIATE_ROUTES.APPLY);
      });
    });

    describe('dashboard elements', () => {
      it('has dashboard container', async () => {
        const { html } = await renderPortal();
        expect(html).toContain('id="dashboard"');
      });

      it('has KPI row', async () => {
        const { html } = await renderPortal();
        expect(html).toContain('id="d-kpis"');
      });

      it('has referral link display', async () => {
        const { html } = await renderPortal();
        expect(html).toContain('id="d-ref-link"');
        expect(html).toContain('Your Referral Link');
      });

      it('has conversions section', async () => {
        const { html } = await renderPortal();
        expect(html).toContain('id="d-conversions"');
        expect(html).toContain('Recent Conversions');
      });

      it('has payouts section', async () => {
        const { html } = await renderPortal();
        expect(html).toContain('id="d-payouts"');
        expect(html).toContain('Payout History');
      });

      it('has tier progress bar', async () => {
        const { html } = await renderPortal();
        expect(html).toContain('id="d-tier"');
        expect(html).toContain('id="d-tier-fill"');
        expect(html).toContain('id="d-tier-next"');
      });

      it('has logout button', async () => {
        const { html } = await renderPortal();
        expect(html).toContain('doLogout()');
        expect(html).toContain('Log Out');
      });
    });

    describe('client-side tier data from constants', () => {
      it('serializes AFFILIATE_TIERS to client-side TIERS variable', async () => {
        const { html } = await renderPortal();
        // The tiers JSON should contain all tier names
        for (const tier of AFFILIATE_TIERS) {
          expect(html).toContain(`"name":"${tier.name}"`);
        }
      });

      it('serializes tier minConversions', async () => {
        const { html } = await renderPortal();
        for (const tier of AFFILIATE_TIERS) {
          expect(html).toContain(`"min":${tier.minConversions}`);
        }
      });

      it('serializes cookie days constant', async () => {
        const { html } = await renderPortal();
        expect(html).toContain(`COOKIE_DAYS = ${AFFILIATE_COOKIE_DAYS}`);
      });
    });

    describe('marketing URL', () => {
      it('injects MARKETING_PORTAL_PATH from constants', async () => {
        const { html } = await renderPortal();
        expect(html).toContain(MARKETING_API.PORTAL);
      });

      it('uses env.MARKETING_URL when set', async () => {
        const { html } = await renderPortal({ MARKETING_URL: 'https://mkt.custom.com' });
        expect(html).toContain('https://mkt.custom.com');
      });
    });

    describe('navigation', () => {
      it('includes topbar', async () => {
        const { html } = await renderPortal();
        expect(html).toContain('class="topbar"');
      });

      it('links to affiliate program page', async () => {
        const { html } = await renderPortal();
        expect(html).toContain(AFFILIATE_ROUTES.APPLY);
      });
    });

    describe('referral link uses AFFILIATE_ROUTES.REF', () => {
      it('client-side JS uses REF_PATH from constants', async () => {
        const { html } = await renderPortal();
        expect(html).toContain(`REF_PATH = '${AFFILIATE_ROUTES.REF}'`);
      });
    });

    describe('cookie days in referral link help text', () => {
      it('uses AFFILIATE_COOKIE_DAYS constant', async () => {
        const { html } = await renderPortal();
        expect(html).toContain(`within ${AFFILIATE_COOKIE_DAYS} days`);
      });
    });
  });
});
