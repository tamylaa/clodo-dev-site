import { describe, it, expect, vi } from 'vitest';
import {
  detectAnomalies,
  buildAnomalyDiagnosisPrompt,
  storeAnomalies
} from '../../src/feedback/anomaly-detector.mjs';

// ── Mock env ────────────────────────────────────────────────────────────

function createMockEnv() {
  return {
    KV_ANALYTICS: {
      get: vi.fn().mockResolvedValue(null),
      put: vi.fn().mockResolvedValue(undefined),
      delete: vi.fn()
    },
    KV_HISTORY: {
      get: vi.fn().mockResolvedValue(null),
      put: vi.fn().mockResolvedValue(undefined),
      list: vi.fn().mockResolvedValue({ keys: [] }),
      delete: vi.fn()
    }
  };
}

// ── Test data ───────────────────────────────────────────────────────────

function makeConsolidated(queries = [], geoBreakdown = []) {
  return {
    summary: { totalClicks: 1000, totalImpressions: 50000, avgCTR: 0.02, avgPosition: 12 },
    gsc: {
      queries,
      pages: []
    },
    geoBreakdown
  };
}

// ── Tests ───────────────────────────────────────────────────────────────

describe('Anomaly Detector (Phase 5.4)', () => {

  describe('detectAnomalies', () => {
    it('should return empty anomalies when data is unchanged', () => {
      const data = makeConsolidated([
        { query: 'seo tools', position: 5.0, clicks: 50, impressions: 2000, ctr: 0.025 }
      ]);

      const result = detectAnomalies(data, data);
      expect(result.anomalies).toEqual([]);
      expect(result.stats.total).toBe(0);
    });

    it('should return empty anomalies for null data', () => {
      const result = detectAnomalies(null, null);
      expect(result.anomalies).toEqual([]);
    });

    it('should detect new keywords when previous data is null', () => {
      const current = makeConsolidated([
        { query: 'test', position: 5, clicks: 50, impressions: 200, ctr: 0.25 }
      ]);
      const result = detectAnomalies(current, null);
      // No position drops or CTR collapses (no previous to compare),
      // but new keyword IS detected since 200 >= 100 impression threshold
      expect(result.stats.total).toBe(1);
      expect(result.anomalies[0].type).toBe('new_keyword');
    });

    it('should return result with proper stats structure', () => {
      const result = detectAnomalies({}, {});
      expect(result).toHaveProperty('anomalies');
      expect(result).toHaveProperty('stats');
      expect(result.stats).toHaveProperty('total');
      expect(result.stats).toHaveProperty('critical');
      expect(result.stats).toHaveProperty('warning');
      expect(result.stats).toHaveProperty('info');
      expect(result.stats).toHaveProperty('types');
    });
  });

  describe('Position drops', () => {
    it('should detect keyword position drop ≥ 5', () => {
      const previous = makeConsolidated([
        { query: 'best seo tools', position: 3.0, clicks: 100, impressions: 5000, ctr: 0.02 }
      ]);
      const current = makeConsolidated([
        { query: 'best seo tools', position: 9.0, clicks: 40, impressions: 5000, ctr: 0.008 }
      ]);

      const result = detectAnomalies(current, previous);
      const drops = result.anomalies.filter(a => a.type === 'position_drop');

      expect(drops.length).toBe(1);
      expect(drops[0].severity).toBe('warning');
      expect(drops[0].magnitude).toBe(6);
      expect(drops[0].query).toBe('best seo tools');
    });

    it('should classify drop ≥ 10 as critical', () => {
      const previous = makeConsolidated([
        { query: 'seo audit', position: 2.0, clicks: 200, impressions: 8000, ctr: 0.025 }
      ]);
      const current = makeConsolidated([
        { query: 'seo audit', position: 15.0, clicks: 30, impressions: 8000, ctr: 0.004 }
      ]);

      const result = detectAnomalies(current, previous);
      const drops = result.anomalies.filter(a => a.type === 'position_drop');

      expect(drops.length).toBe(1);
      expect(drops[0].severity).toBe('critical');
      expect(drops[0].magnitude).toBe(13);
    });

    it('should ignore position drops for low-impression keywords', () => {
      const previous = makeConsolidated([
        { query: 'rare keyword', position: 3.0, clicks: 1, impressions: 20, ctr: 0.05 }
      ]);
      const current = makeConsolidated([
        { query: 'rare keyword', position: 15.0, clicks: 0, impressions: 20, ctr: 0 }
      ]);

      const result = detectAnomalies(current, previous);
      expect(result.anomalies.filter(a => a.type === 'position_drop')).toEqual([]);
    });

    it('should not flag small position changes (< 5)', () => {
      const previous = makeConsolidated([
        { query: 'stable kw', position: 5.0, clicks: 50, impressions: 2000, ctr: 0.025 }
      ]);
      const current = makeConsolidated([
        { query: 'stable kw', position: 8.0, clicks: 40, impressions: 2000, ctr: 0.02 }
      ]);

      const result = detectAnomalies(current, previous);
      expect(result.anomalies.filter(a => a.type === 'position_drop')).toEqual([]);
    });

    it('should detect multiple position drops in one scan', () => {
      const previous = makeConsolidated([
        { query: 'kw1', position: 3.0, clicks: 50, impressions: 2000, ctr: 0.025 },
        { query: 'kw2', position: 4.0, clicks: 60, impressions: 3000, ctr: 0.02 }
      ]);
      const current = makeConsolidated([
        { query: 'kw1', position: 10.0, clicks: 20, impressions: 2000, ctr: 0.01 },
        { query: 'kw2', position: 15.0, clicks: 10, impressions: 3000, ctr: 0.003 }
      ]);

      const result = detectAnomalies(current, previous);
      const drops = result.anomalies.filter(a => a.type === 'position_drop');
      expect(drops.length).toBe(2);
    });
  });

  describe('Traffic surges', () => {
    it('should detect traffic surge ≥ 3x by country', () => {
      const previous = makeConsolidated([], [
        { country: 'US', impressions: 1000, clicks: 50 }
      ]);
      const current = makeConsolidated([], [
        { country: 'US', impressions: 5000, clicks: 200 }
      ]);

      const result = detectAnomalies(current, previous);
      const surges = result.anomalies.filter(a => a.type === 'traffic_surge');

      expect(surges.length).toBe(1);
      expect(surges[0].country).toBe('US');
      expect(surges[0].magnitude).toBe(5);
    });

    it('should classify extreme surge (≥ 5x) as warning', () => {
      const previous = makeConsolidated([], [
        { country: 'DE', impressions: 100, clicks: 5 }
      ]);
      const current = makeConsolidated([], [
        { country: 'DE', impressions: 600, clicks: 30 }
      ]);

      const result = detectAnomalies(current, previous);
      const surges = result.anomalies.filter(a => a.type === 'traffic_surge');
      expect(surges.length).toBe(1);
      expect(surges[0].severity).toBe('warning');
    });

    it('should not flag moderate traffic changes (< 3x)', () => {
      const previous = makeConsolidated([], [
        { country: 'UK', impressions: 1000, clicks: 50 }
      ]);
      const current = makeConsolidated([], [
        { country: 'UK', impressions: 2000, clicks: 90 }
      ]);

      const result = detectAnomalies(current, previous);
      expect(result.anomalies.filter(a => a.type === 'traffic_surge')).toEqual([]);
    });

    it('should skip countries with very low previous impressions', () => {
      const previous = makeConsolidated([], [
        { country: 'XY', impressions: 5, clicks: 0 }
      ]);
      const current = makeConsolidated([], [
        { country: 'XY', impressions: 100, clicks: 3 }
      ]);

      const result = detectAnomalies(current, previous);
      expect(result.anomalies.filter(a => a.type === 'traffic_surge')).toEqual([]);
    });
  });

  describe('CTR collapses', () => {
    it('should detect CTR drop ≥ 40%', () => {
      const previous = makeConsolidated([
        { query: 'high ctr kw', position: 3.0, clicks: 100, impressions: 2000, ctr: 0.05 }
      ]);
      // CTR drops from 0.05 to 0.028 = 44% drop → warning (not critical, which requires ≥60%)
      const current = makeConsolidated([
        { query: 'high ctr kw', position: 3.0, clicks: 56, impressions: 2000, ctr: 0.028 }
      ]);

      const result = detectAnomalies(current, previous);
      const collapses = result.anomalies.filter(a => a.type === 'ctr_collapse');

      expect(collapses.length).toBe(1);
      expect(collapses[0].severity).toBe('warning');
      expect(collapses[0].query).toBe('high ctr kw');
    });

    it('should classify severe CTR drop (≥ 60%) as critical', () => {
      const previous = makeConsolidated([
        { query: 'crash kw', position: 2.0, clicks: 200, impressions: 4000, ctr: 0.05 }
      ]);
      const current = makeConsolidated([
        { query: 'crash kw', position: 2.0, clicks: 50, impressions: 4000, ctr: 0.0125 }
      ]);

      const result = detectAnomalies(current, previous);
      const collapses = result.anomalies.filter(a => a.type === 'ctr_collapse');

      expect(collapses.length).toBe(1);
      expect(collapses[0].severity).toBe('critical');
    });

    it('should not flag minor CTR changes (< 40%)', () => {
      const previous = makeConsolidated([
        { query: 'stable ctr', position: 5.0, clicks: 50, impressions: 2000, ctr: 0.025 }
      ]);
      const current = makeConsolidated([
        { query: 'stable ctr', position: 5.0, clicks: 40, impressions: 2000, ctr: 0.02 }
      ]);

      const result = detectAnomalies(current, previous);
      expect(result.anomalies.filter(a => a.type === 'ctr_collapse')).toEqual([]);
    });

    it('should skip keywords with zero previous CTR', () => {
      const previous = makeConsolidated([
        { query: 'zero ctr', position: 50, clicks: 0, impressions: 100, ctr: 0 }
      ]);
      const current = makeConsolidated([
        { query: 'zero ctr', position: 50, clicks: 0, impressions: 100, ctr: 0 }
      ]);

      const result = detectAnomalies(current, previous);
      expect(result.anomalies.filter(a => a.type === 'ctr_collapse')).toEqual([]);
    });
  });

  describe('New keywords', () => {
    it('should detect new keyword with ≥ 100 impressions', () => {
      const previous = makeConsolidated([
        { query: 'existing kw', position: 5, clicks: 50, impressions: 2000, ctr: 0.025 }
      ]);
      const current = makeConsolidated([
        { query: 'existing kw', position: 5, clicks: 50, impressions: 2000, ctr: 0.025 },
        { query: 'brand new keyword', position: 8.0, clicks: 20, impressions: 500, ctr: 0.04 }
      ]);

      const result = detectAnomalies(current, previous);
      const newKws = result.anomalies.filter(a => a.type === 'new_keyword');

      expect(newKws.length).toBe(1);
      expect(newKws[0].severity).toBe('info');
      expect(newKws[0].query).toBe('brand new keyword');
    });

    it('should ignore new keywords below impression threshold', () => {
      const previous = makeConsolidated([]);
      const current = makeConsolidated([
        { query: 'low imp kw', position: 30, clicks: 1, impressions: 50, ctr: 0.02 }
      ]);

      const result = detectAnomalies(current, previous);
      expect(result.anomalies.filter(a => a.type === 'new_keyword')).toEqual([]);
    });

    it('should detect new keywords even without previous data', () => {
      const current = makeConsolidated([
        { query: 'first ever kw', position: 3, clicks: 40, impressions: 200, ctr: 0.2 }
      ]);

      const result = detectAnomalies(current, null);
      const newKws = result.anomalies.filter(a => a.type === 'new_keyword');
      expect(newKws.length).toBe(1);
    });
  });

  describe('Custom thresholds', () => {
    it('should respect custom position drop threshold', () => {
      const previous = makeConsolidated([
        { query: 'custom kw', position: 5.0, clicks: 100, impressions: 3000, ctr: 0.033 }
      ]);
      const current = makeConsolidated([
        { query: 'custom kw', position: 8.0, clicks: 60, impressions: 3000, ctr: 0.02 }
      ]);

      // Default threshold (5) — should NOT trigger
      const result1 = detectAnomalies(current, previous);
      expect(result1.anomalies.filter(a => a.type === 'position_drop')).toEqual([]);

      // Custom lower threshold (2) — should trigger
      const result2 = detectAnomalies(current, previous, { positionDropMin: 2 });
      expect(result2.anomalies.filter(a => a.type === 'position_drop').length).toBe(1);
    });

    it('should respect custom traffic surge multiplier', () => {
      const previous = makeConsolidated([], [
        { country: 'FR', impressions: 500, clicks: 25 }
      ]);
      const current = makeConsolidated([], [
        { country: 'FR', impressions: 1200, clicks: 60 }
      ]);

      // Default (3x) — should NOT trigger at 2.4x
      const result1 = detectAnomalies(current, previous);
      expect(result1.anomalies.filter(a => a.type === 'traffic_surge')).toEqual([]);

      // Custom (2x) — should trigger at 2.4x
      const result2 = detectAnomalies(current, previous, { trafficSurgeMultiplier: 2 });
      expect(result2.anomalies.filter(a => a.type === 'traffic_surge').length).toBe(1);
    });
  });

  describe('Sorting', () => {
    it('should sort anomalies by severity (critical first)', () => {
      const previous = makeConsolidated([
        { query: 'kw-crit', position: 2, clicks: 200, impressions: 5000, ctr: 0.04 },
        { query: 'kw-warn', position: 5, clicks: 80, impressions: 3000, ctr: 0.03 }
      ]);
      const current = makeConsolidated([
        // kw-crit: drops 13 positions → critical
        { query: 'kw-crit', position: 15, clicks: 200, impressions: 5000, ctr: 0.04 },
        // kw-warn: drops 7 positions → warning
        { query: 'kw-warn', position: 12, clicks: 80, impressions: 3000, ctr: 0.03 },
        // new keyword → info
        { query: 'brand new discovery', position: 3, clicks: 50, impressions: 300, ctr: 0.17 }
      ]);

      const result = detectAnomalies(current, previous);
      const severities = result.anomalies.map(a => a.severity);

      // Should have all three severity levels
      expect(severities).toContain('critical');
      expect(severities).toContain('warning');
      expect(severities).toContain('info');

      // All criticals should come before all warnings, all warnings before all infos
      // Map to numeric: critical=0, warning=1, info=2
      const severityOrder = { critical: 0, warning: 1, info: 2 };
      const numericOrder = severities.map(s => severityOrder[s] ?? 3);
      for (let i = 1; i < numericOrder.length; i++) {
        expect(numericOrder[i]).toBeGreaterThanOrEqual(numericOrder[i - 1]);
      }
    });
  });

  describe('buildAnomalyDiagnosisPrompt', () => {
    it('should return empty prompt for no anomalies', () => {
      const result = buildAnomalyDiagnosisPrompt([], {});
      expect(result.isEmpty).toBe(true);
      expect(result.systemPrompt).toBe('');
      expect(result.userPrompt).toBe('');
    });

    it('should build system + user prompts for anomalies', () => {
      const anomalies = [
        {
          id: 'pos-drop-1',
          type: 'position_drop',
          severity: 'critical',
          magnitude: 12,
          description: '"seo tools" dropped 12 positions',
          query: 'seo tools',
          context: { previousPosition: 3, currentPosition: 15 }
        }
      ];

      const currentData = {
        summary: { totalClicks: 1000, totalImpressions: 50000, avgPosition: 10.5, avgCTR: 0.02 }
      };

      const result = buildAnomalyDiagnosisPrompt(anomalies, currentData);

      expect(result.isEmpty).toBeFalsy();
      expect(result.systemPrompt).toContain('SEO analyst');
      expect(result.systemPrompt).toContain('anomaly');
      expect(result.userPrompt).toContain('seo tools');
      expect(result.userPrompt).toContain('CRITICAL');
    });

    it('should limit anomalies to maxAnomalies option', () => {
      const anomalies = Array.from({ length: 10 }, (_, i) => ({
        id: `anomaly-${i}`,
        type: 'position_drop',
        severity: 'warning',
        magnitude: 5 + i,
        description: `Test anomaly ${i}`,
        context: {}
      }));

      const result = buildAnomalyDiagnosisPrompt(anomalies, {}, { maxAnomalies: 3 });
      // Count "## Anomaly" headings in the user prompt
      const headingCount = (result.userPrompt.match(/## Anomaly/g) || []).length;
      expect(headingCount).toBe(3);
    });

    it('should include site metrics in context', () => {
      const anomalies = [{
        id: 'test', type: 'test', severity: 'warning',
        description: 'Test', context: {}
      }];
      const currentData = {
        summary: { totalClicks: 5000, totalImpressions: 100000, avgPosition: 8.5, avgCTR: 0.05 }
      };

      const result = buildAnomalyDiagnosisPrompt(anomalies, currentData);
      expect(result.userPrompt).toContain('5000 clicks');
    });
  });

  describe('storeAnomalies', () => {
    it('should store to both KV_ANALYTICS and KV_HISTORY', async () => {
      const env = createMockEnv();
      const anomalies = [
        { id: 'a1', type: 'position_drop', severity: 'critical', description: 'Test' }
      ];

      await storeAnomalies(anomalies, env);

      expect(env.KV_ANALYTICS.put).toHaveBeenCalledWith(
        'latest-anomalies',
        expect.any(String),
        expect.objectContaining({ expirationTtl: expect.any(Number) })
      );

      expect(env.KV_HISTORY.put).toHaveBeenCalledWith(
        expect.stringContaining('anomalies:'),
        expect.any(String),
        expect.objectContaining({ expirationTtl: expect.any(Number) })
      );
    });

    it('should not store when anomalies array is empty', async () => {
      const env = createMockEnv();
      await storeAnomalies([], env);

      expect(env.KV_ANALYTICS.put).not.toHaveBeenCalled();
      expect(env.KV_HISTORY.put).not.toHaveBeenCalled();
    });

    it('should limit stored anomalies to 20', async () => {
      const env = createMockEnv();
      const anomalies = Array.from({ length: 25 }, (_, i) => ({
        id: `a${i}`, type: 'test', severity: 'info', description: `Anomaly ${i}`
      }));

      await storeAnomalies(anomalies, env);

      const storedJson = env.KV_ANALYTICS.put.mock.calls[0][1];
      const stored = JSON.parse(storedJson);
      expect(stored.anomalies.length).toBe(20);
    });

    it('should include detection timestamp', async () => {
      const env = createMockEnv();
      await storeAnomalies([{ id: 'ts', type: 'test', severity: 'info' }], env);

      const storedJson = env.KV_ANALYTICS.put.mock.calls[0][1];
      const stored = JSON.parse(storedJson);
      expect(stored.detectedAt).toBeTruthy();
    });
  });

  describe('Combined detection scenarios', () => {
    it('should detect multiple anomaly types in one scan', () => {
      const previous = makeConsolidated(
        [
          { query: 'dropping kw', position: 3, clicks: 100, impressions: 5000, ctr: 0.02 },
          { query: 'ctr crash kw', position: 2, clicks: 200, impressions: 4000, ctr: 0.05 }
        ],
        [{ country: 'JP', impressions: 200, clicks: 10 }]
      );
      const current = makeConsolidated(
        [
          { query: 'dropping kw', position: 15, clicks: 20, impressions: 5000, ctr: 0.004 },
          { query: 'ctr crash kw', position: 2, clicks: 40, impressions: 4000, ctr: 0.01 },
          { query: 'new discovery', position: 5, clicks: 30, impressions: 200, ctr: 0.15 }
        ],
        [{ country: 'JP', impressions: 1000, clicks: 50 }]
      );

      const result = detectAnomalies(current, previous);

      const types = new Set(result.anomalies.map(a => a.type));
      expect(types.has('position_drop')).toBe(true);
      expect(types.has('ctr_collapse')).toBe(true);
      expect(types.has('traffic_surge')).toBe(true);
      expect(types.has('new_keyword')).toBe(true);
      expect(result.stats.total).toBeGreaterThanOrEqual(4);
    });
  });
});
