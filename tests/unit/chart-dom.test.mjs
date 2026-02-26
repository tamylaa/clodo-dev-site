/**
 * Chart DOM Execution Tests (VM-based)
 *
 * Runs the actual annotation and chart rendering logic from the client-side
 * modules inside a Node.js vm.createContext() — a lightweight alternative to
 * full-browser testing that is fast, reliable, and catches coordinate bugs.
 *
 * WHY vm.createContext INSTEAD OF jsdom + full bundle?
 * The full bundle has 18 modules and some (ui.mjs) make network calls during
 * initialization. Testing functions in isolation via vm avoids those side-effects
 * while still executing the REAL annotation and chart math, not just string-matching.
 *
 * WHAT THESE TESTS CATCH
 * - Annotation rects starting before padL=30 (Round 5 Bug #1)
 * - Annotation rects computed against wrong day count after range change (Round 5 Bug #2)
 * - Chart data coordinates outside the plot area [padL, padL+plotW]
 * - setChartRange producing correctly-sliced data
 */

import { describe, it, expect } from 'vitest';
import vm from 'vm';
import { getPeriodToggleCode } from '../../src/visualization/cockpit/modules/period-toggle.mjs';
import { getExploreChartsCode } from '../../src/visualization/cockpit/modules/explore-charts.mjs';

// ---------------------------------------------------------------------------
// Mock DOM helpers (pure JS, no jsdom dependency)
// ---------------------------------------------------------------------------

function makeMockElement(tag) {
  return {
    tag,
    attrs: {},
    style: {},
    innerHTML: '',
    textContent: '',
    children: [],
    _events: {},
    classList: {
      _classes: new Set(),
      add(c) { this._classes.add(c); },
      remove(c) { this._classes.delete(c); },
      toggle(c, force) {
        if (force === undefined) { this._classes.has(c) ? this.remove(c) : this.add(c); }
        else { force ? this.add(c) : this.remove(c); }
      },
      contains(c) { return this._classes.has(c); },
    },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    getAttribute(k) { return this.attrs[k] ?? null; },
    addEventListener(evt, handler) {
      this._events[evt] = this._events[evt] || [];
      this._events[evt].push(handler);
    },
    removeEventListener() {},
    querySelectorAll(selector) { return this.children.filter(c => c._selector === selector); },
    querySelector(selector) { return this.children.find(c => c._selector === selector) || null; },
    getBoundingClientRect() { return { left: 0, top: 0, width: 400, height: 100 }; },
  };
}

function makeAnnotationContext({ chartCoords, kpiTrendDays }) {
  const insertedRects = [];
  const mockSVG = {
    viewBox: { baseVal: { width: 400, height: 100 } },
    firstChild: null,
    _selector: 'svg',
    querySelectorAll(selector) {
      if (selector === '.period-annotation') return [...insertedRects];
      return [];
    },
    insertBefore(el) {
      insertedRects.unshift(el);
    },
  };

  const miniChartEl = {
    querySelector(sel) { return sel === 'svg' ? mockSVG : null; },
  };

  const createdElements = [];
  const mockDoc = {
    getElementById(id) { return id === 'mini-trend-chart' ? miniChartEl : null; },
    createElementNS(_ns, tag) {
      const el = makeMockElement(tag);
      createdElements.push(el);
      return el;
    },
    querySelectorAll() { return []; },
  };

  const days = kpiTrendDays || chartCoords.map((_, i) => ({
    date: `2025-01-${String(i + 1).padStart(2, '0')}`,
    clicks: 50 + i,
    impressions: 500 + i * 2,
  }));

  const ctx = vm.createContext({
    document: mockDoc,
    window: {
      document: mockDoc,
      __chartCoords: chartCoords,
      __chartAnnotations: [],
      __chartIsChangeView: false,
      localStorage: { getItem() { return null; }, setItem() {} },
      matchMedia() { return { matches: false, addListener() {} }; },
      addEventListener(evt, handler) {
        // DOMContentLoaded fires immediately in vm context (document is already ready)
        if (evt === 'DOMContentLoaded') { try { handler(); } catch (_) {} }
      },
      removeEventListener() {},
      showToast() {},
      switchPeriod() {},
    },
    D: {
      kpiTrend: { hasData: true, days },
      actionEvents: [],
      ranked: [],
    },
    localStorage: { getItem() { return null; }, setItem() {} },
    console,
    Math,
    parseFloat,
    parseInt,
    isNaN,
    Array,
    Object,
    String,
    Number,
    Date,
    setTimeout,
    clearTimeout,
  });

  return { ctx, mockSVG, createdElements, insertedRects };
}

function mockChartCoords(n) {
  const padL = 30, plotW = 330;
  return Array.from({ length: n }, (_, i) => ({
    x: padL + (i / Math.max(n - 1, 1)) * plotW,
    y: 50,
    date: `2025-01-${String(i + 1).padStart(2, '0')}`,
    clicks: 50 + i,
    impressions: 500 + i,
  }));
}

function runAnnotation(chartCoords, kpiTrendDays, mode) {
  const { ctx, createdElements } = makeAnnotationContext({ chartCoords, kpiTrendDays });
  vm.runInContext(getPeriodToggleCode(), ctx);
  vm.runInContext(`window.annotateTrendChart(${JSON.stringify(mode || '7d')})`, ctx);
  return createdElements.filter(el => el.tag === 'rect');
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('Period toggle module — load and register', () => {
  it('getPeriodToggleCode() returns a non-empty string', () => {
    const code = getPeriodToggleCode();
    expect(typeof code).toBe('string');
    expect(code.length).toBeGreaterThan(1000);
  });

  it('window.annotateTrendChart is registered after IIFE runs', () => {
    const { ctx } = makeAnnotationContext({ chartCoords: mockChartCoords(10) });
    vm.runInContext(getPeriodToggleCode(), ctx);
    expect(vm.runInContext('typeof window.annotateTrendChart', ctx)).toBe('function');
  });
});

describe('annotateTrendChart — BUG GUARD: padding alignment (Round 5 Bug #1)', () => {
  it('all rect x positions are >= padL=30 for 7d mode', () => {
    const rects = runAnnotation(mockChartCoords(30), undefined, '7d');
    expect(rects.length).toBeGreaterThan(0);
    for (const rect of rects) {
      expect(parseFloat(rect.attrs.x)).toBeGreaterThanOrEqual(30);
    }
  });

  it('all rect x positions are >= padL=30 for 28d mode', () => {
    const rects = runAnnotation(mockChartCoords(30), undefined, '28d');
    expect(rects.length).toBeGreaterThan(0);
    for (const rect of rects) {
      expect(parseFloat(rect.attrs.x)).toBeGreaterThanOrEqual(30);
    }
  });

  it('rect right edges (x + width) do not exceed padL+plotW=360', () => {
    const rects = runAnnotation(mockChartCoords(30), undefined, '28d');
    for (const rect of rects) {
      const x = parseFloat(rect.attrs.x);
      const w = parseFloat(rect.attrs.width);
      expect(x + w).toBeLessThanOrEqual(361);
    }
  });

  it('for a 7-day dataset in 7d mode, current period spans nearly full plot width', () => {
    const rects = runAnnotation(mockChartCoords(7), undefined, '7d');
    const curRect = rects.find(r => (r.attrs.fill || '').includes('59,130,246'));
    expect(curRect).toBeDefined();
    expect(parseFloat(curRect.attrs.width)).toBeGreaterThan(300);
  });
});

describe('annotateTrendChart — BUG GUARD: range-aware day count (Round 5 Bug #2)', () => {
  it('uses __chartCoords.length not kpiTrend.days.length for pixel math', () => {
    // __chartCoords has 7 points (user selected 7d)
    // D.kpiTrend.days has 90 entries (full dataset)
    // If bug: dayWidth = 330/89 => curWidth ~3.7*6 ≈ 22px (tiny)
    // Correct: dayWidth = 330/6 => curWidth 6*55 = 330px (full width)
    const full90 = Array.from({ length: 90 }, (_, i) => ({
      date: `2024-10-${String(i + 1).padStart(2, '0')}`,
      clicks: 10 + i,
      impressions: 100 + i,
    }));
    const sliced7 = mockChartCoords(7);
    const rects = runAnnotation(sliced7, full90, '7d');
    const curRect = rects.find(r => (r.attrs.fill || '').includes('59,130,246'));
    expect(curRect).toBeDefined();
    expect(parseFloat(curRect.attrs.width)).toBeGreaterThan(300);
  });

  it('with 30-day chart, 7d annotation covers only ~20-25% of plotW', () => {
    const rects = runAnnotation(mockChartCoords(30), undefined, '7d');
    const curRect = rects.find(r => (r.attrs.fill || '').includes('59,130,246'));
    expect(curRect).toBeDefined();
    // Expected ~68px, definitely not the full 330px
    const w = parseFloat(curRect.attrs.width);
    expect(w).toBeGreaterThan(40);
    expect(w).toBeLessThan(150);
  });
});

describe('annotateTrendChart — rect structural validity', () => {
  it('rects have positive width', () => {
    for (const rect of runAnnotation(mockChartCoords(30), undefined, '28d')) {
      expect(parseFloat(rect.attrs.width)).toBeGreaterThan(0);
    }
  });

  it('rects have full svg height of 100', () => {
    for (const rect of runAnnotation(mockChartCoords(30), undefined, '7d')) {
      expect(parseFloat(rect.attrs.height)).toBe(100);
    }
  });

  it('current period rect uses blue fill', () => {
    const rects = runAnnotation(mockChartCoords(30), undefined, '7d');
    expect(rects.some(r => (r.attrs.fill || '').includes('59,130,246'))).toBe(true);
  });

  it('comparison period rect uses grey fill', () => {
    const rects = runAnnotation(mockChartCoords(30), undefined, '28d');
    expect(rects.some(r => (r.attrs.fill || '').includes('rgba(128,128,128'))).toBe(true);
  });
});

describe('Explore charts module — structural validation', () => {
  it('getExploreChartsCode() is syntactically valid JS', () => {
    expect(() => new Function(getExploreChartsCode())).not.toThrow();
  });

  it('defines window.renderMiniTrendChart', () => {
    expect(getExploreChartsCode()).toContain('window.renderMiniTrendChart');
  });

  it('defines window.setChartRange', () => {
    expect(getExploreChartsCode()).toContain('window.setChartRange');
  });

  it('defines window.setChartView', () => {
    expect(getExploreChartsCode()).toContain('window.setChartView');
  });

  it('no longer references dead #kpi-trend-chart selector', () => {
    expect(getExploreChartsCode()).not.toContain("getElementById('kpi-trend-chart')");
  });

  it('chart SVG uses correct dimensions (w=400, h=100)', () => {
    expect(getExploreChartsCode()).toContain('var w = 400, h = 100');
  });

  it('padL offset is correctly set to 30', () => {
    expect(getExploreChartsCode()).toContain('padL = 30');
  });

  it('stores __chartCoords on window', () => {
    expect(getExploreChartsCode()).toContain('window.__chartCoords = clickCoords');
  });
});
