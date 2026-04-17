import { describe, it, expect } from 'vitest';
import { detectFactualContradictions } from '../../src/insights/factual-contradiction-detector.mjs';

function makeAudit(pages) {
    return { pages };
}

function makePage(url, schemas) {
    return { url, elements: { schemas } };
}

describe('detectFactualContradictions', () => {
    it('returns empty when no content audit provided', () => {
        const result = detectFactualContradictions({}, {});
        expect(result).toEqual([]);
    });

    it('returns empty when all Organization fields are consistent', () => {
        const audit = makeAudit([
            makePage('https://example.com/', [
                { type: 'Organization', summary: '', foundingDate: '2010', legalName: 'Acme Corp' },
            ]),
            makePage('https://example.com/about', [
                { type: 'Organization', summary: '', foundingDate: '2010', legalName: 'Acme Corp' },
            ]),
        ]);
        const result = detectFactualContradictions({}, { contentAudit: audit });
        expect(result).toHaveLength(0);
    });

    it('detects contradicting founding year for same Organization type', () => {
        const audit = makeAudit([
            makePage('https://example.com/', [
                { type: 'Organization', summary: '', foundingDate: '2010' },
            ]),
            makePage('https://example.com/about', [
                { type: 'Organization', summary: '', foundingDate: '2015' },
            ]),
        ]);
        const result = detectFactualContradictions({}, { contentAudit: audit });
        expect(result).toHaveLength(1);
        expect(result[0].type).toBe('factual-contradiction');
        expect(result[0].severity).toBe('medium');
        expect(result[0].data.examples[0].field).toBe('foundingDate');
        expect(result[0].data.examples[0].variantCount).toBe(2);
        expect(result[0].agentAction).toBe('audit_structured_data_consistency');
    });

    it('escalates to high severity when 3+ variants exist', () => {
        const audit = makeAudit([
            makePage('https://example.com/p1', [
                { type: 'Organization', summary: '', foundingDate: '2010' },
            ]),
            makePage('https://example.com/p2', [
                { type: 'Organization', summary: '', foundingDate: '2012' },
            ]),
            makePage('https://example.com/p3', [
                { type: 'Organization', summary: '', foundingDate: '2015' },
            ]),
        ]);
        const result = detectFactualContradictions({}, { contentAudit: audit });
        expect(result[0].severity).toBe('high');
        expect(result[0].data.examples[0].variantCount).toBe(3);
    });

    it('detects contradictions inside graphEntities for Person.jobTitle', () => {
        const audit = makeAudit([
            makePage('https://example.com/team/jane', [
                {
                    type: 'Graph',
                    summary: '',
                    graphEntities: [{ type: 'Person', jobTitle: 'Founder' }],
                },
            ]),
            makePage('https://example.com/about', [
                {
                    type: 'Graph',
                    summary: '',
                    graphEntities: [{ type: 'Person', jobTitle: 'CEO' }],
                },
            ]),
        ]);

        const result = detectFactualContradictions({}, { contentAudit: audit });
        expect(result).toHaveLength(1);
        expect(result[0].data.examples.some((e) => e.schemaType === 'Person' && e.field === 'jobTitle')).toBe(true);
    });

    it('detects contradictions for LocalBusiness fields', () => {
        const audit = makeAudit([
            makePage('https://example.com/store-a', [
                { type: 'LocalBusiness', summary: '', priceRange: '$$', telephone: '+1 (555) 101-2020' },
            ]),
            makePage('https://example.com/store-b', [
                { type: 'LocalBusiness', summary: '', priceRange: '$$$', telephone: '+1 (555) 999-2020' },
            ]),
        ]);

        const result = detectFactualContradictions({}, { contentAudit: audit });
        expect(result).toHaveLength(1);
        expect(result[0].data.examples.some((e) => e.schemaType === 'LocalBusiness' && e.field === 'priceRange')).toBe(true);
    });

    it('ignores malformed schema entries without throwing', () => {
        const audit = makeAudit([
            makePage('https://example.com/', [
                null,
                'bad',
                7,
                { type: 'Organization', summary: '', foundingDate: '2010' },
                {
                    type: 'Graph',
                    summary: '',
                    graphEntities: [null, 'x', { type: 'Organization', foundingDate: '2012' }],
                },
            ]),
        ]);

        expect(() => detectFactualContradictions({}, { contentAudit: audit })).not.toThrow();
    });
});
