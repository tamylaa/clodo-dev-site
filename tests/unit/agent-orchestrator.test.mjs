import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
    classifyRisk,
    canAutoApprove,
    insightsToQueueItems,
} from '../../src/agent/orchestrator.mjs';
import {
    RISK_LEVEL,
    APPROVAL_MODE,
    EXECUTION_ORIGIN,
    EXECUTION_STATUS,
} from '../../src/config/agent-execution-constants.mjs';

// ── classifyRisk ─────────────────────────────────────────────────────────

describe('classifyRisk', () => {
    it('classifies schema generation as LOW risk', () => {
        expect(classifyRisk('generate_schema:FAQPage')).toBe(RISK_LEVEL.LOW);
        expect(classifyRisk('generate_schema:Organization')).toBe(RISK_LEVEL.LOW);
    });

    it('classifies additive actions as LOW risk', () => {
        expect(classifyRisk('add_faq_schema')).toBe(RISK_LEVEL.LOW);
        expect(classifyRisk('add_date_markup')).toBe(RISK_LEVEL.LOW);
        expect(classifyRisk('add_canonical:https://example.com')).toBe(RISK_LEVEL.LOW);
        expect(classifyRisk('monitor_knowledge_panel')).toBe(RISK_LEVEL.LOW);
        expect(classifyRisk('inspect_url:/blog/post')).toBe(RISK_LEVEL.LOW);
    });

    it('classifies modification actions as MEDIUM risk', () => {
        expect(classifyRisk('rewrite_meta:title')).toBe(RISK_LEVEL.MEDIUM);
        expect(classifyRisk('optimize_voice_search')).toBe(RISK_LEVEL.MEDIUM);
        expect(classifyRisk('improve_eeat')).toBe(RISK_LEVEL.MEDIUM);
        expect(classifyRisk('fix_hreflang')).toBe(RISK_LEVEL.MEDIUM);
        expect(classifyRisk('humanize_content')).toBe(RISK_LEVEL.MEDIUM);
    });

    it('classifies structural actions as HIGH risk', () => {
        expect(classifyRisk('content_refresh_brief:/page')).toBe(RISK_LEVEL.HIGH);
        expect(classifyRisk('create_topic_hubs')).toBe(RISK_LEVEL.HIGH);
        expect(classifyRisk('update_robots_txt_ai_access')).toBe(RISK_LEVEL.HIGH);
    });

    it('defaults to MEDIUM for unknown actions', () => {
        expect(classifyRisk('unknown_action')).toBe(RISK_LEVEL.MEDIUM);
        expect(classifyRisk('something_entirely_new')).toBe(RISK_LEVEL.MEDIUM);
    });

    it('handles null/undefined gracefully', () => {
        expect(classifyRisk(null)).toBe(RISK_LEVEL.MEDIUM);
        expect(classifyRisk(undefined)).toBe(RISK_LEVEL.MEDIUM);
        expect(classifyRisk('')).toBe(RISK_LEVEL.MEDIUM);
    });
});

// ── canAutoApprove ───────────────────────────────────────────────────────

describe('canAutoApprove', () => {
    it('MANUAL mode never auto-approves', () => {
        expect(canAutoApprove(APPROVAL_MODE.MANUAL, RISK_LEVEL.LOW)).toBe(false);
        expect(canAutoApprove(APPROVAL_MODE.MANUAL, RISK_LEVEL.MEDIUM)).toBe(false);
        expect(canAutoApprove(APPROVAL_MODE.MANUAL, RISK_LEVEL.HIGH)).toBe(false);
    });

    it('SEMI_AUTO only auto-approves LOW risk', () => {
        expect(canAutoApprove(APPROVAL_MODE.SEMI_AUTO, RISK_LEVEL.LOW)).toBe(true);
        expect(canAutoApprove(APPROVAL_MODE.SEMI_AUTO, RISK_LEVEL.MEDIUM)).toBe(false);
        expect(canAutoApprove(APPROVAL_MODE.SEMI_AUTO, RISK_LEVEL.HIGH)).toBe(false);
    });

    it('FULL_AUTO approves everything', () => {
        expect(canAutoApprove(APPROVAL_MODE.FULL_AUTO, RISK_LEVEL.LOW)).toBe(true);
        expect(canAutoApprove(APPROVAL_MODE.FULL_AUTO, RISK_LEVEL.MEDIUM)).toBe(true);
        expect(canAutoApprove(APPROVAL_MODE.FULL_AUTO, RISK_LEVEL.HIGH)).toBe(true);
    });
});

// ── insightsToQueueItems ─────────────────────────────────────────────────

describe('insightsToQueueItems', () => {
    const mockGenerateAutoFix = vi.fn();
    const context = { scope: 'test@example.com', siteUrl: 'https://example.com', siteName: 'Test' };

    beforeEach(() => {
        mockGenerateAutoFix.mockReset();
    });

    it('converts actionable insights to queue items', () => {
        const insights = [
            {
                type: 'entity-authority',
                severity: 'medium',
                title: 'Add FAQ Schema',
                description: 'Missing FAQ markup',
                agentAction: 'generate_schema:FAQPage',
                suggestedAction: 'Add FAQ schema to /blog/guide',
                projectedImpact: 10,
                data: { affectedPages: ['/blog/guide'] },
            },
        ];

        mockGenerateAutoFix.mockReturnValue({
            action: 'generate_schema:FAQPage',
            jsonLd: { '@type': 'FAQPage' },
        });

        const items = insightsToQueueItems(insights, mockGenerateAutoFix, context);

        expect(items).toHaveLength(1);
        expect(items[0].agentAction).toBe('generate_schema:FAQPage');
        expect(items[0].title).toBe('Add FAQ Schema');
        expect(items[0].riskLevel).toBe(RISK_LEVEL.LOW);
        expect(items[0].origin).toBe(EXECUTION_ORIGIN.INSIGHTS_ENGINE);
        expect(items[0].affectedPages).toEqual(['/blog/guide']);
        expect(items[0].status).toBe(EXECUTION_STATUS.PROPOSED);
    });

    it('skips insights without agentAction', () => {
        const insights = [
            { type: 'quick-wins', severity: 'high', title: 'No action', description: 'Info only' },
        ];

        const items = insightsToQueueItems(insights, mockGenerateAutoFix, context);
        expect(items).toHaveLength(0);
        expect(mockGenerateAutoFix).not.toHaveBeenCalled();
    });

    it('skips insights where auto-fix returns warning', () => {
        const insights = [
            {
                type: 'test',
                severity: 'low',
                title: 'Test',
                agentAction: 'unknown_action',
                data: {},
            },
        ];

        mockGenerateAutoFix.mockReturnValue({ warning: 'Unsupported action' });

        const items = insightsToQueueItems(insights, mockGenerateAutoFix, context);
        expect(items).toHaveLength(0);
    });

    it('skips insights where auto-fix returns null', () => {
        const insights = [
            {
                type: 'test',
                severity: 'low',
                title: 'Test',
                agentAction: 'broken_action',
                data: {},
            },
        ];

        mockGenerateAutoFix.mockReturnValue(null);

        const items = insightsToQueueItems(insights, mockGenerateAutoFix, context);
        expect(items).toHaveLength(0);
    });

    it('handles insights with nested data structures for pages/keywords', () => {
        const insights = [
            {
                type: 'cannibalization',
                severity: 'high',
                title: 'Cannibalization detected',
                agentAction: 'optimize_non_brand_meta',
                data: {
                    pages: [{ page: '/a' }, { page: '/b' }],
                    queries: [{ query: 'keyword1' }, { query: 'keyword2' }],
                },
            },
        ];

        mockGenerateAutoFix.mockReturnValue({ action: 'optimize_non_brand_meta', checklist: [] });

        const items = insightsToQueueItems(insights, mockGenerateAutoFix, context);
        expect(items).toHaveLength(1);
        expect(items[0].affectedPages).toEqual(['/a', '/b']);
        expect(items[0].affectedKeywords).toEqual(['keyword1', 'keyword2']);
    });
});
