/**
 * Action Tracking & Impact Measurement System
 * Tracks the complete recommendation -> action -> progress -> impact -> closure cycle
 *
 * Lifecycle states:
 *   generated → viewed → acted → completed → verified → [impact measured]
 *                 ↓                               ↓
 *             dismissed                    → feeds learning memory
 *
 * The "acted" state supports progress notes — a lightweight timeline
 * of updates before the recommendation is finally marked "completed".
 */

import { TTL, TTL_MS } from '../config/ttl.mjs';
import { createActionContractEngine } from './action-contract.mjs';
import {
  RECOMMENDATION_STATUS,
  RESOLVED_RECOMMENDATION_STATUSES,
  RECOMMENDATION_PROOF_COPY,
} from '../config/recommendation-lifecycle.mjs';

export class ActionTracker {
  constructor(env, { tenant } = {}) {
    this.env = env;
    this.tenant = tenant || null;
  }

  _buildMetricsFromConsolidated(consolidated) {
    const summary = consolidated?.summary || {};
    const ctr =
      summary.avgCTR != null
        ? Number(summary.avgCTR)
        : summary.avgCtr != null
          ? Number(summary.avgCtr)
          : 0;

    return {
      date: new Date().toISOString(),
      impressions: Number(summary.totalImpressions || 0),
      clicks: Number(summary.totalClicks || 0),
      ctr: Number.isFinite(ctr) ? ctr : 0,
      position: Number(summary.avgPosition || 0),
    };
  }

  /**
   * Track when a recommendation is viewed
   */
  async trackRecommendationViewed(recommendationId, contactInfo) {
    await this.updateRecommendationStatus(recommendationId, {
      status: RECOMMENDATION_STATUS.VIEWED,
      viewedAt: new Date().toISOString(),
      viewedBy: contactInfo,
    });
  }

  /**
   * Track when action is taken on a recommendation (starts working on it)
   */
  async trackActionTaken(recommendationId, actionData) {
    const update = {
      status: RECOMMENDATION_STATUS.ACTED,
      actedAt: new Date().toISOString(),
      actionDetails: actionData,
      actionType: actionData && actionData.type,
      actionDescription: actionData && actionData.description,
      title: actionData?.title || undefined,
      progressNotes: actionData?.progressNotes || [],
    };

    await this.updateRecommendationStatus(recommendationId, update);

    // Create action record for impact tracking
    await this.createActionRecord(recommendationId, actionData);
  }

  /**
   * Add a progress note to an in-progress (acted) recommendation.
   * Progress notes create a lightweight timeline of updates.
   */
  async addProgressNote(recommendationId, note) {
    const rec = await this.getRecommendation(recommendationId);
    if (!rec) {
      return null;
    }

    const progressNote = {
      id: `note-${Date.now()}`,
      text: note,
      addedAt: new Date().toISOString(),
    };

    const existingNotes = rec.progressNotes || [];
    existingNotes.push(progressNote);

    await this.updateRecommendationStatus(recommendationId, {
      progressNotes: existingNotes,
      lastProgressAt: progressNote.addedAt,
    });

    return progressNote;
  }

  /**
   * Track completion of action
   */
  async trackActionCompleted(recommendationId, completionData) {
    await this.updateRecommendationStatus(recommendationId, {
      status: RECOMMENDATION_STATUS.COMPLETED,
      completedAt: new Date().toISOString(),
      completionDetails: completionData,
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
   * Get a single recommendation with full lifecycle details including
   * progress notes, impact data, and timeline.
   */
  async getRecommendationWithLifecycle(recommendationId) {
    const rec = await this.getRecommendation(recommendationId);
    if (!rec) {
      return null;
    }

    // Build timeline from lifecycle events
    const timeline = [];
    if (rec.generatedAt) {
      timeline.push({
        event: RECOMMENDATION_STATUS.GENERATED,
        at: rec.generatedAt,
        label: 'Recommendation created',
      });
    }
    if (rec.viewedAt) {
      timeline.push({
        event: RECOMMENDATION_STATUS.VIEWED,
        at: rec.viewedAt,
        label: 'Viewed by ' + (rec.viewedBy || 'user'),
      });
    }
    if (rec.actedAt) {
      timeline.push({
        event: RECOMMENDATION_STATUS.ACTED,
        at: rec.actedAt,
        label: rec.actionDescription || 'Work started',
      });
    }
    for (const note of rec.progressNotes || []) {
      timeline.push({ event: 'progress', at: note.addedAt, label: note.text });
    }
    if (rec.completedAt) {
      timeline.push({
        event: RECOMMENDATION_STATUS.COMPLETED,
        at: rec.completedAt,
        label: rec.completionDetails?.notes || 'Marked complete',
      });
    }
    if (rec.verifiedAt) {
      timeline.push({
        event: RECOMMENDATION_STATUS.VERIFIED,
        at: rec.verifiedAt,
        label: rec.verification?.summary || RECOMMENDATION_PROOF_COPY.VERIFIED_TIMELINE_DETAIL,
      });
    }
    if (rec.dismissedAt) {
      timeline.push({
        event: RECOMMENDATION_STATUS.DISMISSED,
        at: rec.dismissedAt,
        label: 'Dismissed: ' + (rec.reason || 'no reason'),
      });
    }
    if (rec.impactMeasured) {
      timeline.push({
        event: 'impact',
        at: rec.measuredAt,
        label: rec.impact?.success ? '✅ Positive impact' : '⚠ No measurable impact',
      });
    }

    timeline.sort((a, b) => new Date(a.at) - new Date(b.at));

    // Calculate age and staleness
    const ageMs = Date.now() - new Date(rec.generatedAt || Date.now()).getTime();
    const ageDays = Math.floor(ageMs / TTL_MS.ONE_DAY);
    const isStale =
      (rec.status === RECOMMENDATION_STATUS.GENERATED ||
        rec.status === RECOMMENDATION_STATUS.VIEWED) &&
      ageDays > 14;

    return {
      ...rec,
      timeline,
      ageDays,
      isStale,
    };
  }

  /**
   * Auto-expire stale recommendations that have been ignored for too long.
   * Recommendations in "generated" or "viewed" state for > maxAgeDays are
   * marked as "expired" (a form of dismissal).
   *
   * @returns {{ expired: number, checked: number }}
   */
  async autoExpireStale(maxAgeDays = 21) {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - maxAgeDays);
    let expired = 0;
    let checked = 0;

    try {
      const list = await this.env.KV_HISTORY.list({
        prefix: 'recommendations:',
        limit: 20,
      });

      for (const key of list.keys) {
        const batch = await this.env.KV_HISTORY.get(key.name, 'json');
        if (!batch) {
          continue;
        }

        let updated = false;
        for (const rec of batch.recommendations) {
          checked++;
          if (
            (rec.status === RECOMMENDATION_STATUS.GENERATED ||
              rec.status === RECOMMENDATION_STATUS.VIEWED) &&
            rec.generatedAt
          ) {
            if (new Date(rec.generatedAt) < cutoff) {
              rec.status = RECOMMENDATION_STATUS.EXPIRED;
              rec.expiredAt = new Date().toISOString();
              rec.reason = `Auto-expired after ${maxAgeDays} days without action`;
              expired++;
              updated = true;
            }
          }
        }

        if (updated) {
          // Update batch status if all recs are resolved
          const allResolved = batch.recommendations.every((r) =>
            RESOLVED_RECOMMENDATION_STATUSES.includes(r.status)
          );
          if (allResolved) {
            batch.status = 'resolved';
          }

          await this.env.KV_HISTORY.put(key.name, JSON.stringify(batch), {
            expirationTtl: TTL.PROGRESS_HISTORY,
          });
        }
      }
    } catch (error) {
      console.error('[ActionTracker] Auto-expire failed:', error);
    }

    if (expired > 0) {
      console.log(
        `[ActionTracker] Auto-expired ${expired} stale recommendations (checked ${checked})`
      );
    }

    return { expired, checked };
  }

  /**
   * Measure and attribute impact of actions
   */
  async measureImpact(recommendationId, currentMetrics, baselineMetrics) {
    try {
      const recommendation = await this.getRecommendation(recommendationId);
      if (!recommendation) {
        return null;
      }

      const impact = this.calculateImpact(currentMetrics, baselineMetrics, recommendation);

      // Update recommendation with impact data
      await this.updateRecommendationStatus(recommendationId, {
        impactMeasured: true,
        impact: impact,
        measuredAt: new Date().toISOString(),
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
        limit: 5,
      });

      const recommendations = [];

      for (const key of list.keys) {
        const batch = await this.env.KV_HISTORY.get(key.name, 'json');
        if (batch && batch.status === 'active') {
          for (const rec of batch.recommendations) {
            if (!RESOLVED_RECOMMENDATION_STATUSES.includes(rec.status)) {
              recommendations.push({
                ...rec,
                batchId: batch.id,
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
        limit: 100,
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
        limit: 20,
      });

      let found = false;
      for (const key of list.keys) {
        const batch = await this.env.KV_HISTORY.get(key.name, 'json');
        if (batch) {
          const recIndex = batch.recommendations.findIndex((r) => r.id === recommendationId);
          if (recIndex !== -1) {
            // Update the recommendation
            batch.recommendations[recIndex] = {
              ...batch.recommendations[recIndex],
              ...updates,
            };

            batch.status = batch.recommendations.every((r) =>
              RESOLVED_RECOMMENDATION_STATUSES.includes(r.status)
            )
              ? 'resolved'
              : 'active';

            // Save updated batch
            await this.env.KV_HISTORY.put(key.name, JSON.stringify(batch), {
              expirationTtl: TTL.PROGRESS_HISTORY,
            });

            found = true;
            break;
          }
        }
      }

      // Auto-create a tracking record for computed insights or ad-hoc recommendations
      if (!found) {
        const newBatch = {
          id: `batch-adhoc-${Date.now()}`,
          recommendations: [
            {
              id: recommendationId,
              title: updates.title || recommendationId,
              status: RECOMMENDATION_STATUS.GENERATED,
              generatedAt: new Date().toISOString(),
              source: 'computed-insight',
              ...updates,
            },
          ],
          createdAt: new Date().toISOString(),
          status: 'active',
        };
        await this.env.KV_HISTORY.put(`recommendations:${newBatch.id}`, JSON.stringify(newBatch), {
          expirationTtl: TTL.PROGRESS_HISTORY,
        });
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
      status: 'active',
    };

    await this.env.KV_HISTORY.put(`action:${actionRecord.id}`, JSON.stringify(actionRecord), {
      expirationTtl: TTL.PROGRESS_HISTORY,
    });
  }

  async getRecommendation(recommendationId) {
    const list = await this.env.KV_HISTORY.list({
      prefix: 'recommendations:',
      limit: 10,
    });

    for (const key of list.keys) {
      const batch = await this.env.KV_HISTORY.get(key.name, 'json');
      if (batch) {
        const rec = batch.recommendations.find((r) => r.id === recommendationId);
        if (rec) {
          return rec;
        }
      }
    }
    return null;
  }

  calculateImpact(currentMetrics, baselineMetrics, recommendation) {
    const daysDiff = Math.max(
      1,
      (new Date(currentMetrics.date) - new Date(baselineMetrics.date)) / TTL_MS.ONE_DAY
    );

    return {
      recommendationId: recommendation.id,
      category: recommendation.category,
      timeToImpact: daysDiff,
      metrics: {
        impressions: {
          baseline: baselineMetrics.impressions,
          current: currentMetrics.impressions,
          change: currentMetrics.impressions - baselineMetrics.impressions,
          changePercent: baselineMetrics.impressions
            ? ((currentMetrics.impressions - baselineMetrics.impressions) /
                baselineMetrics.impressions) *
              100
            : 0,
        },
        clicks: {
          baseline: baselineMetrics.clicks,
          current: currentMetrics.clicks,
          change: currentMetrics.clicks - baselineMetrics.clicks,
          changePercent: baselineMetrics.clicks
            ? ((currentMetrics.clicks - baselineMetrics.clicks) / baselineMetrics.clicks) * 100
            : 0,
        },
        ctr: {
          baseline: baselineMetrics.ctr,
          current: currentMetrics.ctr,
          change: currentMetrics.ctr - baselineMetrics.ctr,
          changePercent: baselineMetrics.ctr
            ? ((currentMetrics.ctr - baselineMetrics.ctr) / baselineMetrics.ctr) * 100
            : 0,
        },
        position: {
          baseline: baselineMetrics.position,
          current: currentMetrics.position,
          change: baselineMetrics.position - currentMetrics.position, // Lower position number is better
          changePercent: baselineMetrics.position
            ? ((baselineMetrics.position - currentMetrics.position) / baselineMetrics.position) *
              100
            : 0,
        },
      },
      success: this.determineSuccess(currentMetrics, baselineMetrics, recommendation),
      confidence: this.calculateConfidence(daysDiff, recommendation.estimatedImpact),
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

    if (estimatedImpact === 'high') {
      confidence += 0.2;
    } else if (estimatedImpact === 'medium') {
      confidence += 0.15;
    } else {
      confidence += 0.1;
    }

    return Math.min(confidence, 1);
  }

  async storeImpactData(recommendationId, impact, currentMetrics, baselineMetrics) {
    const impactRecord = {
      id: `impact-${Date.now()}`,
      recommendationId,
      impact,
      currentMetrics,
      baselineMetrics,
      measuredAt: new Date().toISOString(),
    };

    await this.env.KV_HISTORY.put(`impact:${impactRecord.id}`, JSON.stringify(impactRecord), {
      expirationTtl: TTL.AI_BACKLOG,
    });
  }

  aggregateImpactStats(impacts) {
    if (impacts.length === 0) {
      return {};
    }

    const stats = {
      total: impacts.length,
      successful: impacts.filter((i) => i.impact.success).length,
      successRate: 0,
      avgTimeToImpact: 0,
      avgCTRImprovement: 0,
      avgPositionImprovement: 0,
      byCategory: {},
    };

    stats.successRate = (stats.successful / stats.total) * 100;

    stats.avgTimeToImpact =
      impacts.reduce((sum, i) => sum + i.impact.timeToImpact, 0) / impacts.length;
    stats.avgCTRImprovement =
      impacts.reduce((sum, i) => sum + i.impact.metrics.ctr.changePercent, 0) / impacts.length;
    stats.avgPositionImprovement =
      impacts.reduce((sum, i) => sum + i.impact.metrics.position.changePercent, 0) / impacts.length;

    // Group by category
    impacts.forEach((impact) => {
      const cat = impact.impact.category || 'other';
      if (!stats.byCategory[cat]) {
        stats.byCategory[cat] = { total: 0, successful: 0, successRate: 0 };
      }
      stats.byCategory[cat].total++;
      if (impact.impact.success) {
        stats.byCategory[cat].successful++;
      }
      stats.byCategory[cat].successRate =
        (stats.byCategory[cat].successful / stats.byCategory[cat].total) * 100;
    });

    return stats;
  }

  /**
   * Attach an action contract to a recommendation at the time the user starts working on it.
   * Stores hypothesis, KPI goal, validation window, and baseline metrics.
   *
   * @param {string} recommendationId
   * @param {Object} contractDef - { hypothesis, kpi, targetDelta, windowDays, baselineMetrics, category }
   * @returns {Object} Created contract
   */
  async attachContract(recommendationId, contractDef, scope = 'default-site') {
    const contractEngine = createActionContractEngine(this.env);
    const contract = await contractEngine.createContract(recommendationId, contractDef, scope);
    // Store contract reference on the recommendation record
    await this.updateRecommendationStatus(recommendationId, {
      contractId: contract.id,
      contractHypothesis: contractDef.hypothesis,
      contractKpi: contractDef.kpi,
      contractWindowDays: contractDef.windowDays,
      contractDueAt: contract.validationDueAt,
    });
    return contract;
  }

  /**
   * Trigger contract evaluation for a specific action using current metrics.
   * Called from the scheduled handler or manually via API.
   *
   * @param {string} recommendationId
   * @param {Object} currentMetrics
   * @returns {Object|null} Outcome or null if no contract
   */
  async evaluateContract(recommendationId, currentMetrics, scope = 'default-site') {
    const contractEngine = createActionContractEngine(this.env);
    return contractEngine.evaluateContract(recommendationId, currentMetrics, scope);
  }

  /**
   * Evaluate all contracts that have passed their validation window.
   * Fetches current consolidated metrics for comparison.
   * Intended to be called from the weekly cron.
   *
   * @returns {{ evaluated: number, skipped: number }}
   */
  async evaluateDueContracts(scope = 'default-site') {
    const contractEngine = createActionContractEngine(this.env);
    const due = await contractEngine.getContractsAwaitingEvaluation(scope);

    let evaluated = 0;
    let skipped = 0;

    // Load current site metrics once (shared baseline for comparison)
    let currentMetrics = null;
    try {
      let consolidated = null;

      // Prefer tenant-scoped read when available
      if (this.tenant?.kvGet) {
        consolidated = await this.tenant.kvGet('latest-consolidated', 'json');
      } else if (this.env.KV_ANALYTICS) {
        consolidated = await this.env.KV_ANALYTICS.get('latest-consolidated', 'json');
      }

      if (!consolidated && this.tenant?.historyGet) {
        consolidated = await this.tenant.historyGet('consolidated:latest', 'json');
      } else if (!consolidated && this.env.KV_HISTORY) {
        consolidated = await this.env.KV_HISTORY.get('consolidated:latest', 'json');
      }

      if (consolidated?.summary) {
        currentMetrics = this._buildMetricsFromConsolidated(consolidated);
      }
    } catch {
      /* non-critical */
    }

    for (const contract of due) {
      if (!currentMetrics) {
        skipped++;
        continue;
      }
      try {
        await contractEngine.evaluateContract(contract.actionId, currentMetrics, scope);
        evaluated++;
      } catch (err) {
        console.error(`[ActionTracker] Contract evaluation failed for ${contract.actionId}:`, err);
        skipped++;
      }
    }

    if (evaluated > 0) {
      console.log(`[ActionTracker] Evaluated ${evaluated} due contracts (${skipped} skipped)`);
    }

    return { evaluated, skipped };
  }
}

/**
 * Create action tracker instance
 */
export function createActionTracker(env, { tenant } = {}) {
  return new ActionTracker(env, { tenant });
}
