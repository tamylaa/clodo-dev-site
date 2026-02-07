import { describe, it, expect, beforeEach } from 'vitest'
import { createMockKV } from '../helpers/mock-kv.js'
import { createActionTracker } from '../../src/ai/action-tracker.mjs'

describe('Action Tracking End-to-End Flow', () => {
  let mockEnv;
  beforeEach(() => {
    mockEnv = {
      KV_HISTORY: createMockKV()
    };
  });

  it('should progress recommendation through view -> act -> complete -> impact measurement', async () => {
    const baselineDate = new Date();
    baselineDate.setDate(baselineDate.getDate() - 30);

    const baselineMetrics = {
      date: baselineDate.toISOString(),
      impressions: 100,
      clicks: 5,
      ctr: 0.05,
      position: 5
    };

    // Seed recommendation batch
    const rec = {
      id: 'rec-test-1',
      status: 'generated',
      title: 'Test recommendation',
      description: 'Make a small change',
      category: 'content_optimization',
      baselineMetrics,
      generatedAt: new Date().toISOString(),
      estimatedImpact: 'medium'
    };

    const batch = {
      id: 'batch-test-1',
      status: 'active',
      recommendations: [rec]
    };

    await mockEnv.KV_HISTORY.put(`recommendations:${batch.id}`, JSON.stringify(batch));

    const tracker = createActionTracker(mockEnv);

    // Verify active recommendations reflect seeded rec
    const active = await tracker.getActiveRecommendations();
    expect(active.length).toBe(1);
    expect(active[0].id).toBe(rec.id);

    // Mark viewed
    await tracker.trackRecommendationViewed(rec.id, 'unit-test');
    let storedBatch = await mockEnv.KV_HISTORY.get(`recommendations:${batch.id}`, 'json');
    let storedRec = storedBatch.recommendations.find(r => r.id === rec.id);
    expect(storedRec.status).toBe('viewed');
    expect(storedRec.viewedBy).toBe('unit-test');

    // Take action
    const actionData = { type: 'manual', description: 'Updated title tag' };
    await tracker.trackActionTaken(rec.id, actionData);

    storedBatch = await mockEnv.KV_HISTORY.get(`recommendations:${batch.id}`, 'json');
    storedRec = storedBatch.recommendations.find(r => r.id === rec.id);
    expect(storedRec.status).toBe('acted');
    // Action record should exist in KV
    const list = await mockEnv.KV_HISTORY.list({ prefix: 'action:' });
    expect(list.keys.length).toBeGreaterThan(0);

    // Mark completed
    const completionData = { notes: 'Done', completedAt: new Date().toISOString() };
    await tracker.trackActionCompleted(rec.id, completionData);

    storedBatch = await mockEnv.KV_HISTORY.get(`recommendations:${batch.id}`, 'json');
    storedRec = storedBatch.recommendations.find(r => r.id === rec.id);
    expect(storedRec.status).toBe('completed');

    // Measure impact with improved metrics
    const currentMetrics = {
      date: new Date().toISOString(),
      impressions: 150,
      clicks: 20,
      ctr: 0.133,
      position: 3
    };

    const impact = await tracker.measureImpact(rec.id, currentMetrics, baselineMetrics);
    expect(impact).toBeTruthy();
    expect(impact.recommendationId).toBe(rec.id);

    // Check impact statistics contains at least one record
    const stats = await tracker.getImpactStatistics(null, 90);
    expect(stats.total).toBeGreaterThanOrEqual(1);
  });
});
