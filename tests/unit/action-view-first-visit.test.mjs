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
        expect(html).toContain("onclick=\"startPriority('task-1')\"");
        expect(html).toContain('See supporting data');
    });

    it('shows a setup fallback when first-visit tasks are not ready yet', () => {
        const html = buildActionView(makeActionData({
            appState: { isFirstVisit: true },
        }));

        expect(html).toContain('Your first task is still being prepared');
        expect(html).toContain('onclick="triggerRefresh()"');
        expect(html).toContain('onclick="triggerContentCrawl()"');
        expect(html).not.toContain('🎯 Today\'s Mission');
    });
});