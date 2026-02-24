import { describe, it, expect } from 'vitest';
import {
  resolveBrand,
  brandCSSOverrides,
  renderBrandLogo,
  PLATFORM_DEFAULTS,
} from '../../src/config/brand.mjs';

describe('brand.mjs', () => {
  describe('PLATFORM_DEFAULTS', () => {
    it('has all required brand fields', () => {
      expect(PLATFORM_DEFAULTS.productName).toBe('Visibility Cockpit');
      expect(PLATFORM_DEFAULTS.supportEmail).toContain('@');
      expect(PLATFORM_DEFAULTS.siteUrl).toContain('https://');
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
});
