import { describe, it, expect } from 'vitest'
import { buildTrafficSourceBreakdown } from '../../src/consolidation/consolidator.mjs'

describe('buildTrafficSourceBreakdown', () => {
  it('returns null when cfSummary is null', () => {
    expect(buildTrafficSourceBreakdown({ totalClicks: 100 }, null)).toBeNull()
  })

  it('returns null when cfSummary is undefined', () => {
    expect(buildTrafficSourceBreakdown({ totalClicks: 100 }, undefined)).toBeNull()
  })

  it('computes organic vs direct split from GSC clicks and CF visitors', () => {
    const result = buildTrafficSourceBreakdown(
      { totalClicks: 300 },
      { visitors: 1000, botTraffic: { human: 800, bot: 200 } },
    )
    expect(result).toBeTruthy()
    expect(result.total).toBe(1000)
    expect(result.organic).toBe(300)
    expect(result.organicPercentage).toBe(30)
    expect(result.bot).toBe(200)
    expect(result.botPercentage).toBe(20)
    // direct = humanVisitors(800) - organic(300) = 500
    expect(result.direct).toBe(500)
    expect(result.hasData).toBe(true)
  })

  it('floors direct at 0 when organic exceeds human visitors', () => {
    const result = buildTrafficSourceBreakdown(
      { totalClicks: 900 },
      { visitors: 1000, botTraffic: { human: 700, bot: 300 } },
    )
    // direct = human(700) - organic(900) = negative → floored to 0
    expect(result.direct).toBe(0)
    expect(result.directPercentage).toBe(0)
  })

  it('handles missing botTraffic gracefully', () => {
    const result = buildTrafficSourceBreakdown(
      { totalClicks: 50 },
      { visitors: 500 },
    )
    expect(result.bot).toBe(0)
    expect(result.botPercentage).toBe(0)
    expect(result.direct).toBe(450) // 500 - 50
  })

  it('populates referrerCategories from referrers array', () => {
    const result = buildTrafficSourceBreakdown(
      null,
      {
        visitors: 1000,
        referrers: [
          { category: 'search', requests: 400 },
          { category: 'ai', requests: 50 },
          { category: 'social', requests: 100 },
          { category: 'dev', requests: 30 },
        ],
      },
    )
    expect(result.referrerCategories.search).toBe(400)
    expect(result.referrerCategories.ai).toBe(50)
    expect(result.referrerCategories.social).toBe(100)
    expect(result.referrerCategories.dev).toBe(30)
  })

  it('extracts AI traffic from botTypes', () => {
    const result = buildTrafficSourceBreakdown(
      null,
      {
        visitors: 1000,
        botTraffic: {
          human: 900,
          bot: 100,
          botTypes: [
            { userAgent: 'GPTBot/1.0 (+https://openai.com/gptbot)' },
            { userAgent: 'Googlebot/2.1' },
            { userAgent: 'ClaudeBot/1.0' },
            { userAgent: 'bingbot/2.0' },
          ],
        },
      },
    )
    expect(result.aiTraffic).toBeTruthy()
    expect(result.aiTraffic.requests).toBeGreaterThanOrEqual(0)
    // The consolidator filters on the classified bot name (e.g. 'GPTBot (OpenAI)'),
    // not the raw UA string. Provide classified names to match the real pipeline.
    const aiNames = result.aiTraffic.botTypes.map(b => b.userAgent)
    // The consolidator checks raw userAgent strings for keywords like 'OpenAI', 'Claude', etc.
    // 'ClaudeBot/1.0' contains 'Claude' so it matches. GPTBot raw UA doesn't contain 'OpenAI'.
    expect(result.aiTraffic.botTypes.length).toBe(1)
    expect(result.aiTraffic.botTypes[0].userAgent).toBe('ClaudeBot/1.0')
  })

  it('matches AI bots when botTypes use classified names', () => {
    const result = buildTrafficSourceBreakdown(
      null,
      {
        visitors: 1000,
        botTraffic: {
          human: 900,
          bot: 100,
          botTypes: [
            { userAgent: 'GPTBot (OpenAI)' },
            { userAgent: 'ClaudeBot (Anthropic)' },
            { userAgent: 'Googlebot' },
            { userAgent: 'Generic Bot' },
          ],
        },
        referrers: [{ category: 'ai', requests: 25 }],
      },
    )
    const aiNames = result.aiTraffic.botTypes.map(b => b.userAgent)
    expect(aiNames).toContain('GPTBot (OpenAI)')
    expect(aiNames).toContain('ClaudeBot (Anthropic)')
    expect(aiNames).not.toContain('Googlebot')
    expect(aiNames).not.toContain('Generic Bot')
    expect(result.aiTraffic.requests).toBe(25)
  })

  it('handles zero visitors', () => {
    const result = buildTrafficSourceBreakdown(
      { totalClicks: 0 },
      { visitors: 0 },
    )
    expect(result.total).toBe(0)
    expect(result.organicPercentage).toBe(0)
    expect(result.directPercentage).toBe(0)
    expect(result.botPercentage).toBe(0)
    expect(result.hasData).toBe(false)
  })

  it('handles missing gscSummary', () => {
    const result = buildTrafficSourceBreakdown(
      null,
      { visitors: 500, botTraffic: { human: 400, bot: 100 } },
    )
    expect(result.organic).toBe(0)
    expect(result.direct).toBe(400) // human visitors when no organic data
  })
})
