import { test, expect } from '@playwright/test';

const E2E_ENABLED = process.env.ADMIN_PROVISIONING_E2E === '1';
const ALLOW_PROD = process.env.ADMIN_PROVISIONING_E2E_ALLOW_PROD === '1';
const ADMIN_BEARER_TOKEN = (process.env.ADMIN_BEARER_TOKEN || process.env.ADMIN_TOKEN || '').trim();
const SESSION_COOKIE = (process.env.COOKIE_SESSION || '').trim();

function authHeaders(baseURL = '') {
    if (ADMIN_BEARER_TOKEN) {
        return { Authorization: `Bearer ${ADMIN_BEARER_TOKEN}` };
    }
    if (SESSION_COOKIE) {
        const host = new URL(baseURL || 'https://visibility.clodo.dev').hostname;
        return {
            Cookie: `__session=${SESSION_COOKIE}`,
            Origin: `https://${host}`,
        };
    }
    return {};
}

test.describe('Admin provisioning journey (E2E API contract)', () => {
    test.beforeEach(async ({ baseURL }) => {
        test.skip(!E2E_ENABLED, 'Set ADMIN_PROVISIONING_E2E=1 to run admin provisioning E2E checks.');
        test.skip(!ADMIN_BEARER_TOKEN && !SESSION_COOKIE, 'Set ADMIN_BEARER_TOKEN/ADMIN_TOKEN or COOKIE_SESSION for authenticated admin calls.');

        const target = String(baseURL || '');
        const looksProd = /visibility\.clodo\.dev/i.test(target);
        test.skip(looksProd && !ALLOW_PROD, 'Refusing to run provisioning mutation flow against production unless ADMIN_PROVISIONING_E2E_ALLOW_PROD=1.');
    });

    test('create -> configure -> reconcile -> offboard', async ({ request, baseURL }) => {
        const idSuffix = `${Date.now()}`;
        const siteId = `e2e-provision-${idSuffix}`;
        const domain = `${siteId}.example.com`;
        const appHostname = `app.${domain}`;
        const headers = authHeaders(baseURL);

        let response = await request.post('/api/tenants', {
            data: {
                siteId,
                domain,
                hostname: appHostname,
                name: `E2E Provision ${idSuffix}`,
                tier: 'growth',
            },
            headers,
        });
        expect(response.ok()).toBe(true);

        response = await request.put(`/api/tenants/${siteId}/domain-control`, {
            data: {
                appHostname,
                appOrigin: `https://${appHostname}`,
                docsUrl: `https://help.${domain}`,
                supportEmail: `support@${domain}`,
                sendingDomain: `updates.${domain}`,
                domainStatus: 'pending_dns',
                sslStatus: 'provisioning',
                emailAuthStatus: 'pending_dns',
            },
            headers,
        });
        expect(response.ok()).toBe(true);

        response = await request.post(`/api/tenants/${siteId}/domain-control/reconcile?apply=1`, {
            data: { apply: true },
            headers,
        });
        expect(response.ok()).toBe(true);
        const reconcilePayload = await response.json();
        expect(reconcilePayload.success).toBe(true);
        expect(reconcilePayload.applied).toBe(true);

        response = await request.get(`/api/tenants/${siteId}/config-history?limit=5`, { headers });
        expect(response.ok()).toBe(true);
        const history = await response.json();
        expect(Array.isArray(history.revisions)).toBe(true);

        response = await request.post(`/api/partner/tenants/${siteId}/offboard`, {
            data: {
                consent: true,
                confirmPhrase: `OFFBOARD ${siteId}`,
                purgeSkipped: false,
                exportAcknowledged: true,
            },
            headers,
        });
        expect(response.ok()).toBe(true);
        const offboardPayload = await response.json();
        expect(offboardPayload.status).toBe('deactivated');

        response = await request.get(`/api/tenants/${siteId}`, { headers });
        expect(response.ok()).toBe(true);
        const snapshot = await response.json();
        expect(snapshot.registry?.active).toBe(false);
    });
});
