import { describe, it, expect, vi, beforeEach } from 'vitest'

// ── Mock KV ──────────────────────────────────────────────────────────
function createMockKV() {
  const store = new Map();
  return {
    get: vi.fn(async (key, type) => {
      const val = store.get(key);
      if (val === undefined) return null;
      return type === 'json' ? JSON.parse(val) : val;
    }),
    put: vi.fn(async (key, value) => {
      store.set(key, typeof value === 'string' ? value : JSON.stringify(value));
    }),
    delete: vi.fn(async (key) => store.delete(key)),
    _store: store,
  };
}

function createMockEnv(overrides = {}) {
  return {
    KV_ANALYTICS: createMockKV(),
    EMAIL_PROVIDER: 'brevo',
    BREVO_API_KEY: 'xkeysib-test-123',
    APP_URL: 'https://app.clodo.dev',
    APP_NAME: 'Clodo Visibility Engine',
    FROM_EMAIL: 'hello@clodo.dev',
    ...overrides,
  };
}

let sendWelcomeEmail, processLifecycleEmails, saveEmailPreferences, getEmailPreferences;

beforeEach(async () => {
  vi.resetModules();
  // Mock fetch for email sending
  global.fetch = vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: () => Promise.resolve({ messageId: 'test-msg-123' }),
  });
  const mod = await import('../../src/notifications/user-comms.mjs');
  sendWelcomeEmail = mod.sendWelcomeEmail;
  processLifecycleEmails = mod.processLifecycleEmails;
  saveEmailPreferences = mod.saveEmailPreferences;
  getEmailPreferences = mod.getEmailPreferences;
});


describe('User Communications', () => {
  describe('sendWelcomeEmail', () => {
    it('should send welcome email successfully', async () => {
      const env = createMockEnv();
      const result = await sendWelcomeEmail(env, 'user@test.com', { credits: 20, trialActivated: true });
      expect(result.sent).toBe(true);
    });

    it('should mark email as sent (dedup)', async () => {
      const env = createMockEnv();
      await sendWelcomeEmail(env, 'user@test.com');

      // Second call should be deduplicated
      const result2 = await sendWelcomeEmail(env, 'user@test.com');
      expect(result2.sent).toBe(false);
      expect(result2.reason).toBe('already_sent');
    });

    it('should skip if no email provider configured', async () => {
      const env = createMockEnv({ EMAIL_PROVIDER: undefined, BREVO_API_KEY: undefined });
      const result = await sendWelcomeEmail(env, 'user@test.com');
      expect(result.sent).toBe(false);
      expect(result.reason).toBe('no_email_provider');
    });

    it('should skip if user opted out of lifecycle emails', async () => {
      const env = createMockEnv();
      // Save opt-out preference
      await saveEmailPreferences(env, 'optout@test.com', { lifecycle: false });
      const result = await sendWelcomeEmail(env, 'optout@test.com');
      expect(result.sent).toBe(false);
      expect(result.reason).toBe('opted_out');
    });
  });

  describe('processLifecycleEmails', () => {
    it('should process empty prospect list without errors', async () => {
      const env = createMockEnv();
      const result = await processLifecycleEmails(env);
      expect(result).toHaveProperty('processed');
      expect(result.processed).toBe(0);
    });

    it('should iterate over prospects and process them', async () => {
      const env = createMockEnv();

      // Add prospects
      const email = 'prospect@test.com';
      await env.KV_ANALYTICS.put('prospects:all', JSON.stringify([email]));
      await env.KV_ANALYTICS.put(`prospect:${email}`, JSON.stringify({
        email,
        firstConnectedAt: new Date().toISOString(),
        lastConnectedAt: new Date().toISOString(),
        connectionCount: 1,
      }));

      // Add a subscription so we can test lifecycle stages
      await env.KV_ANALYTICS.put(`subscription:${email}`, JSON.stringify({
        plan: 'trial',
        status: 'active',
        trialUsed: true,
        activatedAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 10 * 86400000).toISOString(),
      }));

      const result = await processLifecycleEmails(env);
      expect(result.processed).toBe(1);
    });
  });

  describe('Email Preferences', () => {
    it('should save and retrieve preferences', async () => {
      const env = createMockEnv();
      const prefs = { lifecycle: true, productUpdates: false, seoTips: true, creditAlerts: true };
      await saveEmailPreferences(env, 'pref@test.com', prefs);

      const retrieved = await getEmailPreferences(env, 'pref@test.com');
      expect(retrieved.lifecycle).toBe(true);
      expect(retrieved.productUpdates).toBe(false);
      expect(retrieved.seoTips).toBe(true);
      expect(retrieved.creditAlerts).toBe(true);
    });

    it('should return default (all true) for new user', async () => {
      const env = createMockEnv();
      const prefs = await getEmailPreferences(env, 'new@test.com');
      // New user should get default prefs (all enabled)
      expect(prefs).toEqual(expect.objectContaining({
        lifecycle: true,
        productUpdates: true,
        seoTips: true,
        creditAlerts: true,
      }));
    });

    it('should allow toggling individual preferences', async () => {
      const env = createMockEnv();
      await saveEmailPreferences(env, 'toggle@test.com', {
        lifecycle: true,
        productUpdates: true,
        seoTips: false,
        creditAlerts: true,
      });

      const prefs = await getEmailPreferences(env, 'toggle@test.com');
      expect(prefs.seoTips).toBe(false);
      expect(prefs.lifecycle).toBe(true);
    });
  });
});

describe('User Communications — tenant sender threading', () => {
  it('sendWelcomeEmail passes tenant emailSender.fromAddress to Brevo sender field', async () => {
    const env = createMockEnv();
    const tenant = {
      config: {
        emailSender: {
          fromName: 'Acme Support',
          fromAddress: 'support@acme.com',
          subjectPrefix: '',
          replyToAddress: '',
        },
      },
    };
    const result = await sendWelcomeEmail(env, 'user@tenant-test.com', { tenant });
    expect(result.sent).toBe(true);
    const brevoCall = global.fetch.mock.calls.find(
      ([url]) => typeof url === 'string' && url.includes('brevo.com')
    );
    expect(brevoCall).toBeDefined();
    const body = JSON.parse(brevoCall[1].body);
    expect(body.sender.email).toBe('support@acme.com');
    expect(body.sender.name).toBe('Acme Support');
  });

  it('sendWelcomeEmail with null tenant sends without error', async () => {
    const env = createMockEnv();
    const result = await sendWelcomeEmail(env, 'user2@tenant-test.com', { tenant: null });
    expect(result.sent).toBe(true);
  });

  it('processLifecycleEmails accepts tenant param and processes without error', async () => {
    const env = createMockEnv();
    const tenant = {
      config: { emailSender: { fromName: '', fromAddress: '', subjectPrefix: '', replyToAddress: '' } },
    };
    const result = await processLifecycleEmails(env, tenant);
    expect(result).toHaveProperty('processed');
    expect(result.processed).toBe(0); // no prospects in empty KV
  });
});
