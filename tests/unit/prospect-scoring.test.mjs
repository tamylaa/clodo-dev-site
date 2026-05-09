import { describe, it, expect } from 'vitest';
import {
    SCORING_MODEL_VERSION,
    scoreDiscoveryProspect,
    scoreEnrichedProspect,
    mergeScoringIntoRawData,
} from '../../src/outbound/prospect-scoring.mjs';

describe('scoreDiscoveryProspect', () => {
    it('returns explainable scorecard for discovery prospect', () => {
        const scorecard = scoreDiscoveryProspect({
            domain: 'acme.io',
            company_name: 'Acme SaaS',
            description: 'SEO content platform with a large blog',
            industry: 'SaaS',
            employee_range: '11-50',
            contact_email: 'founder@acme.io',
            source_url: 'https://producthunt.com/posts/acme',
            tech_stack: 'wordpress, ga4',
        });

        expect(scorecard.modelVersion).toBe(SCORING_MODEL_VERSION);
        expect(scorecard.stage).toBe('discovery');
        expect(scorecard.score).toBeGreaterThanOrEqual(60);
        expect(scorecard.components.length).toBeGreaterThan(4);
        expect(scorecard.components.some((c) => c.id === 'business_email' && c.hit)).toBe(true);
    });

    it('blocks known non-prospect domains', () => {
        const scorecard = scoreDiscoveryProspect({
            domain: 'google.com',
            company_name: 'Google',
        });

        expect(scorecard.components.find((c) => c.id === 'has_website')?.hit).toBe(false);
        expect(scorecard.score).toBe(0);
    });
});

describe('scoreEnrichedProspect', () => {
    it('applies angle multiplier and yields bounded score', () => {
        const scorecard = scoreEnrichedProspect({
            audit: {
                statusCode: 200,
                score: 55,
                wordCount: 900,
                schema: ['Organization'],
                headings: { h2: 3 },
            },
            contacts: {
                best: 'hello@acme.io',
                pagesScanned: 3,
            },
            topics: {
                primaryTopic: 'technical seo',
                competitiveness: 'high',
                missingTopics: [{ term: 'a' }, { term: 'b' }, { term: 'c' }, { term: 'd' }],
            },
            angleCount: 3,
            techDeltaBoost: 4,
        });

        expect(scorecard.stage).toBe('enrichment');
        expect(scorecard.angleMultiplier).toBe(1.3);
        expect(scorecard.score).toBeLessThanOrEqual(100);
        expect(scorecard.score).toBeGreaterThan(40);
    });
});

describe('mergeScoringIntoRawData', () => {
    it('merges scoring metadata into existing raw_data', () => {
        const scorecard = scoreDiscoveryProspect({ domain: 'merge.test', description: 'blog content' });
        const merged = mergeScoringIntoRawData('{"foo":"bar"}', scorecard, 2048);
        const parsed = JSON.parse(merged);

        expect(parsed.foo).toBe('bar');
        expect(parsed.scoring.modelVersion).toBe(SCORING_MODEL_VERSION);
        expect(parsed.scoring.score).toBe(scorecard.score);
    });
});
