import { describe, it, expect } from 'vitest';
import {
  resolveBrand,
  brandCSSOverrides,
  brandScriptOverrides,
  renderBrandLogo,
  PLATFORM_DEFAULTS,
} from '@internal/cloudflare-wl-platform/brand';

describe('brand.mjs', () => {
  describe('PLATFORM_DEFAULTS', () => {
    it('has product-neutral product fields (app must configure these)', () => {
      expect(PLATFORM_DEFAULTS.productName).toBe('');
      expect(PLATFORM_DEFAULTS.supportEmail).toBe('');
      expect(PLATFORM_DEFAULTS.siteUrl).toBe('');
    });

    it('is frozen', () => {
      expect(Object.isFrozen(PLATFORM_DEFAULTS)).toBe(true);
    });
  });

  describe('resolveBrand', () => {
    it('returns platform defaults when no overrides', () => {
      const brand = resolveBrand();
      expect(brand.productName).toBe(PLATFORM_DEFAULTS.productName);
      expect(brand.primaryColor).toBe(PLATFORM_DEFAULTS.primaryColor);
    });

    it('is frozen (immutable)', () => {
      const brand = resolveBrand();
      expect(Object.isFrozen(brand)).toBe(true);
    });

    it('resolves tenant branding over defaults', () => {
      const tenant = {
        config: {
          branding: { productName: 'My SEO Tool', primaryColor: '#ff0000' },
        },
      };
      const brand = resolveBrand({}, tenant);
      expect(brand.productName).toBe('My SEO Tool');
      expect(brand.primaryColor).toBe('#ff0000');
    });

    it('resolves env overrides over defaults', () => {
      const env = { BRAND_PRODUCT_NAME: 'Env Tool' };
      const brand = resolveBrand(env);
      expect(brand.productName).toBe('Env Tool');
    });

    it('tenant branding takes priority over env', () => {
      const env = { BRAND_PRODUCT_NAME: 'Env Tool' };
      const tenant = { config: { branding: { productName: 'Tenant Tool' } } };
      const brand = resolveBrand(env, tenant);
      expect(brand.productName).toBe('Tenant Tool');
    });

    it('resolves email identity from tenant config', () => {
      const tenant = {
        config: {
          branding: {},
          email: { fromName: 'Custom Sender', fromAddress: 'hello@custom.com' },
        },
      };
      const brand = resolveBrand({}, tenant);
      expect(brand.emailFromName).toBe('Custom Sender');
      expect(brand.emailFromAddr).toBe('hello@custom.com');
    });

    it('resolves branded app/help/email identity from domain-control config', () => {
      const tenant = {
        config: {
          domainControl: {
            appHostname: 'app.clientbrand.com',
            appOrigin: 'https://app.clientbrand.com',
            docsUrl: 'https://help.clientbrand.com',
            supportEmail: 'support@clientbrand.com',
            sendingDomain: 'updates.clientbrand.com',
            sslStatus: 'active',
            emailAuthStatus: 'active',
          },
        },
      };
      const brand = resolveBrand({}, tenant);
      expect(brand.siteUrl).toBe('https://app.clientbrand.com');
      expect(brand.docsUrl).toBe('https://help.clientbrand.com');
      expect(brand.helpCenterUrl).toBe('https://help.clientbrand.com');
      expect(brand.supportEmail).toBe('support@clientbrand.com');
      expect(brand.emailFromAddr).toBe('noreply@updates.clientbrand.com');
      expect(brand.sslStatus).toBe('active');
      expect(brand.emailAuthStatus).toBe('active');
    });

    it('handles null tenant gracefully', () => {
      const brand = resolveBrand({}, null);
      expect(brand.productName).toBe(PLATFORM_DEFAULTS.productName);
    });
  });

  describe('brandCSSOverrides', () => {
    it('returns empty string for default brand colors', () => {
      const brand = resolveBrand();
      expect(brandCSSOverrides(brand)).toBe('');
    });

    it('returns CSS overrides when colors differ from defaults', () => {
      const tenant = { config: { branding: { primaryColor: '#ff0000', accentHoverColor: '#cc0000', accentBgColor: '#fff0f0' } } };
      const brand = resolveBrand({}, tenant);
      const css = brandCSSOverrides(brand);
      expect(css).toContain(':root');
      expect(css).toContain('--accent: #ff0000');
    });

    it('returns empty string for null brand', () => {
      expect(brandCSSOverrides(null)).toBe('');
    });
  });

  describe('brandScriptOverrides', () => {
    it('blocks tenant custom JS unless explicitly allowed', () => {
      const blocked = resolveBrand({}, {
        config: {
          branding: {
            customJs: "document.documentElement.dataset.brandHook='blocked';",
          },
        },
      });
      expect(brandScriptOverrides(blocked)).toBe('');

      const allowed = resolveBrand({}, {
        config: {
          branding: {
            customJs: "document.documentElement.dataset.brandHook='allowed';",
            allowUnsafeCustomJs: true,
          },
        },
      });
      expect(brandScriptOverrides(allowed)).toContain("brandHook='allowed'");
    });
  });

  describe('renderBrandLogo', () => {
    it('renders glyph by default', () => {
      const brand = resolveBrand();
      const html = renderBrandLogo(brand);
      expect(html).toContain('<span');
      expect(html).toContain(PLATFORM_DEFAULTS.logoGlyph);
    });

    it('renders image when logoUrl is set', () => {
      const tenant = { config: { branding: { logoUrl: 'https://example.com/logo.png' } } };
      const brand = resolveBrand({}, tenant);
      const html = renderBrandLogo(brand);
      expect(html).toContain('<img');
      expect(html).toContain('https://example.com/logo.png');
    });

    it('accepts custom CSS class', () => {
      const brand = resolveBrand();
      const html = renderBrandLogo(brand, 'custom-class');
      expect(html).toContain('custom-class');
    });
  });

  describe('TenantContext.getBrand()', () => {
    it('returns resolved brand from tenant context', async () => {
      const { TenantContext } = await import('@internal/cloudflare-wl-platform/tenancy');
      const ctx = new TenantContext({
        siteId: 'test-site',
        domain: 'test.com',
        displayName: 'Test',
        env: { KV_ANALYTICS: {} },
        config: {
          branding: { productName: 'Custom Brand', primaryColor: '#ff0000' },
        },
        deployMode: 'dedicated',
      });
      const brand = ctx.getBrand();
      expect(brand.productName).toBe('Custom Brand');
      expect(brand.primaryColor).toBe('#ff0000');
      expect(Object.isFrozen(brand)).toBe(true);
    });

    it('memoizes the brand object', async () => {
      const { TenantContext } = await import('@internal/cloudflare-wl-platform/tenancy');
      const ctx = new TenantContext({
        siteId: 'test-site',
        domain: 'test.com',
        displayName: 'Test',
        env: { KV_ANALYTICS: {} },
        config: {},
        deployMode: 'dedicated',
      });
      const brand1 = ctx.getBrand();
      const brand2 = ctx.getBrand();
      expect(brand1).toBe(brand2); // Same object reference (memoized)
    });

    it('getProductName delegates to getBrand', async () => {
      const { TenantContext } = await import('@internal/cloudflare-wl-platform/tenancy');
      const ctx = new TenantContext({
        siteId: 'test-site',
        domain: 'test.com',
        displayName: 'Test',
        env: { KV_ANALYTICS: {} },
        config: {
          branding: { productName: 'Delegated Name' },
        },
        deployMode: 'dedicated',
      });
      expect(ctx.getProductName()).toBe('Delegated Name');
    });

    it('returns platform defaults when no branding config', async () => {
      const { TenantContext } = await import('@internal/cloudflare-wl-platform/tenancy');
      const ctx = new TenantContext({
        siteId: 'test-site',
        domain: 'test.com',
        displayName: 'Test',
        env: { KV_ANALYTICS: {} },
        config: {},
        deployMode: 'dedicated',
      });
      expect(ctx.getBrand().productName).toBe(PLATFORM_DEFAULTS.productName);
      expect(ctx.getBrand().primaryColor).toBe(PLATFORM_DEFAULTS.primaryColor);
    });
  });

  describe('buildPlatformAnalyticsCard Cloudflare', () => {
    it('renders Cloudflare KPIs when CF data present', async () => {
      const { buildPlatformAnalyticsCard } = await import('../../src/visualization/cockpit/components/card-library.mjs');
      const html = buildPlatformAnalyticsCard({
        cloudflare: { visitors: 5000, pageviews: 12000, requests: 50000, bandwidth: 1073741824 },
      });
      expect(html).toContain('Cloudflare');
      expect(html).toContain('CF Visitors');
      expect(html).toContain('CF Pageviews');
      expect(html).toContain('CF Requests');
      expect(html).toContain('CF Bandwidth');
      expect(html).toContain('5.0K');
      expect(html).toContain('12.0K');
    });

    it('renders threats KPI when present', async () => {
      const { buildPlatformAnalyticsCard } = await import('../../src/visualization/cockpit/components/card-library.mjs');
      const html = buildPlatformAnalyticsCard({
        cloudflare: { visitors: 100, pageviews: 200, threats: 42 },
      });
      expect(html).toContain('Threats Blocked');
      expect(html).toContain('42');
    });

    it('includes Cloudflare in platform names alongside others', async () => {
      const { buildPlatformAnalyticsCard } = await import('../../src/visualization/cockpit/components/card-library.mjs');
      const html = buildPlatformAnalyticsCard({
        firebase: { sessions: 100, pageviews: 200 },
        cloudflare: { visitors: 50, pageviews: 100 },
      });
      expect(html).toContain('GA4 + Cloudflare');
    });

    it('returns empty string when no platform data', async () => {
      const { buildPlatformAnalyticsCard } = await import('../../src/visualization/cockpit/components/card-library.mjs');
      expect(buildPlatformAnalyticsCard({})).toBe('');
      expect(buildPlatformAnalyticsCard(null)).toBe('');
    });
  });

  describe('lifecycle email brand support', () => {
    it('buildWelcomeEmail uses custom brand when provided', async () => {
      const { buildWelcomeEmail } = await import('../../src/notifications/lifecycle-emails.mjs');
      const brand = resolveBrand({}, { config: { branding: { productName: 'My Tool' } } });
      const result = buildWelcomeEmail({
        email: 'test@test.com',
        cockpitUrl: 'https://example.com/my',
        billingUrl: 'https://example.com/my/billing',
        settingsUrl: 'https://example.com/my/settings',
        brand,
      });
      expect(result.subject).toContain('My Tool');
      expect(result.html).toContain('My Tool');
    });

    it('buildWelcomeEmail uses defaults when no brand', async () => {
      const { buildWelcomeEmail } = await import('../../src/notifications/lifecycle-emails.mjs');
      const result = buildWelcomeEmail({
        email: 'test@test.com',
        cockpitUrl: 'https://example.com/my',
        billingUrl: 'https://example.com/my/billing',
        settingsUrl: 'https://example.com/my/settings',
      });
      expect(result.subject).toContain(PLATFORM_DEFAULTS.productName);
    });
  });
});
