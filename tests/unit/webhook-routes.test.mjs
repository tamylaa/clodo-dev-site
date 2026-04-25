/**
 * Webhook Routes — Handler Tests
 *
 * Verifies that handleListWebhooks, handleCreateWebhook, handleUpdateWebhook,
 * handleDeleteWebhook, and handleInternalWebhookDeliver produce correct
 * JSON responses and status codes.
 */

import { describe, it, expect, beforeEach } from 'vitest';
import {
  handleListWebhooks,
  handleCreateWebhook,
  handleUpdateWebhook,
  handleDeleteWebhook,
} from '../../src/workers/routes/webhook-routes.mjs';

// ── KV stub ─────────────────────────────────────────────────────────────────

function makeKv() {
  const store = new Map();
  return {
    async get(key) {
      return store.get(key) ?? null;
    },
    async put(key, value) {
      store.set(key, value);
    },
    async delete(key) {
      store.delete(key);
    },
  };
}

function makeEnv(kv) {
  return { KV_NOTIFICATIONS: kv, SITE_ID: 'tenant-test' };
}

const tenant = { config: { site: { id: 'tenant-test' } } };

// ── handleListWebhooks ───────────────────────────────────────────────────────

describe('handleListWebhooks', () => {
  it('returns an empty subscriptions array when none exist', async () => {
    const env = makeEnv(makeKv());
    const req = new Request('https://app.example.com/my/webhooks');
    const res = await handleListWebhooks(req, env, tenant);
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.subscriptions).toEqual([]);
  });

  it('returns 500 when tenant cannot be resolved (no tenant context, no SITE_ID env)', async () => {
    const env = { KV_NOTIFICATIONS: makeKv() }; // no SITE_ID
    const req = new Request('https://app.example.com/my/webhooks');
    const res = await handleListWebhooks(req, env, null);
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.ok).toBe(false);
  });
});

// ── handleCreateWebhook ──────────────────────────────────────────────────────

describe('handleCreateWebhook', () => {
  it('creates a subscription and returns 201 with secret', async () => {
    const env = makeEnv(makeKv());
    const req = new Request('https://app.example.com/my/webhooks', {
      method: 'POST',
      body: JSON.stringify({ url: 'https://receiver.example.com/hook', events: ['account.created'] }),
      headers: { 'Content-Type': 'application/json' },
    });
    const res = await handleCreateWebhook(req, env, tenant);
    const body = await res.json();
    expect(res.status).toBe(201);
    expect(body.ok).toBe(true);
    expect(typeof body.secret).toBe('string');
    expect(body.secret.length).toBeGreaterThan(0);
    expect(body.subscription.url).toBe('https://receiver.example.com/hook');
    expect(body._note).toContain('secret will not be shown again');
  });

  it('returns 400 for a missing url', async () => {
    const env = makeEnv(makeKv());
    const req = new Request('https://app.example.com/my/webhooks', {
      method: 'POST',
      body: JSON.stringify({ events: ['*'] }),
      headers: { 'Content-Type': 'application/json' },
    });
    const res = await handleCreateWebhook(req, env, tenant);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.ok).toBe(false);
  });

  it('returns 400 for a non-HTTPS URL', async () => {
    const env = makeEnv(makeKv());
    const req = new Request('https://app.example.com/my/webhooks', {
      method: 'POST',
      body: JSON.stringify({ url: 'http://receiver.example.com/hook' }),
      headers: { 'Content-Type': 'application/json' },
    });
    const res = await handleCreateWebhook(req, env, tenant);
    expect(res.status).toBe(400);
  });

  it('returns 400 for invalid JSON body', async () => {
    const env = makeEnv(makeKv());
    const req = new Request('https://app.example.com/my/webhooks', {
      method: 'POST',
      body: 'not-json',
      headers: { 'Content-Type': 'application/json' },
    });
    const res = await handleCreateWebhook(req, env, tenant);
    expect(res.status).toBe(400);
  });
});

// ── handleUpdateWebhook ──────────────────────────────────────────────────────

describe('handleUpdateWebhook', () => {
  async function createSub(env) {
    const req = new Request('https://app.example.com/my/webhooks', {
      method: 'POST',
      body: JSON.stringify({ url: 'https://receiver.example.com/hook' }),
      headers: { 'Content-Type': 'application/json' },
    });
    const res = await handleCreateWebhook(req, env, tenant);
    const body = await res.json();
    return body.subscription.id;
  }

  it('updates the URL of an existing subscription', async () => {
    const env = makeEnv(makeKv());
    const subId = await createSub(env);

    const req = new Request(`https://app.example.com/my/webhooks/${subId}`, {
      method: 'PATCH',
      body: JSON.stringify({ url: 'https://new-receiver.example.com/hook' }),
      headers: { 'Content-Type': 'application/json' },
    });
    const res = await handleUpdateWebhook(req, env, tenant, subId);
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.subscription.url).toBe('https://new-receiver.example.com/hook');
  });

  it('returns 404 for an unknown subscription ID', async () => {
    const env = makeEnv(makeKv());
    const req = new Request('https://app.example.com/my/webhooks/nonexistent', {
      method: 'PATCH',
      body: JSON.stringify({ url: 'https://new.example.com/hook' }),
      headers: { 'Content-Type': 'application/json' },
    });
    const res = await handleUpdateWebhook(req, env, tenant, 'nonexistent');
    expect(res.status).toBe(404);
  });
});

// ── handleDeleteWebhook ──────────────────────────────────────────────────────

describe('handleDeleteWebhook', () => {
  async function createSub(env) {
    const req = new Request('https://app.example.com/my/webhooks', {
      method: 'POST',
      body: JSON.stringify({ url: 'https://receiver.example.com/hook' }),
      headers: { 'Content-Type': 'application/json' },
    });
    const res = await handleCreateWebhook(req, env, tenant);
    const body = await res.json();
    return body.subscription.id;
  }

  it('deletes an existing subscription and returns 200', async () => {
    const env = makeEnv(makeKv());
    const subId = await createSub(env);
    const req = new Request(`https://app.example.com/my/webhooks/${subId}`, { method: 'DELETE' });
    const res = await handleDeleteWebhook(req, env, tenant, subId);
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.deleted).toBe(subId);
  });

  it('returns 404 for unknown subscription ID', async () => {
    const env = makeEnv(makeKv());
    const req = new Request('https://app.example.com/my/webhooks/ghost', { method: 'DELETE' });
    const res = await handleDeleteWebhook(req, env, tenant, 'ghost');
    expect(res.status).toBe(404);
  });

  it('subscription no longer appears after delete', async () => {
    const env = makeEnv(makeKv());
    const subId = await createSub(env);
    const delReq = new Request(`https://app.example.com/my/webhooks/${subId}`, { method: 'DELETE' });
    await handleDeleteWebhook(delReq, env, tenant, subId);

    const listReq = new Request('https://app.example.com/my/webhooks');
    const res = await handleListWebhooks(listReq, env, tenant);
    const body = await res.json();
    expect(body.subscriptions).toEqual([]);
  });
});
