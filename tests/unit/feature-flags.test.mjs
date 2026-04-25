import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

/**
 * Feature Flags — Comprehensive Unit Tests
 *
 * Tests AnalyticsFeatureFlags class: default flags, isEnabled,
 * getFlagValue, getAllFlags, updateFlag, helper methods,
 * A/B testing helpers, admin methods, and tracking.
 */

let AnalyticsFeatureFlags, createAnalyticsFeatureFlags

// Mock the external framework dependency
const mockIsEnabled = vi.fn(async () => true)
const mockGetFlagValue = vi.fn(async () => ({ enabled: true, rollout: 1.0 }))
const mockGetAllFlags = vi.fn(async () => ({}))
const mockUpdateFlag = vi.fn(async () => true)

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()

  vi.doMock('@tamyla/clodo-framework', () => ({
    FeatureFlagManager: class MockFeatureFlagManager {
      constructor() {
        this.isEnabled = mockIsEnabled
        this.getFlagValue = mockGetFlagValue
        this.getAllFlags = mockGetAllFlags
        this.updateFlag = mockUpdateFlag
      }
    }
  }))

  const mod = await import('../../src/ai/feature-flags.mjs')
  AnalyticsFeatureFlags = mod.AnalyticsFeatureFlags
  createAnalyticsFeatureFlags = mod.createAnalyticsFeatureFlags
})

afterEach(() => { vi.restoreAllMocks() })

function makeEnv() {
  const store = new Map()
  return {
    KV_FEATURE_FLAGS: {
      get: async (k) => store.get(k) ?? null,
      put: async (k, v) => store.set(k, v)
    },
    KV_ANALYTICS: {
      get: async (k) => store.get(k) ?? null,
      put: async (k, v) => store.set(k, v)
    }
  }
}

describe('AnalyticsFeatureFlags', () => {
  // ── Construction ─────────────────────────────────────────────────

  describe('constructor & factory', () => {
    it('creates instance via constructor', () => {
      const flags = new AnalyticsFeatureFlags(makeEnv())
      expect(flags).toBeDefined()
      expect(flags.featureManager).toBeDefined()
    })

    it('creates instance via factory function', () => {
      const flags = createAnalyticsFeatureFlags(makeEnv())
      expect(flags).toBeInstanceOf(AnalyticsFeatureFlags)
    })
  })

  // ── Default Flags ────────────────────────────────────────────────

  describe('getDefaultFlags', () => {
    it('returns 18 default flags (including cockpit xray rollout flags)', () => {
      const flags = new AnalyticsFeatureFlags(makeEnv())
      const defaults = flags.getDefaultFlags()
      expect(Object.keys(defaults).length).toBe(18)
    })

    it('each flag has enabled, rollout, description', () => {
      const flags = new AnalyticsFeatureFlags(makeEnv())
      const defaults = flags.getDefaultFlags()
      for (const [name, flag] of Object.entries(defaults)) {
        expect(flag).toHaveProperty('enabled')
        expect(flag).toHaveProperty('rollout')
        expect(flag).toHaveProperty('description')
        expect(typeof flag.enabled).toBe('boolean')
        expect(typeof flag.rollout).toBe('number')
        expect(flag.rollout).toBeGreaterThanOrEqual(0)
        expect(flag.rollout).toBeLessThanOrEqual(1)
      }
    })

    it('includes key notification flags', () => {
      const flags = new AnalyticsFeatureFlags(makeEnv())
      const defaults = flags.getDefaultFlags()
      expect(defaults['notification-email-enhanced']).toBeDefined()
      expect(defaults['notification-whatsapp-priority']).toBeDefined()
      expect(defaults['notification-slack-threads']).toBeDefined()
    })

    it('includes key analysis flags', () => {
      const flags = new AnalyticsFeatureFlags(makeEnv())
      const defaults = flags.getDefaultFlags()
      expect(defaults['analysis-predictive-enabled']).toBeDefined()
      expect(defaults['analysis-trend-analysis']).toBeDefined()
      expect(defaults['analysis-competitive-insights']).toBeDefined()
    })

    it('includes feedback loop flags', () => {
      const flags = new AnalyticsFeatureFlags(makeEnv())
      const defaults = flags.getDefaultFlags()
      expect(defaults['feedback-learning-loop']).toBeDefined()
      expect(defaults['feedback-anomaly-detection']).toBeDefined()
      expect(defaults['feedback-auto-impact-measurement']).toBeDefined()
      expect(defaults['feedback-adaptive-prompting']).toBeDefined()
    })

    it('includes cockpit xray rollout flags', () => {
      const flags = new AnalyticsFeatureFlags(makeEnv())
      const defaults = flags.getDefaultFlags()
      expect(defaults['cockpit-xray-provenance-ui']).toBeDefined()
      expect(defaults['cockpit-xray-strict-bridge']).toBeDefined()
      expect(defaults['cockpit-xray-rollout-metrics']).toBeDefined()
      expect(defaults['cockpit-xray-alias-drift-log']).toBeDefined()
    })

    it('notification-email-enhanced has 50% rollout', () => {
      const flags = new AnalyticsFeatureFlags(makeEnv())
      const defaults = flags.getDefaultFlags()
      expect(defaults['notification-email-enhanced'].rollout).toBe(0.5)
    })

    it('notification-whatsapp-priority is disabled by default', () => {
      const flags = new AnalyticsFeatureFlags(makeEnv())
      const defaults = flags.getDefaultFlags()
      expect(defaults['notification-whatsapp-priority'].enabled).toBe(false)
    })

    it('analysis-predictive-enabled has 100% rollout', () => {
      const flags = new AnalyticsFeatureFlags(makeEnv())
      const defaults = flags.getDefaultFlags()
      expect(defaults['analysis-predictive-enabled'].rollout).toBe(1.0)
    })
  })

  // ── Core Methods ─────────────────────────────────────────────────

  describe('isEnabled', () => {
    it('delegates to featureManager.isEnabled', async () => {
      const flags = new AnalyticsFeatureFlags(makeEnv())
      await flags.isEnabled('test-flag', 'user-1')
      expect(mockIsEnabled).toHaveBeenCalledWith('test-flag', 'user-1')
    })

    it('passes null userId when not provided', async () => {
      const flags = new AnalyticsFeatureFlags(makeEnv())
      await flags.isEnabled('test-flag')
      expect(mockIsEnabled).toHaveBeenCalledWith('test-flag', null)
    })
  })

  describe('getFlagValue', () => {
    it('delegates to featureManager.getFlagValue', async () => {
      const flags = new AnalyticsFeatureFlags(makeEnv())
      await flags.getFlagValue('test-flag', 'user-1')
      expect(mockGetFlagValue).toHaveBeenCalledWith('test-flag', 'user-1')
    })
  })

  describe('getAllFlags', () => {
    it('delegates to featureManager.getAllFlags', async () => {
      const flags = new AnalyticsFeatureFlags(makeEnv())
      await flags.getAllFlags('user-1')
      expect(mockGetAllFlags).toHaveBeenCalledWith('user-1')
    })
  })

  describe('updateFlag', () => {
    it('delegates to featureManager.updateFlag', async () => {
      const flags = new AnalyticsFeatureFlags(makeEnv())
      await flags.updateFlag('test-flag', { enabled: true })
      expect(mockUpdateFlag).toHaveBeenCalledWith('test-flag', { enabled: true })
    })
  })

  // ── Helper Methods ───────────────────────────────────────────────

  describe('helper methods', () => {
    it('shouldUseEnhancedEmail checks notification-email-enhanced', async () => {
      const flags = new AnalyticsFeatureFlags(makeEnv())
      await flags.shouldUseEnhancedEmail('usr1')
      expect(mockIsEnabled).toHaveBeenCalledWith('notification-email-enhanced', 'usr1')
    })

    it('shouldUseWhatsAppPriority checks notification-whatsapp-priority', async () => {
      const flags = new AnalyticsFeatureFlags(makeEnv())
      await flags.shouldUseWhatsAppPriority('usr1')
      expect(mockIsEnabled).toHaveBeenCalledWith('notification-whatsapp-priority', 'usr1')
    })

    it('shouldUseSlackThreads checks notification-slack-threads', async () => {
      const flags = new AnalyticsFeatureFlags(makeEnv())
      await flags.shouldUseSlackThreads('usr1')
      expect(mockIsEnabled).toHaveBeenCalledWith('notification-slack-threads', 'usr1')
    })

    it('shouldIncludePredictions checks analysis-predictive-enabled', async () => {
      const flags = new AnalyticsFeatureFlags(makeEnv())
      await flags.shouldIncludePredictions('usr1')
      expect(mockIsEnabled).toHaveBeenCalledWith('analysis-predictive-enabled', 'usr1')
    })

    it('shouldIncludeTrendAnalysis checks analysis-trend-analysis', async () => {
      const flags = new AnalyticsFeatureFlags(makeEnv())
      await flags.shouldIncludeTrendAnalysis('usr1')
      expect(mockIsEnabled).toHaveBeenCalledWith('analysis-trend-analysis', 'usr1')
    })

    it('shouldIncludeCompetitiveInsights checks analysis-competitive-insights', async () => {
      const flags = new AnalyticsFeatureFlags(makeEnv())
      await flags.shouldIncludeCompetitiveInsights('usr1')
      expect(mockIsEnabled).toHaveBeenCalledWith('analysis-competitive-insights', 'usr1')
    })

    it('shouldUseParallelProcessing checks performance-parallel-processing', async () => {
      const flags = new AnalyticsFeatureFlags(makeEnv())
      await flags.shouldUseParallelProcessing('usr1')
      expect(mockIsEnabled).toHaveBeenCalledWith('performance-parallel-processing', 'usr1')
    })

    it('shouldUseRealTimeUpdates checks dashboard-real-time-updates', async () => {
      const flags = new AnalyticsFeatureFlags(makeEnv())
      await flags.shouldUseRealTimeUpdates('usr1')
      expect(mockIsEnabled).toHaveBeenCalledWith('dashboard-real-time-updates', 'usr1')
    })

    it('shouldShowCustomMetrics checks dashboard-custom-metrics', async () => {
      const flags = new AnalyticsFeatureFlags(makeEnv())
      await flags.shouldShowCustomMetrics('usr1')
      expect(mockIsEnabled).toHaveBeenCalledWith('dashboard-custom-metrics', 'usr1')
    })
  })

  // ── A/B Testing Helpers ──────────────────────────────────────────

  describe('A/B testing helpers', () => {
    it('getNotificationChannelVariant returns enabled variants', async () => {
      mockIsEnabled.mockResolvedValue(true)
      const flags = new AnalyticsFeatureFlags(makeEnv())
      const variants = await flags.getNotificationChannelVariant('usr1')
      expect(variants).toContain('enhanced-email')
      expect(variants).toContain('whatsapp-priority')
      expect(variants).toContain('slack-threads')
    })

    it('getNotificationChannelVariant returns standard when all disabled', async () => {
      mockIsEnabled.mockResolvedValue(false)
      const flags = new AnalyticsFeatureFlags(makeEnv())
      const variants = await flags.getNotificationChannelVariant('usr1')
      expect(variants).toEqual(['standard'])
    })

    it('getAnalysisVariant always includes basic', async () => {
      mockIsEnabled.mockResolvedValue(false)
      const flags = new AnalyticsFeatureFlags(makeEnv())
      const variants = await flags.getAnalysisVariant('usr1')
      expect(variants).toContain('basic')
    })

    it('getAnalysisVariant includes all when enabled', async () => {
      mockIsEnabled.mockResolvedValue(true)
      const flags = new AnalyticsFeatureFlags(makeEnv())
      const variants = await flags.getAnalysisVariant('usr1')
      expect(variants).toContain('basic')
      expect(variants).toContain('predictive')
      expect(variants).toContain('trends')
      expect(variants).toContain('competitive')
    })
  })

  // ── Admin Methods ────────────────────────────────────────────────

  describe('admin methods', () => {
    it('enableFlag calls updateFlag with enabled: true', async () => {
      const flags = new AnalyticsFeatureFlags(makeEnv())
      await flags.enableFlag('test-flag', 0.8)
      expect(mockUpdateFlag).toHaveBeenCalledWith('test-flag', { enabled: true, rollout: 0.8 })
    })

    it('enableFlag defaults rollout to 1.0', async () => {
      const flags = new AnalyticsFeatureFlags(makeEnv())
      await flags.enableFlag('test-flag')
      expect(mockUpdateFlag).toHaveBeenCalledWith('test-flag', { enabled: true, rollout: 1.0 })
    })

    it('disableFlag calls updateFlag with enabled: false', async () => {
      const flags = new AnalyticsFeatureFlags(makeEnv())
      await flags.disableFlag('test-flag')
      expect(mockUpdateFlag).toHaveBeenCalledWith('test-flag', { enabled: false, rollout: 0 })
    })

    it('setRollout clamps between 0 and 1', async () => {
      const flags = new AnalyticsFeatureFlags(makeEnv())
      mockGetFlagValue.mockResolvedValue({ enabled: true, rollout: 0.5 })

      await flags.setRollout('test-flag', 1.5)
      expect(mockUpdateFlag).toHaveBeenCalledWith('test-flag', expect.objectContaining({ rollout: 1 }))

      await flags.setRollout('test-flag', -0.5)
      expect(mockUpdateFlag).toHaveBeenCalledWith('test-flag', expect.objectContaining({ rollout: 0 }))
    })
  })

  // ── Feature Usage Tracking ───────────────────────────────────────

  describe('feature usage tracking', () => {
    it('trackFeatureUsage writes to KV_ANALYTICS', async () => {
      const env = makeEnv()
      const flags = new AnalyticsFeatureFlags(env)
      await flags.trackFeatureUsage('test-feature', 'user-1', { variant: 'A' })
      const key = 'feature-usage:test-feature:user-1'
      const stored = await env.KV_ANALYTICS.get(key)
      const data = JSON.parse(stored)
      expect(data.feature).toBe('test-feature')
      expect(data.userId).toBe('user-1')
      expect(data.usageCount).toBe(1)
      expect(data.metadata.variant).toBe('A')
    })

    it('trackFeatureUsage increments usageCount', async () => {
      const env = makeEnv()
      const flags = new AnalyticsFeatureFlags(env)
      await flags.trackFeatureUsage('test-feature', 'user-1')
      await flags.trackFeatureUsage('test-feature', 'user-1')
      const key = 'feature-usage:test-feature:user-1'
      const stored = await env.KV_ANALYTICS.get(key)
      const data = JSON.parse(stored)
      expect(data.usageCount).toBe(2)
    })

    it('getFeatureUsageStats returns stats object', async () => {
      const flags = new AnalyticsFeatureFlags(makeEnv())
      const stats = await flags.getFeatureUsageStats('test-feature', 7)
      expect(stats.feature).toBe('test-feature')
      expect(stats.period).toBe(7)
      expect(stats.totalUsers).toBe(0)
    })
  })
})
