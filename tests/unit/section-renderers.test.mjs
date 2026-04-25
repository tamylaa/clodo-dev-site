/**
 * Section Renderers — Tests
 *
 * Validates HTML rendering utilities: escHtml, formatKPIValue, getTrendArrow,
 * renderKPIStripHTML, renderGeoTable.
 *
 * Key risks: NaN values rendering as "NaN%", unknown format falling through,
 * XSS in unescaped fields, duplicate escHtml divergence from sanitize.mjs.
 */

import { describe, it, expect } from 'vitest';
import {
  escHtml,
  formatKPIValue,
  getTrendArrow,
  renderKPIStripHTML,
  renderGeoTable,
  renderExecutiveSummary,
  renderContentAuditSection,
} from '../../src/visualization/shared/section-renderers.mjs';
import { escapeHtml } from '../../src/utils/sanitize.mjs';

// ── escHtml ──────────────────────────────────────────────────────────────────

describe('escHtml', () => {
  it('escapes all 5 dangerous HTML characters', () => {
    expect(escHtml('&<>"\'')).toBe('&amp;&lt;&gt;&quot;&#39;');
  });

  it('returns empty string for null', () => {
    expect(escHtml(null)).toBe('');
  });

  it('returns empty string for undefined', () => {
    expect(escHtml(undefined)).toBe('');
  });

  it('returns empty string for empty string', () => {
    expect(escHtml('')).toBe('');
  });

  it('passes through safe strings unchanged', () => {
    expect(escHtml('Hello World 123')).toBe('Hello World 123');
  });

  it('prevents XSS via script injection', () => {
    const result = escHtml('<script>alert("xss")</script>');
    expect(result).not.toContain('<script>');
    expect(result).toContain('&lt;script&gt;');
  });

  it('matches sanitize.mjs escapeHtml for all test cases', () => {
    const testCases = [
      '&<>"\' test',
      '<img onerror=alert(1) src=x>',
      'normal text',
      '',
      'O\'Brien & Associates',
    ];

    for (const input of testCases) {
      expect(escHtml(input)).toBe(escapeHtml(input));
    }
  });
});

// ── formatKPIValue ───────────────────────────────────────────────────────────

describe('formatKPIValue', () => {
  it('formats percent values with 1 decimal', () => {
    expect(formatKPIValue({ format: 'percent', value: 3.456 })).toBe('3.5%');
  });

  it('formats number values with locale string', () => {
    const result = formatKPIValue({ format: 'number', value: 12345 });
    expect(result).toContain('12');
    expect(result).toMatch(/12.?345/); // locale-dependent separator
  });

  it('formats currency values', () => {
    const result = formatKPIValue({ format: 'currency', value: 99.5 });
    expect(result).toContain('$');
  });

  it('returns raw value for unknown format', () => {
    expect(formatKPIValue({ format: 'unknown', value: 42 })).toBe(42);
  });

  it('⚠️ produces "NaN%" for NaN value with percent format', () => {
    const result = formatKPIValue({ format: 'percent', value: NaN });
    expect(result).toBe('NaN%');
  });

  it('⚠️ throws for null value with percent format', () => {
    expect(() => formatKPIValue({ format: 'percent', value: null })).toThrow();
  });

  it('handles zero value correctly', () => {
    expect(formatKPIValue({ format: 'percent', value: 0 })).toBe('0.0%');
    expect(formatKPIValue({ format: 'number', value: 0 })).toBe('0');
  });

  it('handles negative values', () => {
    expect(formatKPIValue({ format: 'percent', value: -5.5 })).toBe('-5.5%');
  });

  it('returns object as-is for unknown format (display bug)', () => {
    const result = formatKPIValue({ format: 'complex', value: { a: 1 } });
    expect(typeof result).toBe('object');
  });
});

// ── getTrendArrow ────────────────────────────────────────────────────────────

describe('getTrendArrow', () => {
  it('returns up arrow for positive', () => {
    expect(getTrendArrow(5)).toBe('↗️');
  });

  it('returns down arrow for negative', () => {
    expect(getTrendArrow(-3)).toBe('↘️');
  });

  it('returns neutral arrow for zero', () => {
    expect(getTrendArrow(0)).toBe('→');
  });

  it('returns neutral arrow for NaN', () => {
    // NaN > 0 is false, NaN < 0 is false → neutral
    expect(getTrendArrow(NaN)).toBe('→');
  });

  it('returns neutral for null', () => {
    expect(getTrendArrow(null)).toBe('→');
  });
});

// ── renderKPIStripHTML ───────────────────────────────────────────────────────

describe('renderKPIStripHTML', () => {
  it('renders KPI cards with labels and values', () => {
    const html = renderKPIStripHTML({
      kpis: [
        { icon: '📊', value: 3.5, label: 'CTR', format: 'percent', trend: 1, trendColor: 'green' },
        { icon: '🔍', value: 1000, label: 'Clicks', format: 'number', trend: -1, trendColor: 'red' },
      ],
    });

    expect(html).toContain('kpi-card');
    expect(html).toContain('CTR');
    expect(html).toContain('3.5%');
    expect(html).toContain('↗️'); // positive trend
    expect(html).toContain('↘️'); // negative trend
  });

  it('handles empty kpis array', () => {
    const html = renderKPIStripHTML({ kpis: [] });
    expect(html).toBe('');
  });

  it('escapes label text', () => {
    const html = renderKPIStripHTML({
      kpis: [{ icon: '📊', value: 1, label: '<b>XSS</b>', format: 'number', trend: 0, trendColor: '' }],
    });
    expect(html).not.toContain('<b>XSS</b>');
    expect(html).toContain('&lt;b&gt;XSS&lt;/b&gt;');
  });
});

// ── renderGeoTable ───────────────────────────────────────────────────────────

describe('renderGeoTable', () => {
  it('renders table rows for geo data', () => {
    const html = renderGeoTable({
      rows: [
        { country: 'United States', impressions: 5000, clicks: 250, ctr: 0.05, position: 8.3 },
        { country: 'Germany', impressions: 1200, clicks: 60, ctr: 0.05, position: 12.1 },
      ],
    });

    expect(html).toContain('geo-table');
    expect(html).toContain('United States');
    expect(html).toContain('Germany');
    expect(html).toContain('5.0%'); // ctr * 100
  });

  it('returns "No geographic data" for empty/null', () => {
    expect(renderGeoTable(null)).toContain('No geographic data');
    expect(renderGeoTable({ rows: [] })).toContain('No geographic data');
  });

  it('limits to 10 rows', () => {
    const rows = Array.from({ length: 20 }, (_, i) => ({
      country: `Country ${i}`,
      impressions: 100,
      clicks: 5,
      ctr: 0.05,
      position: 10,
    }));
    const html = renderGeoTable({ rows });
    const matches = html.match(/Country \d+/g);
    expect(matches).toHaveLength(10);
  });

  it('handles missing fields gracefully', () => {
    const html = renderGeoTable({
      rows: [{ country: null, impressions: null, clicks: null, ctr: null, position: null }],
    });
    expect(html).toContain('Unknown');
    expect(html).toContain('0');
    expect(html).toContain('N/A');
  });

  it('escapes country names', () => {
    const html = renderGeoTable({
      rows: [{ country: '<script>alert(1)</script>', impressions: 100, clicks: 5, ctr: 0.05, position: 5 }],
    });
    expect(html).not.toContain('<script>');
  });
});

// ── renderExecutiveSummary ───────────────────────────────────────────────────

describe('renderExecutiveSummary', () => {
  it('returns empty string for null insights', () => {
    expect(renderExecutiveSummary(null, {}, {})).toBe('');
  });

  it('returns empty string when no verdict', () => {
    expect(renderExecutiveSummary({}, {}, {})).toBe('');
  });

  it('renders verdict and findings', () => {
    const html = renderExecutiveSummary(
      {
        verdict: 'Site is healthy',
        findings: [{ icon: '✅', title: 'Good CTR', detail: 'Above 5%' }],
      },
      {},
      {}
    );
    expect(html).toContain('exec-summary');
    expect(html).toContain('Site is healthy');
    expect(html).toContain('Good CTR');
  });
});

// ── renderContentAuditSection ────────────────────────────────────────────────

describe('renderContentAuditSection', () => {
  it('returns empty string for null content insights', () => {
    expect(renderContentAuditSection(null, null)).toBe('');
  });

  it('returns empty string for empty pages', () => {
    expect(renderContentAuditSection({ pages: [] }, null)).toBe('');
  });

  it('renders pages with issues', () => {
    const html = renderContentAuditSection(
      {
        pages: [
          {
            url: '/test-page',
            issues: [{ severity: 'high', title: 'Missing H1', description: 'No H1 tag found', suggestion: 'Add one' }],
          },
        ],
      },
      null
    );
    expect(html).toContain('content-audit-section');
    expect(html).toContain('/test-page');
    expect(html).toContain('Missing H1');
  });
});
