import { describe, it, expect } from 'vitest';
import {
    ensureCanonicalPayload,
    getMissingClientPayloadFields,
    buildPayloadMeta,
    PAYLOAD_SCHEMA_VERSION,
} from '../../src/visualization/cockpit/utils/payload-contracts.mjs';
import { createAnalyticsData } from '../../src/contracts/index.mjs';

describe('payload contracts', () => {
    it('fills missing canonical critical fields with safe defaults', () => {
        const { payload, missingByFamily } = ensureCanonicalPayload({ health: { score: 80 } });
        expect(payload.diagnosis).toBeNull();
        expect(payload.aiForecasts).toBeNull();
        expect(payload.ranked).toEqual([]);
        expect(payload.sessionState).toBeNull();
        expect(payload.siteHealth).toBeNull();
        expect(payload.loopProof).toBeNull();
        expect(missingByFamily).toHaveProperty('diagnosis');
        expect(missingByFamily).toHaveProperty('ranked');
        expect(missingByFamily).toHaveProperty('loopProof');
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
        expect(missing).toContain('loopProof');
    });

    it('preserves loopProof through the analytics contract', () => {
        const data = createAnalyticsData({
            loopProof: {
                loopStatus: 'learned',
                signal: { evidence: { hasOutboundStats: true } },
                dispatch: { pendingApprovals: 1, primaryPendingQueueId: 17 },
                execution: { funnel: { sent: 7, engaged: 3, converted: 1 } },
                nextMove: { owner: 'human', action: 'review_pending_approvals' },
            },
        });

        expect(data.loopProof.loopStatus).toBe('learned');
        expect(data.loopProof.signal.evidence.hasRecommendationOutcomes).toBe(false);
        expect(data.loopProof.signal.evidence.hasOutboundStats).toBe(true);
        expect(data.loopProof.dispatch.primaryPendingQueueId).toBe(17);
        expect(data.loopProof.execution.funnel.sent).toBe(7);
        expect(data.loopProof.execution.funnel.qualified).toBe(0);
        expect(data.loopProof.nextMove.action).toBe('review_pending_approvals');
    });

    it('builds payload meta with deterministic and AI provenance', () => {
        const deterministicMeta = buildPayloadMeta({ aiForecasts: null }, {});
        expect(deterministicMeta.schemaVersion).toBe(PAYLOAD_SCHEMA_VERSION);
        expect(deterministicMeta.families.diagnosis.source).toBe('deterministic');
        expect(deterministicMeta.families.loopProof.source).toBe('none');
        expect(deterministicMeta.families.aiForecasts.source).toBe('none');

        const loopMeta = buildPayloadMeta({ loopProof: { loopStatus: 'observing' } }, {});
        expect(loopMeta.families.loopProof.source).toBe('contract');

        const aiMeta = buildPayloadMeta({ aiForecasts: { situation: 'x' } }, {});
        expect(aiMeta.families.aiForecasts.source).toBe('ai-or-hybrid');

        const synthMeta = buildPayloadMeta({ aiForecasts: { synthesized: true } }, {});
        expect(synthMeta.families.aiForecasts.source).toBe('deterministic-fallback');
    });
});
