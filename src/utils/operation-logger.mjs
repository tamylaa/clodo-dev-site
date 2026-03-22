/**
 * Operation Logger — Structured logging for long-running operations.
 *
 * Captures timing, outcome, and context for external API calls,
 * workflow steps, and data pipeline stages. Data is stored in KV
 * with a rolling 7-day window for the admin health dashboard.
 *
 * @module utils/operation-logger
 */

import { TTL_MS } from '../config/ttl.mjs';

import { TTL } from '../config/ttl.mjs';

const MAX_LOG_ENTRIES = 200;

/**
 * @typedef {object} OpLogEntry
 * @property {string} op        — Operation name (e.g. 'gsc-fetch', 'ai-complete')
 * @property {string} status    — 'ok' | 'error' | 'timeout' | 'skipped'
 * @property {number} durationMs
 * @property {string} [error]   — Error message if status !== 'ok'
 * @property {string} [provider] — AI provider or API name
 * @property {string} ts        — ISO timestamp
 */

/**
 * Log an operation outcome to KV.
 *
 * @param {object} kv      — KV namespace (env.KV_ANALYTICS)
 * @param {string} op      — Operation identifier
 * @param {'ok'|'error'|'timeout'|'skipped'} status
 * @param {number} durationMs
 * @param {object} [meta]  — Extra metadata ({ error, provider, tokens, cost })
 * @param {string} [kvPrefix] — KV key prefix for multi-tenant
 */
export async function logOperation(kv, op, status, durationMs, meta = {}, kvPrefix = '') {
  if (!kv) {return;}

  const key = `${kvPrefix}ops-log`;
  const entry = {
    op,
    status,
    durationMs,
    ts: new Date().toISOString(),
    ...(meta.error ? { error: String(meta.error).slice(0, 200) } : {}),
    ...(meta.provider ? { provider: meta.provider } : {}),
    ...(meta.tokens ? { tokens: meta.tokens } : {}),
    ...(meta.cost ? { cost: meta.cost } : {}),
  };

  try {
    const raw = await kv.get(key, 'json').catch(() => null);
    const entries = Array.isArray(raw) ? raw : [];
    entries.push(entry);

    // Keep only the most recent entries
    const trimmed = entries.length > MAX_LOG_ENTRIES
      ? entries.slice(-MAX_LOG_ENTRIES)
      : entries;

    await kv.put(key, JSON.stringify(trimmed), { expirationTtl: TTL.ANALYSIS_RESULTS });
  } catch (err) {
    // Non-fatal: don't let logging failures break the caller
    console.warn(`[OpLogger] Failed to write ${op}: ${err.message}`);
  }
}

/**
 * Build a health summary from the operations log.
 *
 * @param {object} kv        — KV namespace
 * @param {string} [kvPrefix] — KV key prefix for multi-tenant
 * @returns {Promise<HealthSummary>}
 */
export async function getHealthSummary(kv, kvPrefix = '') {
  if (!kv) {return { status: 'unknown', message: 'KV not available' };}

  const key = `${kvPrefix}ops-log`;

  try {
    const entries = await kv.get(key, 'json').catch(() => null);
    if (!entries || !entries.length) {
      return { status: 'unknown', message: 'No operations logged yet', entries: [] };
    }

    // Aggregate by operation
    const byOp = {};
    const recentCutoff = Date.now() - TTL_MS.ONE_DAY; // last 24 hours

    for (const e of entries) {
      const ts = new Date(e.ts).getTime();
      if (ts < recentCutoff) {continue;}

      if (!byOp[e.op]) {
        byOp[e.op] = { total: 0, ok: 0, errors: 0, timeouts: 0, avgMs: 0, _sumMs: 0 };
      }
      const b = byOp[e.op];
      b.total++;
      b._sumMs += e.durationMs || 0;
      if (e.status === 'ok') {b.ok++;}
      else if (e.status === 'timeout') {b.timeouts++;}
      else if (e.status === 'error') {b.errors++;}
    }

    // Calculate averages
    for (const op of Object.keys(byOp)) {
      const b = byOp[op];
      b.avgMs = b.total > 0 ? Math.round(b._sumMs / b.total) : 0;
      delete b._sumMs;
    }

    // Determine overall health
    const totalOps = Object.values(byOp).reduce((s, b) => s + b.total, 0);
    const totalErrors = Object.values(byOp).reduce((s, b) => s + b.errors + b.timeouts, 0);
    const errorRate = totalOps > 0 ? totalErrors / totalOps : 0;

    let status = 'healthy';
    if (errorRate > 0.5) {status = 'degraded';}
    else if (errorRate > 0.2) {status = 'warning';}

    return {
      status,
      period: '24h',
      totalOps,
      errorRate: Math.round(errorRate * 100),
      operations: byOp,
      oldestEntry: entries[0]?.ts,
      newestEntry: entries[entries.length - 1]?.ts,
      entryCount: entries.length,
    };
  } catch (err) {
    return { status: 'error', message: err.message };
  }
}

/**
 * @typedef {object} HealthSummary
 * @property {'healthy'|'warning'|'degraded'|'unknown'|'error'} status
 * @property {string} period
 * @property {number} totalOps
 * @property {number} errorRate — percentage 0-100
 * @property {Object<string, OpStats>} operations
 */
