/**
 * Action Tracking & Impact Measurement System
 * Tracks the complete recommendation -> action -> activity -> impact cycle
 */

export class ActionTracker {
  constructor(env) {
    this.env = env;
  }

  /**
   * Track when a recommendation is viewed
   */
  async trackRecommendationViewed(recommendationId, contactInfo) {
    await this.updateRecommendationStatus(recommendationId, {
      status: 'viewed',
      viewedAt: new Date().toISOString(),
      viewedBy: contactInfo
    });
  }

  /**
   * Track when action is taken on a recommendation
   */
  async trackActionTaken(recommendationId, actionData) {
    const update = {
      status: 'acted',
      actedAt: new Date().toISOString(),
      actionDetails: actionData,
      actionType: actionData && actionData.type, // 'page_optimization', 'content_creation', 'technical_fix', etc.
      actionDescription: actionData && actionData.description
    };

    await this.updateRecommendationStatus(recommendationId, update);

    // Create action record for impact tracking
    await this.createActionRecord(recommendationId, actionData);
  }

  /**
   * Track completion of action
   */
  async trackActionCompleted(recommendationId, completionData) {
    await this.updateRecommendationStatus(recommendationId, {
      status: 'completed',
      completedAt: new Date().toISOString(),
      completionDetails: completionData
    });
  }

  /**
   * Compatibility helper for older callers: markActionCompleted(recommendationId, notes, completedAt)
   */
  async markActionCompleted(recommendationId, notes = '', completedAt) {
    const completionData = { notes: notes || '', completedAt };
    return this.trackActionCompleted(recommendationId, completionData);
  }

  /**
   * Measure and attribute impact of actions
   */
  async measureImpact(recommendationId, currentMetrics, baselineMetrics) {
    try {
      const recommendation = await this.getRecommendation(recommendationId);
      if (!recommendation) return null;

      const impact = this.calculateImpact(currentMetrics, baselineMetrics, recommendation);

      // Update recommendation with impact data
      await this.updateRecommendationStatus(recommendationId, {
        impactMeasured: true,
        impact: impact,
        measuredAt: new Date().toISOString()
      });

      // Store impact data for learning
      await this.storeImpactData(recommendationId, impact, currentMetrics, baselineMetrics);

      return impact;
    } catch (error) {
      console.error('[ActionTracker] Failed to measure impact:', error);
      return null;
    }
  }

  /**
   * Get recommendations for a contact/channel
   */
  async getActiveRecommendations(contactId, limit = 10) {
    try {
      // Get recent recommendation batches
      const list = await this.env.KV_HISTORY.list({
        prefix: 'recommendations:',
        limit: 5
      });

      const recommendations = [];

      for (const key of list.keys) {
        const batch = await this.env.KV_HISTORY.get(key.name, 'json');
        if (batch && batch.status === 'active') {
          for (const rec of batch.recommendations) {
            if (rec.status !== 'completed' && rec.status !== 'dismissed') {
              recommendations.push({
                ...rec,
                batchId: batch.id
              });
            }
          }
        }
      }

      return recommendations
        .sort((a, b) => new Date(b.generatedAt) - new Date(a.generatedAt))
        .slice(0, limit);
    } catch (error) {
      console.error('[ActionTracker] Failed to get active recommendations:', error);
      return [];
    }
  }

  /**
   * Get impact statistics for learning
   */
  async getImpactStatistics(category = null, days = 30) {
    try {
      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - days);

      const impacts = [];
      const list = await this.env.KV_HISTORY.list({
        prefix: 'impact:',
        limit: 100
      });

      for (const key of list.keys) {
        const impact = await this.env.KV_HISTORY.get(key.name, 'json');
        if (impact && new Date(impact.measuredAt) >= cutoffDate) {
          if (!category || impact.category === category) {
            impacts.push(impact);
          }
        }
      }

      return this.aggregateImpactStats(impacts);
    } catch (error) {
      console.error('[ActionTracker] Failed to get impact statistics:', error);
      return {};
    }
  }

  // Private methods

  async updateRecommendationStatus(recommendationId, updates) {
    try {
      // Find the recommendation in batches
      const list = await this.env.KV_HISTORY.list({
        prefix: 'recommendations:',
        limit: 10
      });

      for (const key of list.keys) {
        const batch = await this.env.KV_HISTORY.get(key.name, 'json');
        if (batch) {
          const recIndex = batch.recommendations.findIndex(r => r.id === recommendationId);
          if (recIndex !== -1) {
            // Update the recommendation
            batch.recommendations[recIndex] = {
              ...batch.recommendations[recIndex],
              ...updates
            };

            // Save updated batch
            await this.env.KV_HISTORY.put(key.name, JSON.stringify(batch), {
              expirationTtl: 86400 * 90
            });

            break;
          }
        }
      }
    } catch (error) {
      console.error('[ActionTracker] Failed to update recommendation status:', error);
    }
  }

  async createActionRecord(recommendationId, actionData) {
    const actionRecord = {
      id: `action-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
      recommendationId,
      actionData,
      createdAt: new Date().toISOString(),
      status: 'active'
    };

    await this.env.KV_HISTORY.put(
      `action:${actionRecord.id}`,
      JSON.stringify(actionRecord),
      { expirationTtl: 86400 * 90 }
    );
  }

  async getRecommendation(recommendationId) {
    const list = await this.env.KV_HISTORY.list({
      prefix: 'recommendations:',
      limit: 10
    });

    for (const key of list.keys) {
      const batch = await this.env.KV_HISTORY.get(key.name, 'json');
      if (batch) {
        const rec = batch.recommendations.find(r => r.id === recommendationId);
        if (rec) return rec;
      }
    }
    return null;
  }

  calculateImpact(currentMetrics, baselineMetrics, recommendation) {
    const daysDiff = Math.max(1, (new Date(currentMetrics.date) - new Date(baselineMetrics.date)) / (1000 * 60 * 60 * 24));

    return {
      recommendationId: recommendation.id,
      category: recommendation.category,
      timeToImpact: daysDiff,
      metrics: {
        impressions: {
          baseline: baselineMetrics.impressions,
          current: currentMetrics.impressions,
          change: currentMetrics.impressions - baselineMetrics.impressions,
          changePercent: baselineMetrics.impressions ?
            ((currentMetrics.impressions - baselineMetrics.impressions) / baselineMetrics.impressions) * 100 : 0
        },
        clicks: {
          baseline: baselineMetrics.clicks,
          current: currentMetrics.clicks,
          change: currentMetrics.clicks - baselineMetrics.clicks,
          changePercent: baselineMetrics.clicks ?
            ((currentMetrics.clicks - baselineMetrics.clicks) / baselineMetrics.clicks) * 100 : 0
        },
        ctr: {
          baseline: baselineMetrics.ctr,
          current: currentMetrics.ctr,
          change: currentMetrics.ctr - baselineMetrics.ctr,
          changePercent: baselineMetrics.ctr ?
            ((currentMetrics.ctr - baselineMetrics.ctr) / baselineMetrics.ctr) * 100 : 0
        },
        position: {
          baseline: baselineMetrics.position,
          current: currentMetrics.position,
          change: baselineMetrics.position - currentMetrics.position, // Lower position number is better
          changePercent: baselineMetrics.position ?
            ((baselineMetrics.position - currentMetrics.position) / baselineMetrics.position) * 100 : 0
        }
      },
      success: this.determineSuccess(currentMetrics, baselineMetrics, recommendation),
      confidence: this.calculateConfidence(daysDiff, recommendation.estimatedImpact)
    };
  }

  determineSuccess(currentMetrics, baselineMetrics, recommendation) {
    // Simple success criteria based on recommendation type
    const ctr = currentMetrics.ctr - baselineMetrics.ctr;
    const position = baselineMetrics.position - currentMetrics.position;

    switch (recommendation.category) {
      case 'technical_seo':
        return position > 0.5 || ctr > 0.005; // Position improved or CTR up 0.5%
      case 'content_optimization':
        return ctr > 0.01 || position > 1; // CTR up 1% or position improved significantly
      case 'keyword_targeting':
        return currentMetrics.impressions > baselineMetrics.impressions * 1.1; // 10% impression increase
      default:
        return ctr > 0 || position > 0; // Any positive change
    }
  }

  calculateConfidence(daysDiff, estimatedImpact) {
    // Confidence increases with time and matches expected impact timeline
    let confidence = Math.min(daysDiff / 14, 1) * 0.7; // 70% weight on time

    if (estimatedImpact === 'high') confidence += 0.2;
    else if (estimatedImpact === 'medium') confidence += 0.15;
    else confidence += 0.1;

    return Math.min(confidence, 1);
  }

  async storeImpactData(recommendationId, impact, currentMetrics, baselineMetrics) {
    const impactRecord = {
      id: `impact-${Date.now()}`,
      recommendationId,
      impact,
      currentMetrics,
      baselineMetrics,
      measuredAt: new Date().toISOString()
    };

    await this.env.KV_HISTORY.put(
      `impact:${impactRecord.id}`,
      JSON.stringify(impactRecord),
      { expirationTtl: 86400 * 365 } // Keep impact data for a year
    );
  }

  aggregateImpactStats(impacts) {
    if (impacts.length === 0) return {};

    const stats = {
      total: impacts.length,
      successful: impacts.filter(i => i.impact.success).length,
      successRate: 0,
      avgTimeToImpact: 0,
      avgCTRImprovement: 0,
      avgPositionImprovement: 0,
      byCategory: {}
    };

    stats.successRate = (stats.successful / stats.total) * 100;

    stats.avgTimeToImpact = impacts.reduce((sum, i) => sum + i.impact.timeToImpact, 0) / impacts.length;
    stats.avgCTRImprovement = impacts.reduce((sum, i) => sum + i.impact.metrics.ctr.changePercent, 0) / impacts.length;
    stats.avgPositionImprovement = impacts.reduce((sum, i) => sum + i.impact.metrics.position.changePercent, 0) / impacts.length;

    // Group by category
    impacts.forEach(impact => {
      const cat = impact.impact.category || 'other';
      if (!stats.byCategory[cat]) {
        stats.byCategory[cat] = { total: 0, successful: 0, successRate: 0 };
      }
      stats.byCategory[cat].total++;
      if (impact.impact.success) stats.byCategory[cat].successful++;
      stats.byCategory[cat].successRate = (stats.byCategory[cat].successful / stats.byCategory[cat].total) * 100;
    });

    return stats;
  }
}

/**
 * Create action tracker instance
 */
export function createActionTracker(env) {
  return new ActionTracker(env);
}