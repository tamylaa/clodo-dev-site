import { describe, it, expect } from 'vitest';

import { buildActionView } from '../../src/visualization/cockpit/components/action-view.mjs';

function makeActionData(overrides = {}) {
    return {
        ranked: [],
        impactData: null,
        progress: null,
        quickWins: [],
        opportunities: null,
        shareMetadata: null,
        contentBriefs: null,
        appState: { isFirstVisit: false },
        ...overrides,
    };
}

describe('buildActionView first-visit curation', () => {
    it('adds a start-here card for the top ranked task on first visit', () => {
        const html = buildActionView(makeActionData({
            ranked: [
                {
                    id: 'task-1',
                    title: 'Rewrite pricing page title',
                    severity: 'high',
                    effortTime: '20 min',
                    pageCount: 1,
                    why: 'This page already ranks on page one but is missing clicks.',
                },
            ],
            appState: { isFirstVisit: true },
        }));

        expect(html).toContain('Start here');
        expect(html).toContain('Rewrite pricing page title');
        expect(html).toContain('data-action="callFn" data-fn="startPriority" data-arg1="task-1"');
        expect(html).toContain('See supporting data');
    });

    it('shows a setup fallback when first-visit tasks are not ready yet', () => {
        // No GSC connected — first step has no action button (must connect via Settings)
        const htmlNoGsc = buildActionView(makeActionData({
            appState: { isFirstVisit: true, dataSources: {}, enrichment: {} },
        }));
        expect(htmlNoGsc).toContain('Your first task is still being prepared');
        expect(htmlNoGsc).not.toContain('🎯 Today\'s Mission');
        // No action button when GSC is not yet connected
        expect(htmlNoGsc).not.toContain('data-fn="triggerRefresh"');
        expect(htmlNoGsc).not.toContain('data-fn="triggerContentCrawl"');

        // GSC connected, opportunity analysis pending — only one refresh CTA shown
        const htmlGscConnected = buildActionView(makeActionData({
            appState: { isFirstVisit: true, dataSources: { gsc: true }, enrichment: {} },
        }));
        expect(htmlGscConnected).toContain('data-action="callFn" data-fn="triggerRefresh"');
        // Should NOT also show scan CTA (that comes later in the pipeline)
        expect(htmlGscConnected).not.toContain('data-fn="triggerContentCrawl"');

        // GSC connected + opportunity done, content scan pending — only scan CTA shown
        const htmlScanPending = buildActionView(makeActionData({
            appState: {
                isFirstVisit: true,
                dataSources: { gsc: true },
                enrichment: { opportunities: 'complete' },
            },
        }));
        expect(htmlScanPending).toContain('data-action="callFn" data-fn="triggerContentCrawl"');
        expect(htmlScanPending).not.toContain('data-fn="triggerRefresh"');
    });
});