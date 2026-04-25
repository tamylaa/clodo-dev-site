import { describe, it, expect } from 'vitest';
import {
    ensureCanonicalPayload,
    getMissingClientPayloadFields,
    buildPayloadMeta,
    PAYLOAD_SCHEMA_VERSION,
} from '../../src/visualization/cockpit/utils/payload-contracts.mjs';

describe('payload contracts', () => {
    it('fills missing canonical critical fields with safe defaults', () => {
        const { payload, missingByFamily } = ensureCanonicalPayload({ health: { score: 80 } });
        expect(payload.diagnosis).toBeNull();
        expect(payload.aiForecasts).toBeNull();
        expect(payload.ranked).toEqual([]);
        expect(payload.sessionState).toBeNull();
        expect(payload.siteHealth).toBeNull();
        expect(missingByFamily).toHaveProperty('diagnosis');
        expect(missingByFamily).toHaveProperty('ranked');
    });

    it('reports missing client bridge fields', () => {
        const missing = getMissingClientPayloadFields({
            ranked: [],
            health: {},
            kpis: {},
            meta: {},
        });
        expect(missing).toContain('diagnosis');
        expect(missing).toContain('authContext');
        expect(missing).toContain('siteStats');
    });

    it('builds payload meta with deterministic and AI provenance', () => {
        const deterministicMeta = buildPayloadMeta({ aiForecasts: null }, {});
        expect(deterministicMeta.schemaVersion).toBe(PAYLOAD_SCHEMA_VERSION);
        expect(deterministicMeta.families.diagnosis.source).toBe('deterministic');
        expect(deterministicMeta.families.aiForecasts.source).toBe('none');

        const aiMeta = buildPayloadMeta({ aiForecasts: { situation: 'x' } }, {});
        expect(aiMeta.families.aiForecasts.source).toBe('ai-or-hybrid');

        const synthMeta = buildPayloadMeta({ aiForecasts: { synthesized: true } }, {});
        expect(synthMeta.families.aiForecasts.source).toBe('deterministic-fallback');
    });
});
