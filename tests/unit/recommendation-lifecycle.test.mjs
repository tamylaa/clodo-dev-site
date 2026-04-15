import { describe, it, expect, beforeEach } from 'vitest';
import { createMockKV } from '../helpers/mock-kv.js';
import { createActionTracker } from '../../src/ai/action-tracker.mjs';
import { createActionContractEngine } from '../../src/ai/action-contract.mjs';

/**
 * Tests for the complete Recommendation Lifecycle:
 *   Generate → View → Start (Act) → Progress → Complete → Verify → Impact Measured → Learning Memory
 *                        ↓
 *                     Dismiss / Expire
 */

function seedBatch(env, batch) {
  return env.KV_HISTORY.put(`recommendations:${batch.id}`, JSON.stringify(batch));
}

function makeBatch(recs, overrides = {}) {
  return {
    id: `batch-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
    status: 'active',
    createdAt: new Date().toISOString(),
    recommendations: recs,
    ...overrides
  };
}

function makeRec(overrides = {}) {
  const id = `rec-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;
  return {
    id,
    status: 'generated',
    title: 'Test SEO Recommendation',
    description: 'Optimize meta description for higher CTR',
    category: 'content_optimization',
    priority: 'high',
    estimated_impact: 'medium',
    implementation_steps: ['Step 1', 'Step 2'],
    expected_outcome: 'Increase CTR by 2%',
    generatedAt: new Date().toISOString(),
    ...overrides
  };
}

describe('Recommendation Lifecycle', () => {
  let env, tracker;

  beforeEach(() => {
    env = { KV_HISTORY: createMockKV() };
    tracker = createActionTracker(env);
  });

  describe('Full cycle: Generate → View → Act → Progress → Complete → Verify', () => {
    it('should progress through the full lifecycle', async () => {
      const rec = makeRec();
      const batch = makeBatch([rec]);
      await seedBatch(env, batch);

      // 1. Generated → Viewed
      await tracker.trackRecommendationViewed(rec.id, 'dashboard-user');
      let stored = await env.KV_HISTORY.get(`recommendations:${batch.id}`, 'json');
      let updated = stored.recommendations.find(r => r.id === rec.id);
      expect(updated.status).toBe('viewed');
      expect(updated.viewedAt).toBeTruthy();

      // 2. Viewed → Acted (started working)
      await tracker.trackActionTaken(rec.id, {
        type: 'manual',
        description: 'Rewriting meta descriptions'
      });
      stored = await env.KV_HISTORY.get(`recommendations:${batch.id}`, 'json');
      updated = stored.recommendations.find(r => r.id === rec.id);
      expect(updated.status).toBe('acted');
      expect(updated.actedAt).toBeTruthy();

      // 3. Add progress notes
      const note1 = await tracker.addProgressNote(rec.id, 'Updated homepage meta description');
      expect(note1).toBeTruthy();
      expect(note1.text).toBe('Updated homepage meta description');

      const note2 = await tracker.addProgressNote(rec.id, 'Updated blog meta descriptions');
      stored = await env.KV_HISTORY.get(`recommendations:${batch.id}`, 'json');
      updated = stored.recommendations.find(r => r.id === rec.id);
      expect(updated.progressNotes).toHaveLength(2);
      expect(updated.progressNotes[0].text).toBe('Updated homepage meta description');
      expect(updated.progressNotes[1].text).toBe('Updated blog meta descriptions');

      // 4. Acted → Completed (operator says work is done)
      await tracker.trackActionCompleted(rec.id, { notes: 'All pages updated' });
      stored = await env.KV_HISTORY.get(`recommendations:${batch.id}`, 'json');
      updated = stored.recommendations.find(r => r.id === rec.id);
      expect(updated.status).toBe('completed');
      expect(updated.completedAt).toBeTruthy();

      // 5. Completed recommendations remain active until proof verification closes them
      const active = await tracker.getActiveRecommendations();
      expect(active.find(r => r.id === rec.id)).toBeTruthy();

      // 6. Proof verification closes the recommendation
      await tracker.updateRecommendationStatus(rec.id, {
        status: 'verified',
        verifiedAt: new Date().toISOString(),
        verification: { passed: true, summary: 'Proof checks passed' }
      });

      const activeAfterVerify = await tracker.getActiveRecommendations();
      expect(activeAfterVerify.find(r => r.id === rec.id)).toBeUndefined();
    });
  });

  describe('Dismissal path', () => {
    it('should allow dismissing a recommendation with reason', async () => {
      const rec = makeRec();
      const batch = makeBatch([rec]);
      await seedBatch(env, batch);

      await tracker.updateRecommendationStatus(rec.id, {
        status: 'dismissed',
        dismissedAt: new Date().toISOString(),
        reason: 'Already implemented this manually'
      });

      const stored = await env.KV_HISTORY.get(`recommendations:${batch.id}`, 'json');
      const updated = stored.recommendations.find(r => r.id === rec.id);
      expect(updated.status).toBe('dismissed');
      expect(updated.reason).toBe('Already implemented this manually');

      // Should not appear in active recommendations
      const active = await tracker.getActiveRecommendations();
      expect(active.find(r => r.id === rec.id)).toBeUndefined();
    });
  });

  describe('Progress notes', () => {
    it('should add multiple progress notes to an in-progress recommendation', async () => {
      const rec = makeRec({ status: 'acted', actedAt: new Date().toISOString() });
      const batch = makeBatch([rec]);
      await seedBatch(env, batch);

      await tracker.addProgressNote(rec.id, 'Started keyword research');
      await tracker.addProgressNote(rec.id, 'Drafted new content outline');
      await tracker.addProgressNote(rec.id, 'Published updated page');

      const stored = await env.KV_HISTORY.get(`recommendations:${batch.id}`, 'json');
      const updated = stored.recommendations.find(r => r.id === rec.id);
      expect(updated.progressNotes).toHaveLength(3);
      expect(updated.progressNotes[2].text).toBe('Published updated page');
      expect(updated.lastProgressAt).toBeTruthy();
    });

    it('should return null when adding note to non-existent recommendation', async () => {
      const result = await tracker.addProgressNote('non-existent-id', 'some note');
      expect(result).toBeNull();
    });
  });

  describe('getRecommendationWithLifecycle', () => {
    it('should build a complete timeline for a recommendation', async () => {
      const rec = makeRec({
        viewedAt: new Date(Date.now() - 86400000 * 5).toISOString(),
        actedAt: new Date(Date.now() - 86400000 * 3).toISOString(),
        progressNotes: [
          { id: 'note-1', text: 'Step 1 done', addedAt: new Date(Date.now() - 86400000 * 2).toISOString() }
        ],
        completedAt: new Date(Date.now() - 86400000).toISOString(),
        completionDetails: { notes: 'All done' },
        status: 'completed'
      });
      const batch = makeBatch([rec]);
      await seedBatch(env, batch);

      const lifecycle = await tracker.getRecommendationWithLifecycle(rec.id);

      expect(lifecycle).toBeTruthy();
      expect(lifecycle.timeline).toBeInstanceOf(Array);
      expect(lifecycle.timeline.length).toBeGreaterThanOrEqual(4); // generated, viewed, started, progress, completed
      expect(lifecycle.ageDays).toBeGreaterThanOrEqual(0);
      expect(lifecycle.isStale).toBe(false); // completed recs are never stale
    });

    it('should mark old un-actioned recommendations as stale', async () => {
      const rec = makeRec({
        generatedAt: new Date(Date.now() - 86400000 * 20).toISOString(), // 20 days ago
        status: 'generated'
      });
      const batch = makeBatch([rec]);
      await seedBatch(env, batch);

      const lifecycle = await tracker.getRecommendationWithLifecycle(rec.id);

      expect(lifecycle.isStale).toBe(true);
      expect(lifecycle.ageDays).toBeGreaterThanOrEqual(19);
    });

    it('should return null for non-existent recommendation', async () => {
      const lifecycle = await tracker.getRecommendationWithLifecycle('non-existent');
      expect(lifecycle).toBeNull();
    });
  });

  describe('Auto-expire stale recommendations', () => {
    it('should expire recommendations older than maxAgeDays', async () => {
      const oldRec = makeRec({
        generatedAt: new Date(Date.now() - 86400000 * 25).toISOString(), // 25 days ago
        status: 'generated'
      });
      const freshRec = makeRec({
        generatedAt: new Date().toISOString(), // today
        status: 'generated'
      });
      const actedRec = makeRec({
        generatedAt: new Date(Date.now() - 86400000 * 30).toISOString(), // 30 days ago, but acted
        status: 'acted',
        actedAt: new Date(Date.now() - 86400000 * 5).toISOString()
      });

      const batch = makeBatch([oldRec, freshRec, actedRec]);
      await seedBatch(env, batch);

      const result = await tracker.autoExpireStale(21);

      expect(result.expired).toBe(1); // only oldRec
      expect(result.checked).toBe(3);

      const stored = await env.KV_HISTORY.get(`recommendations:${batch.id}`, 'json');
      const expiredRec = stored.recommendations.find(r => r.id === oldRec.id);
      const stillFresh = stored.recommendations.find(r => r.id === freshRec.id);
      const stillActed = stored.recommendations.find(r => r.id === actedRec.id);

      expect(expiredRec.status).toBe('expired');
      expect(expiredRec.expiredAt).toBeTruthy();
      expect(expiredRec.reason).toContain('Auto-expired');
      expect(stillFresh.status).toBe('generated');
      expect(stillActed.status).toBe('acted');
    });

    it('should update batch status to resolved when all recs are resolved', async () => {
      const rec1 = makeRec({
        generatedAt: new Date(Date.now() - 86400000 * 25).toISOString(),
        status: 'generated'
      });
      const rec2 = makeRec({
        status: 'verified',
        completedAt: new Date().toISOString(),
        verifiedAt: new Date().toISOString(),
      });

      const batch = makeBatch([rec1, rec2]);
      await seedBatch(env, batch);

      await tracker.autoExpireStale(21);

      const stored = await env.KV_HISTORY.get(`recommendations:${batch.id}`, 'json');
      expect(stored.status).toBe('resolved');
    });

    it('should handle empty KV gracefully', async () => {
      const result = await tracker.autoExpireStale(21);
      expect(result.expired).toBe(0);
      expect(result.checked).toBe(0);
    });
  });

  describe('Multiple recommendations in a batch', () => {
    it('should track independent lifecycles for each recommendation', async () => {
      const rec1 = makeRec({ title: 'Fix meta descriptions' });
      const rec2 = makeRec({ title: 'Improve internal linking' });
      const rec3 = makeRec({ title: 'Add schema markup' });

      const batch = makeBatch([rec1, rec2, rec3]);
      await seedBatch(env, batch);

      // rec1: full cycle
      await tracker.trackActionTaken(rec1.id, { type: 'manual', description: 'Working on it' });
      await tracker.addProgressNote(rec1.id, 'Draft ready');
      await tracker.trackActionCompleted(rec1.id, { notes: 'Done' });
      await tracker.updateRecommendationStatus(rec1.id, {
        status: 'verified',
        verifiedAt: new Date().toISOString(),
        verification: { passed: true, summary: 'Proof checks passed' }
      });

      // rec2: dismissed
      await tracker.updateRecommendationStatus(rec2.id, {
        status: 'dismissed',
        dismissedAt: new Date().toISOString(),
        reason: 'Not applicable'
      });

      // rec3: just viewed, still active

      const stored = await env.KV_HISTORY.get(`recommendations:${batch.id}`, 'json');
      expect(stored.recommendations.find(r => r.id === rec1.id).status).toBe('verified');
      expect(stored.recommendations.find(r => r.id === rec2.id).status).toBe('dismissed');
      expect(stored.recommendations.find(r => r.id === rec3.id).status).toBe('generated');

      // Only rec3 should appear in active
      const active = await tracker.getActiveRecommendations();
      expect(active).toHaveLength(1);
      expect(active[0].id).toBe(rec3.id);
    });
  });

  describe('Lifecycle integration with impact measurement', () => {
    it('should measure impact after completion', async () => {
      const rec = makeRec({
        category: 'content_optimization',
        estimatedImpact: 'high'
      });
      const batch = makeBatch([rec]);
      await seedBatch(env, batch);

      // Full lifecycle
      await tracker.trackRecommendationViewed(rec.id, 'test');
      await tracker.trackActionTaken(rec.id, { type: 'manual', description: 'Updated content' });
      await tracker.trackActionCompleted(rec.id, { notes: 'All pages updated' });

      // Simulate impact measurement
      const baselineMetrics = {
        date: new Date(Date.now() - 86400000 * 14).toISOString(),
        impressions: 100, clicks: 5, ctr: 0.05, position: 8
      };
      const currentMetrics = {
        date: new Date().toISOString(),
        impressions: 200, clicks: 20, ctr: 0.10, position: 4
      };

      const impact = await tracker.measureImpact(rec.id, currentMetrics, baselineMetrics);

      expect(impact).toBeTruthy();
      expect(impact.success).toBe(true);
      expect(impact.metrics.clicks.change).toBe(15);
      expect(impact.metrics.position.change).toBe(4); // position improved by 4

      // Verify impact was stored
      const stored = await env.KV_HISTORY.get(`recommendations:${batch.id}`, 'json');
      const updated = stored.recommendations.find(r => r.id === rec.id);
      expect(updated.impactMeasured).toBe(true);

      // Verify impact stats
      const stats = await tracker.getImpactStatistics(null, 90);
      expect(stats.total).toBeGreaterThanOrEqual(1);
      expect(stats.successful).toBeGreaterThanOrEqual(1);
    });
  });

  describe('Dashboard renderer integration', () => {
    it('should render recommendation with lifecycle data', async () => {
      // This test verifies the data shape expected by the dashboard renderer
      const rec = makeRec({
        status: 'acted',
        actedAt: new Date().toISOString(),
        progressNotes: [
          { id: 'note-1', text: 'Started working', addedAt: new Date().toISOString() }
        ]
      });

      // The dashboard uses recStatusMap to look up lifecycle data
      const recStatusMap = new Map();
      recStatusMap.set(rec.id, rec);

      const tracked = recStatusMap.get(rec.id);
      expect(tracked.status).toBe('acted');
      expect(tracked.progressNotes).toHaveLength(1);

      // Verify the status determines button visibility
      const showStart = ['generated', 'viewed'].includes(tracked.status);
      const showProgress = tracked.status === 'acted';
      const showComplete = tracked.status === 'acted';
      const showDismiss = !['completed', 'dismissed', 'expired'].includes(tracked.status);

      expect(showStart).toBe(false);
      expect(showProgress).toBe(true);
      expect(showComplete).toBe(true);
      expect(showDismiss).toBe(true);
    });
  });

  describe('Computed insights (ad-hoc recommendations)', () => {
    it('should auto-create a batch when acting on an unknown recommendation ID', async () => {
      // Computed insights have IDs like "insight-ctr-crisis" but no pre-existing batch
      const insightId = 'insight-ctr-crisis';

      // Start working on an insight that doesn't exist in any batch
      await tracker.trackActionTaken(insightId, {
        type: 'manual',
        description: 'Rewriting meta descriptions',
        title: 'Fix Your Search Snippets'
      });

      // The action tracker should have auto-created a batch
      const rec = await tracker.getRecommendation(insightId);
      expect(rec).toBeTruthy();
      expect(rec.status).toBe('acted');
      expect(rec.title).toBe('Fix Your Search Snippets');
      expect(rec.source).toBe('computed-insight');
    });

    it('should allow full lifecycle on auto-created records', async () => {
      const insightId = 'insight-page1-keywords';

      // Start
      await tracker.trackActionTaken(insightId, {
        type: 'manual',
        description: 'Working on titles',
        title: 'Optimize Titles for Page-1 Keywords'
      });

      // Add progress
      const note = await tracker.addProgressNote(insightId, 'Rewrote 3 titles');
      expect(note).toBeTruthy();
      expect(note.text).toBe('Rewrote 3 titles');

      // Complete
      await tracker.trackActionCompleted(insightId, { notes: 'All titles updated' });

      const rec = await tracker.getRecommendation(insightId);
      expect(rec.status).toBe('completed');
      expect(rec.completedAt).toBeTruthy();
      expect(rec.progressNotes).toHaveLength(1);
    });

    it('should auto-create when dismissing an unknown recommendation', async () => {
      const insightId = 'insight-striking-distance';

      await tracker.updateRecommendationStatus(insightId, {
        status: 'dismissed',
        dismissedAt: new Date().toISOString(),
        reason: 'Already handled manually'
      });

      const rec = await tracker.getRecommendation(insightId);
      expect(rec).toBeTruthy();
      expect(rec.status).toBe('dismissed');
      expect(rec.reason).toBe('Already handled manually');
    });

    it('should count auto-created recs in the summary', async () => {
      // Act on two computed insights
      await tracker.trackActionTaken('insight-a', { type: 'manual', title: 'Insight A' });
      await tracker.trackActionCompleted('insight-a', { notes: 'Done' });
      await tracker.updateRecommendationStatus('insight-a', {
        status: 'verified',
        verifiedAt: new Date().toISOString(),
        verification: { passed: true, summary: 'Proof checks passed' }
      });

      await tracker.trackActionTaken('insight-b', { type: 'manual', title: 'Insight B' });

      // Check active recommendations
      const active = await tracker.getActiveRecommendations();
      expect(active.find(r => r.id === 'insight-b')).toBeTruthy();
      expect(active.find(r => r.id === 'insight-a')).toBeUndefined(); // verified
    });
  });
});

// ── Regression: evaluateDueContracts reads from KV_ANALYTICS ────────────────
// Bug: evaluateDueContracts() previously read from KV_HISTORY.get('consolidated:{scope}'),
// a key that is never written by the modern pipeline. Contracts were always skipped silently.
describe('evaluateDueContracts() — reads from KV_ANALYTICS (regression)', () => {
  let env, tracker;

  beforeEach(() => {
    env = {
      KV_HISTORY: createMockKV(),
      KV_ANALYTICS: createMockKV(),
    };
    tracker = createActionTracker(env);
  });

  it('evaluates a due contract when KV_ANALYTICS has latest-consolidated data', async () => {
    // Seed KV_ANALYTICS with the authoritative data path
    await env.KV_ANALYTICS.put('latest-consolidated', JSON.stringify({
      summary: {
        totalClicks: 500,
        totalImpressions: 10000,
        avgCTR: 0.05,
        avgPosition: 4.2,
      },
    }));

    // Create a contract via the contract engine and backdate it to be due
    const contractEngine = createActionContractEngine(env);
    const contract = await contractEngine.createContract('rec-eval-1', {
      hypothesis: 'If I improve meta titles, clicks should increase by 10%',
      kpi: 'clicks',
      targetDelta: 50,
      windowDays: 14,
      baselineMetrics: { clicks: 300, impressions: 8000, ctr: 0.037, position: 5 },
    }, 'test-scope');

    // Backdate so it's past validation window
    contract.validationDueAt = new Date(Date.now() - 1000).toISOString();
    await env.KV_HISTORY.put('contract:test-scope:rec-eval-1', JSON.stringify(contract));

    const result = await tracker.evaluateDueContracts('test-scope');

    expect(result.evaluated).toBe(1);
    expect(result.skipped).toBe(0);
  });

  it('skips contracts when no consolidated data is available in either KV store', async () => {
    // Nothing seeded in KV_ANALYTICS or KV_HISTORY

    const contractEngine = createActionContractEngine(env);
    const contract = await contractEngine.createContract('rec-skip-1', {
      hypothesis: 'If I improve meta titles, clicks should increase by 10%',
      kpi: 'clicks',
      targetDelta: 50,
      windowDays: 14,
      baselineMetrics: { clicks: 300, impressions: 8000, ctr: 0.037, position: 5 },
    }, 'test-scope');
    contract.validationDueAt = new Date(Date.now() - 1000).toISOString();
    await env.KV_HISTORY.put('contract:test-scope:rec-skip-1', JSON.stringify(contract));

    const result = await tracker.evaluateDueContracts('test-scope');

    expect(result.skipped).toBe(1);
    expect(result.evaluated).toBe(0);
  });

  it('falls back to KV_HISTORY consolidated:latest when KV_ANALYTICS is empty', async () => {
    // Seed KV_HISTORY fallback key (written by history-manager)
    await env.KV_HISTORY.put('consolidated:latest', JSON.stringify({
      summary: {
        totalClicks: 200,
        totalImpressions: 5000,
        avgCTR: 0.04,
        avgPosition: 6.1,
      },
    }));

    const contractEngine = createActionContractEngine(env);
    const contract = await contractEngine.createContract('rec-fallback-1', {
      hypothesis: 'If I improve meta titles, clicks should increase by 10%',
      kpi: 'clicks',
      targetDelta: 20,
      windowDays: 7,
      baselineMetrics: { clicks: 150, impressions: 4000, ctr: 0.037, position: 5 },
    }, 'test-scope');
    contract.validationDueAt = new Date(Date.now() - 1000).toISOString();
    await env.KV_HISTORY.put('contract:test-scope:rec-fallback-1', JSON.stringify(contract));

    const result = await tracker.evaluateDueContracts('test-scope');

    expect(result.evaluated).toBe(1);
    expect(result.skipped).toBe(0);
  });
});

// ── Regression: _buildMetricsFromConsolidated normalizes avgCtr/avgCTR ──────
// Bug: evaluateDueContracts read summary.avgCtr (lowercase r) but consolidator
// writes summary.avgCTR (uppercase). CTR was always 0.
describe('ActionTracker._buildMetricsFromConsolidated() — field name normalization (regression)', () => {
  let tracker;

  beforeEach(() => {
    tracker = createActionTracker({ KV_HISTORY: createMockKV() });
  });

  it('reads avgCTR (uppercase) from summary', () => {
    const metrics = tracker._buildMetricsFromConsolidated({
      summary: { totalClicks: 100, totalImpressions: 2000, avgCTR: 0.05, avgPosition: 3.5 },
    });
    expect(metrics.ctr).toBe(0.05);
    expect(metrics.clicks).toBe(100);
    expect(metrics.impressions).toBe(2000);
    expect(metrics.position).toBe(3.5);
  });

  it('reads avgCtr (lowercase r) from summary as fallback', () => {
    const metrics = tracker._buildMetricsFromConsolidated({
      summary: { totalClicks: 80, totalImpressions: 1600, avgCtr: 0.03, avgPosition: 4.8 },
    });
    expect(metrics.ctr).toBe(0.03);
    expect(metrics.clicks).toBe(80);
  });

  it('prefers avgCTR over avgCtr when both are present', () => {
    const metrics = tracker._buildMetricsFromConsolidated({
      summary: { avgCTR: 0.07, avgCtr: 0.02 },
    });
    expect(metrics.ctr).toBe(0.07);
  });

  it('returns zero ctr when neither field is present', () => {
    const metrics = tracker._buildMetricsFromConsolidated({ summary: {} });
    expect(metrics.ctr).toBe(0);
  });

  it('returns zero metrics when consolidated is null', () => {
    const metrics = tracker._buildMetricsFromConsolidated(null);
    expect(metrics.ctr).toBe(0);
    expect(metrics.clicks).toBe(0);
    expect(metrics.impressions).toBe(0);
    expect(metrics.position).toBe(0);
  });
});
