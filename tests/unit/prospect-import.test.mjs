import { describe, it, expect, vi } from 'vitest';
import { importManualProspects, _parseCsvProspects } from '../../src/outbound/prospect-import.mjs';

function createEnv(existingDomains = []) {
    const inserted = [];
    return {
        DB: {
            prepare: vi.fn((sql) => ({
                bind: vi.fn(function (...params) {
                    this._params = params;
                    return this;
                }),
                all: vi.fn(async function () {
                    if (/SELECT domain FROM lead_sources/.test(sql)) {
                        const filtered = existingDomains.map((domain) => ({ domain }));
                        return { results: filtered };
                    }
                    return { results: [] };
                }),
                run: vi.fn(async function () {
                    inserted.push(this._params);
                    return { meta: { changes: 1 } };
                }),
            })),
        },
        _inserted: inserted,
    };
}

describe('_parseCsvProspects', () => {
    it('parses csv rows with headers', () => {
        const rows = _parseCsvProspects('domain,company_name\nacme.io,Acme\nexample.com,Example');
        expect(rows).toHaveLength(2);
        expect(rows[0].domain).toBe('acme.io');
        expect(rows[1].company_name).toBe('Example');
    });
});

describe('importManualProspects', () => {
    it('imports valid JSON prospects', async () => {
        const env = createEnv();
        const result = await importManualProspects(env, {
            prospects: [{ domain: 'acme.io', company_name: 'Acme', contact_email: 'owner@acme.io' }],
        });

        expect(result.ok).toBe(true);
        expect(result.total).toBe(1);
        expect(result.imported).toBe(1);
        expect(env._inserted.length).toBe(1);
    });

    it('supports dry-run without inserts', async () => {
        const env = createEnv();
        const result = await importManualProspects(env, {
            dryRun: true,
            prospects: [{ domain: 'dryrun.io', company_name: 'Dry Run' }],
        });

        expect(result.ok).toBe(true);
        expect(result.skipped).toBe(1);
        expect(result.imported).toBe(0);
        expect(env._inserted.length).toBe(0);
    });

    it('dedupes existing domains', async () => {
        const env = createEnv(['known.io']);
        const result = await importManualProspects(env, {
            prospects: [{ domain: 'known.io', company_name: 'Known' }],
        });

        expect(result.duplicates).toBe(1);
        expect(result.imported).toBe(0);
    });

    it('fails strict mode on invalid row', async () => {
        const env = createEnv();
        const result = await importManualProspects(env, {
            strict: true,
            prospects: [{ company_name: 'No Domain' }],
        });

        expect(result.ok).toBe(false);
        expect(result.invalid).toBe(1);
        expect(result.errors[0]).toContain('invalid or missing domain');
    });
});
