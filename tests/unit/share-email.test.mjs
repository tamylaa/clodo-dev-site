/**
 * Tests for share-email.mjs — Server-side email sharing for task share links.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock dependencies
vi.mock('@internal/cloudflare-wl-platform/email', () => ({
  sendEmailNotification: vi.fn(async () => ({ ok: true })),
}));
vi.mock('../../src/i18n/index.mjs', () => ({
  t: vi.fn((key, params) => {
    if (key === 'share.channel.emailSubject') return `Check out: ${params?.title || 'SEO Task'}`;
    return key;
  }),
}));
vi.mock('@internal/cloudflare-wl-platform/brand', async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    resolveBrand: vi.fn(() => ({
      ...actual.PLATFORM_DEFAULTS,
      emailFromAddr: 'product@clodo.dev',
      emailFromName: 'Visibility Engine',
    })),
  };
});

import { handleShareEmail } from '../../src/sharing/share-email.mjs';
import { sendEmailNotification } from '@internal/cloudflare-wl-platform/email';

// ── Helpers ──────────────────────────────────────────────────────────

function createMockKV() {
  const store = new Map();
  return {
    get: vi.fn(async (key) => store.get(key) ?? null),
    put: vi.fn(async (key, value, opts) => store.set(key, value)),
    _store: store,
  };
}

function createEnv(overrides = {}) {
  return {
    KV_ANALYTICS: createMockKV(),
    EMAIL_PROVIDER: 'brevo',
    EMAIL_API_KEY: 'test-api-key-123',
    EMAIL_FROM: 'noreply@test.com',
    EMAIL_FROM_NAME: 'Test Analytics',
    ...overrides,
  };
}

function makeRequest(body) {
  return new Request('https://visibility.clodo.dev/api/share-email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const validBody = {
  to: 'recipient@example.com',
  shareUrl: 'https://visibility.clodo.dev/s/abc123',
  taskTitle: 'Optimize title tags for main landing pages',
  taskId: 'task-42',
};

beforeEach(() => {
  vi.clearAllMocks();
});

// ── Tests ────────────────────────────────────────────────────────────

describe('share-email.mjs', () => {
  describe('handleShareEmail — input validation', () => {
    it('rejects missing email address', async () => {
      const req = makeRequest({ ...validBody, to: '' });
      const res = await handleShareEmail(req, createEnv(), 'sender@test.com');
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.ok).toBe(false);
      expect(data.error).toMatch(/email/i);
    });

    it('rejects email without @ symbol', async () => {
      const req = makeRequest({ ...validBody, to: 'not-an-email' });
      const res = await handleShareEmail(req, createEnv(), 'sender@test.com');
      expect(res.status).toBe(400);
    });

    it('rejects missing shareUrl', async () => {
      const req = makeRequest({ ...validBody, shareUrl: '' });
      const res = await handleShareEmail(req, createEnv(), 'sender@test.com');
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toMatch(/share url/i);
    });

    it('rejects null to field', async () => {
      const req = makeRequest({ ...validBody, to: null });
      const res = await handleShareEmail(req, createEnv(), 'sender@test.com');
      expect(res.status).toBe(400);
    });
  });

  describe('handleShareEmail — successful send', () => {
    it('sends email and returns ok', async () => {
      const env = createEnv();
      const req = makeRequest(validBody);
      const res = await handleShareEmail(req, env, 'sender@test.com');

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.ok).toBe(true);

      expect(sendEmailNotification).toHaveBeenCalledOnce();
      const [config, to, htmlBody, textBody] = sendEmailNotification.mock.calls[0];
      expect(to).toBe('recipient@example.com');
      expect(config.provider).toBe('brevo');
      expect(config.apiKey).toBe('test-api-key-123');
      expect(config.subject).toContain('Optimize title tags');
      expect(htmlBody).toContain('Task Shared With You');
      expect(htmlBody).toContain(validBody.shareUrl);
      expect(textBody).toContain(validBody.shareUrl);
    });

    it('increments rate limit counter in KV', async () => {
      const env = createEnv();
      const req = makeRequest(validBody);
      await handleShareEmail(req, env, 'sender@test.com');

      // KV.put is called for rate limit counter + event bus persistence
      expect(env.KV_ANALYTICS.put).toHaveBeenCalled();
      // First call should be the rate limit counter
      const rateLimitCall = env.KV_ANALYTICS.put.mock.calls.find(c => c[0].startsWith('share-email:'));
      expect(rateLimitCall).toBeDefined();
      const [key, value, opts] = rateLimitCall;
      expect(key).toMatch(/^share-email:sender@test\.com:/);
      expect(value).toBe('1');
      expect(opts.expirationTtl).toBe(3600);
    });

    it('derives sender name from email', async () => {
      const env = createEnv();
      const req = makeRequest(validBody);
      await handleShareEmail(req, env, 'john.doe@company.com');

      const htmlBody = sendEmailNotification.mock.calls[0][2];
      expect(htmlBody).toContain('john.doe');
    });

    it('handles missing taskTitle gracefully', async () => {
      const env = createEnv();
      const req = makeRequest({ ...validBody, taskTitle: undefined });
      const res = await handleShareEmail(req, env, 'sender@test.com');

      expect(res.status).toBe(200);
      const htmlBody = sendEmailNotification.mock.calls[0][2];
      expect(htmlBody).toContain('SEO Task');
    });

    it('truncates long taskTitle in subject', async () => {
      const env = createEnv();
      const longTitle = 'A'.repeat(100);
      const req = makeRequest({ ...validBody, taskTitle: longTitle });
      await handleShareEmail(req, env, 'sender@test.com');

      const [config] = sendEmailNotification.mock.calls[0];
      // Subject title should be truncated to 60 chars
      expect(config.subject.length).toBeLessThanOrEqual(80);
    });
    it('uses brand fallback for from address when EMAIL_FROM not set', async () => {
      const env = createEnv({ EMAIL_FROM: undefined, EMAIL_FROM_NAME: undefined });
      const req = makeRequest(validBody);
      await handleShareEmail(req, env, 'sender@test.com');

      const [config] = sendEmailNotification.mock.calls[0];
      expect(config.fromAddress).toBe('product@clodo.dev');
      expect(config.fromName).toBe('Visibility Engine');
    });
  });

  describe('handleShareEmail — rate limiting', () => {
    it('allows up to 10 emails per hour', async () => {
      const env = createEnv();
      // Simulate 9 already sent
      env.KV_ANALYTICS.get.mockResolvedValue('9');

      const req = makeRequest(validBody);
      const res = await handleShareEmail(req, env, 'sender@test.com');

      expect(res.status).toBe(200);
      expect(sendEmailNotification).toHaveBeenCalledOnce();
    });

    it('blocks at 10 emails per hour', async () => {
      const env = createEnv();
      env.KV_ANALYTICS.get.mockResolvedValue('10');

      const req = makeRequest(validBody);
      const res = await handleShareEmail(req, env, 'sender@test.com');

      expect(res.status).toBe(429);
      const data = await res.json();
      expect(data.error).toMatch(/rate limit/i);
      expect(sendEmailNotification).not.toHaveBeenCalled();
    });

    it('treats missing KV count as 0', async () => {
      const env = createEnv();
      env.KV_ANALYTICS.get.mockResolvedValue(null);

      const req = makeRequest(validBody);
      const res = await handleShareEmail(req, env, 'sender@test.com');

      expect(res.status).toBe(200);
    });
  });

  describe('handleShareEmail — ctx async offload', () => {
    it('calls ctx.waitUntil and returns 200 immediately', async () => {
      const env = createEnv();
      const ctx = { waitUntil: vi.fn() };
      const req = makeRequest(validBody);

      const res = await handleShareEmail(req, env, 'sender@test.com', ctx);

      expect(res.status).toBe(200);
      expect(ctx.waitUntil).toHaveBeenCalledTimes(1);
      expect(ctx.waitUntil).toHaveBeenCalledWith(expect.any(Promise));
    });

    it('with ctx, delivery runs asynchronously after response', async () => {
      const env = createEnv();
      let captured;
      const ctx = { waitUntil: vi.fn((p) => { captured = p; }) };
      const req = makeRequest(validBody);

      await handleShareEmail(req, env, 'sender@test.com', ctx);

      // sendEmailNotification not yet called (async)
      // (it may be called based on microtask timing, but ctx.waitUntil was invoked)
      expect(ctx.waitUntil).toHaveBeenCalledOnce();

      // Await the offloaded work
      await captured;
      expect(sendEmailNotification).toHaveBeenCalledOnce();
    });

    it('with ctx, delivery failure does not result in 500 response', async () => {
      sendEmailNotification.mockRejectedValueOnce(new Error('SMTP timeout'));
      const env = createEnv();
      const pending = [];
      const ctx = { waitUntil: vi.fn((p) => pending.push(p)) };
      const req = makeRequest(validBody);

      const res = await handleShareEmail(req, env, 'sender@test.com', ctx);

      // Response should still be 200 (fire-and-forget — error swallowed)
      expect(res.status).toBe(200);
      // Awaiting the deferred work should not throw
      await expect(Promise.allSettled(pending)).resolves.toBeDefined();
    });

    it('without ctx falls back to synchronous path and reports SMTP error as 500', async () => {
      sendEmailNotification.mockRejectedValueOnce(new Error('SMTP timeout'));
      const env = createEnv();
      const req = makeRequest(validBody);

      const res = await handleShareEmail(req, env, 'sender@test.com');

      expect(res.status).toBe(500);
    });
  });

  describe('handleShareEmail — error handling', () => {
    it('returns 503 when EMAIL_API_KEY is missing', async () => {
      const env = createEnv({ EMAIL_API_KEY: undefined });

      const req = makeRequest(validBody);
      const res = await handleShareEmail(req, env, 'sender@test.com');

      expect(res.status).toBe(503);
      const data = await res.json();
      expect(data.error).toMatch(/not configured/i);
    });

    it('returns 500 when email sending fails', async () => {
      sendEmailNotification.mockRejectedValueOnce(new Error('SMTP timeout'));
      const env = createEnv();

      const req = makeRequest(validBody);
      const res = await handleShareEmail(req, env, 'sender@test.com');

      expect(res.status).toBe(500);
      const data = await res.json();
      expect(data.error).toMatch(/failed/i);
    });

    it('returns 400 for invalid JSON body', async () => {
      const req = new Request('https://visibility.clodo.dev/api/share-email', {
        method: 'POST',
        body: 'not json',
      });
      const res = await handleShareEmail(req, createEnv(), 'sender@test.com');

      expect(res.status).toBe(400);
    });

    it('tolerates missing KV_ANALYTICS (nullish)', async () => {
      const env = createEnv({ KV_ANALYTICS: undefined });

      const req = makeRequest(validBody);
      const res = await handleShareEmail(req, env, 'sender@test.com');

      // Should still attempt to send (rate limit check uses optional chaining)
      expect(res.status).toBe(200);
    });
  });

  describe('handleShareEmail — email content', () => {
    it('HTML body contains all required elements', async () => {
      const env = createEnv();
      const req = makeRequest(validBody);
      await handleShareEmail(req, env, 'sender@test.com');

      const htmlBody = sendEmailNotification.mock.calls[0][2];
      // Structure
      expect(htmlBody).toContain('<!DOCTYPE html>');
      expect(htmlBody).toContain('Task Shared With You');
      // Task title in card
      expect(htmlBody).toContain('Optimize title tags');
      // Share URL as link
      expect(htmlBody).toContain('href="https://visibility.clodo.dev/s/abc123"');
      // CTA button
      expect(htmlBody).toContain('View Task');
      // Footer
      expect(htmlBody).toContain('sender@test.com');
      expect(htmlBody).toContain('via Visibility Engine');
    });

    it('plain text body is readable', async () => {
      const env = createEnv();
      const req = makeRequest(validBody);
      await handleShareEmail(req, env, 'sender@test.com');

      const textBody = sendEmailNotification.mock.calls[0][3];
      expect(textBody).toContain('shared an SEO task');
      expect(textBody).toContain(validBody.taskTitle);
      expect(textBody).toContain(validBody.shareUrl);
    });

    it('HTML-escapes user input to prevent XSS', async () => {
      const env = createEnv();
      const xssBody = {
        ...validBody,
        taskTitle: '<script>alert("xss")</script>',
      };
      const req = makeRequest(xssBody);
      await handleShareEmail(req, env, 'sender@test.com');

      const htmlBody = sendEmailNotification.mock.calls[0][2];
      expect(htmlBody).not.toContain('<script>');
      expect(htmlBody).toContain('&lt;script&gt;');
    });
  });
});
