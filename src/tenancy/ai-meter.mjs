/**
 * AI Usage Metering
 *
 * Tracks AI API usage per tenant per billing period.
 * Enforces quotas based on tier and provides graceful degradation
 * when quota is exceeded (serve cached analysis, skip AI calls).
 *
 * Storage: KV key `{siteId}:usage:ai:{YYYY-MM}` → { calls, tokens, lastUsed }
 *
 * Usage:
 *   import { createAIMeter } from './ai-meter.mjs';
 *   const meter = createAIMeter(tenant);
 *   if (await meter.canCall()) {
 *     const result = await aiEngine.generate(...);
 *     await meter.record(1, result.tokensUsed);
 *   } else {
 *     // Serve cached / skip AI call
 *   }
 */

import { TTL } from '../config/ttl.mjs';

// ─── Tier Quotas ────────────────────────────────────────────────────────────

const TIER_QUOTAS = {
  starter: { monthlyCalls: 50, monthlyTokens: 100_000 },
  growth: { monthlyCalls: 500, monthlyTokens: 1_000_000 },
  pro: { monthlyCalls: 2000, monthlyTokens: 5_000_000 },
  enterprise: { monthlyCalls: Infinity, monthlyTokens: Infinity },
};


// ─── AI Meter ───────────────────────────────────────────────────────────────

export class AIMeter {
  /**
   * @param {import('./tenant-context.mjs').TenantContext} tenant
   */
  constructor(tenant) {
    this.tenant = tenant;
    this._tier = tenant.config?.shopify?.planTier || 'growth';
  }

  /** Current billing period key (YYYY-MM). */
  _period() {
    return new Date().toISOString().slice(0, 7);
  }

  /** KV key for this period's usage. */
  _usageKey() {
    return `usage:ai:${this._period()}`;
  }

  /** Get current usage for this billing period. */
  async getUsage() {
    const data = await this.tenant.kvGet(this._usageKey(), 'json');
    return data || { calls: 0, tokens: 0, lastUsed: null };
  }

  /** Get the quota limits for this tenant's tier. */
  getQuota() {
    return TIER_QUOTAS[this._tier] || TIER_QUOTAS.growth;
  }

  /** Check whether AI calls are still within budget. */
  async canCall() {
    const usage = await this.getUsage();
    const quota = this.getQuota();
    return usage.calls < quota.monthlyCalls;
  }

  /**
   * Record AI usage.
   * @param {number} calls - Number of API calls made
   * @param {number} tokens - Approximate tokens used
   */
  async record(calls = 1, tokens = 0) {
    const usage = await this.getUsage();
    usage.calls += calls;
    usage.tokens += tokens;
    usage.lastUsed = new Date().toISOString();
    await this.tenant.kvPut(
      this._usageKey(),
      JSON.stringify(usage),
      { expirationTtl: TTL.AI_USAGE_PERIOD } // outlive the billing month
    );
  }

  /** Get a summary suitable for API responses / dashboards. */
  async getSummary() {
    const usage = await this.getUsage();
    const quota = this.getQuota();
    return {
      period: this._period(),
      tier: this._tier,
      calls: usage.calls,
      callsLimit: quota.monthlyCalls === Infinity ? 'unlimited' : quota.monthlyCalls,
      tokens: usage.tokens,
      tokensLimit: quota.monthlyTokens === Infinity ? 'unlimited' : quota.monthlyTokens,
      remaining: quota.monthlyCalls === Infinity ? 'unlimited' : Math.max(0, quota.monthlyCalls - usage.calls),
      percentUsed: quota.monthlyCalls === Infinity ? 0 : Math.round((usage.calls / quota.monthlyCalls) * 100),
      lastUsed: usage.lastUsed,
    };
  }
}


// ─── Factory ────────────────────────────────────────────────────────────────

/**
 * Create an AIMeter for a tenant.
 * @param {import('./tenant-context.mjs').TenantContext} tenant
 * @returns {AIMeter}
 */
export function createAIMeter(tenant) {
  return new AIMeter(tenant);
}
