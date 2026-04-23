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

    // ── Operating Mode control (D3) ─────────────────────────────────────
    describe('operating mode section', () => {
        it('renders the operating mode section heading', () => {
            const html = buildAgentView(makeData());
            expect(html).toContain('Operating Mode');
        });

        it('shows placeholder when no operating mode in meta', () => {
            const html = buildAgentView(makeData());
            // placeholder uses the canonical .empty-state-card pattern (D8 unification)
            expect(html).toContain('agent-op-mode-empty');
            expect(html).toContain('empty-state-card');
            expect(html).toContain('role="status"');
        });

        it('renders active mode badge, label, and confidence threshold when meta has operatingMode', () => {
            const html = buildAgentView(
                makeData({
                    meta: {
                        productName: 'Visibility Engine',
                        operatingMode: 'survival',
                        operatingModeLabel: 'Survival',
                        operatingModeSource: 'subscription-tier',
                        operatingModeRationale: 'Mode mapped from subscription tier.',
                    },
                })
            );
            expect(html).toContain('agent-op-mode');
            expect(html).toContain('op-mode-badge');
            expect(html).toContain('Survival');
            // Survival mode minConfidence = 55
            expect(html).toContain('55%');
            // source label copy
            expect(html).toContain('Derived from your plan');
        });

        it('renders the comparison table with all four modes and their thresholds', () => {
            const html = buildAgentView(
                makeData({
                    meta: {
                        productName: 'Visibility Engine',
                        operatingMode: 'growth',
                        operatingModeLabel: 'Growth',
                        operatingModeSource: 'subscription-tier',
                    },
                })
            );
            expect(html).toContain('op-mode-table');
            expect(html).toContain('Essential');
            expect(html).toContain('Survival');
            expect(html).toContain('Sustenance');
            expect(html).toContain('Growth');
            expect(html).toContain('60%');
            expect(html).toContain('55%');
            expect(html).toContain('45%');
            expect(html).toContain('35%');
        });

        it('highlights the active mode row', () => {
            const html = buildAgentView(
                makeData({
                    meta: {
                        productName: 'Visibility Engine',
                        operatingMode: 'sustenance',
                        operatingModeLabel: 'Sustenance',
                        operatingModeSource: 'subscription-tier',
                    },
                })
            );
            expect(html).toContain('op-mode-row--active');
            expect(html).toContain('op-mode-active-pill');
        });

        it('exposes an upgrade/settings link and change hint', () => {
            const html = buildAgentView(
                makeData({
                    meta: {
                        productName: 'Visibility Engine',
                        operatingMode: 'essential',
                        operatingModeLabel: 'Essential',
                        operatingModeSource: 'subscription-tier',
                    },
                })
            );
            expect(html).toContain('op-mode-settings-link');
            expect(html).toContain('href="/my/settings"');
            expect(html).toContain('Manage plan');
        });

        it('handles unknown operating mode value by falling back to placeholder', () => {
            const html = buildAgentView(
                makeData({
                    meta: {
                        productName: 'Visibility Engine',
                        operatingMode: 'bogus-mode',
                    },
                })
            );
            expect(html).toContain('agent-op-mode-empty');
            expect(html).toContain('empty-state-card');
        });

        it('is accessibly marked up: group + labelling + active row + row headers', () => {
            const html = buildAgentView(
                makeData({
                    meta: {
                        productName: 'Visibility Engine',
                        operatingMode: 'survival',
                        operatingModeLabel: 'Survival',
                        operatingModeSource: 'subscription-tier',
                    },
                })
            );
            // Group wrapper labelled by the mode heading
            expect(html).toContain('role="group"');
            expect(html).toContain('aria-labelledby="op-mode-heading"');
            expect(html).toContain('id="op-mode-heading"');
            // Table labelled by its own heading
            expect(html).toContain('aria-labelledby="op-mode-compare-title"');
            expect(html).toContain('id="op-mode-compare-title"');
            // Active row gets aria-current + descriptive label
            expect(html).toContain('aria-current="true"');
            expect(html).toContain('Active mode: Survival');
            // Mode name cell is a row header
            expect(html).toContain('<th scope="row" class="op-mode-cell op-mode-cell--name">');
            // Decorative active pill is hidden from AT
            expect(html).toContain('op-mode-active-pill" aria-hidden="true"');
            // Settings link has aria-label for context
            expect(html).toContain('aria-label="Manage subscription plan to change operating mode"');
        });
    });
});
