import { beforeEach, describe, expect, it } from 'vitest';

import worker from '../../src/workers/index-notification.mjs';
import { callWorker, createMainWorkerEnv } from '../helpers/integration-setup.mjs';

describe('T4-02 auth lifecycle integration', () => {
    let env;

    beforeEach(() => {
        env = createMainWorkerEnv({
            FF_V1_PARITY_ENDPOINTS: 'true',
            FF_AGENT_KEYS_D1_READ: 'false',
            FF_AGENT_KEYS_KV_FALLBACK: 'true',
        });
    });

    it('rejects unauthenticated access to protected v1 endpoints', async () => {
        const response = await callWorker(worker, env, '/api/v1/user/settings');

        expect(response.status).toBe(401);
        expect(response.body.ok).toBe(false);
        expect(String(response.body.error || '')).toMatch(/Authentication required|Bearer token required/i);
    });

    it('supports admin-token auth with explicit user identity', async () => {
        const noUserEmail = await callWorker(worker, env, '/api/v1/user/settings', {
            headers: { Authorization: 'Bearer test-admin-token' },
        });

        expect(noUserEmail.status).toBe(400);
        expect(String(noUserEmail.body.error || '')).toContain('userEmail is required');

        const withUserEmail = await callWorker(
            worker,
            env,
            '/api/v1/user/settings?userEmail=admin-flow@example.com',
            {
                headers: { Authorization: 'Bearer test-admin-token' },
            }
        );

        expect(withUserEmail.status).toBe(200);
        expect(withUserEmail.body.ok).toBe(true);
        expect(withUserEmail.body.data.userEmail).toBe('admin-flow@example.com');
    });

    it('supports API key bearer lifecycle with settings update and readback', async () => {
        const apiKey = 'agent-key-001';
        const userEmail = 'agent-flow@example.com';

        await env.KV_ANALYTICS.put(`apikey:${apiKey}`, userEmail);

        const update = await callWorker(worker, env, '/api/v1/user/settings', {
            method: 'PUT',
            headers: {
                Authorization: `Bearer ${apiKey}`,
                'Content-Type': 'application/json',
            },
            body: {
                timezone: 'UTC',
                reportHour: 6,
                emailPrefs: {
                    lifecycle: true,
                    productUpdates: false,
                    seoTips: true,
                    creditAlerts: true,
                },
            },
        });

        expect(update.status).toBe(200);
        expect(update.body.ok).toBe(true);

        const readback = await callWorker(worker, env, '/api/v1/user/settings', {
            headers: {
                Authorization: `Bearer ${apiKey}`,
            },
        });

        expect(readback.status).toBe(200);
        expect(readback.body.ok).toBe(true);
        expect(readback.body.data.userEmail).toBe(userEmail);
        expect(readback.body.data.schedule.timezone).toBe('UTC');
        expect(readback.body.data.schedule.reportHour).toBe(6);
        expect(readback.body.data.emailPrefs.productUpdates).toBe(false);
    });
});
