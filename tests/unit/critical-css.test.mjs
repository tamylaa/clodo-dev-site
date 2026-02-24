import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock the heavy cockpit-styles dependency
vi.mock('../../src/visualization/cockpit/cockpit-styles.mjs', () => ({
  getCockpitCSS: () => `
/* ═════════════════════════════════ */
/* DESIGN TOKENS                    */
/* ═════════════════════════════════ */
:root { --accent: #3b82f6; --bg: #fff; }

/* ═════════════════════════════════ */
/* RESET & BASE                     */
/* ═════════════════════════════════ */
*, *::before, *::after { box-sizing: border-box; margin: 0; }

/* ═════════════════════════════════ */
/* TOP BAR                          */
/* ═════════════════════════════════ */
.topbar { display: flex; height: 56px; }

/* ═════════════════════════════════ */
/* VIEWS                            */
/* ═════════════════════════════════ */
.view { padding: 1rem; }

/* ═════════════════════════════════ */
/* PULSE VIEW                       */
/* ═════════════════════════════════ */
.pulse { color: green; }

/* ═════════════════════════════════ */
/* PERIOD TOGGLE                    */
/* ═════════════════════════════════ */
.period-toggle { display: flex; }

/* ═════════════════════════════════ */
/* FOOTER                           */
/* ═════════════════════════════════ */
.footer { padding: 2rem; }
`,
}));

// Must import AFTER mock
import { splitCSS, getCriticalCSS, buildCriticalHead, getCSSMetrics } from '../../src/utils/critical-css.mjs';

describe('critical-css.mjs', () => {
  beforeEach(() => {
    // Reset cached CSS between tests by reimporting
    // Note: module-level cache means first test seeds it
  });

  describe('splitCSS', () => {
    it('returns critical and deferred parts', () => {
      const { critical, deferred } = splitCSS();
      expect(typeof critical).toBe('string');
      expect(typeof deferred).toBe('string');
      expect(critical.length).toBeGreaterThan(0);
    });

    it('critical CSS contains design tokens', () => {
      const { critical } = splitCSS();
      expect(critical).toContain('--accent');
    });

    it('critical CSS ends before PERIOD TOGGLE section', () => {
      const { critical } = splitCSS();
      expect(critical).not.toContain('period-toggle');
    });

    it('deferred CSS is the full stylesheet', () => {
      const { deferred } = splitCSS();
      expect(deferred).toContain('period-toggle');
      expect(deferred).toContain('footer');
    });
  });

  describe('getCriticalCSS', () => {
    it('returns only critical portion', () => {
      const css = getCriticalCSS();
      expect(css).toContain('--accent');
      expect(css).not.toContain('period-toggle');
    });
  });

  describe('buildCriticalHead', () => {
    it('generates HTML head with inlined critical CSS', () => {
      const head = buildCriticalHead('Dashboard', 'css123', 'js456');
      expect(head).toContain('<!DOCTYPE html>');
      expect(head).toContain('<title>Dashboard</title>');
      expect(head).toContain('<style>');
      expect(head).toContain('--accent'); // Critical CSS inlined
      expect(head).toContain('cockpit.css?v=css123'); // Full CSS async
      expect(head).toContain('cockpit.js?v=js456');   // JS preloaded
    });

    it('uses media swap technique for async CSS', () => {
      const head = buildCriticalHead('Test', 'c', 'j');
      expect(head).toContain('media="print"');
      expect(head).toContain("this.media='all'");
    });

    it('includes noscript fallback', () => {
      const head = buildCriticalHead('Test', 'c', 'j');
      expect(head).toContain('<noscript>');
    });

    it('accepts lang option', () => {
      const head = buildCriticalHead('Test', 'c', 'j', { lang: 'de' });
      expect(head).toContain('lang="de"');
    });
  });

  describe('getCSSMetrics', () => {
    it('returns size metrics', () => {
      const metrics = getCSSMetrics();
      expect(metrics.fullSize).toBeGreaterThan(0);
      expect(metrics.criticalSize).toBeGreaterThan(0);
      expect(metrics.criticalSize).toBeLessThanOrEqual(metrics.fullSize);
      expect(metrics.savingsPercent).toBeGreaterThanOrEqual(0);
      expect(metrics.savingsPercent).toBeLessThanOrEqual(100);
    });
  });
});
