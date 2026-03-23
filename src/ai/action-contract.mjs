/**
 * Action Contract Engine
 *
 * Implements hypothesis-driven action validation:
 * - Contracts define expected outcomes (hypothesis + KPI + target + window)
 * - Auto-evaluation after validation window
 * - Outcome classification (positive/neutral/negative)
 * - Feedback to prioritization scoring
 */

import { TTL, TTL_MS } from '../config/ttl.mjs';

/**
 * Action Contract Engine
 * Manages the complete hypothesis → validation → outcome → learning cycle
 */
export class ActionContractEngine {
  constructor(env) {
    this.env = env;
  }

  /**
   * Create a new action contract
   * @param {string} actionId - The action/recommendation ID
   * @param {Object} contractDef - Contract definition
   * @param {string} contractDef.hypothesis - "If I do X, then Y should improve by Z"
   * @param {string} contractDef.kpi - KPI to measure (impressions, clicks, ctr, position)
   * @param {number} contractDef.targetDelta - Expected improvement (e.g., 0.05 for 5% CTR increase)
   * @param {number} contractDef.windowDays - Validation window in days (7, 14, 28)
   * @param {Object} contractDef.baselineMetrics - Baseline metrics at contract creation
   * @param {string} contractDef.category - Action category for learning (technical_seo, content_optimization, etc.)
   * @returns {Object} Created contract
   */
  async createContract(actionId, contractDef) {
    const contract = {
      id: `contract-${actionId}`,
      actionId,
      hypothesis: contractDef.hypothesis,
      kpi: contractDef.kpi,
      targetDelta: contractDef.targetDelta,
      windowDays: contractDef.windowDays,
      baselineMetrics: contractDef.baselineMetrics,
      category: contractDef.category,
      createdAt: new Date().toISOString(),
      validationDueAt: new Date(Date.now() + (contractDef.windowDays * TTL_MS.ONE_DAY)).toISOString(),
      status: 'active', // active, evaluated, expired
      outcome: null, // { classification: 'positive'|'neutral'|'negative', actualDelta, confidence, evaluatedAt }
    };

    await this.env.KV_HISTORY.put(
      `contract:${actionId}`,
      JSON.stringify(contract),
      { expirationTtl: TTL.PROGRESS_HISTORY }
    );

    return contract;
  }

  /**
   * Evaluate a contract against current metrics
   * @param {string} actionId - The action ID
   * @param {Object} currentMetrics - Current metrics to compare against baseline
   * @returns {Object} Evaluation result
   */
  async evaluateContract(actionId, currentMetrics) {
    const contract = await this.getContract(actionId);
    if (!contract || contract.status !== 'active') {
      return null;
    }

    const baseline = contract.baselineMetrics;
    const kpi = contract.kpi;
    const targetDelta = contract.targetDelta;

    // Calculate actual delta
    let actualDelta = 0;
    if (kpi === 'impressions') {
      actualDelta = (currentMetrics.impressions - baseline.impressions) / baseline.impressions;
    } else if (kpi === 'clicks') {
      actualDelta = (currentMetrics.clicks - baseline.clicks) / baseline.clicks;
    } else if (kpi === 'ctr') {
      actualDelta = currentMetrics.ctr - baseline.ctr;
    } else if (kpi === 'position') {
      // Position improvement is negative (lower number = better)
      actualDelta = baseline.position - currentMetrics.position;
    }

    // Classify outcome
    let classification;

    if (kpi === 'position') {
      // For position, improvement means actualDelta > 0 (moved up in rankings)
      classification = actualDelta >= targetDelta ? 'positive' :
                       actualDelta >= targetDelta * 0.5 ? 'neutral' : 'negative';
    } else {
      // For other KPIs, improvement means actualDelta >= targetDelta
      classification = actualDelta >= targetDelta ? 'positive' :
                       actualDelta >= targetDelta * 0.5 ? 'neutral' : 'negative';
    }

    // Calculate confidence based on time elapsed vs window
    const elapsedMs = Date.now() - new Date(contract.createdAt).getTime();
    const windowMs = contract.windowDays * TTL_MS.ONE_DAY;
    const confidence = Math.min(elapsedMs / windowMs, 1);

    const outcome = {
      classification,
      actualDelta,
      targetDelta,
      confidence,
      evaluatedAt: new Date().toISOString(),
      kpi,
      baselineValue: baseline[kpi],
      currentValue: currentMetrics[kpi]
    };

    // Update contract
    contract.status = 'evaluated';
    contract.outcome = outcome;

    await this.env.KV_HISTORY.put(
      `contract:${actionId}`,
      JSON.stringify(contract),
      { expirationTtl: TTL.PROGRESS_HISTORY }
    );

    // Update learning data for prioritization
    await this.updateOutcomeScore(contract.category, outcome);

    return outcome;
  }

  /**
   * Get contracts that are due for evaluation
   * @returns {Array} List of contracts ready for evaluation
   */
  async getContractsAwaitingEvaluation() {
    const now = new Date().toISOString();
    const list = await this.env.KV_HISTORY.list({
      prefix: 'contract:',
      limit: 100
    });

    const dueContracts = [];
    for (const key of list.keys) {
      const contract = await this.env.KV_HISTORY.get(key.name, 'json');
      if (contract && contract.status === 'active' && contract.validationDueAt <= now) {
        dueContracts.push(contract);
      }
    }

    return dueContracts;
  }

  /**
   * Update outcome scores for prioritization learning
   * @param {string} category - Action category
   * @param {Object} outcome - Evaluation outcome
   */
  async updateOutcomeScore(category, outcome) {
    const scoreKey = `outcome-score:${category}`;
    const existing = await this.env.KV_HISTORY.get(scoreKey, 'json') || {
      category,
      totalEvaluations: 0,
      positiveCount: 0,
      neutralCount: 0,
      negativeCount: 0,
      averageSuccessRate: 0,
      lastUpdated: new Date().toISOString()
    };

    existing.totalEvaluations++;
    if (outcome.classification === 'positive') { existing.positiveCount++; }
    else if (outcome.classification === 'neutral') { existing.neutralCount++; }
    else if (outcome.classification === 'negative') { existing.negativeCount++; }

    existing.averageSuccessRate = (existing.positiveCount + existing.neutralCount * 0.5) / existing.totalEvaluations;
    existing.lastUpdated = new Date().toISOString();

    await this.env.KV_HISTORY.put(
      scoreKey,
      JSON.stringify(existing),
      { expirationTtl: TTL.AI_BACKLOG }
    );
  }

  /**
   * Get contract by action ID
   * @param {string} actionId - Action ID
   * @returns {Object|null} Contract or null if not found
   */
  async getContract(actionId) {
    return await this.env.KV_HISTORY.get(`contract:${actionId}`, 'json');
  }

  /**
   * Get all contracts for learning/analysis
   * @param {string} status - Filter by status ('active', 'evaluated', 'expired')
   * @returns {Array} List of contracts
   */
  async getAllContracts(status = null) {
    const list = await this.env.KV_HISTORY.list({
      prefix: 'contract:',
      limit: 200
    });

    const contracts = [];
    for (const key of list.keys) {
      const contract = await this.env.KV_HISTORY.get(key.name, 'json');
      if (contract && (!status || contract.status === status)) {
        contracts.push(contract);
      }
    }

    return contracts.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  }

  /**
   * Get outcome scores for all categories
   * @returns {Object} Category outcome scores
   */
  async getOutcomeScores() {
    const list = await this.env.KV_HISTORY.list({
      prefix: 'outcome-score:',
      limit: 50
    });

    const scores = {};
    for (const key of list.keys) {
      const score = await this.env.KV_HISTORY.get(key.name, 'json');
      if (score) {
        scores[score.category] = score;
      }
    }

    return scores;
  }
}

/**
 * Create action contract engine instance
 */
export function createActionContractEngine(env) {
  return new ActionContractEngine(env);
}