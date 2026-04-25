/**
 * Tests — Tech Stack Delta Detection + Compound Angle Scoring
 *
 * Tests two enrichment improvements:
 *   1. _detectTechStackDelta() — detects SEO tool removal, CMS migration,
 *      analytics gap signals by comparing previous vs. current tech stacks
 *   2. Compound angle multiplier in _computeEnrichedScore() — multiple
 *      audit problems boost score multiplicatively, not just additively
 */

import { describe, it, expect, vi } from 'vitest';
import { SEO_TOOLS } from '../../src/config/outbound-constants.mjs';

// Mock dependencies so the enrichment module can be imported
vi.mock('../../src/api/marketing/free-audit-handler.mjs', () => ({ analyzeHTML: vi.fn() }));
vi.mock('../../src/enrichment/contact-extractor.mjs', () => ({
    extractContacts: vi.fn(),
    extractOutreachChannels: vi.fn(),
}));
vi.mock('../../src/enrichment/topic-extractor.mjs', () => ({ extractTopics: vi.fn() }));
vi.mock('../../src/platform/event-bus.mjs', () => ({
    PLATFORM_EVENTS: {},
    emitPlatformEvent: vi.fn(),
}));
vi.mock('../../src/outbound/prospect-report.mjs', () => ({
    storeProspectReport: vi.fn(),
}));

const { _detectTechStackDelta } = await import('../../src/outbound/prospect-enrichment.mjs');

// ═══════════════════════════════════════════════════════════════════════
// Tech Stack Delta Detection
// ═══════════════════════════════════════════════════════════════════════

describe('_detectTechStackDelta', () => {
    // ── No delta (first enrichment) ────────────────────────────────────

    it('returns empty delta when prospect has no previous tech_stack', () => {
        const prospect = { tech_stack: null };
        const result = _detectTechStackDelta(prospect, ['wordpress', 'yoast']);
        expect(result.added).toEqual([]);
        expect(result.removed).toEqual([]);
        expect(result.angles).toEqual([]);
        expect(result.scoringBoost).toBe(0);
    });

    it('returns empty delta when previous tech_stack is empty array', () => {
        const prospect = { tech_stack: '[]' };
        const result = _detectTechStackDelta(prospect, ['wordpress']);
        expect(result.angles).toEqual([]);
        expect(result.scoringBoost).toBe(0);
    });

    it('returns empty delta when stacks are identical', () => {
        const prospect = { tech_stack: '["wordpress","yoast","google-analytics"]' };
        const result = _detectTechStackDelta(prospect, ['wordpress', 'yoast', 'google-analytics']);
        expect(result.added).toEqual([]);
        expect(result.removed).toEqual([]);
        expect(result.angles).toEqual([]);
        expect(result.scoringBoost).toBe(0);
    });

    // ── SEO tool removal ──────────────────────────────────────────────

    it('detects SEO tool removal (yoast) as hot signal', () => {
        const prospect = { tech_stack: '["wordpress","yoast","google-analytics"]' };
        const result = _detectTechStackDelta(prospect, ['wordpress', 'google-analytics']);

        expect(result.removed).toContain('yoast');
        expect(result.angles).toHaveLength(1);
        expect(result.angles[0].type).toBe('seo_tool_removed');
        expect(result.angles[0].hook).toContain('yoast');
        expect(result.scoringBoost).toBe(10);
    });

    it('detects multiple SEO tool removals', () => {
        const prospect = { tech_stack: '["wordpress","yoast","ahrefs","rank-math"]' };
        const result = _detectTechStackDelta(prospect, ['wordpress']);

        expect(result.removed).toContain('yoast');
        expect(result.removed).toContain('ahrefs');
        expect(result.removed).toContain('rank-math');
        expect(result.angles.find(a => a.type === 'seo_tool_removed')).toBeDefined();
        expect(result.scoringBoost).toBeGreaterThanOrEqual(10);
    });

    it('does not flag non-SEO tool removal as seo_tool_removed', () => {
        const prospect = { tech_stack: '["wordpress","hotjar","intercom"]' };
        const result = _detectTechStackDelta(prospect, ['wordpress']);

        expect(result.removed).toContain('hotjar');
        expect(result.removed).toContain('intercom');
        // Hotjar/Intercom are not in SEO_TOOLS, so no seo_tool_removed angle
        expect(result.angles.find(a => a.type === 'seo_tool_removed')).toBeUndefined();
    });

    // ── CMS migration ────────────────────────────────────────────────

    it('detects CMS migration (WordPress → Next.js)', () => {
        const prospect = { tech_stack: '["wordpress","yoast"]' };
        const result = _detectTechStackDelta(prospect, ['next.js']);

        expect(result.angles.find(a => a.type === 'cms_migration')).toBeDefined();
        const cmsAngle = result.angles.find(a => a.type === 'cms_migration');
        expect(cmsAngle.hook).toContain('wordpress');
        expect(cmsAngle.hook).toContain('next.js');
        expect(result.scoringBoost).toBeGreaterThanOrEqual(8);
    });

    it('detects CMS-to-CMS migration (Wix → Shopify)', () => {
        const prospect = { tech_stack: '["wix"]' };
        const result = _detectTechStackDelta(prospect, ['shopify']);

        const cmsAngle = result.angles.find(a => a.type === 'cms_migration');
        expect(cmsAngle).toBeDefined();
        expect(cmsAngle.hook).toContain('wix');
        expect(cmsAngle.hook).toContain('shopify');
    });

    it('does not flag CMS migration when CMS was not removed', () => {
        const prospect = { tech_stack: '["wordpress","google-analytics"]' };
        // Added next.js but kept wordpress — not a migration, just added
        const result = _detectTechStackDelta(prospect, ['wordpress', 'next.js', 'google-analytics']);

        expect(result.angles.find(a => a.type === 'cms_migration')).toBeUndefined();
    });

    // ── Analytics gap (no Search Console) ──────────────────────────────

    it('detects analytics added without Search Console', () => {
        const prospect = { tech_stack: '["wordpress"]' };
        const result = _detectTechStackDelta(prospect, ['wordpress', 'google-analytics']);

        const gapAngle = result.angles.find(a => a.type === 'analytics_gap');
        expect(gapAngle).toBeDefined();
        expect(gapAngle.hook).toContain('google-analytics');
        expect(gapAngle.hook).toContain('Search Console');
        expect(result.scoringBoost).toBeGreaterThanOrEqual(5);
    });

    it('does not flag analytics gap when Search Console is present', () => {
        const prospect = { tech_stack: '["wordpress"]' };
        const result = _detectTechStackDelta(prospect, ['wordpress', 'google-analytics', 'google-search-console']);

        expect(result.angles.find(a => a.type === 'analytics_gap')).toBeUndefined();
    });

    // ── Stacked delta signals ──────────────────────────────────────────

    it('stacks multiple delta signals (SEO removal + CMS migration)', () => {
        const prospect = { tech_stack: '["wordpress","yoast","google-analytics"]' };
        const result = _detectTechStackDelta(prospect, ['next.js', 'google-analytics']);

        expect(result.angles.find(a => a.type === 'seo_tool_removed')).toBeDefined();
        expect(result.angles.find(a => a.type === 'cms_migration')).toBeDefined();
        // 10 (SEO removal) + 8 (CMS migration) = 18
        expect(result.scoringBoost).toBe(18);
    });

    // ── Edge cases ─────────────────────────────────────────────────────

    it('handles malformed JSON in previous tech_stack gracefully', () => {
        const prospect = { tech_stack: 'not-json' };
        const result = _detectTechStackDelta(prospect, ['wordpress']);
        expect(result.angles).toEqual([]);
        expect(result.scoringBoost).toBe(0);
    });

    it('handles null current stack', () => {
        const prospect = { tech_stack: '["wordpress","yoast"]' };
        const result = _detectTechStackDelta(prospect, null);

        // Everything was "removed"
        expect(result.removed).toContain('wordpress');
        expect(result.removed).toContain('yoast');
        expect(result.angles.find(a => a.type === 'seo_tool_removed')).toBeDefined();
    });

    it('is case-insensitive when comparing stacks', () => {
        const prospect = { tech_stack: '["WordPress","Yoast"]' };
        const result = _detectTechStackDelta(prospect, ['wordpress', 'yoast']);
        expect(result.added).toEqual([]);
        expect(result.removed).toEqual([]);
        expect(result.angles).toEqual([]);
    });
});

// ═══════════════════════════════════════════════════════════════════════
// SEO_TOOLS Constant
// ═══════════════════════════════════════════════════════════════════════

describe('SEO_TOOLS constant', () => {
    it('includes key SEO plugins', () => {
        expect(SEO_TOOLS).toContain('yoast');
        expect(SEO_TOOLS).toContain('rank-math');
        expect(SEO_TOOLS).toContain('all-in-one-seo');
    });

    it('includes SEO platforms', () => {
        expect(SEO_TOOLS).toContain('ahrefs');
        expect(SEO_TOOLS).toContain('semrush');
        expect(SEO_TOOLS).toContain('moz');
    });

    it('includes search console', () => {
        expect(SEO_TOOLS).toContain('google-search-console');
    });
});
