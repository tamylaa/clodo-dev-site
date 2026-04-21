import { describe, it, expect } from 'vitest';
import { buildAgentView } from '../../src/visualization/cockpit/components/agent-view.mjs';

// ── Helper: minimal cockpit data bundle ──────────────────────────────────

function makeData(overrides = {}) {
    return {
        agentQueue: [],
        agentLedger: [],
        agentCumulativeImpact: null,
        automationPolicy: null,
        meta: { productName: 'Visibility Engine' },
        ...overrides,
    };
}

function makeQueueItem(overrides = {}) {
    return {
        id: 'item-1',
        scope: 'test@example.com',
        status: 'pending_approval',
        agentAction: 'generate_schema:FAQPage',
        title: 'Add FAQ Schema',
        description: 'Add FAQ structured data',
        fix: { jsonLd: {} },
        insightType: 'entity-authority',
        severity: 'medium',
        projectedImpact: 10,
        riskLevel: 'low',
        origin: 'insights_engine',
        affectedPages: ['/blog/guide'],
        affectedKeywords: ['faq'],
        rollbackId: null,
        contractId: null,
        outcome: null,
        timeline: [{ status: 'proposed', at: Date.now() }],
        createdAt: Date.now(),
        updatedAt: Date.now(),
        ...overrides,
    };
}

// ── Tests ────────────────────────────────────────────────────────────────

describe('buildAgentView', () => {
    it('returns a valid HTML view container with correct id', () => {
        const html = buildAgentView(makeData());
        expect(html).toContain('id="view-agent"');
        expect(html).toContain('aria-hidden="true"');
    });

    it('renders empty states when no data', () => {
        const html = buildAgentView(makeData());
        expect(html).toContain('agent-empty');
    });

    it('renders pending approval cards', () => {
        const items = [
            makeQueueItem({ id: 'item-1', status: 'pending_approval' }),
            makeQueueItem({
                id: 'item-2',
                status: 'pending_approval',
                agentAction: 'fix_hreflang',
                title: 'Fix hreflang tags',
            }),
        ];

        const html = buildAgentView(makeData({ agentQueue: items }));
        expect(html).toContain('data-item-id="item-1"');
        expect(html).toContain('data-item-id="item-2"');
        expect(html).toContain('Add FAQ Schema');
        expect(html).toContain('Fix hreflang tags');
        expect(html).toContain('agent-card--pending');
        expect(html).toContain('btn-approve');
        expect(html).toContain('btn-reject');
        // Approve All button should appear with 2+ items
        expect(html).toContain('btn-approve-all');
    });

    it('renders in-flight cards for executing items', () => {
        const items = [makeQueueItem({ id: 'item-1', status: 'executing', contractId: 'ct-1' })];

        const html = buildAgentView(makeData({ agentQueue: items }));
        expect(html).toContain('agent-card--inflight');
        expect(html).toContain('Measuring impact');
        expect(html).toContain('btn-rollback');
    });

    it('renders wins ledger with cumulative impact', () => {
        const ledger = [
            {
                title: 'Added FAQ Schema',
                insightType: 'entity-authority',
                outcome: { classification: 'positive', actualDelta: 12 },
                completedAt: Date.now() - 86400000,
            },
            {
                title: 'Fixed hreflang',
                insightType: 'hreflang',
                outcome: { classification: 'neutral', actualDelta: 2 },
                completedAt: Date.now() - 172800000,
            },
        ];

        const impact = {
            positiveCount: 1,
            neutralCount: 1,
            negativeCount: 0,
            totalClicksGained: 14,
        };

        const html = buildAgentView(makeData({ agentLedger: ledger, agentCumulativeImpact: impact }));

        expect(html).toContain('Added FAQ Schema');
        expect(html).toContain('positive');
        expect(html).toContain('+14');
        expect(html).toContain('agent-ledger-table');
    });

    it('renders automation policy controls', () => {
        const policy = {
            enabled: true,
            approvalMode: 'semi_auto',
            quietHoursStart: 22,
            quietHoursEnd: 7,
            dailyLimit: 5,
            cooldownMinutes: 30,
        };

        const html = buildAgentView(makeData({ automationPolicy: policy }));
        expect(html).toContain('checked');
        expect(html).toContain('22:00');
        expect(html).toContain('7:00');
        expect(html).toContain('5 actions/day');
        expect(html).toContain('30 min');
    });

    it('renders disabled policy state without checked checkbox', () => {
        const policy = { enabled: false, approvalMode: 'manual' };
        const html = buildAgentView(makeData({ automationPolicy: policy }));
        // The checkbox input itself should not have 'checked' attribute
        expect(html).toContain('<input type="checkbox" ');
        expect(html).not.toContain('<input type="checkbox" checked');
    });

    it('escapes user-controlled data in titles', () => {
        const items = [
            makeQueueItem({
                title: '<script>alert("xss")</script>',
                description: 'Test & "quotes"',
            }),
        ];

        const html = buildAgentView(makeData({ agentQueue: items }));
        expect(html).not.toContain('<script>alert');
        expect(html).toContain('&lt;script&gt;');
    });

    it('shows affected pages as code blocks', () => {
        const items = [makeQueueItem({ affectedPages: ['/blog/post-1', '/about'] })];

        const html = buildAgentView(makeData({ agentQueue: items }));
        expect(html).toContain('<code>/blog/post-1</code>');
        expect(html).toContain('<code>/about</code>');
    });

    it('includes client-side script for approve/reject/rollback', () => {
        const html = buildAgentView(makeData());
        expect(html).toContain('window.agentApprove');
        expect(html).toContain('window.agentReject');
        expect(html).toContain('window.agentRollback');
        expect(html).toContain('window.agentApproveAll');
        expect(html).toContain('window._loadAgentData');
    });

    it('includes styles', () => {
        const html = buildAgentView(makeData());
        expect(html).toContain('<style>');
        expect(html).toContain('.agent-card');
    });
});
