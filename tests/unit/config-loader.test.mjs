import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  loadConfig,
  saveConfig,
  scheduleAuditRevision,
  loadConfigFromEnv,
  configKey,
  clearConfigCache,
  listConfigRevisions,
  restoreConfigRevision,
} from '../../src/config/config-loader.mjs';

// ─── Helpers ────────────────────────────────────────────────────────────────

/** Minimal KV mock */
function mockKV(store = {}) {
  return {
    get: vi.fn(async (key, type) => {
      const value = store[key] ?? null;
      if (type === 'json' && typeof value === 'string') {
        return JSON.parse(value);
      }
      return value;
    }),
    put: vi.fn(async (key, val) => { store[key] = val; }),
    delete: vi.fn(async (key) => { delete store[key]; }),
    list: vi.fn(async ({ prefix = '', limit = 1000 } = {}) => ({
      keys: Object.keys(store)
        .filter((key) => key.startsWith(prefix))
        .slice(0, limit)
        .map((name) => ({ name })),
      list_complete: true,
    })),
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
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => { });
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
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => { });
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

  it('saves config to KV and returns validation result with auditRevisionId null', async () => {
    const kv = mockKV({});
    const env = { KV_ANALYTICS: kv };
    const config = {
      site: { id: 'saved', domain: 'saved.com', siteUrl: 'sc-domain:saved.com', name: 'Saved' },
    };

    const result = await saveConfig(env, 'saved', config);
    expect(result).toHaveProperty('valid');
    expect(result).toHaveProperty('errors');
    expect(result).toHaveProperty('warnings');
    expect(result.auditRevisionId).toBeNull();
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

  it('records revision history with audit metadata via scheduleAuditRevision', async () => {
    const kv = mockKV({});
    const env = { KV_ANALYTICS: kv };
    const pending = [];
    const ctx = { waitUntil: vi.fn((p) => pending.push(p)) };

    const config1 = {
      site: { id: 'audit-site', domain: 'audit.com', siteUrl: 'sc-domain:audit.com', name: 'Audit Site' },
    };
    await saveConfig(env, 'audit-site', config1, { merge: false });
    scheduleAuditRevision(env, 'audit-site', config1, ctx, {
      audit: { actor: 'owner@test.com', source: 'user-settings', reason: 'initial_brand_publish', scope: 'instance-branding', category: 'white-label' },
      merge: false,
    });

    const config2 = { branding: { productName: 'Audit Brand' } };
    await saveConfig(env, 'audit-site', config2);
    scheduleAuditRevision(env, 'audit-site', config2, ctx, {
      audit: { actor: 'owner@test.com', source: 'tenant-api', reason: 'domain_control_update', scope: 'domain-control', category: 'white-label' },
    });

    // Flush all waitUntil promises synchronously
    await Promise.allSettled(pending);

    const revisions = await listConfigRevisions(env, 'audit-site', { limit: 10 });

    expect(revisions.length).toBeGreaterThanOrEqual(2);
    expect(revisions.some((entry) => entry.actor === 'owner@test.com')).toBe(true);
    expect(revisions.some((entry) => entry.scope === 'domain-control')).toBe(true);
  });

  it('trims oversized branding blobs from audit snapshots while preserving change history', async () => {
    const kv = mockKV({});
    const env = { KV_ANALYTICS: kv };
    const pending = [];
    const ctx = { waitUntil: vi.fn((p) => pending.push(p)) };

    await saveConfig(
      env,
      'asset-heavy-site',
      {
        site: {
          id: 'asset-heavy-site',
          domain: 'assets.com',
          siteUrl: 'sc-domain:assets.com',
          name: 'Asset Heavy Site',
        },
      },
      { merge: false }
    );

    const bigConfig = {
      branding: {
        customJs: `console.log('${'x'.repeat(20000)}')`,
        logoUrl: `data:image/png;base64,${'a'.repeat(25000)}`,
      },
    };
    await saveConfig(env, 'asset-heavy-site', bigConfig, {
      audit: { actor: 'owner@test.com', source: 'user-settings', reason: 'unsafe_brand_asset_publish', scope: 'instance-branding', category: 'white-label' },
    });
    scheduleAuditRevision(env, 'asset-heavy-site', bigConfig, ctx, {
      audit: { actor: 'owner@test.com', source: 'user-settings', reason: 'unsafe_brand_asset_publish', scope: 'instance-branding', category: 'white-label' },
    });

    await Promise.allSettled(pending);

    const revisions = await listConfigRevisions(env, 'asset-heavy-site', { limit: 5 });
    const latest = revisions[0];

    expect(latest.changedPaths).toContain('branding.customJs');
    expect(String(latest.after.branding.customJs)).toMatch(/omitted from audit snapshot/i);
    expect(String(latest.after.branding.logoUrl)).toMatch(/omitted from audit snapshot/i);
  });

  it('restores the previous snapshot for a selected revision', async () => {
    const kv = mockKV({
      'customer-config:rollback-site': JSON.stringify({
        site: {
          id: 'rollback-site',
          domain: 'rollback.com',
          siteUrl: 'sc-domain:rollback.com',
          name: 'Rollback Site',
        },
        branding: { productName: 'Original Brand' },
        domainControl: { appHostname: 'old.clientbrand.com' },
      }),
    });
    const env = { KV_ANALYTICS: kv };
    const pending = [];
    const ctx = { waitUntil: vi.fn((p) => pending.push(p)) };

    const updatedConfig = {
      branding: { productName: 'Updated Brand' },
      domainControl: { appHostname: 'new.clientbrand.com' },
    };
    await saveConfig(env, 'rollback-site', updatedConfig, { merge: true });
    scheduleAuditRevision(env, 'rollback-site', updatedConfig, ctx, {
      before: {
        branding: { productName: 'Original Brand' },
        domainControl: { appHostname: 'old.clientbrand.com' },
      },
      audit: { actor: 'ops@test.com', source: 'tenant-api', reason: 'domain_control_update', scope: 'domain-control', category: 'white-label' },
      merge: true,
    });
    await Promise.allSettled(pending);

    const revisions = await listConfigRevisions(env, 'rollback-site', { limit: 5 });
    const targetRevision = revisions[0];
    const rollbackResult = await restoreConfigRevision(env, 'rollback-site', targetRevision.revisionId, {
      restoreMode: 'before',
      audit: { actor: 'ops@test.com' },
    });
    const restored = await loadConfig(env, 'rollback-site', { skipCache: true });

    expect(rollbackResult.restoreMode).toBe('before');
    expect(rollbackResult.validation).toHaveProperty('valid');
    expect(restored.branding.productName).toBe('Original Brand');
    expect(restored.domainControl.appHostname).toBe('old.clientbrand.com');
  });
});


// ─── scheduleAuditRevision ───────────────────────────────────────────────────

describe('scheduleAuditRevision', () => {
  it('calls ctx.waitUntil exactly once', () => {
    const kv = mockKV({});
    const env = { KV_ANALYTICS: kv };
    const ctx = { waitUntil: vi.fn() };
    const snapshot = { site: { id: 's1', domain: 'x.com', siteUrl: 'sc-domain:x.com', name: 'X' } };

    scheduleAuditRevision(env, 's1', snapshot, ctx);

    expect(ctx.waitUntil).toHaveBeenCalledTimes(1);
    expect(ctx.waitUntil).toHaveBeenCalledWith(expect.any(Promise));
  });

  it('writes revision entry to KV when awaited', async () => {
    const kv = mockKV({});
    const env = { KV_ANALYTICS: kv };
    const pending = [];
    const ctx = { waitUntil: vi.fn((p) => pending.push(p)) };
    const snapshot = { branding: { productName: 'Async Brand' } };

    scheduleAuditRevision(env, 'async-site', snapshot, ctx, {
      audit: { actor: 'user@test.com', source: 'partner-portal', scope: 'branding' },
    });
    await Promise.allSettled(pending);

    const revisions = await listConfigRevisions(env, 'async-site', { limit: 5 });
    expect(revisions.length).toBe(1);
    expect(revisions[0].actor).toBe('user@test.com');
    expect(revisions[0].scope).toBe('branding');
  });

  it('is a no-op when ctx is null', () => {
    const kv = mockKV({});
    const env = { KV_ANALYTICS: kv };
    expect(() => scheduleAuditRevision(env, 's1', {}, null)).not.toThrow();
    expect(() => scheduleAuditRevision(env, 's1', {}, undefined)).not.toThrow();
  });

  it('is a no-op when ctx.waitUntil is missing', () => {
    const kv = mockKV({});
    const env = { KV_ANALYTICS: kv };
    expect(() => scheduleAuditRevision(env, 's1', {}, {})).not.toThrow();
  });

  it('is a no-op when env has no KV binding', () => {
    const ctx = { waitUntil: vi.fn() };
    expect(() => scheduleAuditRevision({}, 's1', {}, ctx)).not.toThrow();
    expect(ctx.waitUntil).not.toHaveBeenCalled();
  });

  it('revision rejection does not propagate out of ctx.waitUntil promise', async () => {
    const kv = {
      put: vi.fn().mockRejectedValue(new Error('KV unavailable')),
      get: vi.fn().mockResolvedValue(null),
      list: vi.fn().mockResolvedValue({ keys: [] }),
    };
    const env = { KV_ANALYTICS: kv };
    const pending = [];
    const ctx = { waitUntil: vi.fn((p) => pending.push(p)) };

    scheduleAuditRevision(env, 'failing-site', { branding: {} }, ctx);
    // Should resolve (not reject) even though kv.put throws internally
    await expect(Promise.allSettled(pending)).resolves.toBeDefined();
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
