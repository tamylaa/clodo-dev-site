import { test, expect } from '@playwright/test';

test.describe('Loop control semantic endpoints', () => {
    test.skip(process.env.E2E_LOOP_CONTROL_SEMANTICS !== '1', 'Loop control semantics e2e is opt-in until matching deployment is active.');

    test('override, escalate, edit-details endpoints return ok for authenticated user', async ({ page }) => {
        await page.goto('/my/outbound', { waitUntil: 'domcontentloaded' });

        const results = await page.evaluate(async () => {
            const postJson = async (url, body) => {
                const res = await fetch(url, {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(body || {}),
                });
                let data = null;
                try {
                    data = await res.json();
                } catch {
                    data = null;
                }
                return { status: res.status, data };
            };

            return {
                override: await postJson('/my/outbound/override', { reason: 'e2e_override_probe' }),
                escalate: await postJson('/my/outbound/escalate', { reason: 'e2e_escalate_probe' }),
                editDetails: await postJson('/my/outbound/edit-details', { notes: 'e2e_edit_probe', delay_hours: 24 }),
            };
        });

        expect(results.override.status).toBe(200);
        expect(results.override.data?.ok).toBe(true);

        expect(results.escalate.status).toBe(200);
        expect(results.escalate.data?.ok).toBe(true);

        expect(results.editDetails.status).toBe(200);
        expect(results.editDetails.data?.ok).toBe(true);
    });

    test('context and mark-irrelevant endpoints validate and return stable responses', async ({ page }) => {
        await page.goto('/my/outbound', { waitUntil: 'domcontentloaded' });

        const results = await page.evaluate(async () => {
            const postJson = async (url, body) => {
                const res = await fetch(url, {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(body || {}),
                });
                let data = null;
                try {
                    data = await res.json();
                } catch {
                    data = null;
                }
                return { status: res.status, data };
            };

            return {
                contextInvalid: await postJson('/my/outbound/context', { context: '  ' }),
                contextValid: await postJson('/my/outbound/context', { context: 'e2e semantic context signal' }),
                markIrrelevant: await postJson('/my/outbound/mark-irrelevant', { reason: 'e2e_irrelevant_probe' }),
            };
        });

        expect(results.contextInvalid.status).toBe(400);
        expect(results.contextInvalid.data?.ok).toBe(false);

        expect(results.contextValid.status).toBe(200);
        expect(results.contextValid.data?.ok).toBe(true);

        expect(results.markIrrelevant.status).toBe(200);
        expect(results.markIrrelevant.data?.ok).toBe(true);
    });
});
