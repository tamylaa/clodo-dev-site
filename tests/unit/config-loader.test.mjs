import { describe, it, expect, vi, beforeEach } from 'vitest';
import { loadConfig, saveConfig, loadConfigFromEnv, configKey, clearConfigCache } from '../../src/config/config-loader.mjs';

// ─── Helpers ────────────────────────────────────────────────────────────────

/** Minimal KV mock */
function mockKV(store = {}) {
  return {
    get: vi.fn(async (key) => store[key] ?? null),
    put: vi.fn(async (key, val) => { store[key] = val; }),
    delete: vi.fn(async (key) => { delete store[key]; }),
  };
}

/** Minimal env with SITE_URL for backward compat */
function minimalEnv(overrides = {}) {
  return {
    SITE_URL: 'sc-domain:test.example.com',
    ...overrides,
  };
}

// ─── Setup ───────────────────────────────────────────────────────────────────

beforeEach(() => {
  clearConfigCache();
});


// ─── configKey ───────────────────────────────────────────────────────────────

describe('configKey', () => {
  it('builds key from siteId', () => {
    expect(configKey('abc')).toBe('customer-config:abc');
  });

  it('handles complex siteId', () => {
    expect(configKey('store-foo-123')).toBe('customer-config:store-foo-123');
  });
});


// ─── loadConfig ──────────────────────────────────────────────────────────────

describe('loadConfig', () => {
  it('throws when siteId is missing', async () => {
    await expect(loadConfig({}, '')).rejects.toThrow(/siteId is required/);
  });

  it('loads config from KV when available', async () => {
    const stored = {
      site: { id: 'kv-site', domain: 'kv.com', siteUrl: 'sc-domain:kv.com', name: 'KV Site' },
    };
    const kv = mockKV({ 'customer-config:kv-site': JSON.stringify(stored) });
    const env = { KV_ANALYTICS: kv };

    const config = await loadConfig(env, 'kv-site');
    expect(config.site.id).toBe('kv-site');
    expect(config.site.domain).toBe('kv.com');
    expect(kv.get).toHaveBeenCalledWith('customer-config:kv-site');
  });

  it('falls back to env adapter when KV is empty', async () => {
    const kv = mockKV({});
    const env = { KV_ANALYTICS: kv, SITE_URL: 'sc-domain:env-fallback.com' };

    const config = await loadConfig(env, 'env-fallback');
    expect(config.site.domain).toBe('env-fallback.com');
  });

  it('falls back to env adapter when no KV binding', async () => {
    const env = { SITE_URL: 'sc-domain:no-kv.com' };
    const config = await loadConfig(env, 'no-kv');
    expect(config.site.domain).toBe('no-kv.com');
  });

  it('merges KV config with defaults', async () => {
    const partial = {
      site: { id: 'merge-test', domain: 'merge.com', siteUrl: 'sc-domain:merge.com', name: 'Merge' },
    };
    const kv = mockKV({ 'customer-config:merge-test': JSON.stringify(partial) });
    const env = { KV_ANALYTICS: kv };

    const config = await loadConfig(env, 'merge-test');
    // Should have defaults for sections not in the partial config
    expect(config.branding).toBeDefined();
    expect(config.thresholds).toBeDefined();
    expect(config.scoring).toBeDefined();
  });

  it('returns frozen config', async () => {
    const env = minimalEnv();
    const config = await loadConfig(env, 'freeze-test');
    expect(Object.isFrozen(config)).toBe(true);
    expect(() => { config.site.id = 'hacked'; }).toThrow();
  });

  it('caches results for same siteId', async () => {
    const kv = mockKV({});
    const env = { KV_ANALYTICS: kv, SITE_URL: 'sc-domain:cached.com' };

    const first = await loadConfig(env, 'cache-test');
    const second = await loadConfig(env, 'cache-test');

    expect(first).toBe(second); // Same object ref
    expect(kv.get).toHaveBeenCalledTimes(1); // Only hit KV once
  });

  it('bypasses cache when skipCache=true', async () => {
    const kv = mockKV({});
    const env = { KV_ANALYTICS: kv, SITE_URL: 'sc-domain:skip.com' };

    await loadConfig(env, 'skip-test');
    await loadConfig(env, 'skip-test', { skipCache: true });

    expect(kv.get).toHaveBeenCalledTimes(2);
  });

  it('throws in strict mode on invalid config', async () => {
    // No SITE_URL → required fields will be empty → invalid
    const env = {};
    await expect(loadConfig(env, 'strict-test', { strict: true })).rejects.toThrow(/Invalid customer configuration/);
  });

  it('warns but returns config on invalid config in non-strict mode', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const env = {};
    const config = await loadConfig(env, 'lenient-test');
    expect(config).toBeDefined();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('supports KV_CONFIG binding', async () => {
    const stored = {
      site: { id: 'cfg', domain: 'cfg.com', siteUrl: 'sc-domain:cfg.com', name: 'Cfg' },
    };
    const kv = mockKV({ 'customer-config:cfg': JSON.stringify(stored) });
    const env = { KV_CONFIG: kv };

    const config = await loadConfig(env, 'cfg');
    expect(config.site.id).toBe('cfg');
  });

  it('handles KV read errors gracefully', async () => {
    const kv = {
      get: vi.fn(async () => { throw new Error('KV timeout'); }),
      put: vi.fn(),
    };
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const env = { KV_ANALYTICS: kv, SITE_URL: 'sc-domain:fallback.com' };

    const config = await loadConfig(env, 'error-test');
    expect(config.site.domain).toBe('fallback.com');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});


// ─── saveConfig ──────────────────────────────────────────────────────────────

describe('saveConfig', () => {
  it('throws when no KV binding', async () => {
    await expect(saveConfig({}, 'x', {})).rejects.toThrow(/No KV binding/);
  });

  it('saves config to KV and returns validation result', async () => {
    const kv = mockKV({});
    const env = { KV_ANALYTICS: kv };
    const config = {
      site: { id: 'saved', domain: 'saved.com', siteUrl: 'sc-domain:saved.com', name: 'Saved' },
    };

    const result = await saveConfig(env, 'saved', config);
    expect(result).toHaveProperty('valid');
    expect(result).toHaveProperty('errors');
    expect(result).toHaveProperty('warnings');
    expect(kv.put).toHaveBeenCalledWith('customer-config:saved', expect.any(String));
  });

  it('merges with existing config by default', async () => {
    const initial = { site: { id: 's1', domain: 'd1.com', siteUrl: 'sc-domain:d1.com', name: 'D1' } };
    const kv = mockKV({ 'customer-config:s1': JSON.stringify(initial) });
    const env = { KV_ANALYTICS: kv };

    await saveConfig(env, 's1', { branding: { primaryColor: '#ff0000' } });

    const saved = JSON.parse(kv.put.mock.calls[0][1]);
    expect(saved.site.domain).toBe('d1.com'); // Kept from existing
    expect(saved.branding.primaryColor).toBe('#ff0000'); // New value
  });

  it('overwrites when merge=false', async () => {
    const initial = { site: { id: 's2', domain: 'd2.com', siteUrl: 'sc-domain:d2.com', name: 'D2' } };
    const kv = mockKV({ 'customer-config:s2': JSON.stringify(initial) });
    const env = { KV_ANALYTICS: kv };

    const replacement = { site: { id: 'new', domain: 'new.com', siteUrl: 'sc-domain:new.com', name: 'New' } };
    await saveConfig(env, 's2', replacement, { merge: false });

    const saved = JSON.parse(kv.put.mock.calls[0][1]);
    expect(saved.site.domain).toBe('new.com');
  });

  it('clears cache after save', async () => {
    const kv = mockKV({});
    const env = { KV_ANALYTICS: kv, SITE_URL: 'sc-domain:clear.com' };

    // Populate cache
    await loadConfig(env, 'clear-test');

    // Save new config → cache should be cleared
    await saveConfig(env, 'clear-test', {
      site: { id: 'clear-test', domain: 'updated.com', siteUrl: 'sc-domain:updated.com', name: 'Updated' },
    });

    // Next load should re-read from KV
    const config = await loadConfig(env, 'clear-test');
    expect(kv.get).toHaveBeenCalledTimes(3); // initial load + save's merge read + second load
  });
});


// ─── loadConfigFromEnv ───────────────────────────────────────────────────────

describe('loadConfigFromEnv', () => {
  it('builds config from env vars only', () => {
    const env = { SITE_URL: 'sc-domain:envonly.com', NOTIFY_EMAIL: 'true', WEBMASTER_EMAIL: 'admin@envonly.com' };
    const config = loadConfigFromEnv(env);
    expect(config.site.domain).toBe('envonly.com');
    expect(config.notifications.channels.email.enabled).toBe(true);
    expect(config.notifications.channels.email.recipient).toBe('admin@envonly.com');
  });

  it('includes defaults for missing env vars', () => {
    const config = loadConfigFromEnv({ SITE_URL: 'sc-domain:minimal.com' });
    expect(config.branding).toBeDefined();
    expect(config.scoring).toBeDefined();
    expect(config.thresholds).toBeDefined();
  });

  it('returns unfrozen config', () => {
    const config = loadConfigFromEnv({ SITE_URL: 'sc-domain:unfrozen.com' });
    expect(Object.isFrozen(config)).toBe(false);
    config.site.id = 'mutated'; // should not throw
    expect(config.site.id).toBe('mutated');
  });
});


// ─── clearConfigCache ────────────────────────────────────────────────────────

describe('clearConfigCache', () => {
  it('allows fresh reads after cache is cleared', async () => {
    const kv = mockKV({});
    const env = { KV_ANALYTICS: kv, SITE_URL: 'sc-domain:cc.com' };

    await loadConfig(env, 'cc-test');
    clearConfigCache();
    await loadConfig(env, 'cc-test');

    expect(kv.get).toHaveBeenCalledTimes(2);
  });
});
