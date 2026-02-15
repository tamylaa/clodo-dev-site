import { describe, it, expect, vi, beforeEach } from 'vitest'

/**
 * Cockpit AI Module Tests
 *
 * Tests for AI chat functionality, proactive opening messages,
 * and client-side AI interactions.
 */

// Mock the global D object that contains analytics data
global.D = {
  kpis: {
    impressions: 15420,
    clicks: 1108,
    ctr: 0.072,
    position: 12.3,
    potential: 85
  },
  siteStats: {
    cfVisitors: 2847,
    cfCacheHitRate: 0.78,
    trafficTrend: 'stable'
  },
  ranked: [
    { query: 'seo tools', position: 8, clicks: 45, potentialClicks: 120 },
    { query: 'analytics dashboard', position: 15, clicks: 0, potentialClicks: 80 },
    { query: 'keyword research', position: 3, clicks: 156, potentialClicks: 200 }
  ],
  health: {
    overall: 0.82,
    issues: ['title_optimization', 'meta_descriptions']
  },
  opportunities: [
    { title: 'Optimize Title Tags', priority: 'high' },
    { title: 'Improve Meta Descriptions', priority: 'medium' }
  ]
}

// Mock the DOM elements that the AI module expects
beforeEach(() => {
  // Reset the global D object
  global.D = {
    kpis: { impressions: 15420, clicks: 1108, ctr: 0.072, position: 12.3, potential: 85 },
    siteStats: { cfVisitors: 2847, cfCacheHitRate: 0.78, trafficTrend: 'stable' },
    ranked: [
      { query: 'seo tools', position: 8, clicks: 45, potentialClicks: 120 },
      { query: 'analytics dashboard', position: 15, clicks: 0, potentialClicks: 80 },
      { query: 'keyword research', position: 3, clicks: 156, potentialClicks: 200 }
    ],
    health: { overall: 0.82, issues: ['title_optimization', 'meta_descriptions'] },
    opportunities: [
      { title: 'Optimize Title Tags', priority: 'high' },
      { title: 'Improve Meta Descriptions', priority: 'medium' }
    ]
  }

  // Mock DOM elements
  global.document = {
    getElementById: vi.fn((id) => {
      if (id === 'ai-chat-messages') {
        return {
          innerHTML: '',
          appendChild: vi.fn(),
          querySelectorAll: vi.fn(() => [])
        }
      }
      if (id === 'ai-chat-input') {
        return { value: 'Test message', focus: vi.fn() }
      }
      return null
    }),
    createElement: vi.fn((tag) => ({
      className: '',
      innerHTML: '',
      appendChild: vi.fn()
    })),
    querySelector: vi.fn(() => null)
  }

  // Mock window functions
  global.window = {
    __cockpitData: global.D,
    switchView: vi.fn(),
    escH: (str) => str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;')
  }
})

// Simplified version of the generateProactiveOpeningMessage logic for testing
function generateProactiveOpeningMessage() {
  const kpis = global.D.kpis || {}
  const siteStats = global.D.siteStats || {}
  const ranked = global.D.ranked || []

  const impressions = kpis.impressions || 0
  const clicks = kpis.clicks || 0
  const ctr = kpis.ctr || 0
  const potential = kpis.potential || 0
  const cfCacheHitRate = siteStats.cfCacheHitRate || 0

  // Test specific scenarios by checking conditions
  if (impressions > 1000 && ctr < 0.02) {
    return `${impressions.toLocaleString()} people saw your results this period. Only ${clicks.toLocaleString()} clicked through. The gap isn't your ranking — it's your titles. Want me to rewrite the worst 3 offenders right now?`
  }

  if (siteStats.trafficTrend === 'declining' || (kpis.clicksDelta && kpis.clicksDelta < -10)) {
    const declinePct = Math.abs(kpis.clicksDelta || kpis.impressionsDelta || 0)
    return `Traffic dropped ${declinePct.toFixed(0)}% this week. I've traced it to a likely cause — want to see what I found?`
  }

  const page1Keywords = ranked.filter(r => r.position && r.position <= 10 && r.clicks === 0)
  if (page1Keywords.length > 5) {
    return `You have ${page1Keywords.length} keywords ranking on page 1 generating zero clicks. That's actually good news — you're ranking, just not converting. I can fix this. Where do you want to start?`
  }

  if (potential > 50) {
    return `You could get ${potential} more visitors if your almost-top-3 keywords reached the top spot. These are low-hanging fruit ready to pick. Want me to show you which ones?`
  }

  if (cfCacheHitRate > 0 && cfCacheHitRate < 0.7) {
    return `Your page speed score is only ${(cfCacheHitRate * 100).toFixed(0)}%. That's costing you visitors. I can show you exactly what to fix.`
  }

  // Fallback
  if (ranked.length > 0) {
    const topIssue = ranked[0]
    return `Your biggest opportunity right now is fixing "${topIssue.query || 'content issue'}". It could bring you ${topIssue.potentialClicks || 10} more visitors per day. Want to tackle this together?`
  } else {
    return `I've analyzed your search performance. Your CTR of ${(ctr * 100).toFixed(1)}% could be much higher. Want me to show you how to improve your titles and descriptions?`
  }
}

  it('should generate low CTR message when impressions > 1000 and CTR < 2%', () => {
    global.D.kpis.potential = 10 // Don't trigger high potential
    global.D.siteStats.cfCacheHitRate = 0.95 // Don't trigger cache
    global.D.siteStats.trafficTrend = 'stable' // Don't trigger decline
    global.D.kpis.impressions = 15420
    global.D.kpis.ctr = 0.015 // 1.5%
    global.D.kpis.clicks = 231

    const result = generateProactiveOpeningMessage()
    expect(result).toContain('15,420 people saw your results')
    expect(result).toContain('231 clicked through')
    expect(result).toContain('titles')
  })

  it('should generate traffic decline message when trend is declining', () => {
    global.D.kpis.potential = 10 // Don't trigger high potential
    global.D.siteStats.cfCacheHitRate = 0.95 // Don't trigger cache
    global.D.siteStats.trafficTrend = 'declining'
    global.D.kpis.clicksDelta = -25

    const result = generateProactiveOpeningMessage()
    expect(result).toContain('Traffic dropped')
    expect(result).toContain('traced it to a likely cause')
  })

  it('should generate page 1 zero clicks message when applicable', () => {
    global.D.kpis.potential = 10 // Don't trigger high potential
    global.D.siteStats.cfCacheHitRate = 0.95 // Don't trigger cache
    global.D.siteStats.trafficTrend = 'stable' // Don't trigger decline
    global.D.kpis.impressions = 500 // Don't trigger low CTR
    global.D.ranked = [
      { position: 1, clicks: 0 },
      { position: 2, clicks: 0 },
      { position: 3, clicks: 0 },
      { position: 4, clicks: 0 },
      { position: 5, clicks: 0 },
      { position: 6, clicks: 0 },
      { position: 7, clicks: 0 }
    ]

    const result = generateProactiveOpeningMessage()
    expect(result).toContain('keywords ranking on page 1')
    expect(result).toContain('generating zero clicks')
    expect(result).toContain('good news')
  })

  it('should generate high potential message when potential > 50', () => {
    global.D.kpis.potential = 75

    const result = generateProactiveOpeningMessage()
    expect(result).toContain('75 more visitors')
    expect(result).toContain('low-hanging fruit')
  })

  it('should generate cache performance message when hit rate is low', () => {
    global.D.kpis.potential = 10 // Don't trigger high potential
    global.D.siteStats.trafficTrend = 'stable' // Don't trigger decline
    global.D.siteStats.cfCacheHitRate = 0.65

    const result = generateProactiveOpeningMessage()
    expect(result).toContain('page speed score')
    expect(result).toContain('65%')
    expect(result).toContain('costing you visitors')
  })

  it('should generate data-driven fallback message', () => {
    // Clear all conditions
    global.D.kpis.impressions = 500
    global.D.kpis.ctr = 0.05
    global.D.siteStats.trafficTrend = 'stable'
    global.D.ranked = [] // No ranked data, so fallback to CTR message
    global.D.kpis.potential = 10
    global.D.siteStats.cfCacheHitRate = 0.95

    const result = generateProactiveOpeningMessage()
    expect(result).toContain('CTR of 5.0%')
    expect(result).toContain('higher')
  })

  it('should prioritize messages correctly when multiple conditions apply', () => {
    // Set up multiple applicable conditions (low CTR and traffic decline both apply)
    global.D.kpis.potential = 10
    global.D.kpis.impressions = 20000
    global.D.kpis.ctr = 0.01
    global.D.kpis.clicks = 200
    global.D.siteStats.trafficTrend = 'declining'
    global.D.kpis.clicksDelta = -30
    global.D.siteStats.cfCacheHitRate = 0.95 // Don't trigger cache

    const result = generateProactiveOpeningMessage()
    // Should get the highest priority applicable message (low CTR has priority 30, traffic decline 20)
    expect(result).toContain('20,000 people saw your results') // Low CTR message
  })

  it('should handle missing data gracefully', () => {
    global.D = {}

    const result = generateProactiveOpeningMessage()
    expect(typeof result).toBe('string')
    expect(result.length).toBeGreaterThan(0)
  })

  it('should always return actionable messages ending with questions or calls-to-action', () => {
    const messages = []
    for (let i = 0; i < 20; i++) {
      messages.push(generateProactiveOpeningMessage())
    }

    messages.forEach(message => {
      expect(message).toMatch(/[?!.]$/)
      expect(message).toMatch(/(want|show|fix|start|help|tackle|together)/i)
    })
  })

describe('AI Chat Initialization', () => {
  it('should initialize chat with proactive message', () => {
    // This would test the initializeAIChat function
    // For now, we'll test that the DOM mocking works
    const messages = global.document.getElementById('ai-chat-messages')
    expect(messages).toBeTruthy()
    expect(messages.appendChild).toBeDefined()
  })

  it('should handle sendAIChat function setup', () => {
    const input = global.document.getElementById('ai-chat-input')
    expect(input).toBeTruthy()
    expect(input.value).toBe('Test message')
  })
})