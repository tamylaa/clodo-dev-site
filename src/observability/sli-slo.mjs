/**
 * SLI/SLO Observability — Service Level Indicators & Objectives.
 *
 * Tracks key reliability metrics in-process (no external dependency).
 * Designed for Cloudflare Workers where each isolate has its own memory,
 * so we use lightweight per-isolate counters that sync to KV periodically.
 *
 * SLIs tracked:
 *   - Request latency (p50, p95, p99)
 *   - Error rate (5xx / total)
 *   - Availability (non-5xx / total)
 *   - Circuit breaker trip rate
 *   - Cache hit ratio
 *   - API response time per external service
 *
 * SLOs defined:
 *   - p95 latency < 800ms
 *   - Error rate < 1%
 *   - Availability > 99.5%
 *   - Cache hit rate > 60%
 *
 * Alerting is via webhook (Slack, Discord, or custom) when an SLO is
 * violated for a configurable burn-rate window.
 *
 * Usage:
 *   import { sli, checkSLOs } from '../observability/sli-slo.mjs';
 *   sli.recordRequest(durationMs, statusCode);
 *   sli.recordCacheHit(); / sli.recordCacheMiss();
 *   const violations = checkSLOs();
 *
 * @module observability/sli-slo
 */

import { TTL } from '../config/ttl.mjs';

// ── SLI Collector ───────────────────────────────────────────────────────

/**
 * Lightweight in-memory SLI collector.
 * One instance per Worker isolate. Counters reset on isolate eviction.
 *
 * Uses a fixed-size circular buffer for latency percentiles to avoid
 * unbounded memory growth.
 */
class SLICollector {
  constructor({ maxSamples = 1000 } = {}) {
    this.maxSamples = maxSamples;
    this.reset();
  }

  reset() {
    this.totalRequests = 0;
    this.errorRequests = 0;  // 5xx
    this.clientErrors = 0;   // 4xx
    this.cacheHits = 0;
    this.cacheMisses = 0;
    this.circuitTrips = 0;

    // Circular buffer for latency samples (ms)
    this._latencies = new Float32Array(this.maxSamples);
    this._latencyIdx = 0;
    this._latencyCount = 0;

    // Per-service latency tracking
    this._serviceLatencies = {};  // { serviceName: [ms, ms, ...] }

    // Timestamp of first event in this window
    this._windowStart = Date.now();
  }

  // ── Recording ─────────────────────────────────────────────────────

  /** Record a completed request. */
  recordRequest(durationMs, statusCode) {
    this.totalRequests++;
    if (statusCode >= 500) {this.errorRequests++;}
    else if (statusCode >= 400) {this.clientErrors++;}

    this._latencies[this._latencyIdx] = durationMs;
    this._latencyIdx = (this._latencyIdx + 1) % this.maxSamples;
    if (this._latencyCount < this.maxSamples) {this._latencyCount++;}
  }

  /** Record a cache hit (KV, R2, or in-memory). */
  recordCacheHit() { this.cacheHits++; }
  recordCacheMiss() { this.cacheMisses++; }
  recordCircuitTrip() { this.circuitTrips++; }

  /** Record latency for a specific external service (GSC, AI, etc.). */
  recordServiceLatency(service, durationMs) {
    if (!this._serviceLatencies[service]) {
      this._serviceLatencies[service] = [];
    }
    const arr = this._serviceLatencies[service];
    if (arr.length >= 200) {arr.shift();} // Cap per-service
    arr.push(durationMs);
  }

  // ── Computed Metrics ──────────────────────────────────────────────

  /** Get latency percentile (p50, p95, p99). */
  percentile(p) {
    if (this._latencyCount === 0) {return 0;}
    const sorted = Array.from(this._latencies.subarray(0, this._latencyCount)).sort((a, b) => a - b);
    const idx = Math.min(Math.floor(sorted.length * (p / 100)), sorted.length - 1);
    return sorted[idx];
  }

  /** Error rate (5xx / total). */
  get errorRate() {
    return this.totalRequests > 0 ? this.errorRequests / this.totalRequests : 0;
  }

  /** Availability (non-5xx / total). */
  get availability() {
    return this.totalRequests > 0 ? 1 - this.errorRate : 1;
  }

  /** Cache hit ratio. */
  get cacheHitRate() {
    const total = this.cacheHits + this.cacheMisses;
    return total > 0 ? this.cacheHits / total : 0;
  }

  /** Window duration in seconds. */
  get windowDurationSec() {
    return (Date.now() - this._windowStart) / 1000;
  }

  /** Full metrics snapshot. */
  getMetrics() {
    return {
      window: {
        startedAt: new Date(this._windowStart).toISOString(),
        durationSec: Math.round(this.windowDurationSec),
      },
      requests: {
        total: this.totalRequests,
        errors: this.errorRequests,
        clientErrors: this.clientErrors,
        errorRate: roundPct(this.errorRate),
        availability: roundPct(this.availability),
      },
      latency: {
        p50: Math.round(this.percentile(50)),
        p95: Math.round(this.percentile(95)),
        p99: Math.round(this.percentile(99)),
        sampleCount: this._latencyCount,
      },
      cache: {
        hits: this.cacheHits,
        misses: this.cacheMisses,
        hitRate: roundPct(this.cacheHitRate),
      },
      circuitBreakers: {
        trips: this.circuitTrips,
      },
      services: Object.fromEntries(
        Object.entries(this._serviceLatencies).map(([name, lats]) => [
          name,
          {
            count: lats.length,
            p50: Math.round(percentileOf(lats, 50)),
            p95: Math.round(percentileOf(lats, 95)),
          },
        ])
      ),
    };
  }
}

function roundPct(v) {
  return Math.round(v * 10000) / 100; // e.g. 0.995 → 99.5
}

function percentileOf(arr, p) {
  if (arr.length === 0) {return 0;}
  const sorted = [...arr].sort((a, b) => a - b);
  const idx = Math.min(Math.floor(sorted.length * (p / 100)), sorted.length - 1);
  return sorted[idx];
}

// ── Singleton Instance ──────────────────────────────────────────────────

export const sli = new SLICollector();

// ── SLO Definitions ─────────────────────────────────────────────────────

export const SLOS = {
  latency_p95: {
    name: 'p95 Latency',
    description: '95th percentile response time',
    target: 800,
    unit: 'ms',
    check: () => sli.percentile(95),
    compare: 'lt',
  },
  error_rate: {
    name: 'Error Rate',
    description: '5xx errors as percentage of total requests',
    target: 1,
    unit: '%',
    check: () => sli.errorRate * 100,
    compare: 'lt',
  },
  availability: {
    name: 'Availability',
    description: 'Percentage of non-5xx responses',
    target: 99.5,
    unit: '%',
    check: () => sli.availability * 100,
    compare: 'gt',
  },
  cache_hit_rate: {
    name: 'Cache Hit Rate',
    description: 'Percentage of cache hits vs total lookups',
    target: 60,
    unit: '%',
    check: () => sli.cacheHitRate * 100,
    compare: 'gt',
  },
};

// ── SLO Checker ─────────────────────────────────────────────────────────

/**
 * Check all SLOs and return violations.
 *
 * @param {object} [options]
 * @param {number} [options.minSamples=20] — Don't alert if too few samples
 * @returns {{ ok: boolean, violations: Array, metrics: object }}
 */
export function checkSLOs({ minSamples = 20 } = {}) {
  if (sli.totalRequests < minSamples) {
    return { ok: true, violations: [], metrics: sli.getMetrics(), insufficientData: true };
  }

  const violations = [];

  for (const [key, slo] of Object.entries(SLOS)) {
    const actual = slo.check();
    const violated = slo.compare === 'lt'
      ? actual >= slo.target
      : actual < slo.target;

    if (violated) {
      violations.push({
        slo: key,
        name: slo.name,
        target: `${slo.compare === 'lt' ? '<' : '>'} ${slo.target}${slo.unit}`,
        actual: `${Math.round(actual * 100) / 100}${slo.unit}`,
        severity: sloSeverity(slo, actual),
      });
    }
  }

  return {
    ok: violations.length === 0,
    violations,
    metrics: sli.getMetrics(),
  };
}

function sloSeverity(slo, actual) {
  const ratio = slo.compare === 'lt'
    ? actual / slo.target
    : slo.target / actual;
  if (ratio > 2) {return 'critical';}
  if (ratio > 1.5) {return 'high';}
  return 'warning';
}

// ── Alerting (Webhook) ──────────────────────────────────────────────────

/**
 * Send SLO violation alert to configured webhook (Slack/Discord/custom).
 *
 * @param {Array} violations — From checkSLOs().violations
 * @param {object} env — Worker environment (for ALERT_WEBHOOK_URL)
 * @param {object} [options]
 * @param {string} [options.source='visibility-analytics']
 */
export async function sendAlert(violations, env, { source = 'visibility-analytics' } = {}) {
  const url = env.ALERT_WEBHOOK_URL;
  if (!url || violations.length === 0) {return;}

  const text = violations.map(v =>
    `⚠️ *${v.name}* — ${v.actual} (target: ${v.target}) [${v.severity}]`
  ).join('\n');

  const payload = {
    text: `🚨 SLO Violation — ${source}\n${text}`,
    // Slack-compatible fields
    blocks: [{
      type: 'section',
      text: { type: 'mrkdwn', text: `🚨 *SLO Violation* — ${source}` },
    }, ...violations.map(v => ({
      type: 'section',
      fields: [
        { type: 'mrkdwn', text: `*${v.name}*\n${v.actual}` },
        { type: 'mrkdwn', text: `*Target*\n${v.target}` },
      ],
    }))],
  };

  try {
    await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch (err) {
    console.error(`[Alert] Failed to send webhook: ${err.message}`);
  }
}

// ── Hono Middleware ─────────────────────────────────────────────────────

/**
 * Hono middleware that records SLI metrics for every request.
 *
 * Usage:
 *   import { sliMiddleware } from '../observability/sli-slo.mjs';
 *   app.use('*', sliMiddleware());
 *
 * @returns {Function}
 */
export function sliMiddleware() {
  return async (c, next) => {
    const start = performance.now();
    await next();
    const duration = performance.now() - start;
    sli.recordRequest(duration, c.res.status);
  };
}

/**
 * Scheduled handler to check SLOs and alert on violations.
 * Call from the Worker's scheduled() event handler.
 *
 * @param {object} env
 */
export async function scheduledSLOCheck(env) {
  const result = checkSLOs();
  if (!result.ok) {
    await sendAlert(result.violations, env);
  }

  // Persist metrics snapshot to KV for historical analysis
  try {
    const key = `sli:${new Date().toISOString().slice(0, 13)}`; // Hourly bucket
    await env.KV_ANALYTICS.put(key, JSON.stringify(result.metrics), {
      expirationTtl: TTL.ACTIONS, // Keep 30 days
    });
  } catch {} /* silent: SLI snapshot persistence is non-critical */

  // Reset for next window
  sli.reset();
}

// ── Diagnostic Endpoint Data ────────────────────────────────────────────

/**
 * Return current SLI/SLO data for a diagnostic API endpoint.
 *
 * @returns {object}
 */
export function getDiagnosticData() {
  const sloResult = checkSLOs({ minSamples: 5 });
  return {
    status: sloResult.ok ? 'healthy' : 'degraded',
    slos: Object.entries(SLOS).map(([key, slo]) => ({
      key,
      name: slo.name,
      target: `${slo.compare === 'lt' ? '<' : '>'} ${slo.target}${slo.unit}`,
      actual: `${Math.round(slo.check() * 100) / 100}${slo.unit}`,
      ok: !sloResult.violations.some(v => v.slo === key),
    })),
    metrics: sli.getMetrics(),
    violations: sloResult.violations,
  };
}
