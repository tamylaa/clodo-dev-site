/**
 * Client Bundle Syntax + Completeness Tests
 *
 * Validates that the assembled client-side JS bundle (from getCockpitJS()) is:
 *  1. Syntactically valid JavaScript — catches malformed template insertions early
 *  2. Complete — all expected module sections are present
 *  3. Free of known anti-patterns (e.g., alert(), document.write())
 *  4. Not accidentally exposing server-only secrets patterns
 */
import { describe, it, expect } from 'vitest';
import { getCockpitJS } from '../../src/visualization/cockpit/cockpit-scripts.mjs';

let _bundleCache = null;
function bundle() {
  if (!_bundleCache) _bundleCache = getCockpitJS();
  return _bundleCache;
}

// ── Syntax validity ──────────────────────────────────────────────────────────

describe('Bundle syntax validity', () => {
  it('getCockpitJS() assembles without throwing', () => {
    expect(() => getCockpitJS()).not.toThrow();
  });

  it('bundle is syntactically valid JavaScript (new Function parse test)', () => {
    // new Function(code) parses the code without executing it.
    // If there's a syntax error, it throws SyntaxError.
    expect(() => new Function(bundle())).not.toThrow();
  });

  it('bundle is an IIFE (wraps all code, no accidental global leaks)', () => {
    const code = bundle().trim();
    // The main IIFE pattern: (function() { ... })();
    expect(code).toMatch(/^\s*\(function\s*\(\)/);
  });

  it('bundle length is reasonable (not empty, not truncated)', () => {
    const len = bundle().length;
    expect(len).toBeGreaterThan(50_000); // 50KB minimum — catches blank template bugs
    expect(len).toBeLessThan(5_000_000); // 5MB maximum — catches runaway loops
  });
});

// ── Module section completeness ───────────────────────────────────────────────

describe('Bundle module completeness', () => {
  const REQUIRED_MODULES = [
    // [search string, module name]
    ['initializeProgressiveLoading', 'progressive-loading'],
    ['renderMiniTrendChart', 'explore-charts'],
    ['annotateTrendChart', 'period-toggle'],
    ['setChartRange', 'explore-charts (setChartRange)'],
    ['setChartView', 'explore-charts (setChartView)'],
    ['initPeriodToggle', 'period-toggle'],
    ['window.__cockpitData', 'data binding'],
    ['loadPriority3Content', 'progressive-loading priority 3'],
    ['requestInsightAutoFix', 'insight auto-fix handler'],
    ['openGeneratedFixModal', 'generated fix modal'],
  ];

  REQUIRED_MODULES.forEach(([marker, name]) => {
    it(`contains ${name} (${marker})`, () => {
      expect(bundle()).toContain(marker);
    });
  });
});

// ── Bug regression guards (string-level) ─────────────────────────────────────

describe('Bundle regression guards', () => {
  it('auto-fix handler checks authenticated cockpit context before posting', () => {
    expect(bundle()).toContain("D.authContext && D.authContext.isAuthenticated");
    expect(bundle()).toContain('Sign in on /my to generate and copy fixes.');
  });

  it('annotation uses padL offset, not bare dayWidth', () => {
    // The old buggy code: rect x = curStart * dayWidth (no padL)
    // The fixed code:     rect x = padL + curStart * dayWidth
    expect(bundle()).toContain('padL + cmpStart * dayWidth');
    expect(bundle()).toContain('padL + curStart * dayWidth');
  });

  it('annotation reads __chartCoords for day count, not D.kpiTrend.days.length alone', () => {
    expect(bundle()).toContain('window.__chartCoords');
    expect(bundle()).toContain('chartCoords.length');
  });

  it('no dead #kpi-trend-chart targeting code', () => {
    expect(bundle()).not.toContain("getElementById('kpi-trend-chart')");
  });
});

// ── Safety checks ─────────────────────────────────────────────────────────────

describe('Bundle safety checks', () => {
  it('does not call alert() (debug remnants)', () => {
    // Allow alert in comments or strings only - this is a rough check
    expect(bundle()).not.toMatch(/\balert\s*\(/);
  });

  it('does not call document.write()', () => {
    expect(bundle()).not.toContain('document.write(');
  });

  it('does not call eval() directly', () => {
    // eval in the bundle itself is a security issue
    expect(bundle()).not.toMatch(/[^a-zA-Z]eval\s*\(/);
  });

  it('does not hard-code localhost URLs', () => {
    expect(bundle()).not.toContain('localhost:8787');
    expect(bundle()).not.toContain('localhost:3000');
  });

  it('does not contain private key patterns (PEM leak guard)', () => {
    expect(bundle()).not.toContain('BEGIN PRIVATE KEY');
    expect(bundle()).not.toContain('BEGIN RSA PRIVATE');
  });
});

// ── Size budget ───────────────────────────────────────────────────────────────

describe('Bundle size budget', () => {
  it('uncompressed size is under 500KB', () => {
    const bytes = new TextEncoder().encode(bundle()).length;
    expect(bytes).toBeLessThan(500 * 1024);
  });
});
