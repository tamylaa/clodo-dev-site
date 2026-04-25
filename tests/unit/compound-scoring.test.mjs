/**
 * Tests — Compound Angle Scoring
 *
 * Tests that _computeEnrichedScore applies a multiplicative boost
 * based on the number of personalisation angles discovered:
 *   1 angle:  no boost (1.0x)
 *   2 angles: 1.15x
 *   3+ angles: 1.3x
 *
 * Also tests tech delta boost integration into scoring.
 */

import { describe, it, expect, vi } from 'vitest';

// Mock dependencies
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

const { _computeEnrichedScore } = await import('../../src/outbound/prospect-enrichment.mjs');

// ── Test Fixtures ────────────────────────────────────────────────────────

function makeAudit(overrides = {}) {
    return {
        statusCode: 200,
        score: 45, // Sweet spot (40-70 = +20 base)
        issues: [
            { issue: 'Missing meta description', severity: 'critical', category: 'SEO' },
            { issue: 'No OG tags', severity: 'warning', category: 'Social' },
        ],
        passes: [{ check: 'Has <title> tag' }],
        wordCount: 600,
        headings: { h2: 3 },
        schema: [],
        ...overrides,
    };
}

function makeContacts(overrides = {}) {
    return {
        best: 'hello@acme.io',
        emails: ['hello@acme.io'],
        pagesScanned: 2,
        ...overrides,
    };
}

function makeTopics(overrides = {}) {
    return {
        primaryTopic: 'project management',
        competitiveness: 'medium',
        missingTopics: [
            { term: 'a' }, { term: 'b' }, { term: 'c' }, { term: 'd' },
        ],
        ...overrides,
    };
}

// ═══════════════════════════════════════════════════════════════════════
// Compound Angle Multiplier
// ═══════════════════════════════════════════════════════════════════════

describe('compound angle scoring', () => {
    it('applies no multiplier with 0 or 1 angle', () => {
        const audit = makeAudit();
        const contacts = makeContacts();
        const topics = makeTopics();

        const score0 = _computeEnrichedScore(audit, contacts, topics, {}, 0, 0);
        const score1 = _computeEnrichedScore(audit, contacts, topics, {}, 1, 0);

        expect(score0).toBe(score1);
    });

    it('applies 1.15x multiplier with 2 angles', () => {
        const audit = makeAudit();
        const contacts = makeContacts();
        const topics = makeTopics();

        const baseScore = _computeEnrichedScore(audit, contacts, topics, {}, 0, 0);
        const boostedScore = _computeEnrichedScore(audit, contacts, topics, {}, 2, 0);

        expect(boostedScore).toBe(Math.round(baseScore * 1.15));
        expect(boostedScore).toBeGreaterThan(baseScore);
    });

    it('applies 1.3x multiplier with 3+ angles', () => {
        const audit = makeAudit();
        const contacts = makeContacts();
        const topics = makeTopics();

        const baseScore = _computeEnrichedScore(audit, contacts, topics, {}, 0, 0);
        const score3 = _computeEnrichedScore(audit, contacts, topics, {}, 3, 0);
        const score5 = _computeEnrichedScore(audit, contacts, topics, {}, 5, 0);

        // 1.3x multiplier, but capped at 100
        expect(score3).toBe(Math.min(100, Math.round(baseScore * 1.3)));
        // 3 angles and 5 angles get the same 1.3x multiplier (capped at 3+)
        expect(score3).toBe(score5);
    });

    it('2-angle boost is strictly between 1x and 3-angle boost', () => {
        const audit = makeAudit();
        const contacts = makeContacts();
        const topics = makeTopics();

        const base = _computeEnrichedScore(audit, contacts, topics, {}, 0, 0);
        const two = _computeEnrichedScore(audit, contacts, topics, {}, 2, 0);
        const three = _computeEnrichedScore(audit, contacts, topics, {}, 3, 0);

        expect(two).toBeGreaterThan(base);
        expect(three).toBeGreaterThan(two);
    });

    it('capped at 100 even with multiplier', () => {
        // High base audit: score > 90 would give lots of base points
        const audit = makeAudit({ statusCode: 200, score: 45, wordCount: 600, headings: { h2: 3 } });
        const contacts = makeContacts();
        // Lots of missing topics = high base
        const topics = makeTopics({ competitiveness: 'high' });

        const score = _computeEnrichedScore(audit, contacts, topics, {}, 5, 20);
        expect(score).toBeLessThanOrEqual(100);
    });
});

// ═══════════════════════════════════════════════════════════════════════
// Tech Delta Boost Integration
// ═══════════════════════════════════════════════════════════════════════

describe('tech delta boost in scoring', () => {
    it('adds techDeltaBoost points to base score', () => {
        const audit = makeAudit();
        const contacts = makeContacts();
        const topics = makeTopics();

        const base = _computeEnrichedScore(audit, contacts, topics, {}, 0, 0);
        const boosted = _computeEnrichedScore(audit, contacts, topics, {}, 0, 10);

        expect(boosted).toBe(base + 10);
    });

    it('combines tech delta boost with compound multiplier', () => {
        const audit = makeAudit();
        const contacts = makeContacts();
        const topics = makeTopics();

        const base = _computeEnrichedScore(audit, contacts, topics, {}, 0, 0);
        // Tech delta adds 10 points before multiplier
        // 3 angles applies 1.3x to (base + 10)
        const combined = _computeEnrichedScore(audit, contacts, topics, {}, 3, 10);

        expect(combined).toBe(Math.min(100, Math.round((base + 10) * 1.3)));
    });

    it('handles 0 tech delta boost (no delta detected)', () => {
        const audit = makeAudit();
        const contacts = makeContacts();
        const topics = makeTopics();

        const base = _computeEnrichedScore(audit, contacts, topics, {}, 0, 0);
        const same = _computeEnrichedScore(audit, contacts, topics, {}, 0, 0);
        expect(same).toBe(base);
    });
});

// ═══════════════════════════════════════════════════════════════════════
// Base Score Sanity
// ═══════════════════════════════════════════════════════════════════════

describe('base score components', () => {
    it('gives 0 for a prospect with nothing', () => {
        const score = _computeEnrichedScore(
            { statusCode: 500, score: 95, issues: [], passes: [], wordCount: 10, headings: {}, schema: [] },
            { best: null, emails: [], pagesScanned: 0 },
            { primaryTopic: null, competitiveness: 'low', missingTopics: [] },
            {},
            0, 0
        );
        expect(score).toBe(0);
    });

    it('sweet spot audit score (40-70) gives +20', () => {
        const low = _computeEnrichedScore(
            { statusCode: 200, score: 45, wordCount: 0, headings: {}, schema: [] },
            { best: null, emails: [], pagesScanned: 0 },
            { primaryTopic: null, competitiveness: 'low', missingTopics: [] },
            {}, 0, 0
        );
        // 15 (website) + 20 (sweet spot) = 35
        expect(low).toBe(35);
    });

    it('business email adds +20', () => {
        const withEmail = _computeEnrichedScore(
            { statusCode: 200, score: 95, wordCount: 0, headings: {}, schema: [] },
            { best: 'hello@biz.com', emails: ['hello@biz.com'], pagesScanned: 1 },
            { primaryTopic: null, competitiveness: 'low', missingTopics: [] },
            {}, 0, 0
        );
        // 15 (website) + 0 (score 95 = no bracket) + 20 (email) = 35
        expect(withEmail).toBe(35);
    });
});
