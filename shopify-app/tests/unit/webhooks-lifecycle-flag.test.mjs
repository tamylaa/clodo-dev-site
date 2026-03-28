import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createMockEnv, TEST_SHOP } from '../helpers/fixtures.mjs';
import { shopKey } from '../../src/auth/oauth.mjs';

const shopLifecycleCtor = vi.fn();

vi.mock('../../../src/platform/shop-lifecycle.mjs', () => ({
    ShopLifecycle: shopLifecycleCtor,
    isUninstallPolicyEnforced: vi.fn(() => false),
}));

describe('webhook uninstall lifecycle flag', () => {
    beforeEach(() => {
        shopLifecycleCtor.mockClear();
    });

    it('TEST 5 — Flag OFF keeps marker-only uninstall behavior', async () => {
        const env = createMockEnv({ FF_UNINSTALL_POLICY_ENFORCE: 'false' });
        const { handleAppUninstalled } = await import('../../src/webhooks/handler.mjs');

        await handleAppUninstalled({}, TEST_SHOP, env);

        expect(shopLifecycleCtor).not.toHaveBeenCalled();

        const marker = await env.KV_SHOP_DATA.get(shopKey(TEST_SHOP, 'uninstalled'));
        expect(marker).toBeTruthy();
    });
});