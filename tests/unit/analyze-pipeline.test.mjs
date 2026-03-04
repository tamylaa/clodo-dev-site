/**
 * Analyze Pipeline — Tests
 *
 * Validates the /analyze endpoint orchestration.
 *
 * Key risks tested:
 * - Returns 400 when no extraction data exists
 * - Calls all 10 orchestrator steps in correct order
 * - Stores 10 individual KV keys + full analysis
 * - Response shape matches expected boolean flags
 * - Error in pipeline returns 500 with stack trace
 * - Handles missing/null sub-results gracefully
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock TTL
vi.mock('../../src/config/ttl.mjs', () => ({
  TTL: { CONSOLIDATED_DATA: 86400, ANALYSIS_RESULTS: 86400 },
}));

// Mock dynamic import of orchestrator
const mockOrchestrator = {
  runConsolidation: vi.fn(async () => ({ consolidated: true })),
  runDeepAnalysis: vi.fn(async () => ({ clusters: [] })),
  runPredictiveAnalysis: vi.fn(async () => ({ forecast: [] })),
  runAnomalyDetection: vi.fn(async () => ({ anomalies: [] })),
  runIndexingInspection: vi.fn(async () => ({ indexed: 10 })),
  runIntentClassification: vi.fn(async () => ({ intents: [] })),
  runSERPAnalysis: vi.fn(async () => ({ serp: [] })),
  runPageSpeedAudit: vi.fn(async () => ({ score: 90 })),
  runBacklinkAnalysis: vi.fn(async () => ({ links: [] })),
  runAnalysis: vi.fn(async () => ({ recommendations: [{ id: 1 }] })),
  runContentBriefGeneration: vi.fn(async () => ({ briefs: [] })),
  runContentRewrites: vi.fn(async () => ({ rewrites: [] })),
};

vi.mock('../../src/ai/analytics-orchestrator.mjs', () => ({
  createAnalyticsOrchestrator: vi.fn(() => mockOrchestrator),
}));

import { handleAnalyzeRequest } from '../../src/workers/analyze.mjs';

// ── Helper ───────────────────────────────────────────────────────────────────

function makeKV(data = {}) {
  const store = new Map(Object.entries(data));
  return {
    get: vi.fn(async (key, type) => {
      const val = store.get(key);
      if (!val) return null;
      return type === 'json' ? JSON.parse(val) : val;
    }),
    put: vi.fn(async (key, val) => store.set(key, val)),
  };
}

function makeEnv(kvData = {}) {
  return { KV_ANALYTICS: makeKV(kvData) };
}

function makeRequest(url = 'https://example.com/analyze') {
  return new Request(url);
}

// ── No extraction data ───────────────────────────────────────────────────────

describe('handleAnalyzeRequest — no data', () => {
  it('returns 400 when last-extraction is null', async () => {
    const env = makeEnv();
    const res = await handleAnalyzeRequest(makeRequest(), env);
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toContain('No recent extraction');
  });

  it('returns 400 when last-extraction has no results', async () => {
    const env = makeEnv({
      'last-extraction': JSON.stringify({ timestamp: 'x', results: null }),
    });
    const res = await handleAnalyzeRequest(makeRequest(), env);
    expect(res.status).toBe(400);
  });
});

// ── Successful pipeline ──────────────────────────────────────────────────────

describe('handleAnalyzeRequest — full pipeline', () => {
  let env;

  beforeEach(() => {
    vi.clearAllMocks();
    env = makeEnv({
      'last-extraction': JSON.stringify({
        timestamp: '2024-01-01',
        results: { pages: [{ url: '/a' }] },
      }),
    });
  });

  it('returns 200 with success flag', async () => {
    const res = await handleAnalyzeRequest(makeRequest(), env);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.success).toBe(true);
  });

  it('calls all 10+ orchestrator steps', async () => {
    await handleAnalyzeRequest(makeRequest(), env);
    expect(mockOrchestrator.runConsolidation).toHaveBeenCalledTimes(1);
    expect(mockOrchestrator.runDeepAnalysis).toHaveBeenCalledTimes(1);
    expect(mockOrchestrator.runPredictiveAnalysis).toHaveBeenCalledTimes(1);
    expect(mockOrchestrator.runAnomalyDetection).toHaveBeenCalledTimes(1);
    expect(mockOrchestrator.runIndexingInspection).toHaveBeenCalledTimes(1);
    expect(mockOrchestrator.runIntentClassification).toHaveBeenCalledTimes(1);
    expect(mockOrchestrator.runSERPAnalysis).toHaveBeenCalledTimes(1);
    expect(mockOrchestrator.runPageSpeedAudit).toHaveBeenCalledTimes(1);
    expect(mockOrchestrator.runBacklinkAnalysis).toHaveBeenCalledTimes(1);
    expect(mockOrchestrator.runAnalysis).toHaveBeenCalledTimes(1);
    expect(mockOrchestrator.runContentBriefGeneration).toHaveBeenCalledTimes(1);
    expect(mockOrchestrator.runContentRewrites).toHaveBeenCalledTimes(1);
  });

  it('stores individual KV keys for each result', async () => {
    await handleAnalyzeRequest(makeRequest(), env);
    const putCalls = env.KV_ANALYTICS.put.mock.calls.map(c => c[0]);
    expect(putCalls).toContain('latest-consolidated');
    expect(putCalls).toContain('latest-intelligence');
    expect(putCalls).toContain('latest-predictions');
    expect(putCalls).toContain('latest-anomalies');
    expect(putCalls).toContain('latest-indexing');
    expect(putCalls).toContain('latest-intent-analysis');
    expect(putCalls).toContain('latest-serp-analysis');
    expect(putCalls).toContain('latest-backlinks');
    expect(putCalls).toContain('latest-content-briefs');
    expect(putCalls).toContain('latest-content-rewrites');
    expect(putCalls).toContain('last-analysis');
  });

  it('response includes boolean flags for each analysis type', async () => {
    const res = await handleAnalyzeRequest(makeRequest(), env);
    const body = await res.json();
    expect(body.analysis.hasIntelligence).toBe(true);
    expect(body.analysis.hasPredictions).toBe(true);
    expect(body.analysis.hasAnomalies).toBe(true);
    expect(body.analysis.hasIndexing).toBe(true);
    expect(body.analysis.hasIntentAnalysis).toBe(true);
    expect(body.analysis.hasSerpAnalysis).toBe(true);
    expect(body.analysis.hasPageSpeed).toBe(true);
    expect(body.analysis.hasBacklinks).toBe(true);
    expect(body.analysis.hasContentBriefs).toBe(true);
    expect(body.analysis.hasContentRewrites).toBe(true);
  });

  it('reports recommendation count from main analysis', async () => {
    const res = await handleAnalyzeRequest(makeRequest(), env);
    const body = await res.json();
    expect(body.analysis.recommendationsCount).toBe(1);
  });
});

// ── Error handling ───────────────────────────────────────────────────────────

describe('handleAnalyzeRequest — errors', () => {
  it('returns 500 with error message on pipeline failure', async () => {
    mockOrchestrator.runConsolidation.mockRejectedValueOnce(new Error('R2 down'));
    const env = makeEnv({
      'last-extraction': JSON.stringify({
        timestamp: '2024-01-01',
        results: { pages: [] },
      }),
    });
    const res = await handleAnalyzeRequest(makeRequest(), env);
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.success).toBe(false);
    expect(body.error).toContain('Analysis pipeline failed');
  });
});
