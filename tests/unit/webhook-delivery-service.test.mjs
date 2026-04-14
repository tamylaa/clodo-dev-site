import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
    listWebhookSubscriptions,
    createWebhookSubscription,
    updateWebhookSubscription,
    deleteWebhookSubscription,
    signWebhookPayload,
    resolveOutboundEventName,
    buildWebhookPayload,
    sanitizeWebhookPayload,
    WEBHOOK_STATUS,
    MAX_SUBSCRIPTIONS_PER_TENANT,
} from '../../src/tenancy/webhook-delivery-service.mjs';

// ── In-memory KV stub ────────────────────────────────────────────────────────

function makeKV() {
    const store = new Map();
    return {
        async get(key) { return store.get(key) ?? null; },
        async put(key, value, _opts) { store.set(key, value); },
        async delete(key) { store.delete(key); },
        _store: store,
    };
}

// ── listWebhookSubscriptions ─────────────────────────────────────────────────

describe('listWebhookSubscriptions', () => {
    it('returns empty array when no subscriptions exist', async () => {
        const kv = makeKV();
        const result = await listWebhookSubscriptions(kv, 'tenant-a');
        expect(result).toEqual([]);
    });

    it('returns subscriptions without exposing secrets', async () => {
        const kv = makeKV();
        const { subscription } = await createWebhookSubscription(kv, 'tenant-a', {
            url: 'https://example.com/hook',
            events: ['account.created'],
        });
        const list = await listWebhookSubscriptions(kv, 'tenant-a');
        expect(list).toHaveLength(1);
        expect(list[0].id).toBe(subscription.id);
        expect(list[0].secret).toBeUndefined();
    });
});

// ── createWebhookSubscription ────────────────────────────────────────────────

describe('createWebhookSubscription', () => {
    it('creates a subscription with a secret', async () => {
        const kv = makeKV();
        const { subscription, secret } = await createWebhookSubscription(kv, 'tenant-b', {
            url: 'https://hooks.partner.com/notify',
        });
        expect(subscription.url).toBe('https://hooks.partner.com/notify');
        expect(subscription.status).toBe(WEBHOOK_STATUS.ACTIVE);
        expect(typeof secret).toBe('string');
        expect(secret.length).toBeGreaterThan(32);
        expect(subscription.secret).toBeUndefined();
    });

    it('defaults events to wildcard when not provided', async () => {
        const kv = makeKV();
        const { subscription } = await createWebhookSubscription(kv, 'tenant-b', {
            url: 'https://hooks.partner.com/notify',
        });
        expect(subscription.events).toEqual(['*']);
    });

    it('rejects a non-HTTPS URL', async () => {
        const kv = makeKV();
        await expect(
            createWebhookSubscription(kv, 'tenant-b', { url: 'http://insecure.com/hook' })
        ).rejects.toMatchObject({ code: 'INVALID_URL', status: 400 });
    });

    it('enforces the per-tenant subscription cap', async () => {
        const kv = makeKV();
        for (let i = 0; i < MAX_SUBSCRIPTIONS_PER_TENANT; i++) {
            await createWebhookSubscription(kv, 'tenant-cap', {
                url: `https://example.com/hook-${i}`,
            });
        }
        await expect(
            createWebhookSubscription(kv, 'tenant-cap', { url: 'https://example.com/hook-extra' })
        ).rejects.toMatchObject({ code: 'QUOTA_EXCEEDED', status: 429 });
    });
});

// ── updateWebhookSubscription ────────────────────────────────────────────────

describe('updateWebhookSubscription', () => {
    it('updates the URL and events', async () => {
        const kv = makeKV();
        const { subscription } = await createWebhookSubscription(kv, 'tenant-c', {
            url: 'https://old.example.com/hook',
            events: ['*'],
        });
        const updated = await updateWebhookSubscription(kv, 'tenant-c', subscription.id, {
            url: 'https://new.example.com/hook',
            events: ['account.created', 'billing.plan_upgraded'],
        });
        expect(updated.url).toBe('https://new.example.com/hook');
        expect(updated.events).toEqual(['account.created', 'billing.plan_upgraded']);
    });

    it('pauses and re-activates a subscription', async () => {
        const kv = makeKV();
        const { subscription } = await createWebhookSubscription(kv, 'tenant-c', {
            url: 'https://example.com/hook',
        });
        const paused = await updateWebhookSubscription(kv, 'tenant-c', subscription.id, {
            status: WEBHOOK_STATUS.PAUSED,
        });
        expect(paused.status).toBe(WEBHOOK_STATUS.PAUSED);
        const active = await updateWebhookSubscription(kv, 'tenant-c', subscription.id, {
            status: WEBHOOK_STATUS.ACTIVE,
        });
        expect(active.status).toBe(WEBHOOK_STATUS.ACTIVE);
    });

    it('throws 404 for a non-existent subscription', async () => {
        const kv = makeKV();
        await expect(
            updateWebhookSubscription(kv, 'tenant-c', 'does-not-exist', { url: 'https://x.com/h' })
        ).rejects.toMatchObject({ status: 404 });
    });

    it('does not expose the secret after update', async () => {
        const kv = makeKV();
        const { subscription } = await createWebhookSubscription(kv, 'tenant-c', {
            url: 'https://example.com/hook',
        });
        const updated = await updateWebhookSubscription(kv, 'tenant-c', subscription.id, {
            description: 'Updated',
        });
        expect(updated.secret).toBeUndefined();
    });
});

// ── deleteWebhookSubscription ────────────────────────────────────────────────

describe('deleteWebhookSubscription', () => {
    it('removes a subscription and updates the list', async () => {
        const kv = makeKV();
        const { subscription } = await createWebhookSubscription(kv, 'tenant-d', {
            url: 'https://example.com/hook',
        });
        await deleteWebhookSubscription(kv, 'tenant-d', subscription.id);
        const list = await listWebhookSubscriptions(kv, 'tenant-d');
        expect(list).toHaveLength(0);
    });

    it('throws 404 for a non-existent subscription', async () => {
        const kv = makeKV();
        await expect(
            deleteWebhookSubscription(kv, 'tenant-d', 'no-such-id')
        ).rejects.toMatchObject({ status: 404 });
    });
});

// ── signWebhookPayload ───────────────────────────────────────────────────────

describe('signWebhookPayload', () => {
    it('returns a hex string', async () => {
        const sig = await signWebhookPayload('aabbccddeeff', '{"event":"test"}');
        expect(typeof sig).toBe('string');
        expect(/^[0-9a-f]+$/.test(sig)).toBe(true);
    });

    it('produces deterministic output for the same inputs', async () => {
        const secret = 'mysecret1234';
        const body = '{"data":"stable"}';
        const sig1 = await signWebhookPayload(secret, body);
        const sig2 = await signWebhookPayload(secret, body);
        expect(sig1).toBe(sig2);
    });

    it('produces different output for different bodies', async () => {
        const secret = 'mysecret1234';
        const sig1 = await signWebhookPayload(secret, '{"event":"a"}');
        const sig2 = await signWebhookPayload(secret, '{"event":"b"}');
        expect(sig1).not.toBe(sig2);
    });
});

// ── resolveOutboundEventName ─────────────────────────────────────────────────

describe('resolveOutboundEventName', () => {
    it('maps canonical event to partner_safe name with namespace', () => {
        const name = resolveOutboundEventName('user.signup', {
            eventNameMode: 'partner_safe',
            eventNamespace: 'acme',
        });
        expect(name).toBe('acme.account.created');
    });

    it('returns canonical name when mode is canonical', () => {
        const name = resolveOutboundEventName('user.signup', {
            eventNameMode: 'canonical',
            eventNamespace: 'acme',
        });
        expect(name).toBe('user.signup');
    });

    it('uses default namespace when not specified', () => {
        const name = resolveOutboundEventName('plan.upgraded', { eventNameMode: 'partner_safe' });
        expect(name).toBe('partner.billing.plan_upgraded');
    });

    it('passes through unmapped events with namespace', () => {
        const name = resolveOutboundEventName('custom.internal.thing', {
            eventNameMode: 'partner_safe',
            eventNamespace: 'ns',
        });
        expect(name).toBe('ns.custom.internal.thing');
    });
});

// ── buildWebhookPayload ──────────────────────────────────────────────────────

describe('buildWebhookPayload', () => {
    it('includes event name, timestamp, id, and data', () => {
        const payload = buildWebhookPayload('account.created', { userId: '123' }, {}, 'delivery-1');
        expect(payload.event).toBe('account.created');
        expect(payload.data).toEqual({ userId: '123' });
        expect(payload.id).toBe('delivery-1');
        expect(typeof payload.timestamp).toBe('string');
    });

    it('suppresses _source when hideVendorMetadata is true (default)', () => {
        const payload = buildWebhookPayload('message.sent', {}, { hideVendorMetadata: true }, 'd1');
        expect(payload._source).toBeUndefined();
    });

    it('includes _source when hideVendorMetadata is false', () => {
        const payload = buildWebhookPayload('message.sent', {}, { hideVendorMetadata: false }, 'd2');
        expect(payload._source).toBe('visibility-analytics');
    });

    it('includes publicSenderName and publicBaseUrl when provided', () => {
        const payload = buildWebhookPayload(
            'account.created',
            {},
            { publicSenderName: 'Acme', publicBaseUrl: 'https://api.acme.com' },
            'd3'
        );
        expect(payload.sender).toBe('Acme');
        expect(payload.origin).toBe('https://api.acme.com');
    });

    it('sanitizes nested payload data', () => {
        const payload = buildWebhookPayload(
            'account.created',
            {
                userId: '123',
                attemptedAt: new Date('2025-01-01T00:00:00Z'),
                optional: undefined,
                fn: () => 'x',
                nested: { count: Number.NaN, total: Number.POSITIVE_INFINITY, valid: true },
            },
            {},
            'd4'
        );
        expect(payload.data.userId).toBe('123');
        expect(payload.data.optional).toBeUndefined();
        expect(payload.data.fn).toBeUndefined();
        expect(payload.data.attemptedAt).toBe('2025-01-01T00:00:00.000Z');
        expect(payload.data.nested.count).toBeNull();
        expect(payload.data.nested.total).toBeNull();
    });
});

describe('sanitizeWebhookPayload', () => {
    it('returns empty object for non-object roots', () => {
        expect(sanitizeWebhookPayload('string-root')).toEqual({});
        expect(sanitizeWebhookPayload(42)).toEqual({});
        expect(sanitizeWebhookPayload(null)).toEqual({});
    });

    it('serializes supported primitives and strips unsupported entries', () => {
        const payload = sanitizeWebhookPayload({
            ok: true,
            score: 98,
            amount: BigInt(42),
            createdAt: new Date('2026-01-01T00:00:00Z'),
            removeMe: undefined,
            skipFn: () => { },
            nested: {
                keep: 'value',
                nope: Symbol('x'),
            },
        });

        expect(payload).toEqual({
            ok: true,
            score: 98,
            amount: '42',
            createdAt: '2026-01-01T00:00:00.000Z',
            nested: {
                keep: 'value',
            },
        });
    });
});
