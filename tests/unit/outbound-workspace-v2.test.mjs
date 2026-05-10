import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/workers/session.mjs', () => ({
    getSessionUser: vi.fn(),
}));

vi.mock('../../src/outbound/outbound-funnel-query.mjs', () => ({
    getOutboundSummary: vi.fn(),
}));

vi.mock('../../src/render/shared/auth-gate-entry.mjs', () => ({
    serveAuthGatePage: vi.fn(() => new Response('auth gate', { status: 302 })),
}));

describe('handleGetOutboundPage', () => {
    it('renders the outbound workspace shell for authenticated users', async () => {
        const { getSessionUser } = await import('../../src/workers/session.mjs');
        const { getOutboundSummary } = await import('../../src/outbound/outbound-funnel-query.mjs');
        const { handleGetOutboundPage } = await import('../../src/api/user-outbound-handler.mjs');

        getSessionUser.mockResolvedValue({ email: 'tenant@example.com' });
        getOutboundSummary.mockResolvedValue({
            status: 'active',
            discovery_mode: 'default',
            activated_at: '2026-05-10T00:00:00.000Z',
            pool_qualified: 42,
            discovered: 12,
            qualified: 12,
            sent: 4,
            engaged: 1,
            converted: 0,
            pending_approvals: 3,
        });

        const response = await handleGetOutboundPage(
            new Request('https://visibility.clodo.dev/my/outbound?site=demo'),
            { DB: {} },
            { siteId: 'default' }
        );

        expect(response.status).toBe(200);
        const html = await response.text();
        expect(html).toContain('Outbound workspace');
        expect(html).toContain('main class="workspace outbound-workspace"');
        expect(html).toContain('/my/outbound/pending');
    });
});