import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createPlatformRegistry, PLATFORM_CATALOG } from '../../src/platforms/registry.mjs'

describe('Platform Registry', () => {
  let registry

  beforeEach(() => {
    registry = createPlatformRegistry()
  })

  // ─── PLATFORM_CATALOG ──────────────────────────────────────────────────────

  describe('PLATFORM_CATALOG', () => {
    it('contains expected platform entries', () => {
      expect(PLATFORM_CATALOG).toHaveProperty('gsc')
      expect(PLATFORM_CATALOG).toHaveProperty('cloudflare')
      expect(PLATFORM_CATALOG).toHaveProperty('bing')
      expect(PLATFORM_CATALOG).toHaveProperty('pagespeed')
      expect(PLATFORM_CATALOG).toHaveProperty('firebase')
      expect(PLATFORM_CATALOG).toHaveProperty('vercel')
      expect(PLATFORM_CATALOG).toHaveProperty('netlify')
    })

    it('each platform has required shape', () => {
      for (const [id, platform] of Object.entries(PLATFORM_CATALOG)) {
        expect(platform.id).toBe(id)
        expect(platform.displayName).toBeTruthy()
        expect(platform.icon).toBeTruthy()
        expect(platform.description).toBeTruthy()
        expect(platform.capabilities).toBeInstanceOf(Array)
        expect(platform.requiredCredentials).toBeInstanceOf(Array)
      }
    })

    it('marks GSC and PageSpeed as included', () => {
      expect(PLATFORM_CATALOG.gsc.included).toBe(true)
      expect(PLATFORM_CATALOG.pagespeed.included).toBe(true)
    })

    it('marks Vercel and Netlify as active (not comingSoon)', () => {
      expect(PLATFORM_CATALOG.vercel.comingSoon).toBeFalsy()
      expect(PLATFORM_CATALOG.netlify.comingSoon).toBeFalsy()
    })
  })

  // ─── listPlatforms ─────────────────────────────────────────────────────────

  describe('listPlatforms()', () => {
    it('includes Vercel and Netlify (no longer comingSoon)', () => {
      const platforms = registry.listPlatforms()
      const ids = platforms.map(p => p.id)
      expect(ids).toContain('vercel')
      expect(ids).toContain('netlify')
      expect(ids).toContain('cloudflare')
      expect(ids).toContain('gsc')
    })

    it('includes comingSoon when requested', () => {
      const platforms = registry.listPlatforms({ includeComingSoon: true })
      const ids = platforms.map(p => p.id)
      expect(ids).toContain('vercel')
      expect(ids).toContain('netlify')
    })
  })

  // ─── getPlatform ───────────────────────────────────────────────────────────

  describe('getPlatform()', () => {
    it('returns platform by id', () => {
      const cf = registry.getPlatform('cloudflare')
      expect(cf).toBeTruthy()
      expect(cf.id).toBe('cloudflare')
      expect(cf.displayName).toContain('Cloudflare')
    })

    it('returns null for unknown platform', () => {
      expect(registry.getPlatform('nonexistent')).toBeNull()
    })
  })

  // ─── getConnectionStatus ──────────────────────────────────────────────────

  describe('getConnectionStatus()', () => {
    it('shows included platforms as connected even without settings', () => {
      const status = registry.getConnectionStatus({})
      const connectedIds = status.connected.map(p => p.id)
      expect(connectedIds).toContain('gsc')
      expect(connectedIds).toContain('pagespeed')
    })

    it('shows cloudflare as connected when settings have all required creds', () => {
      const status = registry.getConnectionStatus({
        cloudflareToken: 'cf-tok-123',
        cloudflareZoneId: 'zone-abc',
      })
      const connectedIds = status.connected.map(p => p.id)
      expect(connectedIds).toContain('cloudflare')
    })

    it('shows cloudflare as disconnected when missing credentials', () => {
      const status = registry.getConnectionStatus({
        cloudflareToken: 'cf-tok-123',
        // missing zoneId
      })
      const connectedIds = status.connected.map(p => p.id)
      const disconnectedIds = status.disconnected.map(p => p.id)
      expect(connectedIds).not.toContain('cloudflare')
      expect(disconnectedIds).toContain('cloudflare')
    })

    it('shows Vercel and Netlify as disconnected (need credentials)', () => {
      const status = registry.getConnectionStatus({})
      const disconnectedIds = status.disconnected.map(p => p.id)
      expect(disconnectedIds).toContain('vercel')
      expect(disconnectedIds).toContain('netlify')
    })

    it('marks source correctly for included vs user-configured', () => {
      const status = registry.getConnectionStatus({
        cloudflareToken: 'tok',
        cloudflareZoneId: 'zone',
      })
      const gsc = status.connected.find(p => p.id === 'gsc')
      const cf = status.connected.find(p => p.id === 'cloudflare')
      expect(gsc.source).toBe('included')
      expect(cf.source).toBe('user-configured')
    })
  })

  // ─── getAdapter ────────────────────────────────────────────────────────────

  describe('getAdapter()', () => {
    it('throws for unknown platform', async () => {
      await expect(registry.getAdapter('doesnotexist')).rejects.toThrow(/unknown platform/i)
    })

    it('loads vercel adapter successfully', async () => {
      const adapter = await registry.getAdapter('vercel')
      expect(adapter).toBeTruthy()
      expect(typeof adapter.extract).toBe('function')
      expect(typeof adapter.validate).toBe('function')
    })

    it('loads cloudflare adapter successfully', async () => {
      const adapter = await registry.getAdapter('cloudflare')
      expect(adapter).toBeTruthy()
      expect(typeof adapter.extract).toBe('function')
      expect(typeof adapter.validate).toBe('function')
    })

    it('caches adapter instances', async () => {
      const a1 = await registry.getAdapter('cloudflare')
      const a2 = await registry.getAdapter('cloudflare')
      expect(a1).toBe(a2)
    })
  })

  // ─── extractConnected ─────────────────────────────────────────────────────

  describe('extractConnected()', () => {
    it('returns empty map when no user-configured platforms are connected', async () => {
      const results = await registry.extractConnected({}, {})
      expect(results.size).toBe(0)
    })

    it('respects platforms filter option', async () => {
      // Even if both cloudflare and bing are "connected", only extract cloudflare
      const mockSettings = {
        cloudflareToken: 'tok',
        cloudflareZoneId: 'zone',
        bingApiKey: 'bing-key',
      }
      // extractConnected will try to call adapters which will fail without real API
      // But we can at least verify it filters correctly
      const results = await registry.extractConnected(
        {},
        mockSettings,
        { platforms: ['bing'] },
      )
      // Bing adapter will fail (no real API), but the key should be 'bing', not 'cloudflare'
      const keys = [...results.keys()]
      expect(keys).not.toContain('cloudflare')
    })
  })

  // ─── validateCredentials ──────────────────────────────────────────────────

  describe('validateCredentials()', () => {
    it('returns invalid result for unknown platform', async () => {
      const result = await registry.validateCredentials('xyz', {})
      expect(result.valid).toBe(false)
      expect(result.error).toContain('Unknown platform')
    })
  })
})
