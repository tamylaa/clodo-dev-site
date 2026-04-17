import { describe, it, expect } from 'vitest';
import { detectEntityAuthority } from '../../src/insights/entity-authority-detector.mjs';

function makeAudit(pages) {
    return { pages };
}

function makePage(url, schemas) {
    return { url, elements: { schemas } };
}

describe('detectEntityAuthority', () => {
    it('returns empty when no content audit is provided', () => {
        const result = detectEntityAuthority({}, {});
        expect(result).toEqual([]);
    });

    it('detects missing sameAs on Organization schema', () => {
        const audit = makeAudit([
            makePage('https://example.com/', [
                { type: 'Organization', name: 'Acme Corp', summary: '' },
            ]),
            makePage('https://example.com/about', [
                { type: 'Organization', name: 'Acme Corp', summary: '' },
            ]),
        ]);
        const result = detectEntityAuthority({}, { contentAudit: audit });
        expect(result.length).toBeGreaterThanOrEqual(1);
        const insight = result.find((r) => r.type === 'entity-authority');
        expect(insight).toBeDefined();
        expect(insight.severity).toBe('high');
        expect(insight.data.entities[0].name).toBe('Acme Corp');
        expect(insight.agentAction).toBe('generate_schema:sameAs');
    });

    it('detects inconsistent sameAs across pages for same entity', () => {
        const audit = makeAudit([
            makePage('https://example.com/', [
                {
                    type: 'Organization',
                    name: 'Acme Corp',
                    summary: '',
                    sameAs: ['https://linkedin.com/company/acme', 'https://wikipedia.org/wiki/Acme'],
                },
            ]),
            makePage('https://example.com/about', [
                {
                    type: 'Organization',
                    name: 'Acme Corp',
                    summary: '',
                    sameAs: ['https://twitter.com/acme'],
                },
            ]),
        ]);
        const result = detectEntityAuthority({}, { contentAudit: audit });
        const inconsistent = result.find(
            (r) => r.type === 'entity-authority' && r.data.examples
        );
        expect(inconsistent).toBeDefined();
        expect(inconsistent.severity).toBe('medium');
        expect(inconsistent.agentAction).toBe('normalize_entity_sameas');
    });

    it('detects sameAs with no recognised authority domains', () => {
        const audit = makeAudit([
            makePage('https://example.com/', [
                {
                    type: 'Organization',
                    name: 'Acme Corp',
                    summary: '',
                    sameAs: ['https://yelp.com/biz/acme', 'https://bbb.org/acme'],
                },
            ]),
        ]);
        const result = detectEntityAuthority({}, { contentAudit: audit });
        const weak = result.find((r) => r.type === 'entity-authority' && r.data.recognisedDomains);
        expect(weak).toBeDefined();
        expect(weak.severity).toBe('low');
    });

    it('does not flag entities with valid authoritative sameAs', () => {
        const audit = makeAudit([
            makePage('https://example.com/', [
                {
                    type: 'Organization',
                    name: 'Acme Corp',
                    summary: '',
                    sameAs: ['https://linkedin.com/company/acme', 'https://wikipedia.org/wiki/Acme_Corp'],
                },
            ]),
        ]);
        const result = detectEntityAuthority({}, { contentAudit: audit });
        // No missing-sameAs or inconsistency — only possibly weak-domain check would fire
        // but linkedin and wikipedia ARE authority domains, so nothing should fire
        const missingOrInconsistent = result.filter(
            (r) => r.agentAction === 'generate_schema:sameAs' || r.agentAction === 'normalize_entity_sameas'
        );
        expect(missingOrInconsistent).toHaveLength(0);
    });

    it('detects Person entities inside graphEntities when sameAs is missing', () => {
        const audit = makeAudit([
            makePage('https://example.com/team', [
                {
                    type: 'Graph',
                    summary: '',
                    graphEntities: [
                        { type: 'Person', name: 'Jane Doe', sameAs: null },
                    ],
                },
            ]),
            makePage('https://example.com/about', [
                {
                    type: 'Graph',
                    summary: '',
                    graphEntities: [
                        { type: 'Person', name: 'Jane Doe', sameAs: null },
                    ],
                },
            ]),
        ]);

        const result = detectEntityAuthority({}, { contentAudit: audit });
        const missing = result.find((r) => r.agentAction === 'generate_schema:sameAs');
        expect(missing).toBeDefined();
        expect(missing.severity).toBe('high');
        expect(missing.data.entities.some((e) => e.name === 'Jane Doe')).toBe(true);
    });

    it('does not create inconsistency when sameAs differs only by case/trailing slash', () => {
        const audit = makeAudit([
            makePage('https://example.com/', [
                {
                    type: 'Organization',
                    name: 'Acme Corp',
                    summary: '',
                    sameAs: ['https://LinkedIn.com/company/acme/', 'https://Wikipedia.org/wiki/Acme'],
                },
            ]),
            makePage('https://example.com/about', [
                {
                    type: 'Organization',
                    name: 'Acme Corp',
                    summary: '',
                    sameAs: ['https://linkedin.com/company/acme', 'https://wikipedia.org/wiki/Acme/'],
                },
            ]),
        ]);

        const result = detectEntityAuthority({}, { contentAudit: audit });
        const inconsistent = result.find((r) => r.agentAction === 'normalize_entity_sameas');
        expect(inconsistent).toBeUndefined();
    });

    it('ignores malformed schema entries without throwing', () => {
        const audit = makeAudit([
            makePage('https://example.com/', [
                null,
                42,
                'bad-node',
                { type: 'Organization', name: 'Acme Corp', summary: '' },
            ]),
        ]);

        expect(() => detectEntityAuthority({}, { contentAudit: audit })).not.toThrow();
    });
});
