import { describe, expect, it, vi } from 'vitest';
import {
    GovernanceClient,
    mapGovernanceDecisionToLocalLog,
} from '../../src/governance/governance-client.mjs';

describe('GovernanceClient', () => {
    it('prefers the service binding when available', async () => {
        const fetch = vi.fn(async () =>
            new Response(JSON.stringify({ ok: true, data: { decisionId: 'dec-1', allowed: true } }), {
                status: 200,
                headers: { 'Content-Type': 'application/json' },
            })
        );
        const client = new GovernanceClient({
            GOVERNANCE: { fetch },
            INTERNAL_SECRET: 'secret',
        });

        const result = await client.requestOutboundDecision({ scope: 'outbound', actionType: 'x' });
        expect(result.decisionId).toBe('dec-1');
        expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('maps remote decisions into the local decision log shape', () => {
        const result = mapGovernanceDecisionToLocalLog(
            {
                decisionId: 'dec-2',
                allowed: true,
                enforcement: 'observe',
                validation: [],
            },
            { actorTenantId: 'a', targetTenantId: 'a', policyVersion: 'v1' }
        );

        expect(result.contract.decisionId).toBe('dec-2');
        expect(result.enforcement).toBe('passed');
    });
});