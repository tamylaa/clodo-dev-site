import { describe, it, expect } from 'vitest';
import { generateAutoFix, generateAllAutoFixes } from '../../src/insights/auto-fix-generator.mjs';

function makeInsight(agentAction, data = {}) {
    return { type: 'test', severity: 'medium', title: 'Test', agentAction, data };
}

describe('generateAutoFix', () => {
    it('returns null when insight has no agentAction', () => {
        expect(generateAutoFix({ type: 'test', data: {} })).toBeNull();
    });

    it('generates Organization JSON-LD for generate_schema:Organization', () => {
        const insight = makeInsight('generate_schema:Organization', {
            entities: [{ name: 'Acme Corp' }],
        });
        const fix = generateAutoFix(insight, { siteUrl: 'https://acme.com', orgName: 'Acme Corp' });
        expect(fix.action).toBe('generate_schema:Organization');
        expect(fix.jsonLd['@type']).toBe('Organization');
        expect(fix.jsonLd.name).toBe('Acme Corp');
        expect(fix.jsonLd.url).toBe('https://acme.com');
        expect(Array.isArray(fix.jsonLd.sameAs)).toBe(true);
    });

    it('generates sameAs patch for generate_schema:sameAs', () => {
        const insight = makeInsight('generate_schema:sameAs', {});
        const fix = generateAutoFix(insight);
        expect(fix.patch.field).toBe('sameAs');
        expect(fix.authorityTemplates.wikipedia).toContain('wikipedia.org');
    });

    it('generates FAQPage JSON-LD', () => {
        const insight = makeInsight('generate_schema:FAQPage', {
            questions: [{ question: 'What is X?', answer: 'X is Y.' }],
        });
        const fix = generateAutoFix(insight);
        expect(fix.jsonLd['@type']).toBe('FAQPage');
        expect(fix.jsonLd.mainEntity[0].name).toBe('What is X?');
    });

    it('generates pagespeed checklist for run_pagespeed_fix_sprint', () => {
        const insight = makeInsight('run_pagespeed_fix_sprint', {
            topCauses: [
                { rootCause: 'Render-blocking JS', fix: 'Defer non-critical JS', estimatedSavingsMs: 800 },
            ],
        });
        const fix = generateAutoFix(insight);
        expect(fix.checklist).toHaveLength(1);
        expect(fix.checklist[0].priority).toBe(1);
        expect(fix.checklist[0].estimatedSavingsMs).toBe(800);
    });

    it('generates vernacular content brief', () => {
        const insight = makeInsight('generate_vernacular_content_brief', {
            totalImpressions: 350,
            topVernacular: [],
            topTransliterated: [{ query: 'kya hai yeh software', impressions: 200 }],
        });
        const fix = generateAutoFix(insight);
        expect(fix.brief.totalImpressions).toBe(350);
        expect(fix.brief.recommendedPages).toHaveLength(1);
        expect(fix.brief.hreflangNote).toBeTruthy();
    });

    it('generates contradiction audit report', () => {
        const insight = makeInsight('audit_structured_data_consistency', {
            examples: [
                {
                    schemaType: 'Organization',
                    field: 'foundingDate',
                    variants: [
                        { value: '2010', pages: ['https://example.com/'] },
                        { value: '2015', pages: ['https://example.com/about'] },
                    ],
                },
            ],
        });
        const fix = generateAutoFix(insight);
        expect(fix.contradictions).toHaveLength(1);
        expect(fix.contradictions[0].recommendation).toContain('foundingDate');
    });
});

describe('generateAllAutoFixes', () => {
    it('processes all actionable insights and skips null returns', () => {
        const insights = [
            makeInsight('generate_schema:sameAs'),
            makeInsight('run_pagespeed_fix_sprint', { topCauses: [] }),
            { type: 'no-action', data: {} }, // no agentAction
        ];
        const results = generateAllAutoFixes(insights);
        expect(results).toHaveLength(2);
        expect(results[0].agentAction).toBe('generate_schema:sameAs');
    });
});
