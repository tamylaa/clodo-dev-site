import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('../../src/workers/session.mjs', () => ({
    getSessionUser: vi.fn(),
}));

vi.mock('../../src/render/shared/auth-gate-entry.mjs', () => ({
    serveAuthGatePage: vi.fn(() => new Response('auth gate', { status: 302 })),
}));

vi.mock('../../src/platform/logger.mjs', () => ({
    createLogger: () => ({
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
    }),
}));

vi.mock('../../src/config/service-names.mjs', () => ({
    SERVICE_NAMES: { CORE: 'core' },
}));

vi.mock('../../src/workers/middleware.mjs', () => ({
    checkRateLimit: vi.fn(),
}));

vi.mock('../../src/outbound/outbound-funnel-query.mjs', () => ({
    getOutboundSummary: vi.fn(),
    activateOutbound: vi.fn(),
    pauseOutbound: vi.fn(),
    setDiscoveryMode: vi.fn(),
    setRequireApproval: vi.fn(),
    getPendingApprovals: vi.fn(),
    approveQueuedProspect: vi.fn(),
    overrideQueuedProspect: vi.fn(),
    rejectQueuedProspect: vi.fn(),
    escalateQueuedProspect: vi.fn(),
    setQueuedProspectContext: vi.fn(),
    editQueuedProspectDetails: vi.fn(),
    recordGlobalOverrideDecision: vi.fn(),
    recordGlobalEscalationRequest: vi.fn(),
    recordGlobalIrrelevantMark: vi.fn(),
    saveGlobalOutboundContext: vi.fn(),
    saveGlobalOutboundEditDetails: vi.fn(),
    markApprovalEmitted: vi.fn(),
}));

function makeDb() {
    return {
        prepare: vi.fn(() => ({
            bind: vi.fn(() => ({
                run: vi.fn(async () => ({ success: true })),
                all: vi.fn(async () => ({ results: [] })),
            })),
        })),
    };
}

function makeDbWithUsageRows(rows = []) {
    return {
        prepare: vi.fn((sql) => ({
            bind: vi.fn(() => ({
                run: vi.fn(async () => ({ success: true })),
                all: vi.fn(async () => {
                    if (String(sql).includes('FROM outbound_control_events')) {
                        return { results: rows };
                    }
                    return { results: [] };
                }),
            })),
        })),
    };
}

function makeAcquireFreeDataDb(overrides = {}) {
    const calls = [];
    const values = {
        acquired: 500,
        pool_total: 1600,
        pool_available: 1100,
        total_claimed: 500,
        high_intent: 170,
        reachable: 490,
        current_30d: 475,
        engaged: 45,
        converted: 12,
        ...overrides,
    };

    const db = {
        calls,
        prepare: vi.fn((sql) => ({
            bind: vi.fn((...args) => {
                calls.push({ sql: String(sql), args });
                return {
                    run: vi.fn(async () => {
                        if (String(sql).includes('INSERT OR IGNORE INTO lead_claims')) {
                            return { meta: { changes: values.acquired } };
                        }
                        return { success: true, meta: { changes: 1 } };
                    }),
                    all: vi.fn(async () => ({ results: [] })),
                    first: vi.fn(async () => {
                        if (String(sql).includes('COUNT(*) AS pool_total')) {
                            return {
                                pool_total: values.pool_total,
                                pool_available: values.pool_available,
                            };
                        }
                        if (String(sql).includes('COUNT(*) AS total_claimed')) {
                            return {
                                total_claimed: values.total_claimed,
                                high_intent: values.high_intent,
                                reachable: values.reachable,
                                current_30d: values.current_30d,
                                engaged: values.engaged,
                                converted: values.converted,
                            };
                        }
                        return null;
                    }),
                };
            }),
        })),
    };

    return db;
}

describe('outbound control semantic handlers', () => {
    beforeEach(async () => {
        const { getSessionUser } = await import('../../src/workers/session.mjs');
        const { checkRateLimit } = await import('../../src/workers/middleware.mjs');
        getSessionUser.mockReset();
        getSessionUser.mockResolvedValue({ email: 'owner@example.com' });
        checkRateLimit.mockReset();
        checkRateLimit.mockResolvedValue({ allowed: true });

        const outbound = await import('../../src/outbound/outbound-funnel-query.mjs');
        outbound.approveQueuedProspect.mockReset();
        outbound.overrideQueuedProspect.mockReset();
        outbound.rejectQueuedProspect.mockReset();
        outbound.escalateQueuedProspect.mockReset();
        outbound.setQueuedProspectContext.mockReset();
        outbound.editQueuedProspectDetails.mockReset();
        outbound.recordGlobalOverrideDecision.mockReset();
        outbound.recordGlobalEscalationRequest.mockReset();
        outbound.recordGlobalIrrelevantMark.mockReset();
        outbound.saveGlobalOutboundContext.mockReset();
        outbound.saveGlobalOutboundEditDetails.mockReset();
        outbound.markApprovalEmitted.mockReset();
        outbound.approveQueuedProspect.mockResolvedValue(null);
        outbound.overrideQueuedProspect.mockResolvedValue(null);
        outbound.rejectQueuedProspect.mockResolvedValue(false);
        outbound.escalateQueuedProspect.mockResolvedValue(false);
        outbound.setQueuedProspectContext.mockResolvedValue(false);
        outbound.editQueuedProspectDetails.mockResolvedValue(false);
        outbound.recordGlobalOverrideDecision.mockResolvedValue(true);
        outbound.recordGlobalEscalationRequest.mockResolvedValue(true);
        outbound.recordGlobalIrrelevantMark.mockResolvedValue(true);
        outbound.saveGlobalOutboundContext.mockResolvedValue(true);
        outbound.saveGlobalOutboundEditDetails.mockResolvedValue(true);
    });

    it('saves context for add-context control', async () => {
        const { handleAddOutboundContext } = await import('../../src/api/user-outbound-handler.mjs');
        const outbound = await import('../../src/outbound/outbound-funnel-query.mjs');
        outbound.setQueuedProspectContext.mockResolvedValue(true);
        const env = { DB: makeDb() };

        const res = await handleAddOutboundContext(
            new Request('https://example.com/my/outbound/context', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ queue_id: 14, context: 'High-priority partner account' }),
            }),
            env,
            { siteId: 'default' },
        );

        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.mutated).toBe(true);
        expect(outbound.setQueuedProspectContext).toHaveBeenCalled();
    });

    it('returns 400 when add-context body is empty', async () => {
        const { handleAddOutboundContext } = await import('../../src/api/user-outbound-handler.mjs');
        const env = { DB: makeDb() };

        const res = await handleAddOutboundContext(
            new Request('https://example.com/my/outbound/context', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ context: '   ' }),
            }),
            env,
            { siteId: 'default' },
        );

        expect(res.status).toBe(400);
    });

    it('approves queue item via override when queue_id is provided', async () => {
        const { handleOverrideDecision } = await import('../../src/api/user-outbound-handler.mjs');
        const outbound = await import('../../src/outbound/outbound-funnel-query.mjs');
        outbound.overrideQueuedProspect.mockResolvedValue({ id: 42, site_id: 'default' });

        const env = { DB: makeDb() };

        const res = await handleOverrideDecision(
            new Request('https://example.com/my/outbound/override', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ queue_id: 7, reason: 'manual override' }),
            }),
            env,
            { siteId: 'default' },
        );

        expect(outbound.overrideQueuedProspect).toHaveBeenCalled();
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.approved_id).toBe(42);
        expect(body.mutated).toBe(true);
    });

    it('rejects queue item for mark-irrelevant when queue_id is provided', async () => {
        const { handleMarkOutboundIrrelevant } = await import('../../src/api/user-outbound-handler.mjs');
        const outbound = await import('../../src/outbound/outbound-funnel-query.mjs');
        outbound.rejectQueuedProspect.mockResolvedValue(true);

        const env = { DB: makeDb() };

        const res = await handleMarkOutboundIrrelevant(
            new Request('https://example.com/my/outbound/mark-irrelevant', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ queue_id: 9, reason: 'bad fit' }),
            }),
            env,
            { siteId: 'default' },
        );

        expect(outbound.rejectQueuedProspect).toHaveBeenCalledWith(env.DB, 9, 'default');
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.rejected).toBe(true);
    });

    it('marks escalated and edited states when queue_id is provided', async () => {
        const { handleEscalateOutboundReview, handleEditOutboundDetails } = await import('../../src/api/user-outbound-handler.mjs');
        const outbound = await import('../../src/outbound/outbound-funnel-query.mjs');
        outbound.escalateQueuedProspect.mockResolvedValue(true);
        outbound.editQueuedProspectDetails.mockResolvedValue(true);

        const env = { DB: makeDb() };

        const escalateRes = await handleEscalateOutboundReview(
            new Request('https://example.com/my/outbound/escalate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ queue_id: 31, reason: 'manual review requested' }),
            }),
            env,
            { siteId: 'default' },
        );
        const escalateBody = await escalateRes.json();
        expect(escalateRes.status).toBe(200);
        expect(escalateBody.escalated).toBe(true);

        const editRes = await handleEditOutboundDetails(
            new Request('https://example.com/my/outbound/edit-details', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ queue_id: 31, subject: 'Custom subject', delay_hours: 24, notes: 'sequence tweak' }),
            }),
            env,
            { siteId: 'default' },
        );
        const editBody = await editRes.json();
        expect(editRes.status).toBe(200);
        expect(editBody.mutated).toBe(true);
        expect(outbound.escalateQueuedProspect).toHaveBeenCalled();
        expect(outbound.editQueuedProspectDetails).toHaveBeenCalled();
    });

    it('applies non-queue semantic mutations through global state helpers', async () => {
        const {
            handleOverrideDecision,
            handleAddOutboundContext,
            handleMarkOutboundIrrelevant,
            handleEscalateOutboundReview,
            handleEditOutboundDetails,
        } = await import('../../src/api/user-outbound-handler.mjs');
        const outbound = await import('../../src/outbound/outbound-funnel-query.mjs');

        const env = { DB: makeDb() };

        const overrideRes = await handleOverrideDecision(
            new Request('https://example.com/my/outbound/override', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ reason: 'global override' }),
            }),
            env,
            { siteId: 'default' },
        );
        const overrideBody = await overrideRes.json();
        expect(overrideBody.mutated).toBe(true);

        const contextRes = await handleAddOutboundContext(
            new Request('https://example.com/my/outbound/context', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ context: 'global context note' }),
            }),
            env,
            { siteId: 'default' },
        );
        const contextBody = await contextRes.json();
        expect(contextBody.mutated).toBe(true);

        const irrelevantRes = await handleMarkOutboundIrrelevant(
            new Request('https://example.com/my/outbound/mark-irrelevant', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ reason: 'global irrelevant' }),
            }),
            env,
            { siteId: 'default' },
        );
        const irrelevantBody = await irrelevantRes.json();
        expect(irrelevantBody.rejected).toBe(true);

        const escalateRes = await handleEscalateOutboundReview(
            new Request('https://example.com/my/outbound/escalate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ reason: 'global escalation' }),
            }),
            env,
            { siteId: 'default' },
        );
        const escalateBody = await escalateRes.json();
        expect(escalateBody.escalated).toBe(true);

        const editRes = await handleEditOutboundDetails(
            new Request('https://example.com/my/outbound/edit-details', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ subject: 'Global edit', delay_hours: 12, notes: 'global notes' }),
            }),
            env,
            { siteId: 'default' },
        );
        const editBody = await editRes.json();
        expect(editBody.mutated).toBe(true);

        expect(outbound.recordGlobalOverrideDecision).toHaveBeenCalled();
        expect(outbound.saveGlobalOutboundContext).toHaveBeenCalled();
        expect(outbound.recordGlobalIrrelevantMark).toHaveBeenCalled();
        expect(outbound.recordGlobalEscalationRequest).toHaveBeenCalled();
        expect(outbound.saveGlobalOutboundEditDetails).toHaveBeenCalled();
    });

    it('returns control usage rollup grouped by control and status', async () => {
        const { handleGetOutboundControlUsage } = await import('../../src/api/user-outbound-handler.mjs');
        const env = {
            DB: makeDbWithUsageRows([
                { control: 'override', status: 'triggered', event_count: 3, last_at: '2026-05-12T10:00:00Z' },
                { control: 'override', status: 'saved', event_count: 1, last_at: '2026-05-12T10:05:00Z' },
                { control: 'add_context', status: 'saved', event_count: 2, last_at: '2026-05-12T09:00:00Z' },
            ]),
        };

        const res = await handleGetOutboundControlUsage(
            new Request('https://example.com/my/outbound/control-usage?days=7', { method: 'GET' }),
            env,
            { siteId: 'default' },
        );

        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.window_days).toBe(7);
        expect(body.total_events).toBe(6);
        expect(body.by_control[0].control).toBe('override');
        expect(body.by_control[0].total).toBe(4);
        expect(body.by_control[0].statuses.triggered).toBe(3);
        expect(body.by_control[0].statuses.saved).toBe(1);
    });

    it('clamps control usage window to max 90 days', async () => {
        const { handleGetOutboundControlUsage } = await import('../../src/api/user-outbound-handler.mjs');
        const env = { DB: makeDbWithUsageRows([]) };

        const res = await handleGetOutboundControlUsage(
            new Request('https://example.com/my/outbound/control-usage?days=365', { method: 'GET' }),
            env,
            { siteId: 'default' },
        );

        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.window_days).toBe(90);
        expect(body.total_events).toBe(0);
    });

    it('renders weekly report HTML with override and irrelevant rates', async () => {
        const { handleGetOutboundWeeklyReportPage } = await import('../../src/api/user-outbound-handler.mjs');
        const env = {
            DB: makeDbWithUsageRows([
                { control: 'override', status: 'triggered', event_count: 4, last_at: '2026-05-12T10:00:00Z' },
                { control: 'mark_irrelevant', status: 'triggered', event_count: 2, last_at: '2026-05-12T09:00:00Z' },
                { control: 'add_context', status: 'saved', event_count: 4, last_at: '2026-05-12T08:00:00Z' },
            ]),
        };

        const res = await handleGetOutboundWeeklyReportPage(
            new Request('https://example.com/my/outbound/reports/weekly', { method: 'GET' }),
            env,
            { siteId: 'default' },
        );

        expect(res.status).toBe(200);
        expect(res.headers.get('Content-Type')).toContain('text/html');
        const html = await res.text();
        expect(html).toContain('Journey Weekly Report');
        expect(html).toContain('Journey Control Events');
        expect(html).toContain('40.0%');
        expect(html).toContain('20.0%');
    });

    it('returns 429 when control mutation rate limit is exceeded', async () => {
        const { handleOverrideDecision } = await import('../../src/api/user-outbound-handler.mjs');
        const { checkRateLimit } = await import('../../src/workers/middleware.mjs');
        checkRateLimit.mockResolvedValue({ allowed: false, retryAfter: 57 });

        const env = { DB: makeDb() };
        const res = await handleOverrideDecision(
            new Request('https://example.com/my/outbound/override', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ queue_id: 7, reason: 'rate limit probe' }),
            }),
            env,
            { siteId: 'default' },
        );

        expect(res.status).toBe(429);
        expect(res.headers.get('Retry-After')).toBe('57');
        const body = await res.json();
        expect(body.code).toBe('RATE_LIMITED');
    });

    it('returns acquire-free-data response shape with summary and metrics', async () => {
        const { handleAcquireFreeData } = await import('../../src/api/user-outbound-handler.mjs');
        const outbound = await import('../../src/outbound/outbound-funnel-query.mjs');
        outbound.getOutboundSummary.mockResolvedValue({
            discovered: 500,
            sent: 0,
            engaged: 45,
            converted: 12,
            pool_qualified: 1600,
        });

        const env = { DB: makeAcquireFreeDataDb({ acquired: 500 }) };
        const res = await handleAcquireFreeData(
            new Request('https://example.com/my/outbound/acquire-free-data', { method: 'POST' }),
            env,
            { siteId: 'default' },
        );

        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.acquired).toBe(500);
        expect(body.batch_size).toBe(500);
        expect(body.summary).toMatchObject({ pool_qualified: 1600, engaged: 45, converted: 12 });
        expect(body.metrics).toMatchObject({
            pool: { total: 1600, available: 1100, next_batch: 500 },
            tenant: {
                total: 500,
                high_intent: 170,
                reachable: 490,
                current_30d: 475,
                engaged: 45,
                converted: 12,
            },
        });
        expect(body.metrics.tenant.quality.intent).toBeGreaterThan(0);
        expect(body.metrics.tenant.quality.reach).toBeGreaterThan(0);
    });

    it('claims only unclaimed qualified global leads with configured +500 batch limit', async () => {
        const { handleAcquireFreeData } = await import('../../src/api/user-outbound-handler.mjs');
        const outbound = await import('../../src/outbound/outbound-funnel-query.mjs');
        outbound.getOutboundSummary.mockResolvedValue({
            discovered: 800,
            sent: 0,
            engaged: 50,
            converted: 10,
            pool_qualified: 1800,
        });

        const db = makeAcquireFreeDataDb({ acquired: 300, pool_available: 300 });
        const env = { DB: db };

        const res = await handleAcquireFreeData(
            new Request('https://example.com/my/outbound/acquire-free-data', { method: 'POST' }),
            env,
            { siteId: 'site-123' },
        );

        expect(res.status).toBe(200);
        const insertCall = db.calls.find((entry) => entry.sql.includes('INSERT OR IGNORE INTO lead_claims'));
        expect(insertCall).toBeTruthy();
        expect(insertCall.sql).toContain('WHERE ls.status = \'qualified\'');
        expect(insertCall.sql).toContain('AND ls.site_id IS NULL');
        expect(insertCall.sql).toContain('AND lc.id IS NULL');
        expect(insertCall.sql).toContain('LIMIT ?');
        expect(insertCall.args).toEqual(['site-123', 'site-123', 500]);

        const body = await res.json();
        expect(body.acquired).toBe(300);
        expect(body.metrics.pool.next_batch).toBe(300);
    });
});
