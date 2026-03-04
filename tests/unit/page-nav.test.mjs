/**
 * Page Navigation — unit tests
 *
 * Tests the shared nav-link builder used across all HTML pages.
 * Validates consistent paths, styling, active state, white-label support.
 */

import { describe, it, expect } from 'vitest';
import {
  NAV_ITEMS,
  AUTH_NAV_ORDER,
  PUBLIC_NAV_ORDER,
  buildNavLinks,
  buildPageTopbar,
} from '../../src/config/page-nav.mjs';

describe('page-nav', () => {

  // ── NAV_ITEMS ─────────────────────────────────────────────────────

  describe('NAV_ITEMS', () => {
    it('is frozen', () => {
      expect(Object.isFrozen(NAV_ITEMS)).toBe(true);
    });

    it('has required nav items', () => {
      const expected = ['cockpit', 'settings', 'billing', 'shares', 'refer', 'demo', 'logout'];
      for (const key of expected) {
        expect(NAV_ITEMS).toHaveProperty(key);
      }
    });

    it('every item has path and label', () => {
      for (const [key, item] of Object.entries(NAV_ITEMS)) {
        expect(item.path, `${key} should have a path`).toBeDefined();
        expect(item.label, `${key} should have a label`).toBeDefined();
        expect(item.path).toMatch(/^\//);
      }
    });

    it('paths match known route constants', () => {
      expect(NAV_ITEMS.cockpit.path).toBe('/my');
      expect(NAV_ITEMS.settings.path).toBe('/my/settings');
      expect(NAV_ITEMS.billing.path).toBe('/my/billing');
      expect(NAV_ITEMS.shares.path).toBe('/my/shares');
      expect(NAV_ITEMS.refer.path).toBe('/affiliate');
    });

    it('refer item has accent=true', () => {
      expect(NAV_ITEMS.refer.accent).toBe(true);
    });

    it('only refer has accent=true', () => {
      for (const [key, item] of Object.entries(NAV_ITEMS)) {
        if (key !== 'refer') {
          expect(item.accent, `${key} should not be accent`).toBeFalsy();
        }
      }
    });
  });

  // ── NAV_ORDER ─────────────────────────────────────────────────────

  describe('nav orders', () => {
    it('AUTH_NAV_ORDER is frozen array', () => {
      expect(Object.isFrozen(AUTH_NAV_ORDER)).toBe(true);
      expect(AUTH_NAV_ORDER.length).toBeGreaterThan(0);
    });

    it('PUBLIC_NAV_ORDER is frozen array', () => {
      expect(Object.isFrozen(PUBLIC_NAV_ORDER)).toBe(true);
      expect(PUBLIC_NAV_ORDER.length).toBeGreaterThan(0);
    });

    it('all order keys exist in NAV_ITEMS', () => {
      for (const key of AUTH_NAV_ORDER) {
        expect(NAV_ITEMS).toHaveProperty(key);
      }
      for (const key of PUBLIC_NAV_ORDER) {
        expect(NAV_ITEMS).toHaveProperty(key);
      }
    });

    it('authenticated nav includes shares and refer', () => {
      expect(AUTH_NAV_ORDER).toContain('shares');
      expect(AUTH_NAV_ORDER).toContain('refer');
    });
  });

  // ── buildNavLinks ─────────────────────────────────────────────────

  describe('buildNavLinks()', () => {
    it('returns array of HTML strings', () => {
      const links = buildNavLinks({ workerUrl: 'https://example.com' });
      expect(Array.isArray(links)).toBe(true);
      expect(links.length).toBeGreaterThan(0);
      for (const link of links) {
        expect(link).toContain('<a ');
        expect(link).toContain('href=');
      }
    });

    it('uses authenticated nav by default', () => {
      const links = buildNavLinks({ workerUrl: '' });
      expect(links.length).toBe(AUTH_NAV_ORDER.length);
    });

    it('uses public nav when authenticated=false', () => {
      const links = buildNavLinks({ workerUrl: '', authenticated: false });
      expect(links.length).toBe(PUBLIC_NAV_ORDER.length);
    });

    it('prepends workerUrl to paths', () => {
      const links = buildNavLinks({ workerUrl: 'https://vis.clodo.dev' });
      for (const link of links) {
        expect(link).toContain('https://vis.clodo.dev/');
      }
    });

    it('marks active path with font-weight:700', () => {
      const links = buildNavLinks({ workerUrl: '', activePath: '/my/billing' });
      const billingLink = links.find(l => l.includes('/my/billing'));
      expect(billingLink).toContain('font-weight:700');
    });

    it('non-active links do not have font-weight:700', () => {
      const links = buildNavLinks({ workerUrl: '', activePath: '/my/billing' });
      const settingsLink = links.find(l => l.includes('/my/settings'));
      expect(settingsLink).not.toContain('font-weight:700');
    });

    it('refer link has accent color', () => {
      const links = buildNavLinks({ workerUrl: '' });
      const referLink = links.find(l => l.includes('/affiliate'));
      expect(referLink).toContain('color:var(--accent');
    });

    it('accepts custom items array', () => {
      const links = buildNavLinks({ workerUrl: '', items: ['billing', 'refer'] });
      expect(links).toHaveLength(2);
      expect(links[0]).toContain('/my/billing');
      expect(links[1]).toContain('/affiliate');
    });

    it('skips unknown item keys', () => {
      const links = buildNavLinks({ workerUrl: '', items: ['billing', 'nonexistent'] });
      expect(links).toHaveLength(1);
    });

    it('works with no options', () => {
      const links = buildNavLinks();
      expect(Array.isArray(links)).toBe(true);
      expect(links.length).toBe(AUTH_NAV_ORDER.length);
    });

    it('includes icon in link text when available', () => {
      const links = buildNavLinks({ workerUrl: '', items: ['shares'] });
      expect(links[0]).toContain('🔗');
      expect(links[0]).toContain('Shares');
    });

    it('public nav uses publicPath when available', () => {
      const links = buildNavLinks({ workerUrl: '', authenticated: false, items: ['cockpit'] });
      // cockpit has publicPath: '/'
      expect(links[0]).toContain('href="/"');
    });
  });

  // ── buildPageTopbar ───────────────────────────────────────────────

  describe('buildPageTopbar()', () => {
    const defaultBrand = { productName: 'TestProduct', logoGlyph: '◉' };

    it('returns a <header class="topbar"> element', () => {
      const html = buildPageTopbar({ brand: defaultBrand, workerUrl: '' });
      expect(html).toContain('<header class="topbar">');
      expect(html).toContain('</header>');
    });

    it('includes brand product name', () => {
      const html = buildPageTopbar({ brand: defaultBrand, workerUrl: '' });
      expect(html).toContain('TestProduct');
    });

    it('includes brand logo glyph', () => {
      const html = buildPageTopbar({ brand: { productName: 'X', logoGlyph: '★' }, workerUrl: '' });
      expect(html).toContain('★');
    });

    it('includes nav links in topbar-right', () => {
      const html = buildPageTopbar({ brand: defaultBrand, workerUrl: 'https://example.com' });
      expect(html).toContain('topbar-right');
      expect(html).toContain('https://example.com/my');
    });

    it('includes extraRight HTML', () => {
      const html = buildPageTopbar({
        brand: defaultBrand,
        workerUrl: '',
        extraRight: '<span class="user">test@test.com</span>',
      });
      expect(html).toContain('test@test.com');
    });

    it('escapes brand name for XSS safety', () => {
      const html = buildPageTopbar({
        brand: { productName: '<script>alert(1)</script>', logoGlyph: '◉' },
        workerUrl: '',
      });
      expect(html).not.toContain('<script>');
      expect(html).toContain('&lt;script&gt;');
    });

    it('uses default logo glyph when brand has none', () => {
      const html = buildPageTopbar({ brand: { productName: 'Test' }, workerUrl: '' });
      expect(html).toContain('◉');
    });

    it('uses default product name when brand has none', () => {
      const html = buildPageTopbar({ brand: {}, workerUrl: '' });
      expect(html).toContain('Visibility Cockpit');
    });

    it('links logo to workerUrl root', () => {
      const html = buildPageTopbar({ brand: defaultBrand, workerUrl: 'https://vis.clodo.dev' });
      expect(html).toContain('href="https://vis.clodo.dev/"');
    });
  });
});
