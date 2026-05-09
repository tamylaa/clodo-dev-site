import { describe, it, expect, beforeEach } from 'vitest';
import { handleDataManagementRoutes } from '../../src/workers/routes/admin-routes.mjs';
import { createMockKV } from '../helpers/mock-kv.js';

function makeRequest(path, method = 'GET', body = null) {
    const headers = new Headers();
    headers.set('Authorization', 'Bearer admin-token');
    if (body !== null) {
        headers.set('Content-Type', 'application/json');
    }
    const init = { method, headers };
    if (body !== null) init.body = JSON.stringify(body);
    return new Request(`https://example.com${path}`, init);
}

function makeTenant(env, siteId = 'tenant-a') {
    const kv = env.KV_ANALYTICS;
    return {
        siteId,
        domain: `${siteId}.example.com`,
        kvGet: (k, t) => kv.get(k, t),
        kvPut: (k, v, o) => kv.put(k, v, o),
        kvDelete: (k) => kv.delete(k),
        historyGet: async () => null,
        historyPut: async () => undefined,
        historyDelete: async () => undefined,
        historyList: async () => ({ keys: [] }),
        getSiteUrl: () => `https://${siteId}.example.com`,
    };
}

function makeEnv() {
    const kv = createMockKV();
    const inserted = [];
    const tableCounts = {
        lead_sources: 2,
        audit_leads: 1,
        agent_api_keys: 0,
    };

    const queryRows = [
        {
            id: 'dec-1',
            ts: '2026-05-06T00:00:00.000Z',
            source: 'enrichment_emit',
            allowed: 1,
            enforcement: 'passed',
            mode: 'observe',
            reason: null,
            actor_tenant_id: 'tenant-a',
            target_tenant_id: 'tenant-a',
            authority_mode: 'system_autonomous',
            policy_version: 'tenant-isolation-v1',
            consent_mode: 'inherit_tenant_policy',
            errors: '[]',
        },
    ];

    const summaryRows = [
        { enforcement: 'passed', source: 'enrichment_emit', cnt: 8 },
        { enforcement: 'observed_violation', source: 'tracking_ingress', cnt: 2 },
    ];

    const DB = {
        prepare(sql) {
            const tableMatch = sql.match(/FROM\s+(lead_sources|audit_leads|agent_api_keys)/i);
            const updateMatch = sql.match(/UPDATE\s+(lead_sources|audit_leads|agent_api_keys)/i);
            const countTable = tableMatch?.[1]?.toLowerCase();
            const updateTable = updateMatch?.[1]?.toLowerCase();

            return {
                async first() {
                    if (countTable) {
                        return { cnt: tableCounts[countTable] || 0 };
                    }
                    return null;
                },
                bind(...params) {
                    return {
                        async all() {
                            if (sql.includes('GROUP BY enforcement, source')) {
                                return { results: summaryRows };
                            }
                            if (sql.includes('FROM governance_decisions')) {
                                return { results: queryRows };
                            }
                            return { results: [] };
                        },
                        async run() {
                            if (sql.includes('INSERT OR IGNORE INTO governance_decisions')) {
                                inserted.push(params);
                            }
                            if (updateTable) {
                                tableCounts[updateTable] = 0;
                            }
                            return { success: true, meta: { changes: 1 } };
                        },
                    };
                },
            };
        },
        __inserted: inserted,
    };

    return {
        KV_ANALYTICS: kv,
        DB,
    };
}

describe('admin governance routes', () => {
    let env;
    let tenant;

    beforeEach(() => {
        env = makeEnv();
        tenant = makeTenant(env, 'tenant-a');
    });

    it('GET /admin/governance/decisions returns decision stream', async () => {
        const req = makeRequest('/admin/governance/decisions?limit=20');
        const res = await handleDataManagementRoutes(req, env, () => true, tenant);
        const json = await res.json();

        expect(res.status).toBe(200);
        expect(json.ok).toBe(true);
        expect(json.count).toBe(1);
        expect(json.filters.actorTenantId).toBe('tenant-a');
        expect(json.decisions[0].decisionId).toBe('dec-1');
    });

    it('GET /admin/governance/slo returns rates summary', async () => {
        const req = makeRequest('/admin/governance/slo?since=2026-05-01&until=2026-05-06');
        const res = await handleDataManagementRoutes(req, env, () => true, tenant);
        const json = await res.json();

        expect(res.status).toBe(200);
        expect(json.ok).toBe(true);
        expect(json.totals.total).toBe(10);
        expect(json.rates.passRatePct).toBe(80);
        expect(json.rates.observedViolationRatePct).toBe(20);
    });

    it('GET /admin/governance/lineage requires decisionId', async () => {
        const req = makeRequest('/admin/governance/lineage');
        const res = await handleDataManagementRoutes(req, env, () => true, tenant);
        const json = await res.json();

        expect(res.status).toBe(400);
        expect(json.ok).toBe(false);
        expect(json.error).toContain('decisionId is required');
    });

    it('GET /admin/governance/lineage returns decision + event timeline', async () => {
        await env.KV_ANALYTICS.put(
            'tenant-a:evt:evt-1',
            JSON.stringify({
                id: 'evt-1',
                event: 'outbound.prospect_enriched',
                source: 'visibility-analytics',
                timestamp: '2026-05-06T00:00:01.000Z',
                plgStage: 'acquisition',
                provenance: {
                    decisionId: 'dec-1',
                    authorityHash: 'authority:abc123',
                    actionType: 'outbound.prospect_enriched',
                },
                identity: { email: null, shop: null },
            })
        );
        await env.KV_ANALYTICS.put(
            `tenant-a:platform:evt:000000000000001:000001:evt-1`,
            '',
            {
                metadata: {
                    id: 'evt-1',
                    event: 'outbound.prospect_enriched',
                    source: 'visibility-analytics',
                    timestamp: '2026-05-06T00:00:01.000Z',
                    plgStage: 'acquisition',
                    decisionId: 'dec-1',
                    actionType: 'outbound.prospect_enriched',
                    authorityHash: 'authority:abc123',
                    identity: { email: null, shop: null },
                },
            }
        );

        const req = makeRequest('/admin/governance/lineage?decisionId=dec-1');
        const res = await handleDataManagementRoutes(req, env, () => true, tenant);
        const json = await res.json();

        expect(res.status).toBe(200);
        expect(json.ok).toBe(true);
        expect(json.decisionId).toBe('dec-1');
        expect(json.decisionsCount).toBe(1);
        expect(json.eventsCount).toBe(1);
        expect(Array.isArray(json.timeline)).toBe(true);
        expect(json.timeline.some((t) => t.kind === 'governance_decision')).toBe(true);
        expect(json.timeline.some((t) => t.kind === 'platform_event')).toBe(true);
    });

    it('POST /admin/governance/backfill-decision-ids patches missing IDs and writes D1', async () => {
        const today = new Date().toISOString().slice(0, 10);
        await env.KV_ANALYTICS.put(
            `gov:decisions:${today}`,
            JSON.stringify([
                {
                    ts: '2026-05-06T00:00:00.000Z',
                    source: 'tracking_ingress',
                    allowed: true,
                    enforcement: 'observed_violation',
                    mode: 'observe',
                    reason: 'no_authority_context',
                    errors: ['no_authority_context'],
                },
            ])
        );

        const req = makeRequest('/admin/governance/backfill-decision-ids', 'POST', {
            daysBack: 1,
        });
        const res = await handleDataManagementRoutes(req, env, () => true, tenant);
        const json = await res.json();

        expect(res.status).toBe(200);
        expect(json.ok).toBe(true);
        expect(json.patchedRecords).toBe(1);

        const updated = await env.KV_ANALYTICS.get(`gov:decisions:${today}`, 'json');
        expect(updated[0].decisionId).toBeTruthy();
        expect(env.DB.__inserted.length).toBeGreaterThan(0);
    });

    it('GET /admin/governance/tenant-migration-status reports nullable tenant rows', async () => {
        const req = makeRequest('/admin/governance/tenant-migration-status');
        const res = await handleDataManagementRoutes(req, env, () => true, tenant);
        const json = await res.json();

        expect(res.status).toBe(200);
        expect(json.ok).toBe(true);
        expect(json.total).toBe(3);
        expect(json.tables.lead_sources).toBe(2);
        expect(json.tables.audit_leads).toBe(1);
    });

    it('POST /admin/governance/tenant-migration-backfill performs scoped backfill', async () => {
        const req = makeRequest('/admin/governance/tenant-migration-backfill', 'POST', {
            dryRun: false,
        });
        const res = await handleDataManagementRoutes(req, env, () => true, tenant);
        const json = await res.json();

        expect(res.status).toBe(200);
        expect(json.ok).toBe(true);
        expect(json.siteId).toBe('tenant-a');
        expect(json.totalUpdated).toBe(3);

        const statusReq = makeRequest('/admin/governance/tenant-migration-status');
        const statusRes = await handleDataManagementRoutes(statusReq, env, () => true, tenant);
        const statusJson = await statusRes.json();
        expect(statusJson.total).toBe(0);
    });
});
