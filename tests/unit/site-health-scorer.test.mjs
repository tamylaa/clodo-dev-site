import { describe, it, expect } from 'vitest';
import { computeSiteHealth, renderSiteHealthCard } from '../../src/visualization/cockpit/utils/site-health-scorer.mjs';

// ═══════════════════════════════════════════════════════════════════
// computeSiteHealth
// ═══════════════════════════════════════════════════════════════════

describe('computeSiteHealth', () => {
  it('returns neutral 50 when called with no inputs', () => {
    const result = computeSiteHealth();
    // CWV = 50 (null → neutral), tech = 100 (0 issues), server = 50 (null → neutral)
    // score = 50*0.5 + 100*0.3 + 50*0.2 = 25 + 30 + 10 = 65
    expect(result.score).toBe(65);
    expect(result.color).toBe('amber');
    expect(result.subscales.cwv).toBe(50);
    expect(result.subscales.tech).toBe(100);
    expect(result.subscales.server).toBe(50);
  });

  it('returns green for excellent inputs', () => {
    const result = computeSiteHealth({
      cwvScore: 95,
      criticalIssues: 0,
      highIssues: 0,
      mediumIssues: 0,
      cacheHitRate: 0.85
    });
    // CWV=95, tech=100, server=100 → 95*0.5+100*0.3+100*0.2 = 47.5+30+20 = 98
    expect(result.score).toBe(98);
    expect(result.color).toBe('green');
  });

  it('returns red for terrible inputs', () => {
    const result = computeSiteHealth({
      cwvScore: 15,
      criticalIssues: 3,
      highIssues: 5,
      mediumIssues: 10,
      cacheHitRate: 0.02
    });
    // CWV=15, tech=clamp(30-25-20, 0, 100)=0, server=round((0.02/0.8)*100)=3
    // score = 15*0.5 + 0*0.3 + 3*0.2 = 7.5+0+0.6 = 8
    expect(result.score).toBe(8);
    expect(result.color).toBe('red');
  });

  it('correctly penalizes 1 critical issue in tech subscale', () => {
    const result = computeSiteHealth({
      cwvScore: 80,
      criticalIssues: 1,
      highIssues: 0,
      mediumIssues: 0,
      cacheHitRate: 0.5
    });
    // tech = 60 (1 critical)
    expect(result.subscales.tech).toBe(60);
  });

  it('correctly penalizes 2+ critical issues in tech subscale', () => {
    const result = computeSiteHealth({
      cwvScore: 80,
      criticalIssues: 2,
      highIssues: 0,
      mediumIssues: 0,
      cacheHitRate: 0.5
    });
    // tech = 30 (2+ critical)
    expect(result.subscales.tech).toBe(30);
  });

  it('deducts 5 per high issue and 2 per medium issue', () => {
    const result = computeSiteHealth({
      cwvScore: 80,
      criticalIssues: 0,
      highIssues: 3,
      mediumIssues: 4,
      cacheHitRate: 0.5
    });
    // tech = 100 - 3*5 - 4*2 = 100 - 15 - 8 = 77
    expect(result.subscales.tech).toBe(77);
  });

  it('clamps tech subscale to 0 (no negative)', () => {
    const result = computeSiteHealth({
      cwvScore: 80,
      criticalIssues: 2,
      highIssues: 10,
      mediumIssues: 10,
      cacheHitRate: 0.5
    });
    // tech = 30 - 50 - 20 = -40 → clamped to 0
    expect(result.subscales.tech).toBe(0);
  });

  it('normalizes cache hit rate: 80%+ → 100', () => {
    const result = computeSiteHealth({ cacheHitRate: 0.95 });
    expect(result.subscales.server).toBe(100);
  });

  it('normalizes cache hit rate: linear below 80%', () => {
    const result = computeSiteHealth({ cacheHitRate: 0.4 });
    // server = round((0.4/0.8)*100) = 50
    expect(result.subscales.server).toBe(50);
  });

  it('normalizes cache hit rate: 0 → 0', () => {
    const result = computeSiteHealth({ cacheHitRate: 0 });
    expect(result.subscales.server).toBe(0);
  });

  it('clamps cwvScore to 0-100', () => {
    const result = computeSiteHealth({ cwvScore: 150 });
    expect(result.subscales.cwv).toBe(100);
    const result2 = computeSiteHealth({ cwvScore: -10 });
    expect(result2.subscales.cwv).toBe(0);
  });

  it('identifies correct dominant drag', () => {
    // CWV is weakest
    const r1 = computeSiteHealth({ cwvScore: 20, criticalIssues: 0, cacheHitRate: 0.9 });
    expect(r1.dominantDrag).toBe('cwv');

    // Tech is weakest
    const r2 = computeSiteHealth({ cwvScore: 90, criticalIssues: 3, cacheHitRate: 0.9 });
    expect(r2.dominantDrag).toBe('tech');

    // Server is weakest
    const r3 = computeSiteHealth({ cwvScore: 90, criticalIssues: 0, cacheHitRate: 0.01 });
    expect(r3.dominantDrag).toBe('server');
  });

  it('provides meaningful statusLine for each dominant drag', () => {
    const r1 = computeSiteHealth({ cwvScore: 30, criticalIssues: 0, cacheHitRate: 0.9 });
    expect(r1.statusLine).toContain('performance');

    const r2 = computeSiteHealth({ cwvScore: 90, criticalIssues: 2, highIssues: 1, cacheHitRate: 0.9 });
    expect(r2.statusLine).toContain('technical issue');

    const r3 = computeSiteHealth({ cwvScore: 90, criticalIssues: 0, cacheHitRate: 0.01 });
    expect(r3.statusLine).toContain('aching');
  });

  it('color thresholds: green >= 75, amber >= 50, red < 50', () => {
    // Force score to exactly 75: need CWV=90, tech=100, server=0
    // 90*0.5 + 100*0.3 + 0*0.2 = 45+30+0 = 75
    const green = computeSiteHealth({ cwvScore: 90, criticalIssues: 0, cacheHitRate: 0 });
    expect(green.score).toBe(75);
    expect(green.color).toBe('green');

    // Force score to 50: CWV=40, tech=100, server=0
    // 40*0.5 + 100*0.3 + 0*0.2 = 20+30+0 = 50
    const amber = computeSiteHealth({ cwvScore: 40, criticalIssues: 0, cacheHitRate: 0 });
    expect(amber.score).toBe(50);
    expect(amber.color).toBe('amber');

    // Force score to 49: CWV=38, tech=100, server=0
    // 38*0.5 + 100*0.3 + 0*0.2 = 19+30+0 = 49
    const red = computeSiteHealth({ cwvScore: 38, criticalIssues: 0, cacheHitRate: 0 });
    expect(red.score).toBe(49);
    expect(red.color).toBe('red');
  });
});

// ═══════════════════════════════════════════════════════════════════
// renderSiteHealthCard
// ═══════════════════════════════════════════════════════════════════

describe('renderSiteHealthCard', () => {
  it('returns empty string when health is null', () => {
    expect(renderSiteHealthCard(null)).toBe('');
    expect(renderSiteHealthCard(undefined)).toBe('');
  });

  it('renders the score, label, and statusLine', () => {
    const health = computeSiteHealth({
      cwvScore: 90,
      criticalIssues: 0,
      highIssues: 0,
      mediumIssues: 0,
      cacheHitRate: 0.85
    });
    const html = renderSiteHealthCard(health);
    expect(html).toContain('Site Health');
    expect(html).toContain('/100');
    expect(html).toContain(String(health.score));
    expect(html).toContain(health.statusLine);
  });

  it('renders three subscale bars (CWV, Tech, Server)', () => {
    const health = computeSiteHealth({ cwvScore: 60, criticalIssues: 1, cacheHitRate: 0.3 });
    const html = renderSiteHealthCard(health);
    expect(html).toContain('CWV');
    expect(html).toContain('Tech');
    expect(html).toContain('Server');
    expect(html).toContain('sh-bar-fill');
  });

  it('applies correct data-health-color attribute', () => {
    const green = computeSiteHealth({ cwvScore: 95, criticalIssues: 0, cacheHitRate: 0.9 });
    expect(renderSiteHealthCard(green)).toContain('data-health-color="green"');

    const red = computeSiteHealth({ cwvScore: 10, criticalIssues: 3, cacheHitRate: 0.01 });
    expect(renderSiteHealthCard(red)).toContain('data-health-color="red"');
  });

  it('includes delegated action to switch to explore/pagespeed', () => {
    const health = computeSiteHealth({ cwvScore: 80 });
    const html = renderSiteHealthCard(health);
    expect(html).toContain('data-fn="switchView"');
    expect(html).toContain('data-arg1="explore"');
    expect(html).toContain('data-arg2="pagespeed"');
  });

  it('renders bar widths matching subscale values', () => {
    const health = computeSiteHealth({ cwvScore: 70, criticalIssues: 0, cacheHitRate: 0.4 });
    const html = renderSiteHealthCard(health);
    expect(html).toContain(`width:${health.subscales.cwv}%`);
    expect(html).toContain(`width:${health.subscales.tech}%`);
    expect(html).toContain(`width:${health.subscales.server}%`);
  });

  it('renders inline drill-down panel (hidden by default)', () => {
    const health = computeSiteHealth({ cwvScore: 80 });
    const html = renderSiteHealthCard(health);
    expect(html).toContain('id="site-health-drilldown"');
    expect(html).toContain('is-hidden');
    expect(html).toContain('toggleSiteHealthPanel');
    expect(html).toContain('sh-subscale-table');
    expect(html).toContain('Core Web Vitals');
    expect(html).toContain('Technical SEO');
    expect(html).toContain('Server Performance');
  });

  it('renders expand hint arrow', () => {
    const health = computeSiteHealth({ cwvScore: 80 });
    const html = renderSiteHealthCard(health);
    expect(html).toContain('sh-expand-hint');
    expect(html).toContain('aria-expanded="false"');
  });

  it('renders "Fix this" link when ranked insights provided', () => {
    const health = computeSiteHealth({ cwvScore: 50 });
    const ranked = [
      { title: 'Fix mobile viewport issue', category: 'technical', severity: 'critical' },
      { title: 'Improve CTR on top keywords', category: 'content', severity: 'medium' }
    ];
    const html = renderSiteHealthCard(health, ranked);
    expect(html).toContain('Fix this →');
    expect(html).toContain('Fix mobile viewport issue');
  });

  it('omits "Fix this" link when no ranked insights', () => {
    const health = computeSiteHealth({ cwvScore: 80 });
    const html = renderSiteHealthCard(health, []);
    expect(html).not.toContain('Fix this →');
  });

  it('renders overall score in drill-down', () => {
    const health = computeSiteHealth({ cwvScore: 70, criticalIssues: 1, cacheHitRate: 0.5 });
    const html = renderSiteHealthCard(health);
    expect(html).toContain(`${health.score}/100`);
    expect(html).toContain('sh-drilldown-overall');
  });
});
