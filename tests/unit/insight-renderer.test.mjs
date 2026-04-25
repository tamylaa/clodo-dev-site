/**
 * Insight Renderer — Tests
 *
 * Validates HTML rendering of computed insights and AI recommendations.
 *
 * Key risks tested:
 * - XSS: insight.why injected raw (VULNERABILITY — should be escaped)
 * - XSS: all user-controlled fields properly escaped
 * - Null/empty insights produce empty string
 * - Per-page progress tracking math
 * - Status badge rendering for all lifecycle states
 * - Page detail cards with keywords, metrics, efforts
 * - Before/after title comparison rendering
 */

import { describe, it, expect } from 'vitest';
import {
  renderComputedInsights,
  renderPageDetailCards,
  renderAIRecommendations,
} from '../../src/visualization/shared/insight-renderer.mjs';

// ── Helpers ──────────────────────────────────────────────────────────────────

function makeRecStatusMap(entries = {}) {
  return new Map(Object.entries(entries));
}

// ── renderComputedInsights ───────────────────────────────────────────────────

describe('renderComputedInsights', () => {
  it('returns empty string for null insights', () => {
    expect(renderComputedInsights(null, new Map())).toBe('');
  });

  it('returns empty string for empty array', () => {
    expect(renderComputedInsights([], new Map())).toBe('');
  });

  it('renders a basic insight card with escaped title', () => {
    const insights = [{
      id: 'test-1',
      title: '<script>alert("xss")</script>',
      why: 'Because reasons',
      severity: 'high',
      evidence: 'Some evidence',
    }];
    const html = renderComputedInsights(insights, new Map());

    // Title MUST be escaped
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>alert');
    // Should contain the insight card
    expect(html).toContain('insight-card');
    expect(html).toContain('severity-high');
  });

  it('XSS: insight.why field is escaped (regression)', () => {
    const insights = [{
      id: 'xss-1',
      title: 'Safe Title',
      why: '<img src=x onerror="alert(1)">',
      severity: 'medium',
    }];
    const html = renderComputedInsights(insights, new Map());

    // insight.why MUST be escaped to prevent XSS
    expect(html).not.toContain('<img src=x onerror=');
    expect(html).toContain('&lt;img');
  });

  it('handles insight with no why field', () => {
    const insights = [{
      id: 'no-why',
      title: 'Test',
      severity: 'low',
    }];
    const html = renderComputedInsights(insights, new Map());
    expect(html).toContain('insight-card');
  });

  it('renders correct status badges for each lifecycle state', () => {
    const states = [
      ['generated', '🆕 New'],
      ['acted', '🔧 In Progress'],
      ['completed', '✅ Completed'],
      ['dismissed', '⏭ Dismissed'],
    ];

    for (const [status, label] of states) {
      const insights = [{ id: `status-${status}`, title: 'Test', severity: 'medium' }];
      const map = makeRecStatusMap({ [`status-${status}`]: { status } });
      const html = renderComputedInsights(insights, map);
      expect(html).toContain(label);
    }
  });

  it('renders actions list when no page details', () => {
    const insights = [{
      id: 'with-actions',
      title: 'Fix things',
      why: 'Because',
      severity: 'high',
      actions: ['Step 1', 'Step 2', 'Step 3'],
    }];
    const html = renderComputedInsights(insights, new Map());
    expect(html).toContain('Step 1');
    expect(html).toContain('Step 2');
  });

  it('limits actions to 5 items', () => {
    const insights = [{
      id: 'many-actions',
      title: 'Fix things',
      severity: 'medium',
      actions: ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'],
    }];
    const html = renderComputedInsights(insights, new Map());
    expect(html).toContain('A5');
    expect(html).not.toContain('A6');
  });

  it('escapes evidence field', () => {
    const insights = [{
      id: 'evidence-xss',
      title: 'Test',
      severity: 'low',
      evidence: '<b onmouseover="alert(1)">hover me</b>',
    }];
    const html = renderComputedInsights(insights, new Map());
    expect(html).not.toContain('<b onmouseover=');
  });

  it('renders per-page progress bar when pageDetails present', () => {
    const insights = [{
      id: 'with-pages',
      title: 'Fix pages',
      severity: 'high',
      pageDetails: [
        { url: 'https://example.com/a', path: '/a' },
        { url: 'https://example.com/b', path: '/b' },
      ],
    }];
    const map = makeRecStatusMap({
      'with-pages::page-0': { status: 'completed' },
      'with-pages::page-1': { status: 'generated' },
    });
    const html = renderComputedInsights(insights, map);
    expect(html).toContain('page-progress-bar');
    expect(html).toContain('1/2 pages completed');
  });

  it('shows "All pages done!" when all completed', () => {
    const insights = [{
      id: 'all-done',
      title: 'All fixed',
      severity: 'low',
      pageDetails: [{ url: 'https://example.com/a', path: '/a' }],
    }];
    const map = makeRecStatusMap({
      'all-done::page-0': { status: 'completed' },
    });
    const html = renderComputedInsights(insights, map);
    expect(html).toContain('All pages done!');
  });
});

// ── renderPageDetailCards ────────────────────────────────────────────────────

describe('renderPageDetailCards', () => {
  it('returns empty string for null pageDetails', () => {
    expect(renderPageDetailCards(null, 'test', new Map())).toBe('');
  });

  it('returns empty string for empty array', () => {
    expect(renderPageDetailCards([], 'test', new Map())).toBe('');
  });

  it('renders page URL as link with escaping', () => {
    const pd = [{
      url: 'https://example.com/page?q=<script>',
      path: '/page?q=<script>',
    }];
    const html = renderPageDetailCards(pd, 'test', new Map());
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script>');
  });

  it('renders metric badges for position, impressions, clicks', () => {
    const pd = [{
      url: 'https://example.com/page',
      path: '/page',
      position: 3.5,
      impressions: 1500,
      clicks: 42,
    }];
    const html = renderPageDetailCards(pd, 'test', new Map());
    expect(html).toContain('Pos 3.5');
    expect(html).toContain('1,500 imp');
    expect(html).toContain('42 clicks');
  });

  it('highlights zero clicks with critical badge', () => {
    const pd = [{
      url: 'https://example.com/page',
      clicks: 0,
    }];
    const html = renderPageDetailCards(pd, 'test', new Map());
    expect(html).toContain('metric-badge-critical');
    expect(html).toContain('0 clicks');
  });

  it('renders keyword count badge', () => {
    const pd = [{
      url: 'https://example.com/page',
      keywords: [
        { query: 'test keyword', position: 5.2, impressions: 100 },
        { query: 'another keyword', position: 8.1, impressions: 50 },
      ],
    }];
    const html = renderPageDetailCards(pd, 'test', new Map());
    expect(html).toContain('2 keywords');
  });

  it('renders projected clicks impact estimate', () => {
    const pd = [{
      url: 'https://example.com/page',
      projectedClicks: 150,
    }];
    const html = renderPageDetailCards(pd, 'test', new Map());
    expect(html).toContain('+150 clicks/mo');
  });

  it('renders effort badge', () => {
    const pd = [{
      url: 'https://example.com/page',
      effort: 'low',
      effortTime: '5 min',
    }];
    const html = renderPageDetailCards(pd, 'test', new Map());
    expect(html).toContain('effort-low');
    expect(html).toContain('5 min');
  });

  it('renders what-to-do steps', () => {
    const pd = [{
      url: 'https://example.com/page',
      whatToDo: ['Fix title', 'Add meta description', 'Optimize images'],
    }];
    const html = renderPageDetailCards(pd, 'test', new Map());
    expect(html).toContain('Fix title');
    expect(html).toContain('Add meta description');
  });

  it('escapes what-to-do steps against XSS', () => {
    const pd = [{
      url: 'https://example.com/page',
      whatToDo: ['<script>alert("xss")</script>'],
    }];
    const html = renderPageDetailCards(pd, 'test', new Map());
    expect(html).not.toContain('<script>alert');
  });

  it('renders before/after title comparison', () => {
    const pd = [{
      url: 'https://example.com/page',
      currentTitle: 'Old Title',
      suggestedTitle: 'New Better Title',
    }];
    const html = renderPageDetailCards(pd, 'test', new Map());
    expect(html).toContain('Current Title');
    expect(html).toContain('Old Title');
    expect(html).toContain('Suggested Title');
    expect(html).toContain('New Better Title');
  });

  it('renders per-page lifecycle bar for each status', () => {
    const pd = [
      { url: 'https://example.com/a' },
      { url: 'https://example.com/b' },
      { url: 'https://example.com/c' },
    ];
    const map = makeRecStatusMap({
      'test::page-0': { status: 'generated' },
      'test::page-1': { status: 'acted' },
      'test::page-2': { status: 'completed' },
    });
    const html = renderPageDetailCards(pd, 'test', map);

    expect(html).toContain('Start Working');      // generated
    expect(html).toContain('Mark Done');           // acted
    expect(html).toContain('impact will be measured'); // completed
  });
});

// ── renderAIRecommendations ──────────────────────────────────────────────────

describe('renderAIRecommendations', () => {
  it('returns empty string for null', () => {
    expect(renderAIRecommendations(null, new Map())).toBe('');
  });

  it('returns empty string for empty array', () => {
    expect(renderAIRecommendations([], new Map())).toBe('');
  });

  it('escapes recommendation description (unlike renderComputedInsights.why)', () => {
    const recs = [{
      id: 'xss-rec',
      title: 'Safe Title',
      description: '<script>alert("xss")</script>',
      priority: 'high',
    }];
    const html = renderAIRecommendations(recs, new Map());

    // AI recommendations properly escape description
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('&lt;script&gt;');
  });

  it('escapes title', () => {
    const recs = [{
      id: 'xss-title',
      title: '<img src=x onerror=alert(1)>',
      priority: 'medium',
    }];
    const html = renderAIRecommendations(recs, new Map());
    expect(html).not.toContain('<img src=x');
  });

  it('renders specific change callout', () => {
    const recs = [{
      id: 'specific',
      title: 'Fix title tag',
      specificChange: 'Change title from "Home" to "Best SEO Tools 2026"',
      priority: 'high',
    }];
    const html = renderAIRecommendations(recs, new Map());
    expect(html).toContain('Specific change');
    expect(html).toContain('Change title from');
  });

  it('escapes specific change against XSS', () => {
    const recs = [{
      id: 'xss-change',
      title: 'Fix',
      specificChange: '<svg onload="alert(1)">',
      priority: 'medium',
    }];
    const html = renderAIRecommendations(recs, new Map());
    expect(html).not.toContain('<svg onload=');
  });

  it('renders implementation steps when no page details', () => {
    const recs = [{
      id: 'steps',
      title: 'Improve performance',
      priority: 'medium',
      implementation_steps: ['Step 1', 'Step 2', 'Step 3', 'Step 4', 'Step 5'],
    }];
    const html = renderAIRecommendations(recs, new Map());
    expect(html).toContain('Step 1');
    expect(html).toContain('Step 4');
    expect(html).not.toContain('Step 5'); // limited to 4
  });

  it('renders projected impact metrics', () => {
    const recs = [{
      id: 'impact',
      title: 'Boost CTR',
      priority: 'high',
      projectedImpact: {
        metric: 'CTR',
        currentValue: 2.5,
        projectedValue: 5.0,
      },
      complexity: 'low',
      timeToImplement: '10 min',
    }];
    const html = renderAIRecommendations(recs, new Map());
    expect(html).toContain('CTR');
    expect(html).toContain('2.5');
    expect(html).toContain('5');
  });

  it('renders progress notes with escaped content', () => {
    const recs = [{ id: 'notes', title: 'Test', priority: 'low' }];
    const map = makeRecStatusMap({
      notes: {
        status: 'acted',
        progressNotes: [
          { timestamp: '2026-01-15T10:00:00Z', note: '<b>bold XSS</b>' },
        ],
      },
    });
    const html = renderAIRecommendations(recs, map);
    expect(html).toContain('Progress Notes');
    expect(html).not.toContain('<b>bold XSS');
  });

  it('maps priority to severity class correctly', () => {
    const priorities = ['critical', 'high', 'medium', 'low'];
    for (const p of priorities) {
      const recs = [{ id: `p-${p}`, title: 'T', priority: p }];
      const html = renderAIRecommendations(recs, new Map());
      expect(html).toContain(`severity-${p}`);
    }
  });
});
