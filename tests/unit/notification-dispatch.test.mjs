import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * Notification Dispatch — Unit Tests
 *
 * Tests the notification dispatch flow including:
 * - sent-marking only after successful delivery
 * - failure handling (all channels fail → recs NOT marked sent)
 * - channel routing based on contacts config
 * - parseContactsFromEnv
 */

let dispatchNotifications, parseContactsFromEnv;

// Mock all senders
vi.mock('../../src/notifications/email-formatter.js', () => ({
  formatEmailNotification: vi.fn(() => '<html>email</html>'),
  formatEmailNotificationPlainText: vi.fn(() => 'email text')
}));

vi.mock('@internal/cloudflare-wl-platform/email', () => ({
  sendEmailNotification: vi.fn(async () => ({ messageId: 'msg-123' }))
}));

vi.mock('../../src/notifications/whatsapp-sender.js', () => ({
  formatWhatsAppNotification: vi.fn(() => 'whatsapp msg'),
  sendWhatsAppNotification: vi.fn(async () => ({ messageSid: 'sid-456' }))
}));

vi.mock('../../src/notifications/slack-sender.js', () => ({
  sendSlackNotification: vi.fn(async () => ({}))
}));

vi.mock('../../src/notifications/push-sender.mjs', () => ({
  buildPushNotificationDescriptor: vi.fn(() => ({
    ready: true,
    reason: null,
    provider: 'fcm',
    payload: {
      title: 'ClientBrand update',
      body: 'Open the cockpit',
      senderName: 'ClientBrand',
      icon: 'https://cdn.clientbrand.com/icon.png',
      deepLinkUrl: 'https://app.clientbrand.com/my',
      topic: 'clientbrand',
      priority: 'high',
    },
    request: {
      gatewayUrl: 'https://push.gateway.test/send',
      apiKey: '',
      appId: null,
    },
  })),
  sendPushNotification: vi.fn(async () => ({ requestId: 'push-123' })),
}));

vi.mock('../../src/ai/action-tracker.mjs', () => ({
  createActionTracker: vi.fn(() => ({
    updateRecommendationStatus: vi.fn(async () => { })
  }))
}));

function makeEnv(overrides = {}) {
  return {
    KV_ANALYTICS: { get: vi.fn(), put: vi.fn() },
    KV_NOTIFICATIONS: { get: vi.fn(), put: vi.fn() },
    EMAIL_PROVIDER: 'brevo',
    EMAIL_API_KEY: 'test-key',
    NOTIFY_EMAIL: 'true',
    WEBMASTER_EMAIL: 'test@example.com',
    NOTIFY_WHATSAPP: 'false',
    NOTIFY_SLACK: 'false',
    ...overrides
  };
}

const testRecs = [
  { id: 'rec-1', type: 'seo', priority: 'high', title: 'Fix titles' },
  { id: 'rec-2', type: 'content', priority: 'medium', title: 'Add schema' }
];

const testData = {
  timestamp: '2025-01-01T00:00:00Z',
  summary: { avgCTR: 0.02, avgPosition: 8 }
};

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();

  const mod = await import('../../src/notifications/index.js');
  dispatchNotifications = mod.dispatchNotifications;
  parseContactsFromEnv = mod.parseContactsFromEnv;
});

afterEach(() => { vi.restoreAllMocks(); });

// ── parseContactsFromEnv ───────────────────────────────────────────

describe('parseContactsFromEnv', () => {
  it('parses email contacts from env', () => {
    const contacts = parseContactsFromEnv({
      NOTIFY_EMAIL: 'true',
      WEBMASTER_EMAIL: 'admin@test.com',
      NOTIFY_WHATSAPP: 'false',
      NOTIFY_SLACK: 'false'
    });
    expect(contacts.email.enabled).toBe(true);
    expect(contacts.email.recipient).toBe('admin@test.com');
    expect(contacts.whatsapp.enabled).toBe(false);
    expect(contacts.slack.enabled).toBe(false);
  });

  it('handles missing env vars gracefully', () => {
    const contacts = parseContactsFromEnv({});
    expect(contacts.email.enabled).toBe(false);
    expect(contacts.email.recipient).toBeUndefined();
  });
});

// ── dispatchNotifications ──────────────────────────────────────────

describe('dispatchNotifications', () => {
  it('marks recs as sent when email succeeds', async () => {
    const { createActionTracker } = await import('../../src/ai/action-tracker.mjs');
    const updateSpy = vi.fn(async () => { });
    createActionTracker.mockReturnValue({ updateRecommendationStatus: updateSpy });

    const contacts = { email: { enabled: true, recipient: 'test@example.com' } };
    const env = makeEnv();

    const result = await dispatchNotifications(env, testRecs, testData, contacts);

    expect(result.email.success).toBe(true);
    // Both recs should be marked as sent
    expect(updateSpy).toHaveBeenCalledTimes(2);
    expect(updateSpy).toHaveBeenCalledWith('rec-1', expect.objectContaining({ status: 'sent' }));
    expect(updateSpy).toHaveBeenCalledWith('rec-2', expect.objectContaining({ status: 'sent' }));
  });

  it('does NOT mark recs as sent when all channels fail', async () => {
    const { createActionTracker } = await import('../../src/ai/action-tracker.mjs');
    const updateSpy = vi.fn(async () => { });
    createActionTracker.mockReturnValue({ updateRecommendationStatus: updateSpy });

    const { sendEmailNotification } = await import('@internal/cloudflare-wl-platform/email');
    sendEmailNotification.mockRejectedValueOnce(new Error('SMTP down'));

    const contacts = { email: { enabled: true, recipient: 'test@example.com' } };
    const env = makeEnv();

    const result = await dispatchNotifications(env, testRecs, testData, contacts);

    expect(result.email).toBeNull();
    expect(result.errors.length).toBe(1);
    expect(result.errors[0].channel).toBe('email');
    // Recs should NOT be marked as sent
    expect(updateSpy).not.toHaveBeenCalled();
  });

  it('marks sent when at least one channel succeeds', async () => {
    const { createActionTracker } = await import('../../src/ai/action-tracker.mjs');
    const updateSpy = vi.fn(async () => { });
    createActionTracker.mockReturnValue({ updateRecommendationStatus: updateSpy });

    const { sendEmailNotification } = await import('@internal/cloudflare-wl-platform/email');
    sendEmailNotification.mockRejectedValueOnce(new Error('SMTP down'));

    const { sendSlackNotification } = await import('../../src/notifications/slack-sender.js');
    sendSlackNotification.mockResolvedValueOnce({});

    const contacts = {
      email: { enabled: true, recipient: 'test@example.com' },
      slack: { enabled: true, webhookUrl: 'https://hooks.slack.com/xxx', channel: '#test' }
    };
    const env = makeEnv();

    const result = await dispatchNotifications(env, testRecs, testData, contacts);

    expect(result.email).toBeNull(); // email failed
    expect(result.slack.success).toBe(true);
    // Recs should be marked as sent because Slack succeeded
    expect(updateSpy).toHaveBeenCalledTimes(2);
  });

  it('skips disabled channels', async () => {
    const { sendEmailNotification } = await import('@internal/cloudflare-wl-platform/email');

    const contacts = {
      email: { enabled: false, recipient: 'test@example.com' },
      whatsapp: { enabled: false }
    };
    const result = await dispatchNotifications(makeEnv(), testRecs, testData, contacts);

    expect(result.email).toBeNull();
    expect(result.whatsapp).toBeNull();
    expect(sendEmailNotification).not.toHaveBeenCalled();
  });

  it('skips email when API key is missing', async () => {
    const contacts = { email: { enabled: true, recipient: 'test@example.com' } };
    const env = makeEnv({ EMAIL_API_KEY: undefined });

    const result = await dispatchNotifications(env, testRecs, testData, contacts);

    expect(result.email).toBeNull();
    expect(result.errors.length).toBe(1);
    expect(result.errors[0].error).toContain('EMAIL_API_KEY');
  });

  it('dispatches branded push when communications push is enabled', async () => {
    const contacts = {
      email: { enabled: false },
      push: { enabled: true, gatewayUrl: 'https://push.gateway.test/send' },
      branding: { productName: 'ClientBrand' },
      communications: {
        push: {
          enabled: true,
          provider: 'fcm',
          senderName: 'ClientBrand',
          iconUrl: 'https://cdn.clientbrand.com/icon.png',
          deepLinkBaseUrl: 'https://app.clientbrand.com/my',
        },
      },
    };

    const result = await dispatchNotifications(makeEnv(), testRecs, testData, contacts);

    expect(result.push.success).toBe(true);
    expect(result.push.provider).toBe('fcm');
  });

  it('skips push delivery when descriptor is not ready', async () => {
    const { buildPushNotificationDescriptor, sendPushNotification } = await import('../../src/notifications/push-sender.mjs');
    buildPushNotificationDescriptor.mockReturnValueOnce({
      ready: false,
      reason: 'missing_gateway_url',
      provider: 'fcm',
      payload: {},
      request: {},
    });

    const contacts = {
      email: { enabled: false },
      push: { enabled: true },
      communications: {
        push: {
          enabled: true,
          provider: 'fcm',
        },
      },
    };

    const result = await dispatchNotifications(makeEnv(), testRecs, testData, contacts);

    expect(result.push.success).toBe(false);
    expect(result.push.skipped).toBe(true);
    expect(result.push.reason).toBe('missing_gateway_url');
    expect(sendPushNotification).not.toHaveBeenCalled();
  });

  it('returns results summary with all channels', async () => {
    const contacts = { email: { enabled: true, recipient: 'test@example.com' } };
    const result = await dispatchNotifications(makeEnv(), testRecs, testData, contacts);

    expect(result).toHaveProperty('email');
    expect(result).toHaveProperty('whatsapp');
    expect(result).toHaveProperty('slack');
    expect(result).toHaveProperty('push');
    expect(result).toHaveProperty('errors');
  });
});
