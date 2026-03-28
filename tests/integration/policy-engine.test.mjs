import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import worker from '../../src/workers/index-notification.mjs';
import {
    callWorker,
    createAutomationPolicyHarness,
    createMainWorkerEnv,
    disposeHarness,
} from '../helpers/integration-setup.mjs';

describe('T4-02 policy engine integration', () => {
    let env;
    let harness;

    beforeEach(async () => {
        harness = await createAutomationPolicyHarness('DB');
        env = createMainWorkerEnv({
            DB: harness.db,
            FF_AUTOMATION_POLICY_GATE: 'true',
            SITE_ID: 'integration-policy-site',
        });
    });

    afterEach(async () => {
        await disposeHarness(harness);
        harness = null;
    });

    it('returns default policy state through v1 route', async () => {
        const response = await callWorker(worker, env, '/api/v1/automation/policy?siteId=integration-policy-site', {
            headers: { Authorization: 'Bearer test-admin-token' },
        });

        expect(response.status).toBe(200);
        expect(response.body.ok).toBe(true);
        expect(response.body.data.siteId).toBe('integration-policy-site');
        expect(response.body.data.enabled).toBe(true);
        expect(response.body.data.manualPauseUntil).toBeNull();
    });

    it('applies pause and unpause lifecycle through API endpoints', async () => {
        const untilEpochSeconds = Math.floor(Date.now() / 1000) + 7200;
        const tenantOrigin = 'https://integration-policy-site';
        const targetSiteId = 'integration-policy-site';

        const pause = await callWorker(worker, env, '/api/v1/automation/policy/pause', {
            origin: tenantOrigin,
            method: 'POST',
            headers: {
                Authorization: 'Bearer test-admin-token',
                'Content-Type': 'application/json',
            },
            body: {
                siteId: targetSiteId,
                untilEpochSeconds,
                reason: 'integration-maintenance-window',
            },
        });

        expect(pause.status).toBe(200);
        expect(pause.body.ok).toBe(true);
        expect(pause.body.data.manualPauseUntil).toBe(untilEpochSeconds);
        expect(pause.body.data.manualPauseReason).toBe('integration-maintenance-window');

        const afterPause = await callWorker(worker, env, `/api/v1/automation/policy?siteId=${targetSiteId}`, {
            origin: tenantOrigin,
            headers: { Authorization: 'Bearer test-admin-token' },
        });

        expect(afterPause.status).toBe(200);
        expect(afterPause.body.ok).toBe(true);
        expect(afterPause.body.data.manualPauseUntil).toBe(untilEpochSeconds);

        const unpausePayload = JSON.stringify({ siteId: targetSiteId });
        const unpause = await callWorker(worker, env, '/api/v1/automation/policy/unpause', {
            origin: tenantOrigin,
            method: 'POST',
            headers: {
                Authorization: 'Bearer test-admin-token',
                'Content-Type': 'application/json',
                'Content-Length': String(unpausePayload.length),
            },
            body: unpausePayload,
        });

        expect(unpause.status).toBe(200);
        expect(unpause.body.ok).toBe(true);
        expect(unpause.body.data.manualPauseUntil).toBeNull();

        const afterUnpause = await callWorker(worker, env, `/api/v1/automation/policy?siteId=${targetSiteId}`, {
            origin: tenantOrigin,
            headers: { Authorization: 'Bearer test-admin-token' },
        });

        expect(afterUnpause.status).toBe(200);
        expect(afterUnpause.body.ok).toBe(true);
        expect(afterUnpause.body.data.manualPauseUntil).toBeNull();
    });

    it('lists policy decisions with pagination envelope', async () => {
        const response = await callWorker(worker, env, '/api/v1/automation/policy/decisions?siteId=integration-policy-site&page=1&limit=10', {
            headers: { Authorization: 'Bearer test-admin-token' },
        });

        expect(response.status).toBe(200);
        expect(response.body.ok).toBe(true);
        expect(Array.isArray(response.body.data)).toBe(true);
        expect(response.body.meta.page).toBe(1);
        expect(response.body.meta.limit).toBe(10);
    });
});
