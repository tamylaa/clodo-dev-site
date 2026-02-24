import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  sli,
  SLOS,
  checkSLOs,
  sendAlert,
  sliMiddleware,
  scheduledSLOCheck,
  getDiagnosticData,
} from '../../src/observability/sli-slo.mjs';

describe('sli-slo.mjs', () => {
  beforeEach(() => {
    sli.reset();
  });

  describe('SLICollector — recording', () => {
    it('starts with zero counters', () => {
      expect(sli.totalRequests).toBe(0);
      expect(sli.errorRequests).toBe(0);
    });

    it('records requests and increments counters', () => {
      sli.recordRequest(100, 200);
      sli.recordRequest(200, 200);
      expect(sli.totalRequests).toBe(2);
      expect(sli.errorRequests).toBe(0);
    });

    it('counts 5xx as errors', () => {
      sli.recordRequest(100, 500);
      sli.recordRequest(100, 503);
      expect(sli.errorRequests).toBe(2);
    });

    it('counts 4xx as client errors', () => {
      sli.recordRequest(100, 404);
      sli.recordRequest(100, 400);
      expect(sli.clientErrors).toBe(2);
      expect(sli.errorRequests).toBe(0);
    });

    it('records cache hits and misses', () => {
      sli.recordCacheHit();
      sli.recordCacheHit();
      sli.recordCacheMiss();
      expect(sli.cacheHits).toBe(2);
      expect(sli.cacheMisses).toBe(1);
    });

    it('records circuit trips', () => {
      sli.recordCircuitTrip();
      expect(sli.circuitTrips).toBe(1);
    });

    it('records service latency', () => {
      sli.recordServiceLatency('gsc', 150);
      sli.recordServiceLatency('gsc', 200);
      const metrics = sli.getMetrics();
      expect(metrics.services['gsc'].count).toBe(2);
    });
  });

  describe('SLICollector — computed metrics', () => {
    it('computes error rate', () => {
      sli.recordRequest(100, 200);
      sli.recordRequest(100, 500);
      expect(sli.errorRate).toBe(0.5);
    });

    it('computes availability', () => {
      sli.recordRequest(100, 200);
      sli.recordRequest(100, 200);
      sli.recordRequest(100, 500);
      expect(sli.availability).toBeCloseTo(2 / 3, 5);
    });

    it('computes cache hit rate', () => {
      sli.recordCacheHit();
      sli.recordCacheHit();
      sli.recordCacheMiss();
      expect(sli.cacheHitRate).toBeCloseTo(2 / 3, 5);
    });

    it('returns 0 error rate with no requests', () => {
      expect(sli.errorRate).toBe(0);
    });

    it('returns 1 availability with no requests', () => {
      expect(sli.availability).toBe(1);
    });
  });

  describe('SLICollector — percentiles', () => {
    it('computes p50', () => {
      for (let i = 1; i <= 100; i++) {
        sli.recordRequest(i * 10, 200);
      }
      const p50 = sli.percentile(50);
      expect(p50).toBeGreaterThan(0);
      expect(p50).toBeLessThanOrEqual(510);
    });

    it('returns 0 for no samples', () => {
      expect(sli.percentile(95)).toBe(0);
    });
  });

  describe('SLICollector — getMetrics', () => {
    it('returns complete metrics snapshot', () => {
      sli.recordRequest(100, 200);
      sli.recordCacheHit();
      const m = sli.getMetrics();
      expect(m).toHaveProperty('window');
      expect(m).toHaveProperty('requests');
      expect(m).toHaveProperty('latency');
      expect(m).toHaveProperty('cache');
      expect(m).toHaveProperty('circuitBreakers');
      expect(m).toHaveProperty('services');
      expect(m.requests.total).toBe(1);
    });
  });

  describe('SLICollector — reset', () => {
    it('clears all counters', () => {
      sli.recordRequest(100, 200);
      sli.recordCacheHit();
      sli.reset();
      expect(sli.totalRequests).toBe(0);
      expect(sli.cacheHits).toBe(0);
    });
  });

  describe('SLOS', () => {
    it('defines 4 SLOs', () => {
      expect(Object.keys(SLOS)).toHaveLength(4);
    });

    it('each SLO has check function', () => {
      for (const slo of Object.values(SLOS)) {
        expect(typeof slo.check).toBe('function');
        expect(slo.target).toBeGreaterThan(0);
      }
    });
  });

  describe('checkSLOs', () => {
    it('returns ok:true with insufficient data', () => {
      const result = checkSLOs({ minSamples: 20 });
      expect(result.ok).toBe(true);
      expect(result.insufficientData).toBe(true);
    });

    it('returns ok:true when all SLOs met', () => {
      // Generate good metrics: fast, no errors, good cache
      for (let i = 0; i < 30; i++) {
        sli.recordRequest(50, 200); // 50ms, 200 OK
        sli.recordCacheHit();
      }
      // Add some misses to not break cache SLO
      for (let i = 0; i < 10; i++) {
        sli.recordCacheMiss();
      }
      const result = checkSLOs();
      expect(result.ok).toBe(true);
      expect(result.violations).toHaveLength(0);
    });

    it('detects high error rate violation', () => {
      for (let i = 0; i < 25; i++) {
        sli.recordRequest(50, 200);
        sli.recordCacheHit();
      }
      for (let i = 0; i < 5; i++) {
        sli.recordRequest(50, 500); // 16.7% error rate
      }
      const result = checkSLOs();
      const errViolation = result.violations.find(v => v.slo === 'error_rate');
      expect(errViolation).toBeTruthy();
    });

    it('detects latency violation', () => {
      for (let i = 0; i < 30; i++) {
        sli.recordRequest(1500, 200); // 1500ms > 800ms SLO
        sli.recordCacheHit();
      }
      const result = checkSLOs();
      const latViolation = result.violations.find(v => v.slo === 'latency_p95');
      expect(latViolation).toBeTruthy();
    });

    it('assigns severity levels', () => {
      for (let i = 0; i < 30; i++) {
        sli.recordRequest(50, 500); // 100% error rate = critical
        sli.recordCacheHit();
      }
      const result = checkSLOs();
      expect(result.violations.length).toBeGreaterThan(0);
      const errViolation = result.violations.find(v => v.slo === 'error_rate');
      expect(errViolation.severity).toBe('critical');
    });
  });

  describe('sendAlert', () => {
    it('does nothing without webhook URL', async () => {
      const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response());
      await sendAlert([{ name: 'test', actual: '5%', target: '< 1%' }], {});
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    });

    it('sends webhook when URL configured', async () => {
      const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response());
      await sendAlert(
        [{ name: 'Error Rate', actual: '5%', target: '< 1%', severity: 'high' }],
        { ALERT_WEBHOOK_URL: 'https://hooks.example.com/test' }
      );
      expect(spy).toHaveBeenCalledTimes(1);
      const [url, opts] = spy.mock.calls[0];
      expect(url).toBe('https://hooks.example.com/test');
      expect(opts.method).toBe('POST');
      spy.mockRestore();
    });
  });

  describe('sliMiddleware', () => {
    it('returns a function', () => {
      const mw = sliMiddleware();
      expect(typeof mw).toBe('function');
    });

    it('records request SLI on response', async () => {
      sli.reset();
      const mw = sliMiddleware();
      const c = {
        res: { status: 200 },
      };
      await mw(c, async () => {});
      expect(sli.totalRequests).toBe(1);
    });
  });

  describe('scheduledSLOCheck', () => {
    it('runs without error and resets SLI', async () => {
      sli.recordRequest(100, 200);
      const env = {
        KV_ANALYTICS: { put: vi.fn() },
      };
      await scheduledSLOCheck(env);
      expect(sli.totalRequests).toBe(0); // Reset after check
    });
  });

  describe('getDiagnosticData', () => {
    it('returns diagnostic structure', () => {
      const data = getDiagnosticData();
      expect(data).toHaveProperty('status');
      expect(data).toHaveProperty('slos');
      expect(data).toHaveProperty('metrics');
      expect(data).toHaveProperty('violations');
      expect(Array.isArray(data.slos)).toBe(true);
    });

    it('shows healthy status when all good', () => {
      const data = getDiagnosticData();
      expect(data.status).toBe('healthy');
    });
  });
});
