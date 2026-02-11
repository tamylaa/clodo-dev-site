import { describe, it, expect, beforeEach } from 'vitest'
import { AnalyticsConfigManager, createAnalyticsConfigManager } from '../../src/ai/config-manager.mjs'

/**
 * Config Manager — Comprehensive Unit Tests
 *
 * Tests getDefaultConfig, CRUD operations, templates, helpers,
 * validation, bulk operations.
 */

function makeKV(initial = {}) {
  const store = new Map(Object.entries(initial))
  return {
    get: async (k) => store.get(k) ?? null,
    put: async (k, v) => store.set(k, v),
    delete: async (k) => store.delete(k)
  }
}

function makeEnv(kvData = {}) {
  return { KV_CONFIG: makeKV(kvData) }
}

describe('AnalyticsConfigManager', () => {
  let mgr

  beforeEach(() => {
    mgr = new AnalyticsConfigManager(makeEnv())
  })

  // ── Factory ──────────────────────────────────────────────────────

  describe('createAnalyticsConfigManager', () => {
    it('creates an instance from env', () => {
      const m = createAnalyticsConfigManager(makeEnv())
      expect(m).toBeInstanceOf(AnalyticsConfigManager)
    })
  })

  // ── getDefaultConfig ─────────────────────────────────────────────

  describe('getDefaultConfig', () => {
    it('returns config with all expected top-level keys', () => {
      const cfg = mgr.getDefaultConfig()
      expect(cfg).toHaveProperty('siteUrl')
      expect(cfg).toHaveProperty('notificationChannels')
      expect(cfg).toHaveProperty('dataSources')
      expect(cfg).toHaveProperty('thresholds')
      expect(cfg).toHaveProperty('schedule')
      expect(cfg).toHaveProperty('contacts')
      expect(cfg).toHaveProperty('features')
      expect(cfg).toHaveProperty('performance')
    })

    it('has correct default thresholds', () => {
      const cfg = mgr.getDefaultConfig()
      expect(cfg.thresholds.minImpressions).toBe(1000)
      expect(cfg.thresholds.minClicks).toBe(10)
      expect(cfg.thresholds.ctrThreshold).toBe(0.01)
      expect(cfg.thresholds.positionThreshold).toBe(20)
    })

    it('has correct default notification channels', () => {
      const cfg = mgr.getDefaultConfig()
      expect(cfg.notificationChannels.email).toBe(true)
      expect(cfg.notificationChannels.whatsapp).toBe(false)
      expect(cfg.notificationChannels.slack).toBe(false)
    })

    it('has correct default data sources', () => {
      const cfg = mgr.getDefaultConfig()
      expect(cfg.dataSources.gsc).toBe(true)
      expect(cfg.dataSources.bing).toBe(true)
      expect(cfg.dataSources.cloudflare).toBe(true)
    })

    it('has correct default schedule', () => {
      const cfg = mgr.getDefaultConfig()
      expect(cfg.schedule.frequency).toBe('weekly')
      expect(cfg.schedule.time).toBe('09:00')
      expect(cfg.schedule.timezone).toBe('UTC')
    })

    it('has correct default performance settings', () => {
      const cfg = mgr.getDefaultConfig()
      expect(cfg.performance.cacheEnabled).toBe(true)
      expect(cfg.performance.cacheTtl).toBe(3600)
      expect(cfg.performance.parallelProcessing).toBe(true)
      expect(cfg.performance.timeout).toBe(30000)
    })
  })

  // ── getConfig / setConfig / updateConfig / deleteConfig ──────────

  describe('CRUD operations', () => {
    it('getConfig returns null when no config stored', async () => {
      const config = await mgr.getConfig('unknown-site')
      expect(config).toBeNull()
    })

    it('setConfig stores and getConfig retrieves', async () => {
      const cfg = { siteUrl: 'https://example.com', foo: 'bar' }
      await mgr.setConfig('site-1', cfg)
      const retrieved = await mgr.getConfig('site-1')
      expect(retrieved).toEqual(cfg)
    })

    it('updateConfig merges with existing config', async () => {
      const initial = { siteUrl: 'https://example.com', contacts: [] }
      await mgr.setConfig('site-1', initial)
      const updated = await mgr.updateConfig('site-1', { siteUrl: 'https://new.com' })
      expect(updated.siteUrl).toBe('https://new.com')
      expect(updated.contacts).toEqual([])
    })

    it('updateConfig creates from defaults when no existing config', async () => {
      const updated = await mgr.updateConfig('new-site', { siteUrl: 'https://fresh.com' })
      expect(updated.siteUrl).toBe('https://fresh.com')
      // Should have merged with defaults
      expect(updated.thresholds).toBeDefined()
      expect(updated.notificationChannels).toBeDefined()
    })

    it('deleteConfig removes config', async () => {
      await mgr.setConfig('site-1', { siteUrl: 'https://example.com' })
      await mgr.deleteConfig('site-1')
      const retrieved = await mgr.getConfig('site-1')
      expect(retrieved).toBeNull()
    })
  })

  // ── getSiteConfig ────────────────────────────────────────────────

  describe('getSiteConfig', () => {
    it('returns config when found', async () => {
      await mgr.setConfig('site-1', { siteUrl: 'https://example.com' })
      const cfg = await mgr.getSiteConfig('site-1')
      expect(cfg.siteUrl).toBe('https://example.com')
    })

    it('returns defaults when config not found', async () => {
      const cfg = await mgr.getSiteConfig('nonexistent')
      expect(cfg).toEqual(mgr.getDefaultConfig())
    })
  })

  // ── Helper Accessors ─────────────────────────────────────────────

  describe('helper accessors', () => {
    it('getNotificationChannels returns channels', async () => {
      const channels = await mgr.getNotificationChannels('no-exist')
      expect(channels.email).toBe(true)
    })

    it('getDataSources returns sources', async () => {
      const sources = await mgr.getDataSources('no-exist')
      expect(sources.gsc).toBe(true)
    })

    it('getThresholds returns thresholds', async () => {
      const thresh = await mgr.getThresholds('no-exist')
      expect(thresh.minImpressions).toBe(1000)
    })

    it('getSchedule returns schedule', async () => {
      const sched = await mgr.getSchedule('no-exist')
      expect(sched.frequency).toBe('weekly')
    })

    it('getContacts returns contacts array', async () => {
      const contacts = await mgr.getContacts('no-exist')
      expect(Array.isArray(contacts)).toBe(true)
    })

    it('getFeatures returns features', async () => {
      const features = await mgr.getFeatures('no-exist')
      expect(features.predictiveAnalytics).toBe(true)
    })

    it('getPerformanceSettings returns performance config', async () => {
      const perf = await mgr.getPerformanceSettings('no-exist')
      expect(perf.cacheTtl).toBe(3600)
    })
  })

  // ── Dynamic Update Helpers ───────────────────────────────────────

  describe('dynamic update helpers', () => {
    it('updateNotificationChannels updates channels', async () => {
      const result = await mgr.updateNotificationChannels('site-1', { email: false, whatsapp: true, slack: false })
      expect(result.notificationChannels.email).toBe(false)
      expect(result.notificationChannels.whatsapp).toBe(true)
    })

    it('updateDataSources updates sources', async () => {
      const result = await mgr.updateDataSources('site-1', { gsc: true, bing: false, cloudflare: false })
      expect(result.dataSources.bing).toBe(false)
    })

    it('updateThresholds updates thresholds', async () => {
      const result = await mgr.updateThresholds('site-1', { minImpressions: 5000 })
      expect(result.thresholds.minImpressions).toBe(5000)
    })

    it('updateSchedule updates schedule', async () => {
      const result = await mgr.updateSchedule('site-1', { frequency: 'daily', time: '08:00', timezone: 'EST' })
      expect(result.schedule.frequency).toBe('daily')
    })

    it('addContact adds a contact', async () => {
      const result = await mgr.addContact('site-1', { name: 'John', email: 'john@example.com' })
      expect(result.contacts).toHaveLength(1)
      expect(result.contacts[0].name).toBe('John')
    })

    it('removeContact removes by index', async () => {
      await mgr.addContact('site-1', { name: 'Alice' })
      await mgr.addContact('site-1', { name: 'Bob' })
      const result = await mgr.removeContact('site-1', 0)
      expect(result.contacts).toHaveLength(1)
      expect(result.contacts[0].name).toBe('Bob')
    })

    it('updateFeatures updates features', async () => {
      const result = await mgr.updateFeatures('site-1', { realTimeUpdates: true })
      expect(result.features.realTimeUpdates).toBe(true)
    })

    it('updatePerformanceSettings updates performance', async () => {
      const result = await mgr.updatePerformanceSettings('site-1', { cacheTtl: 7200 })
      expect(result.performance.cacheTtl).toBe(7200)
    })
  })

  // ── Templates ────────────────────────────────────────────────────

  describe('config templates', () => {
    it('returns basic, advanced, enterprise templates', () => {
      const templates = mgr.getConfigTemplates()
      expect(templates.basic).toBeDefined()
      expect(templates.advanced).toBeDefined()
      expect(templates.enterprise).toBeDefined()
    })

    it('basic template has minimal features', () => {
      const basic = mgr.getConfigTemplates().basic
      expect(basic.features.predictiveAnalytics).toBe(false)
      expect(basic.dataSources.bing).toBe(false)
    })

    it('enterprise template has higher thresholds', () => {
      const ent = mgr.getConfigTemplates().enterprise
      expect(ent.thresholds.minImpressions).toBe(10000)
      expect(ent.thresholds.minClicks).toBe(100)
      expect(ent.performance.timeout).toBe(60000)
    })

    it('applyTemplate stores template config', async () => {
      await mgr.applyTemplate('site-1', 'enterprise')
      const cfg = await mgr.getConfig('site-1')
      expect(cfg.thresholds.minImpressions).toBe(10000)
    })

    it('applyTemplate throws for unknown template', async () => {
      await expect(mgr.applyTemplate('site-1', 'nonexistent')).rejects.toThrow("Template 'nonexistent' not found")
    })
  })

  // ── Bulk Operations ──────────────────────────────────────────────

  describe('bulk operations', () => {
    it('bulkUpdateConfigs updates multiple sites', async () => {
      const results = await mgr.bulkUpdateConfigs({
        'site-a': { siteUrl: 'https://a.com' },
        'site-b': { siteUrl: 'https://b.com' }
      })
      expect(results).toHaveLength(2)
      expect(results.every(r => r.success)).toBe(true)
    })

    it('exportConfigs returns configs for specified sites', async () => {
      await mgr.setConfig('site-1', { siteUrl: 'https://one.com' })
      await mgr.setConfig('site-2', { siteUrl: 'https://two.com' })
      const exported = await mgr.exportConfigs(['site-1', 'site-2'])
      expect(exported['site-1'].siteUrl).toBe('https://one.com')
      expect(exported['site-2'].siteUrl).toBe('https://two.com')
    })

    it('importConfigs imports configs for multiple sites', async () => {
      const configs = {
        'site-x': { siteUrl: 'https://x.com' },
        'site-y': { siteUrl: 'https://y.com' }
      }
      const results = await mgr.importConfigs(configs)
      expect(results.every(r => r.success)).toBe(true)
      const cfg = await mgr.getConfig('site-x')
      expect(cfg.siteUrl).toBe('https://x.com')
    })
  })

  // ── listConfigs ──────────────────────────────────────────────────

  describe('listConfigs', () => {
    it('returns known set (default-site)', async () => {
      const list = await mgr.listConfigs()
      expect(Array.isArray(list)).toBe(true)
      expect(list).toContain('default-site')
    })
  })

  // ── Error Handling ───────────────────────────────────────────────

  describe('error handling', () => {
    it('getConfig returns null on storage error', async () => {
      const badEnv = { KV_CONFIG: { get: async () => { throw new Error('KV down') } } }
      const badMgr = new AnalyticsConfigManager(badEnv)
      const result = await badMgr.getConfig('site-1')
      expect(result).toBeNull()
    })

    it('updateConfig throws on storage error', async () => {
      const badEnv = {
        KV_CONFIG: {
          get: async () => null,
          put: async () => { throw new Error('KV write fail') }
        }
      }
      const badMgr = new AnalyticsConfigManager(badEnv)
      await expect(badMgr.updateConfig('site-1', { siteUrl: 'x' })).rejects.toThrow()
    })
  })
})
