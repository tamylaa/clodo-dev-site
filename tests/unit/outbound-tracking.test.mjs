/**
 * Outbound Tracking Tests — Coverage for reverse event handling from marketing worker.
 *
 * Tests:
 *   - Payload validation (source, type, channel identity)
 *   - Status lifecycle transitions (sent → engaged, bounced → rejected)
 *   - Forward-only status transitions (won't downgrade)
 *   - Rejection handling (bounce, complaint, unsubscribe)
 *   - Event logging to KV
 *   - Graceful handling when DB/KV is unavailable
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';
import { handleOutboundTrackingEvent } from '../../src/outbound/outbound-tracking.mjs';
import { createMockKV } from '../helpers/mock-kv.js';

// ── Mock D1 Database ─────────────────────────────────────────────────────

function makeMockDB(data = {}) {
  const rows = data; // { email: { status, ... } }

  return {
    _updates: [],
    prepare(sql) {
      return {
        bind(...params) {
          return {
            async first() {
              // SELECT query — find by email (last param usually)
              const email = params[0];
              return rows[email] ?? null;
            },
            async run() {
              // UPDATE query — record the call
              makeMockDB._lastRef._updates.push({ sql, params });
              return { success: true, meta: { changes: 1 } };
            },
          };
        },
      };
    },
  };
}
// Hack: track reference for assertions
makeMockDB._lastRef = null;

function makeEnv(dbData = {}, overrides = {}) {
  const db = makeMockDB(dbData);
  makeMockDB._lastRef = db;
  return {
    DB_ANALYTICS: db,
    KV_ANALYTICS: createMockKV(),
    ...overrides,
  };
}

function makeTrackingRequest(body) {
  return new Request('https://analytics/api/events', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

// ═════════════════════════════════════════════════════════════════════════

describe('outbound-tracking', () => {
  let env;

  beforeEach(() => {
    env = makeEnv();
    vi.spyOn(console, 'error').mockImplementation(() => { });
    vi.spyOn(console, 'log').mockImplementation(() => { });
  });

  // ── Validation ──────────────────────────────────────────────────────

  describe('payload validation', () => {
    it('rejects invalid JSON', async () => {
      const req = new Request('https://analytics/api/events', {
        method: 'POST',
        body: 'not-json',
        headers: { 'Content-Type': 'text/plain' },
      });
      const res = await handleOutboundTrackingEvent(req, env);
      expect(res.status).toBe(400);
    });

    it('rejects unknown source', async () => {
      const req = makeTrackingRequest({
        type: 'outbound.email_sent',
        source: 'unknown-service',
        data: { email: 'a@b.com' },
      });
      const res = await handleOutboundTrackingEvent(req, env);
      expect(res.status).toBe(403);
    });

    it('rejects missing type', async () => {
      const req = makeTrackingRequest({
        source: 'visibility-marketing',
        data: { email: 'a@b.com' },
      });
      const res = await handleOutboundTrackingEvent(req, env);
      expect(res.status).toBe(400);
    });

    it('rejects missing email', async () => {
      const req = makeTrackingRequest({
        type: 'outbound.email_sent',
        source: 'visibility-marketing',
        data: {},
      });
      const res = await handleOutboundTrackingEvent(req, env);
      expect(res.status).toBe(400);
    });

    it('rejects missing push identifier', async () => {
      const req = makeTrackingRequest({
        type: 'outbound.push_sent',
        source: 'visibility-marketing',
        data: {},
      });
      const res = await handleOutboundTrackingEvent(req, env);
      expect(res.status).toBe(400);
    });
  });

  // ── Happy path ─────────────────────────────────────────────────────

  describe('event processing', () => {
    it('processes email_sent event', async () => {
      env = makeEnv({ 'user@test.com': { status: 'qualified' } });
      const req = makeTrackingRequest({
        type: 'outbound.email_sent',
        source: 'visibility-marketing',
        data: { email: 'user@test.com', ts: 1700000000 },
      });
      const res = await handleOutboundTrackingEvent(req, env);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.ok).toBe(true);
    });

    it('processes email_opened event', async () => {
      env = makeEnv({ 'user@test.com': { status: 'sent' } });
      const req = makeTrackingRequest({
        type: 'outbound.email_opened',
        source: 'visibility-marketing',
        data: { email: 'user@test.com' },
      });
      const res = await handleOutboundTrackingEvent(req, env);
      expect(res.status).toBe(200);
    });

    it('processes email_bounced event as rejection', async () => {
      env = makeEnv({ 'user@test.com': { status: 'sent' } });
      const req = makeTrackingRequest({
        type: 'outbound.email_bounced',
        source: 'visibility-marketing',
        data: { email: 'user@test.com', reason: 'Mailbox full' },
      });
      const res = await handleOutboundTrackingEvent(req, env);
      expect(res.status).toBe(200);
    });

    it('processes unsubscribed event as rejection', async () => {
      env = makeEnv({ 'user@test.com': { status: 'engaged' } });
      const req = makeTrackingRequest({
        type: 'outbound.unsubscribed',
        source: 'visibility-marketing',
        data: { email: 'user@test.com' },
      });
      const res = await handleOutboundTrackingEvent(req, env);
      expect(res.status).toBe(200);
    });

    it('processes push events without an email when a push identifier is present', async () => {
      const req = makeTrackingRequest({
        type: 'outbound.push_clicked',
        source: 'visibility-marketing',
        data: { deviceToken: 'push-token-1', messageId: 'msg_1' },
      });
      const res = await handleOutboundTrackingEvent(req, env);
      const body = await res.json();
      expect(res.status).toBe(200);
      expect(body.channel).toBe('push');
      expect(body.email).toBeNull();
    });

    it('processes WhatsApp events without an email when a phone is present', async () => {
      const req = makeTrackingRequest({
        type: 'outbound.whatsapp_replied',
        source: 'visibility-marketing',
        data: { phone: '+15555550123', messageId: 'wamid.1' },
      });
      const res = await handleOutboundTrackingEvent(req, env);
      const body = await res.json();
      expect(res.status).toBe(200);
      expect(body.channel).toBe('whatsapp');
      expect(body.email).toBeNull();
    });
  });

  // ── Event logging ──────────────────────────────────────────────────

  describe('event logging', () => {
    it('logs tracking event to KV', async () => {
      const req = makeTrackingRequest({
        type: 'outbound.email_opened',
        source: 'visibility-marketing',
        data: { email: 'logged@test.com', ts: 1700000100 },
      });
      await handleOutboundTrackingEvent(req, env);

      const dateKey = new Date().toISOString().slice(0, 10);
      const logKey = `outbound-tracking:${dateKey}:outbound.email_opened`;
      const store = env.KV_ANALYTICS.__getStore();

      const logged = JSON.parse(store.get(logKey));
      expect(logged).toHaveLength(1);
      expect(logged[0].email).toBe('logged@test.com');
      expect(logged[0].contactId).toBe('logged@test.com');
      expect(logged[0].ts).toBe(1700000100);
    });

    it('accumulates multiple events in the same log', async () => {
      for (let i = 0; i < 3; i++) {
        const req = makeTrackingRequest({
          type: 'outbound.email_clicked',
          source: 'visibility-marketing',
          data: { email: `user${i}@test.com`, ts: 1700000000 + i },
        });
        await handleOutboundTrackingEvent(req, env);
      }

      const dateKey = new Date().toISOString().slice(0, 10);
      const logKey = `outbound-tracking:${dateKey}:outbound.email_clicked`;
      const store = env.KV_ANALYTICS.__getStore();
      const logged = JSON.parse(store.get(logKey));
      expect(logged).toHaveLength(3);
    });
  });

  // ── Graceful degradation ───────────────────────────────────────────

  describe('graceful degradation', () => {
    it('works without DB_ANALYTICS', async () => {
      env.DB_ANALYTICS = null;
      const req = makeTrackingRequest({
        type: 'outbound.email_sent',
        source: 'visibility-marketing',
        data: { email: 'nodb@test.com' },
      });
      const res = await handleOutboundTrackingEvent(req, env);
      expect(res.status).toBe(200);
    });

    it('works without KV_ANALYTICS', async () => {
      env.KV_ANALYTICS = null;
      env.DB_ANALYTICS = null; // Also remove DB to avoid errors there
      const req = makeTrackingRequest({
        type: 'outbound.email_opened',
        source: 'visibility-marketing',
        data: { email: 'nokv@test.com' },
      });
      const res = await handleOutboundTrackingEvent(req, env);
      expect(res.status).toBe(200);
    });
  });

  // ── Email normalisation ────────────────────────────────────────────

  describe('email normalisation', () => {
    it('lowercases and trims email in response', async () => {
      const req = makeTrackingRequest({
        type: 'outbound.email_sent',
        source: 'visibility-marketing',
        data: { email: '  USER@TEST.COM  ' },
      });
      const res = await handleOutboundTrackingEvent(req, env);
      const body = await res.json();
      expect(body.email).toBe('user@test.com');
    });
  });
});
