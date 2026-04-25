import { FeatureFlagManager } from '@tamyla/clodo-framework';

export class AnalyticsFeatureFlags {
  constructor(env, { tenantId } = {}) {
    this.env = env;
    this.tenantId = tenantId || '';
    this.featureManager = new FeatureFlagManager({
      storage: env.KV_FEATURE_FLAGS || env.KV_ANALYTICS,
      defaultFlags: this.getDefaultFlags(),
      refreshInterval: 300000, // 5 minutes
    });
  }

  getDefaultFlags() {
    return {
      // Notification channel A/B testing
      'notification-email-enhanced': {
        enabled: true,
        rollout: 0.5, // 50% of users
        description: 'Enhanced email templates with better formatting',
      },
      'notification-whatsapp-priority': {
        enabled: false,
        rollout: 0.2, // 20% of users
        description: 'Priority WhatsApp notifications for critical alerts',
      },
      'notification-slack-threads': {
        enabled: true,
        rollout: 0.8, // 80% of users
        description: 'Use Slack threads for follow-up notifications',
      },

      // Analysis features
      'analysis-predictive-enabled': {
        enabled: true,
        rollout: 1.0, // All users
        description: 'Enable predictive analytics in reports',
      },
      'analysis-trend-analysis': {
        enabled: true,
        rollout: 0.7, // 70% of users
        description: 'Advanced trend analysis with forecasting',
      },
      'analysis-competitive-insights': {
        enabled: false,
        rollout: 0.3, // 30% of users
        description: 'Competitive analysis insights (beta)',
      },

      // Performance features
      'performance-caching-enabled': {
        enabled: true,
        rollout: 1.0,
        description: 'Enable response caching for better performance',
      },
      'performance-parallel-processing': {
        enabled: true,
        rollout: 0.9, // 90% of users
        description: 'Parallel processing of data sources',
      },

      // UI/UX features
      'dashboard-real-time-updates': {
        enabled: false,
        rollout: 0.1, // 10% of users (beta testing)
        description: 'Real-time dashboard updates via WebSocket',
      },
      'dashboard-custom-metrics': {
        enabled: true,
        rollout: 0.6, // 60% of users
        description: 'Custom metrics selection in dashboard',
      },

      // Phase 5: Feedback & learning loop
      'feedback-learning-loop': {
        enabled: true,
        rollout: 1.0,
        description: 'Enable the feedback learning loop — quality scoring + adaptive prompting',
      },
      'feedback-anomaly-detection': {
        enabled: true,
        rollout: 1.0,
        description: 'Enable anomaly detection on each analysis cycle',
      },
      'feedback-auto-impact-measurement': {
        enabled: true,
        rollout: 1.0,
        description: 'Automatically measure recommendation impact at 7/14/28 day intervals',
      },
      'feedback-adaptive-prompting': {
        enabled: true,
        rollout: 1.0,
        description: 'Inject historical effectiveness data into AI prompts',
      },

      // ── Cockpit X-Ray rollout flags (XRAY-019) ───────────────────────
      // Stage 0: static defaults. Promote to per-user KV rollout in Stage 1.
      // Reference: src/config/cockpit-xray-flags.mjs for SSR-safe defaults.
      'cockpit-xray-provenance-ui': {
        enabled: true,
        rollout: 1.0,
        description:
          'Show AI provenance and freshness chips in cockpit briefing and forecast surfaces',
      },
      'cockpit-xray-strict-bridge': {
        enabled: false,
        rollout: 0.0,
        description:
          'Enforce strict SSR-to-client bridge mode (all critical fields required); staged rollout after parity coverage verified',
      },
      'cockpit-xray-rollout-metrics': {
        enabled: true,
        rollout: 1.0,
        description:
          'Emit rollout measurement events for provenance and bridge quality baseline tracking',
      },
      'cockpit-xray-alias-drift-log': {
        enabled: true,
        rollout: 1.0,
        description:
          'Log deprecated field alias usage to telemetry for XRAY-002 drift detection',
      },
    };
  }

  async isEnabled(flagName, userId = null) {
    return await this.featureManager.isEnabled(flagName, userId);
  }

  async getFlagValue(flagName, userId = null) {
    return await this.featureManager.getFlagValue(flagName, userId);
  }

  async getAllFlags(userId = null) {
    return await this.featureManager.getAllFlags(userId);
  }

  async updateFlag(flagName, config) {
    return await this.featureManager.updateFlag(flagName, config);
  }

  // Helper methods for common feature checks
  async shouldUseEnhancedEmail(userId) {
    return await this.isEnabled('notification-email-enhanced', userId);
  }

  async shouldUseWhatsAppPriority(userId) {
    return await this.isEnabled('notification-whatsapp-priority', userId);
  }

  async shouldUseSlackThreads(userId) {
    return await this.isEnabled('notification-slack-threads', userId);
  }

  async shouldIncludePredictions(userId) {
    return await this.isEnabled('analysis-predictive-enabled', userId);
  }

  async shouldIncludeTrendAnalysis(userId) {
    return await this.isEnabled('analysis-trend-analysis', userId);
  }

  async shouldIncludeCompetitiveInsights(userId) {
    return await this.isEnabled('analysis-competitive-insights', userId);
  }

  async shouldUseParallelProcessing(userId) {
    return await this.isEnabled('performance-parallel-processing', userId);
  }

  async shouldUseRealTimeUpdates(userId) {
    return await this.isEnabled('dashboard-real-time-updates', userId);
  }

  async shouldShowCustomMetrics(userId) {
    return await this.isEnabled('dashboard-custom-metrics', userId);
  }

  // A/B testing helpers
  async getNotificationChannelVariant(userId) {
    const variants = [];

    if (await this.shouldUseEnhancedEmail(userId)) {
      variants.push('enhanced-email');
    }
    if (await this.shouldUseWhatsAppPriority(userId)) {
      variants.push('whatsapp-priority');
    }
    if (await this.shouldUseSlackThreads(userId)) {
      variants.push('slack-threads');
    }

    return variants.length > 0 ? variants : ['standard'];
  }

  async getAnalysisVariant(userId) {
    const variants = ['basic'];

    if (await this.shouldIncludePredictions(userId)) {
      variants.push('predictive');
    }
    if (await this.shouldIncludeTrendAnalysis(userId)) {
      variants.push('trends');
    }
    if (await this.shouldIncludeCompetitiveInsights(userId)) {
      variants.push('competitive');
    }

    return variants;
  }

  // Admin methods for managing flags
  async enableFlag(flagName, rollout = 1.0) {
    return await this.updateFlag(flagName, { enabled: true, rollout });
  }

  async disableFlag(flagName) {
    return await this.updateFlag(flagName, { enabled: false, rollout: 0 });
  }

  async setRollout(flagName, percentage) {
    const currentConfig = await this.getFlagValue(flagName);
    return await this.updateFlag(flagName, {
      ...currentConfig,
      rollout: Math.max(0, Math.min(1, percentage)),
    });
  }

  // Analytics for A/B testing
  async trackFeatureUsage(featureName, userId, metadata = {}) {
    const prefix = this.tenantId ? `${this.tenantId}:` : '';
    const usageKey = `${prefix}feature-usage:${featureName}:${userId}`;
    const usage = await this.env.KV_ANALYTICS.get(usageKey);

    let usageData;
    try {
      usageData = usage ? JSON.parse(usage) : null;
    } catch (_) {
      usageData = null;
    }
    if (!usageData) {
      usageData = {
        feature: featureName,
        userId,
        firstUsed: new Date().toISOString(),
        usageCount: 0,
        lastUsed: null,
        metadata: {},
      };
    }

    usageData.usageCount += 1;
    usageData.lastUsed = new Date().toISOString();
    usageData.metadata = { ...usageData.metadata, ...metadata };

    await this.env.KV_ANALYTICS.put(usageKey, JSON.stringify(usageData));
  }

  async getFeatureUsageStats(featureName, days = 30) {
    // This would require scanning keys, which KV doesn't support directly
    // In a real implementation, you'd use a time-series database or aggregate data
    const stats = {
      feature: featureName,
      period: days,
      totalUsers: 0,
      totalUsage: 0,
      averageUsage: 0,
    };

    return stats;
  }
}

export function createAnalyticsFeatureFlags(env, { tenantId } = {}) {
  return new AnalyticsFeatureFlags(env, { tenantId });
}
