import { recordPipelineRun, getExecutionDashboard, extractDataProof } from '../../src/observability/execution-tracker.mjs';
import { describe, it, expect, vi, beforeEach } from 'vitest';

function makeKv(data = {}) {
  const store = { ...data };
  return {
    get: vi.fn(async (key, type) => {
      const val = store[key] ?? null;
      if (type === 'json' && typeof val === 'string') return JSON.parse(val);
      return val;
    }),
    put: vi.fn(async (key, value) => {
      store[key] = value;
    }),
  };
}

describe('execution-tracker', () => {
  describe('recordPipelineRun', () => {
    it('creates a new entry when history is empty', async () => {
      const kv = makeKv();
      await recordPipelineRun(kv, {
        source: 'trigger',
        workflow: 'refresh-only',
        durationMs: 5000,
        success: true,
      });

      // Should write both keys
      expect(kv.put).toHaveBeenCalledTimes(2);
      const historyCall = kv.put.mock.calls.find(c => c[0] === 'pipeline:execution-history');
      const lastCall = kv.put.mock.calls.find(c => c[0] === 'pipeline:last-execution');
      expect(historyCall).toBeDefined();
      expect(lastCall).toBeDefined();

      const history = JSON.parse(historyCall[1]);
      expect(history).toHaveLength(1);
      expect(history[0].source).toBe('trigger');
      expect(history[0].workflow).toBe('refresh-only');
      expect(history[0].success).toBe(true);
      expect(history[0].durationMs).toBe(5000);
      expect(history[0].id).toMatch(/^run-/);
      expect(history[0].timestamp).toBeTruthy();
    });

    it('prepends to existing history and caps at 25', async () => {
      const existing = Array.from({ length: 25 }, (_, i) => ({
        id: `old-${i}`, source: 'cron', workflow: 'daily', timestamp: '2026-01-01',
        durationMs: 1000, success: true,
      }));
      const kv = makeKv({ 'pipeline:execution-history': JSON.stringify(existing) });

      await recordPipelineRun(kv, {
        source: 'admin',
        workflow: 'lifecycle',
        durationMs: 2000,
        success: true,
      });

      const historyCall = kv.put.mock.calls.find(c => c[0] === 'pipeline:execution-history');
      const history = JSON.parse(historyCall[1]);
      expect(history).toHaveLength(25);
      expect(history[0].source).toBe('admin');
      expect(history[24].id).toBe('old-23'); // oldest entry pushed out
    });

    it('records failure details', async () => {
      const kv = makeKv();
      await recordPipelineRun(kv, {
        source: 'dashboard',
        workflow: 'quick-analysis',
        durationMs: 100,
        success: false,
        error: 'GSC auth failed',
        details: { phase: 'extraction' },
      });

      const lastCall = kv.put.mock.calls.find(c => c[0] === 'pipeline:last-execution');
      const entry = JSON.parse(lastCall[1]);
      expect(entry.success).toBe(false);
      expect(entry.error).toBe('GSC auth failed');
      expect(entry.details.phase).toBe('extraction');
    });

    it('does not throw if KV write fails', async () => {
      const kv = { get: vi.fn().mockRejectedValue(new Error('KV down')), put: vi.fn() };
      // Should not throw
      await recordPipelineRun(kv, {
        source: 'trigger', workflow: 'refresh-only',
        durationMs: 1, success: true,
      });
    });
  });

  describe('getExecutionDashboard', () => {
    it('returns stats, history, and tenant status', async () => {
      const now = new Date().toISOString();
      const history = [
        { id: 'r1', source: 'trigger', workflow: 'refresh-only', tenantId: 'site1', timestamp: now, durationMs: 5000, success: true },
        { id: 'r2', source: 'cron', workflow: 'daily', tenantId: 'all', timestamp: now, durationMs: 10000, success: false, error: 'timeout' },
      ];

      const kv = makeKv({
        'pipeline:execution-history': JSON.stringify(history),
        'cron:execution-history': JSON.stringify([{ executionId: 'x1' }]),
        'cron:last-execution': JSON.stringify({ executionId: 'x1', cron: '0 * * * *' }),
      });

      const tenants = [{
        siteId: 'site1',
        domain: 'site1.example.com',
        kvGet: vi.fn()
          .mockResolvedValueOnce('2026-03-08T01:00:00Z')  // daily
          .mockResolvedValueOnce('2026-03-01T03:00:00Z')  // weekly
          .mockResolvedValueOnce('2026-02-01T04:00:00Z')  // monthly
          .mockResolvedValueOnce(null),                     // error
      }];

      const result = await getExecutionDashboard({ KV_ANALYTICS: kv }, tenants);

      // Stats
      expect(result.stats.totalRuns).toBe(2);
      expect(result.stats.successRate).toBe(50);
      expect(result.stats.avgDurationMs).toBe(7500);
      expect(result.stats.sourceBreakdown.trigger).toBe(1);
      expect(result.stats.sourceBreakdown.cron).toBe(1);

      // Pipeline history
      expect(result.pipelineHistory).toHaveLength(2);

      // Tenant status
      expect(result.tenantStatus.site1.daily).toBe('2026-03-08T01:00:00Z');
      expect(result.tenantStatus.site1.weekly).toBe('2026-03-01T03:00:00Z');
      expect(result.tenantStatus.site1.monthly).toBe('2026-02-01T04:00:00Z');
      expect(result.tenantStatus.site1.lastError).toBeNull();
      expect(result.tenantStatus.site1.recentRuns).toHaveLength(2); // both entries match

      // Legacy cron data
      expect(result.cronHistory).toHaveLength(1);
      expect(result.lastCronExecution.executionId).toBe('x1');
    });

    it('handles empty state gracefully', async () => {
      const kv = makeKv(); // all nulls
      const result = await getExecutionDashboard({ KV_ANALYTICS: kv }, []);
      expect(result.stats.totalRuns).toBe(0);
      expect(result.stats.successRate).toBe(0);
      expect(result.pipelineHistory).toEqual([]);
      expect(result.tenantStatus).toEqual({});
    });
  });

  describe('extractDataProof', () => {
    it('returns null for null/empty input', () => {
      expect(extractDataProof(null)).toBeNull();
      expect(extractDataProof(undefined)).toBeNull();
      expect(extractDataProof({})).toBeNull();
    });

    it('extracts extraction metrics from workflow result', () => {
      const result = {
        extract: {
          gsc: { queries: new Array(150), pages: new Array(12), dailyTotals: new Array(7), mergedFromHistory: true, historicalDays: 80, freshDays: 7 },
          bing: { queries: new Array(30), pages: new Array(8) },
          cloudflare: { dailyTraffic: new Array(14), topPages: new Array(5) },
        },
      };
      const proof = extractDataProof(result);
      expect(proof.extraction.gscQueries).toBe(150);
      expect(proof.extraction.gscPages).toBe(12);
      expect(proof.extraction.gscDailyTotals).toBe(7);
      expect(proof.extraction.bingQueries).toBe(30);
      expect(proof.extraction.bingPages).toBe(8);
      expect(proof.extraction.cfDailyTraffic).toBe(14);
      expect(proof.extraction.cfTopPages).toBe(5);
      expect(proof.extraction.gscMergedFromHistory).toBe(true);
      expect(proof.extraction.gscHistoricalDays).toBe(80);
      expect(proof.extraction.gscFreshDays).toBe(7);
      expect(proof.extraction.sources).toEqual(['gsc', 'bing', 'cloudflare']);
    });

    it('extracts consolidation metrics from workflow result', () => {
      const result = {
        consolidate: {
          summary: { totalClicks: 32, totalImpressions: 13500, avgCTR: 0.0024, avgPosition: 19.6, cfPageViews: 102000, cfVisitors: 14000 },
          metadata: { connectedPlatforms: ['gsc', 'bing', 'cloudflare'], sourceCount: 3, dateRange: '2025-12-01 → 2026-03-06', dataLagDays: 2 },
        },
      };
      const proof = extractDataProof(result);
      expect(proof.consolidation.totalClicks).toBe(32);
      expect(proof.consolidation.totalImpressions).toBe(13500);
      expect(proof.consolidation.avgCTR).toBe(0.0024);
      expect(proof.consolidation.avgPosition).toBe(19.6);
      expect(proof.consolidation.cfPageViews).toBe(102000);
      expect(proof.consolidation.cfVisitors).toBe(14000);
      expect(proof.consolidation.platformCount).toBe(3);
      expect(proof.consolidation.platforms).toEqual(['gsc', 'bing', 'cloudflare']);
      expect(proof.consolidation.dateRange).toBe('2025-12-01 → 2026-03-06');
      expect(proof.consolidation.dataLagDays).toBe(2);
    });

    it('extracts workflow metadata', () => {
      const result = {
        _workflow: {
          profileId: 'refresh-only',
          status: 'success',
          totalDurationMs: 8500,
          steps: [
            { id: 'extract-quick', status: 'success' },
            { id: 'consolidate', status: 'success' },
          ],
          errors: [],
        },
      };
      const proof = extractDataProof(result);
      expect(proof.workflow.profileId).toBe('refresh-only');
      expect(proof.workflow.status).toBe('success');
      expect(proof.workflow.stepsCompleted).toBe(2);
      expect(proof.workflow.stepsFailed).toBe(0);
      expect(proof.workflow.errors).toBeUndefined();
    });

    it('handles partial results (extraction but no consolidation)', () => {
      const result = {
        extract: { gsc: { queries: new Array(5), pages: [] }, bing: { queries: [], pages: [] }, cloudflare: {} },
      };
      const proof = extractDataProof(result);
      expect(proof.extraction.gscQueries).toBe(5);
      expect(proof.extraction.sources).toEqual(['gsc']);
      expect(proof.consolidation).toBeUndefined();
    });
  });
});
