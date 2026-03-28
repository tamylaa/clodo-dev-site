import { beforeEach, describe, expect, it } from 'vitest';

import shopifyWorker from '../../shopify-app/src/index.mjs';
import { shopKey } from '../../shopify-app/src/auth/oauth.mjs';
import {
    buildShopifyWebhookHeaders,
    callWorker,
    createShopifyWorkerEnv,
} from '../helpers/integration-setup.mjs';

describe('T4-02 Shopify pipeline integration', () => {
    let env;
    const shop = 'pipeline-test.myshopify.com';

    beforeEach(() => {
        env = createShopifyWorkerEnv();
    });

    it('handles app/uninstalled webhook and cleans session state', async () => {
        await env.KV_SESSIONS.put(`shop-session:${shop}`, JSON.stringify({ accessToken: 'token-1' }));

        const payload = JSON.stringify({ id: 123, domain: shop });
        const headers = await buildShopifyWebhookHeaders({
            secret: env.SHOPIFY_API_SECRET,
            rawBody: payload,
            topic: 'app/uninstalled',
            shop,
            webhookId: 'uninstall-001',
        });

        const response = await callWorker(shopifyWorker, env, '/webhooks/shopify', {
            method: 'POST',
            headers,
            body: payload,
        });

        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({ received: true, topic: 'app/uninstalled' });

        await response.waitForBackground();

        const uninstallMarker = await env.KV_SHOP_DATA.get(shopKey(shop, 'uninstalled'), 'json');
        const session = await env.KV_SESSIONS.get(`shop-session:${shop}`);

        expect(uninstallMarker).toHaveProperty('at');
        expect(session).toBeNull();
    });

    it('deduplicates repeated webhook delivery by webhook id', async () => {
        const payload = JSON.stringify({ id: 77, title: 'Sample product', handle: 'sample-product' });
        const headers = await buildShopifyWebhookHeaders({
            secret: env.SHOPIFY_API_SECRET,
            rawBody: payload,
            topic: 'products/update',
            shop,
            webhookId: 'dup-777',
        });

        const first = await callWorker(shopifyWorker, env, '/webhooks/shopify', {
            method: 'POST',
            headers,
            body: payload,
        });

        expect(first.status).toBe(200);
        expect(first.body).toMatchObject({ received: true, topic: 'products/update' });

        await first.waitForBackground();

        const second = await callWorker(shopifyWorker, env, '/webhooks/shopify', {
            method: 'POST',
            headers,
            body: payload,
        });

        expect(second.status).toBe(200);
        expect(second.body).toMatchObject({ received: true, topic: 'products/update', deduplicated: true });
    });

    it('processes GDPR shop/redact and purges shop-scoped records', async () => {
        await env.KV_SHOP_DATA.put(shopKey(shop, 'settings'), JSON.stringify({ timezone: 'UTC' }));
        await env.KV_SHOP_DATA.put(`subscription:${shop}`, JSON.stringify({ plan: 'starter' }));
        await env.KV_SESSIONS.put(`shop-session:${shop}`, JSON.stringify({ accessToken: 'token-2' }));

        const payload = JSON.stringify({ shop_domain: shop });
        const headers = await buildShopifyWebhookHeaders({
            secret: env.SHOPIFY_API_SECRET,
            rawBody: payload,
            topic: 'customers/redact',
            shop,
            webhookId: 'gdpr-001',
        });

        const response = await callWorker(shopifyWorker, env, '/gdpr/shop/redact', {
            method: 'POST',
            headers,
            body: payload,
        });

        expect(response.status).toBe(200);
        expect(response.body).toMatchObject({ received: true, shop, purged: true });

        const settings = await env.KV_SHOP_DATA.get(shopKey(shop, 'settings'));
        const subscription = await env.KV_SHOP_DATA.get(`subscription:${shop}`);
        const session = await env.KV_SESSIONS.get(`shop-session:${shop}`);

        expect(settings).toBeNull();
        expect(subscription).toBeNull();
        expect(session).toBeNull();
    });
});
