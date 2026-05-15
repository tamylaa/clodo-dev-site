import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/workers/session.mjs', () => ({
    getSessionUser: vi.fn(async () => null),
    userSiteId: vi.fn((email) => `user:${email}`),
}));

import {
    handleGetDistributionSurfaces,
    handleUpsertDistributionSurfaces,
    loadUserDistributionSurfaceRegistry,
} from '../../src/api/distribution-surfaces-api.mjs';
import { getSessionUser } from '../../src/workers/session.mjs';

function makeEnv(store = new Map()) {
    return {
        KV_ANALYTICS: {
            get: vi.fn(async (key, type) => {
                const value = store.get(key);
                if (value == null) return null;
                if (type === 'json') {
                    return typeof value === 'string' ? JSON.parse(value) : value;
                }
                return value;
            }),
            put: vi.fn(async (key, value) => {
                store.set(key, value);
            }),
        },
    };
}

describe('distribution-surfaces-api.mjs', () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        vi.clearAllMocks();
    });

    it('returns a default registry when no KV data exists', async () => {
        const env = makeEnv();
        const registry = await loadUserDistributionSurfaceRegistry(env, 'founder@example.com');
        expect(Array.isArray(registry.entries)).toBe(true);
        expect(registry.entries).toHaveLength(6);
        expect(registry.entries.every((entry) => entry.status === 'not_active')).toBe(true);
    });

    it('rejects unauthenticated GET requests', async () => {
        getSessionUser.mockResolvedValue(null);
        const response = await handleGetDistributionSurfaces(new Request('https://test/api/my/distribution-surfaces'), makeEnv());
        expect(response.status).toBe(401);
    });

    it('upserts a subset and keeps other entries intact', async () => {
        getSessionUser.mockResolvedValue({ email: 'founder@example.com' });
        const store = new Map();
        const env = makeEnv(store);

        const upsertResponse = await handleUpsertDistributionSurfaces(
            new Request('https://test/api/my/distribution-surfaces', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    entries: [
                        {
                            id: 'information_presence',
                            status: 'active',
                            apiConnectedCount: 2,
                            pageUrlCount: 5,
                        },
                    ],
                }),
            }),
            env
        );

        expect(upsertResponse.status).toBe(200);
        const body = await upsertResponse.json();
        expect(body.ok).toBe(true);
        expect(body.data.entries).toHaveLength(6);

        const infoPresence = body.data.entries.find((entry) => entry.id === 'information_presence');
        const discoveryPresence = body.data.entries.find((entry) => entry.id === 'discovery_presence');

        expect(infoPresence.status).toBe('active');
        expect(infoPresence.apiConnectedCount).toBe(2);
        expect(discoveryPresence.status).toBe('not_active');
    });

    it('keeps proof-only submissions partial until verification succeeds', async () => {
        getSessionUser.mockResolvedValue({ email: 'founder@example.com' });
        const env = makeEnv(new Map());

        const response = await handleUpsertDistributionSurfaces(
            new Request('https://test/api/my/distribution-surfaces', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    verifyProofUrls: false,
                    entries: [
                        {
                            id: 'discovery_presence',
                            status: 'active',
                            pageUrlCount: 1,
                            proofUrls: ['https://example.com/business-listing'],
                        },
                    ],
                }),
            }),
            env
        );

        expect(response.status).toBe(200);
        const body = await response.json();
        const entry = body.data.entries.find((item) => item.id === 'discovery_presence');

        expect(entry).toBeTruthy();
        expect(entry.status).toBe('partial');
        expect(Array.isArray(entry.proofChecks)).toBe(true);
        expect(entry.proofChecks[0].status).toBe('pending');
    });

    it('queues verification and promotes proof-backed surfaces after successful probe', async () => {
        getSessionUser.mockResolvedValue({ email: 'founder@example.com' });
        const env = makeEnv(new Map());
        const queued = [];
        const executionCtx = {
            waitUntil(promise) {
                queued.push(Promise.resolve(promise));
            },
        };

        vi.spyOn(globalThis, 'fetch').mockResolvedValue(
            new Response('', {
                status: 200,
                headers: { 'content-type': 'text/html' },
            })
        );

        const upsertResponse = await handleUpsertDistributionSurfaces(
            new Request('https://test/api/my/distribution-surfaces', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    entries: [
                        {
                            id: 'information_presence',
                            status: 'partial',
                            pageUrlCount: 1,
                            proofUrls: ['https://example.com/about'],
                        },
                    ],
                }),
            }),
            env,
            executionCtx
        );

        expect(upsertResponse.status).toBe(200);
        const upsertBody = await upsertResponse.json();
        expect(upsertBody.meta.verificationQueued).toBe(1);

        await Promise.all(queued);

        const getResponse = await handleGetDistributionSurfaces(
            new Request('https://test/api/my/distribution-surfaces'),
            env
        );
        expect(getResponse.status).toBe(200);

        const getBody = await getResponse.json();
        const informationPresence = getBody.data.entries.find((item) => item.id === 'information_presence');

        expect(informationPresence.status).toBe('active');
        expect(informationPresence.proofChecks[0].status).toBe('verified');
    });

    it('isolates distribution registries by tenant site scope', async () => {
        getSessionUser.mockResolvedValue({ email: 'founder@example.com' });
        const env = makeEnv(new Map());

        await handleUpsertDistributionSurfaces(
            new Request('https://test/api/my/distribution-surfaces?site=https://site-a.example', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    entries: [
                        {
                            id: 'information_presence',
                            status: 'active',
                            apiConnectedCount: 1,
                            pageUrlCount: 1,
                        },
                    ],
                }),
            }),
            env
        );

        const siteAResponse = await handleGetDistributionSurfaces(
            new Request('https://test/api/my/distribution-surfaces?site=https://site-a.example'),
            env
        );
        const siteA = await siteAResponse.json();
        expect(siteA.meta.scopeKey).toContain('site-a.example');
        expect(
            siteA.data.entries.find((entry) => entry.id === 'information_presence').status
        ).toBe('active');

        const siteBResponse = await handleGetDistributionSurfaces(
            new Request('https://test/api/my/distribution-surfaces?site=https://site-b.example'),
            env
        );
        const siteB = await siteBResponse.json();
        expect(siteB.meta.scopeKey).toContain('site-b.example');
        expect(
            siteB.data.entries.find((entry) => entry.id === 'information_presence').status
        ).toBe('not_active');
    });
});
