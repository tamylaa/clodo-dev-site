import { describe, it, expect } from 'vitest';

import { getActionsModule } from '../../src/visualization/cockpit/modules/actions.mjs';

describe('actions module regression guards', () => {
    it('defines queue-aware loop helpers for pending approval targeting', () => {
        const code = getActionsModule();
        expect(code).toContain('function _loopPrimaryPendingQueueId()');
        expect(code).toContain('function _loopActionBody(extra)');
        expect(code).toContain('function _loopPendingPath(focus)');
        expect(code).toContain("if (queueId) body.queue_id = queueId;");
    });

    it('uses queue-aware request bodies for loop mutation actions', () => {
        const code = getActionsModule();
        expect(code).toContain("body: JSON.stringify(_loopActionBody({ reason: 'cockpit_loop_escalate' }))");
        expect(code).toContain("body: JSON.stringify(_loopActionBody({ notes: 'cockpit_loop_edit' }))");
        expect(code).toContain("body: JSON.stringify(_loopActionBody({ reason: 'cockpit_loop_override' }))");
        expect(code).toContain('body: JSON.stringify(_loopActionBody({ context: context }))');
        expect(code).toContain("body: JSON.stringify(_loopActionBody({ reason: 'cockpit_loop_mark_irrelevant' }))");
    });

    it('defines inline retry notice helpers', () => {
        const code = getActionsModule();
        expect(code).toContain('function clearInlineRetryNotice()');
        expect(code).toContain('function showInlineRetryNotice(message, retryLabel, retryHandler)');
        expect(code).toContain("box.id = 'action-inline-retry'");
    });

    it('clears stale inline retry notice before rendering the next page card', () => {
        const code = getActionsModule();
        const renderFn = code.match(/function renderCurrentPage\(\) \{[\s\S]*?\n  \}/);
        expect(renderFn).toBeTruthy();
        expect(renderFn[0]).toContain('clearInlineRetryNotice();');
    });

    it('does not advance page index when page completion API fails', () => {
        const code = getActionsModule();
        const doneFn = code.match(/window\.actionDonePage = function\(triggerBtn\) \{[\s\S]*?\n  \};/);
        expect(doneFn).toBeTruthy();
        expect(doneFn[0]).toContain('if (!ok) {');
        expect(doneFn[0]).toContain('showInlineRetryNotice(');
        expect(doneFn[0]).toContain('return;');
        expect(doneFn[0]).toContain('}, triggerBtn);');
        expect(doneFn[0]).toMatch(/if \(!ok\) \{[\s\S]*return;[\s\S]*\}\n\n\s*clearInlineRetryNotice\(\);[\s\S]*currentPageIndex\+\+/);
    });

    it('wires the action nav buttons to pass the clicked button instance', async () => {
        const { buildActionView } = await import('../../src/visualization/cockpit/components/action-view.mjs');
        const html = buildActionView({});
        expect(html).toContain('data-action="callFnWithEl" data-fn="actionSkipPage"');
        expect(html).toContain('data-action="callFnWithEl" data-fn="addProgressNote"');
        expect(html).toContain('data-action="callFnWithEl" data-fn="actionDonePage"');
    });

    it('does not run celebration path when final completion API fails', () => {
        const code = getActionsModule();
        const completeFn = code.match(/function allPagesComplete\(\) \{[\s\S]*?\n  \}/);
        expect(completeFn).toBeTruthy();
        expect(completeFn[0]).toContain('if (!ok) {');
        expect(completeFn[0]).toContain('ACTION_STRINGS.completionNotRecorded');
        expect(completeFn[0]).toContain('window.celebrate();');
        expect(completeFn[0]).toMatch(/if \(!ok\) \{[\s\S]*return;[\s\S]*\}\n\n\s*clearInlineRetryNotice\(\);[\s\S]*window\.celebrate\(\)/);
    });
});
