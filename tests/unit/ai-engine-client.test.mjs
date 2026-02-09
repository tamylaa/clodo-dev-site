import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createAiEngineClient } from '../../src/ai/ai-engine-client.mjs'

describe('AI Engine Client', () => {
  let mockEnv
  let client

  beforeEach(() => {
    mockEnv = {
      AI_ENGINE_URL: 'https://ai-engine.wetechfounders.workers.dev',
      AI_ENGINE_TOKEN: 'test-token',
      SITE_URL: 'https://example.com'
    }
    client = createAiEngineClient(mockEnv)

    // Mock fetch
    global.fetch = vi.fn()
  })

  it('should initialize with correct configuration', () => {
    expect(client.baseUrl).toBe('https://ai-engine.wetechfounders.workers.dev')
    expect(client.token).toBe('test-token')
    expect(client.enabled).toBe(true)
  })

  it('should return null when AI engine is not configured', () => {
    const disabledClient = createAiEngineClient({})
    expect(disabledClient.enabled).toBe(false)
  })

  it('should check availability correctly', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ status: 'ok' })
    })

    const available = await client.isAvailable()
    expect(available).toBe(true)
    expect(global.fetch).toHaveBeenCalledWith(
      'https://ai-engine.wetechfounders.workers.dev/ai/capabilities',
      expect.objectContaining({
        headers: expect.objectContaining({
          'Authorization': 'Bearer test-token'
        })
      })
    )
  })

  it('should handle availability check failure', async () => {
    global.fetch.mockRejectedValueOnce(new Error('Network error'))

    const available = await client.isAvailable()
    expect(available).toBe(false)
  })

  it('should classify intents with proper payload', async () => {
    const mockResponse = [
      { query: 'buy shoes', intent: 'transactional', confidence: 0.95 }
    ]

    global.fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ classifications: mockResponse })
    })

    const result = await client.classifyIntents(['buy shoes online'], {
      siteUrl: 'https://example.com',
      industry: 'ecommerce'
    })

    expect(result).toEqual(mockResponse)
    expect(global.fetch).toHaveBeenCalledWith(
      'https://ai-engine.wetechfounders.workers.dev/ai/intent-classify',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          keywords: ['buy shoes online'],
          context: {
            siteUrl: 'https://example.com',
            industry: 'ecommerce'
          }
        })
      })
    )
  })

  it('should return null when AI engine is disabled', async () => {
    const disabledClient = createAiEngineClient({})
    const result = await disabledClient.classifyIntents(['test'])
    expect(result).toBe(null)
  })

  it('should handle API errors gracefully', async () => {
    global.fetch.mockResolvedValueOnce({
      ok: false,
      status: 500
    })

    const result = await client.classifyIntents(['test'])
    expect(result).toBe(null)
  })
})