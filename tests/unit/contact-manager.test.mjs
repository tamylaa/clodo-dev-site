/**
 * Contact Manager — Tests
 *
 * Validates contact CRUD, channel filtering, notification formatting,
 * validation rules, and environment parsing.
 *
 * Key risks tested:
 * - Contact preferences merge (not replace)
 * - Update on non-existent contact throws
 * - Channel filtering respects enabled flag
 * - Validation rules for email, WhatsApp, Slack
 * - parseContactsFromEnv handles comma-separated values
 */

import { describe, it, expect, vi } from 'vitest';
import {
  storeContact,
  getContact,
  listContacts,
  updateContactPreferences,
  getContactsByChannel,
  deleteContact,
  parseContactsFromEnv,
  validateContact,
  formatContactForNotification,
} from '../../src/storage/contact-manager.js';

// ── Mock KV ──────────────────────────────────────────────────────────────────

function createMockKV() {
  const store = new Map();
  return {
    get: vi.fn(async (key, type) => {
      const val = store.get(key);
      if (!val) return null;
      if (type === 'json') return JSON.parse(val);
      return val;
    }),
    put: vi.fn(async (key, val, opts) => {
      store.set(key, typeof val === 'string' ? val : JSON.stringify(val));
    }),
    delete: vi.fn(async (key) => store.delete(key)),
    list: vi.fn(async ({ prefix } = {}) => {
      const keys = [...store.keys()]
        .filter(k => !prefix || k.startsWith(prefix))
        .map(name => ({ name }));
      return { keys };
    }),
    _store: store,
  };
}

// ── CRUD Operations ──────────────────────────────────────────────────────────

describe('Contact CRUD', () => {
  it('stores and retrieves a contact', async () => {
    const kv = createMockKV();
    const data = { name: 'Alice', email: 'alice@test.com' };
    const id = await storeContact(kv, 'alice-1', data);
    expect(id).toBe('alice-1');

    const contact = await getContact(kv, 'alice-1');
    expect(contact.name).toBe('Alice');
    expect(contact.email).toBe('alice@test.com');
    expect(contact.contactId).toBe('alice-1');
    expect(contact.createdAt).toBeDefined();
    expect(contact.updatedAt).toBeDefined();
  });

  it('returns null for missing contact', async () => {
    const kv = createMockKV();
    expect(await getContact(kv, 'nonexistent')).toBeNull();
  });

  it('lists all contacts', async () => {
    const kv = createMockKV();
    await storeContact(kv, 'c1', { name: 'A', email: 'a@t.com' });
    await storeContact(kv, 'c2', { name: 'B', email: 'b@t.com' });

    const contacts = await listContacts(kv);
    expect(contacts).toHaveLength(2);
  });

  it('deletes a contact', async () => {
    const kv = createMockKV();
    await storeContact(kv, 'del-1', { name: 'Gone', email: 'x@t.com' });
    await deleteContact(kv, 'del-1');
    expect(await getContact(kv, 'del-1')).toBeNull();
  });
});

// ── Preferences ──────────────────────────────────────────────────────────────

describe('Contact Preferences', () => {
  it('merges preferences (does not replace)', async () => {
    const kv = createMockKV();
    await storeContact(kv, 'pref-1', {
      name: 'P',
      email: 'p@t.com',
      preferences: { email: { enabled: true }, frequency: 'daily' },
    });

    const updated = await updateContactPreferences(kv, 'pref-1', {
      slack: { enabled: true },
    });

    expect(updated.preferences.email.enabled).toBe(true); // preserved
    expect(updated.preferences.slack.enabled).toBe(true);  // added
  });

  it('throws when updating non-existent contact', async () => {
    const kv = createMockKV();
    await expect(
      updateContactPreferences(kv, 'missing', { email: { enabled: false } })
    ).rejects.toThrow('Contact not found');
  });

  it('sets updatedAt on preferences change', async () => {
    const kv = createMockKV();
    await storeContact(kv, 'ts-1', { name: 'T', email: 't@t.com' });
    const updated = await updateContactPreferences(kv, 'ts-1', { email: { enabled: true } });
    expect(updated.preferences.updatedAt).toBeDefined();
  });
});

// ── Channel Filtering ────────────────────────────────────────────────────────

describe('getContactsByChannel', () => {
  it('returns only contacts with channel enabled', async () => {
    const kv = createMockKV();
    await storeContact(kv, 'email-1', {
      name: 'E1', email: 'e1@t.com',
      preferences: { enabled: true, email: { enabled: true } },
    });
    await storeContact(kv, 'slack-1', {
      name: 'S1', email: 's1@t.com',
      preferences: { enabled: true, slack: { enabled: true } },
    });
    await storeContact(kv, 'email-2', {
      name: 'E2', email: 'e2@t.com',
      preferences: { enabled: true, email: { enabled: false } },
    });

    const emailContacts = await getContactsByChannel(kv, 'email');
    expect(emailContacts).toHaveLength(1);
    expect(emailContacts[0].name).toBe('E1');
  });

  it('excludes globally disabled contacts', async () => {
    const kv = createMockKV();
    await storeContact(kv, 'disabled', {
      name: 'Disabled', email: 'd@t.com',
      preferences: { enabled: false, email: { enabled: true } },
    });

    const contacts = await getContactsByChannel(kv, 'email');
    expect(contacts).toHaveLength(0);
  });
});

// ── Validation ───────────────────────────────────────────────────────────────

describe('validateContact', () => {
  it('accepts valid email contact', () => {
    const result = validateContact({ id: 'c1', type: 'email', address: 'user@example.com' });
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('rejects invalid email', () => {
    const result = validateContact({ id: 'c1', type: 'email', address: 'not-an-email' });
    expect(result.valid).toBe(false);
    expect(result.errors).toContain('Invalid email address');
  });

  it('requires ID, type, and address', () => {
    const result = validateContact({});
    expect(result.valid).toBe(false);
    expect(result.errors).toContain('Contact ID is required');
    expect(result.errors).toContain('Contact type is required');
    expect(result.errors).toContain('Contact address is required');
  });

  it('validates WhatsApp format (must start with +)', () => {
    expect(validateContact({ id: 'w1', type: 'whatsapp', address: '+1234567890' }).valid).toBe(true);
    expect(validateContact({ id: 'w2', type: 'whatsapp', address: 'whatsapp:+1234567890' }).valid).toBe(true);
    expect(validateContact({ id: 'w3', type: 'whatsapp', address: '1234567890' }).valid).toBe(false);
  });

  it('validates Slack format (must start with # or @)', () => {
    expect(validateContact({ id: 's1', type: 'slack', address: '#general' }).valid).toBe(true);
    expect(validateContact({ id: 's2', type: 'slack', address: '@admin' }).valid).toBe(true);
    expect(validateContact({ id: 's3', type: 'slack', address: 'general' }).valid).toBe(false);
  });
});

// ── parseContactsFromEnv ─────────────────────────────────────────────────────

describe('parseContactsFromEnv', () => {
  it('parses comma-separated emails', () => {
    const env = { WEBMASTER_EMAILS: 'a@t.com, b@t.com' };
    const contacts = parseContactsFromEnv(env);
    expect(contacts).toHaveLength(2);
    expect(contacts[0].type).toBe('email');
    expect(contacts[0].address).toBe('a@t.com');
    expect(contacts[1].address).toBe('b@t.com');
  });

  it('parses WhatsApp numbers', () => {
    const env = { WEBMASTER_WHATSAPP_NUMBERS: '+1234567890, +9876543210' };
    const contacts = parseContactsFromEnv(env);
    expect(contacts).toHaveLength(2);
    expect(contacts[0].type).toBe('whatsapp');
  });

  it('parses Slack channels', () => {
    const env = { SLACK_CHANNELS: '#general, #alerts' };
    const contacts = parseContactsFromEnv(env);
    expect(contacts).toHaveLength(2);
    expect(contacts[0].type).toBe('slack');
  });

  it('parses all channels combined', () => {
    const env = {
      WEBMASTER_EMAILS: 'a@t.com',
      WEBMASTER_WHATSAPP_NUMBERS: '+123',
      SLACK_CHANNELS: '#test',
    };
    const contacts = parseContactsFromEnv(env);
    expect(contacts).toHaveLength(3);
  });

  it('returns empty for missing env vars', () => {
    expect(parseContactsFromEnv({})).toEqual([]);
  });

  it('uses NOTIFICATION_FREQUENCY env var', () => {
    const env = { WEBMASTER_EMAILS: 'a@t.com', NOTIFICATION_FREQUENCY: 'daily' };
    const contacts = parseContactsFromEnv(env);
    expect(contacts[0].preferences.frequency).toBe('daily');
  });

  it('defaults frequency to weekly', () => {
    const env = { WEBMASTER_EMAILS: 'a@t.com' };
    const contacts = parseContactsFromEnv(env);
    expect(contacts[0].preferences.frequency).toBe('weekly');
  });
});

// ── formatContactForNotification ─────────────────────────────────────────────

describe('formatContactForNotification', () => {
  it('formats email contact', () => {
    const result = formatContactForNotification({
      type: 'email',
      address: 'user@t.com',
      preferences: { email: { enabled: true } },
    });
    expect(result.email.recipient).toBe('user@t.com');
    expect(result.email.enabled).toBe(true);
  });

  it('formats WhatsApp contact', () => {
    const result = formatContactForNotification({
      type: 'whatsapp',
      address: '+123',
      preferences: { whatsapp: { enabled: true } },
    });
    expect(result.whatsapp.phoneNumber).toBe('+123');
  });

  it('formats Slack contact', () => {
    const result = formatContactForNotification({
      type: 'slack',
      address: '#general',
      preferences: { slack: { enabled: true } },
    });
    expect(result.slack.channel).toBe('#general');
  });

  it('defaults enabled to true when preferences missing', () => {
    const result = formatContactForNotification({ type: 'email', address: 'x@t.com' });
    expect(result.email.enabled).toBe(true);
  });
});
