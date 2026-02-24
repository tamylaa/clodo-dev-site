import { describe, it, expect } from 'vitest'
import { PlatformAdapter } from '../../src/platforms/adapter-base.mjs'

describe('PlatformAdapter base class', () => {
  describe('checkCredentials', () => {
    it('returns ready=true when all required credentials are present', () => {
      class TestAdapter extends PlatformAdapter {
        static requiredCredentials = ['apiKey', 'secret']
      }
      const adapter = new TestAdapter()
      const result = adapter.checkCredentials({ apiKey: 'abc', secret: '123' })
      expect(result).toEqual({ ready: true, missing: [] })
    })

    it('reports missing credentials', () => {
      class TestAdapter extends PlatformAdapter {
        static requiredCredentials = ['apiKey', 'secret']
      }
      const adapter = new TestAdapter()
      const result = adapter.checkCredentials({ apiKey: 'abc' })
      expect(result.ready).toBe(false)
      expect(result.missing).toEqual(['secret'])
    })

    it('handles empty credentials', () => {
      class TestAdapter extends PlatformAdapter {
        static requiredCredentials = ['token']
      }
      const adapter = new TestAdapter()
      const result = adapter.checkCredentials({})
      expect(result.ready).toBe(false)
      expect(result.missing).toEqual(['token'])
    })

    it('treats falsy credential values as missing', () => {
      class TestAdapter extends PlatformAdapter {
        static requiredCredentials = ['apiKey']
      }
      const adapter = new TestAdapter()
      expect(adapter.checkCredentials({ apiKey: '' }).ready).toBe(false)
      expect(adapter.checkCredentials({ apiKey: null }).ready).toBe(false)
      expect(adapter.checkCredentials({ apiKey: undefined }).ready).toBe(false)
    })
  })

  describe('_wrapExtraction', () => {
    it('wraps successful extraction result', async () => {
      class TestAdapter extends PlatformAdapter {
        static id = 'test-plat'
        _buildSummary(data) { return { count: data.items.length } }
      }
      const adapter = new TestAdapter()
      const result = await adapter._wrapExtraction(async () => ({ items: [1, 2, 3] }))
      expect(result.success).toBe(true)
      expect(result.platformId).toBe('test-plat')
      expect(result.data).toEqual({ items: [1, 2, 3] })
      expect(result.summary).toEqual({ count: 3 })
      expect(result.errors).toEqual([])
      expect(result.extractedAt).toBeTruthy()
      expect(result.durationMs).toBeGreaterThanOrEqual(0)
    })

    it('wraps extraction failure', async () => {
      class TestAdapter extends PlatformAdapter {
        static id = 'fail-plat'
      }
      const adapter = new TestAdapter()
      const result = await adapter._wrapExtraction(async () => {
        throw new Error('API timeout')
      })
      expect(result.success).toBe(false)
      expect(result.platformId).toBe('fail-plat')
      expect(result.data).toBeNull()
      expect(result.errors).toHaveLength(1)
      expect(result.errors[0].message).toBe('API timeout')
      expect(result.errors[0].code).toBe('EXTRACTION_FAILED')
    })
  })

  describe('validate / extract throw by default', () => {
    it('validate throws not implemented', async () => {
      const adapter = new PlatformAdapter()
      await expect(adapter.validate({})).rejects.toThrow(/not implemented/i)
    })

    it('extract throws not implemented', async () => {
      const adapter = new PlatformAdapter()
      await expect(adapter.extract({})).rejects.toThrow(/not implemented/i)
    })
  })

  describe('static metadata', () => {
    it('has default static fields', () => {
      expect(PlatformAdapter.id).toBe('base')
      expect(PlatformAdapter.displayName).toBe('Base Platform')
      expect(PlatformAdapter.authType).toBe('api-key')
      expect(PlatformAdapter.capabilities).toEqual([])
      expect(PlatformAdapter.requiredCredentials).toEqual([])
    })
  })
})
