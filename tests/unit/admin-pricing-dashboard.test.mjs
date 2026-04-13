import { describe, expect, it } from 'vitest';
import {
    handleAdminPricing,
    handleAdminPricingConfig,
} from '../../src/workers/admin-pricing-dashboard.mjs';

function createKvMock(initial = {}) {
    const store = new Map(Object.entries(initial));
    return {
        async get(key) {
            return store.has(key) ? store.get(key) : null;
        },
        async put(key, value) {
            store.set(key, value);
        },
        async delete(key) {
            store.delete(key);
        },
    };
}

function createContext(url, { accept = 'text/html', auth = 'Bearer admin-token' } = {}) {
    const raw = new Request(url, {
        headers: {
            Accept: accept,
            Authorization: auth,
        },
    });

    return {
        req: {
            raw,
            url,
            async json() {
                return {};
            },
        },
        env: {
            ADMIN_TOKEN: 'admin-token',
            KV_ANALYTICS: createKvMock(),
        },
        json(data, status = 200) {
            return new Response(JSON.stringify(data), {
                status,
                headers: { 'Content-Type': 'application/json; charset=utf-8' },
            });
        },
    };
}

describe('admin-pricing-dashboard', () => {
    it('renders reseller rollout guidance in the HTML console', async () => {
        const response = await handleAdminPricing(
            createContext('https://visibility.clodo.dev/admin/pricing')
        );
        const html = await response.text();

        expect(response.status).toBe(200);
        expect(html).toContain('Reseller Billing Rollout');
        expect(html).toContain('/api/tenants/:id/billing-reseller');
    });

    it('returns structured reseller guidance in the JSON config response', async () => {
        const response = await handleAdminPricingConfig(
            createContext('https://visibility.clodo.dev/admin/pricing/config', {
                accept: 'application/json',
            })
        );
        const data = await response.json();

        expect(response.status).toBe(200);
        expect(data.resellerGuidance).toBeDefined();
        expect(data.resellerGuidance.recommendedEndpoint).toBe('/api/tenants/:id/billing-reseller');
        expect(data.resellerGuidance.modes.reseller.portalMode).toBe('external');
    });
});
