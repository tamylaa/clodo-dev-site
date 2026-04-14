import { describe, it, expect, vi } from 'vitest';
import { handleEnterpriseSsoRoutes } from '../../src/workers/enterprise-sso-handler.mjs';

function createMockEnv() {
    const store = {};
    return {
        KV_ANALYTICS: {
            get: vi.fn(async (key) => (Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null)),
            put: vi.fn(async (key, value) => {
                store[key] = value;
            }),
            delete: vi.fn(async (key) => {
                delete store[key];
            }),
        },
    };
}

describe('enterprise-sso-handler routes', () => {
    it('returns 400 when enterprise SSO is disabled', async () => {
        const response = await handleEnterpriseSsoRoutes(
            new Request('https://app.example.com/api/auth/sso/initiate?returnUrl=%2Fmy'),
            createMockEnv(),
            {
                siteId: 'site-1',
                config: {
                    authIdentity: {
                        ssoMode: 'disabled',
                    },
                },
            }
        );

        const body = await response.json();
        expect(response.status).toBe(400);
        expect(body.error).toMatch(/disabled/i);
    });

    it('returns 400 on OIDC callback without code/state', async () => {
        const response = await handleEnterpriseSsoRoutes(
            new Request('https://app.example.com/api/auth/sso/callback'),
            createMockEnv(),
            {
                siteId: 'site-1',
                config: {
                    authIdentity: {
                        ssoMode: 'oidc',
                    },
                },
            }
        );

        const body = await response.json();
        expect(response.status).toBe(400);
        expect(body.error).toMatch(/missing code\/state/i);
    });

    it('returns 404 for unsupported SSO route', async () => {
        const response = await handleEnterpriseSsoRoutes(
            new Request('https://app.example.com/api/auth/sso/unknown'),
            createMockEnv(),
            {
                siteId: 'site-1',
                config: {
                    authIdentity: {
                        ssoMode: 'saml',
                        samlEntryPoint: 'https://idp.example.com/sso',
                        samlEntityId: 'urn:test-app',
                    },
                },
            }
        );

        expect(response.status).toBe(404);
    });
});
