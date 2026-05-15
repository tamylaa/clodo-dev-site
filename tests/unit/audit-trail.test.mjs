/**
 * Unit tests: Audit Trail and Drill-down
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { AuditTrailStore, FactorDrilldown } from '../../src/scoring/audit/audit-trail.mjs';

describe('AuditTrailStore', () => {
    let store;

    beforeEach(() => {
        store = new AuditTrailStore();
    });

    describe('Entry Management', () => {
        it('should add and retrieve entries', () => {
            const entry = {
                timestamp: Date.now(),
                engineId: 'test-engine',
                userId: 'user-1',
                type: 'calculation',
                reason: 'test',
                finalScore: { score: 50 },
            };

            store.add(entry);
            const entries = store.query({ userId: 'user-1' });

            expect(entries.length).toBe(1);
            expect(entries[0].userId).toBe('user-1');
        });

        it('should query by userId', () => {
            store.add({ timestamp: Date.now(), userId: 'user-1', engineId: 'eng1', type: 'calculation' });
            store.add({ timestamp: Date.now(), userId: 'user-2', engineId: 'eng1', type: 'calculation' });
            store.add({ timestamp: Date.now(), userId: 'user-1', engineId: 'eng1', type: 'calculation' });

            const entries = store.query({ userId: 'user-1' });

            expect(entries.length).toBe(2);
            expect(entries.every((e) => e.userId === 'user-1')).toBe(true);
        });

        it('should query by engineId', () => {
            store.add({ timestamp: Date.now(), userId: 'user-1', engineId: 'eng-1', type: 'calculation' });
            store.add({ timestamp: Date.now(), userId: 'user-1', engineId: 'eng-2', type: 'calculation' });

            const entries = store.query({ engineId: 'eng-1' });

            expect(entries.length).toBe(1);
            expect(entries[0].engineId).toBe('eng-1');
        });

        it('should query by type', () => {
            store.add({ timestamp: Date.now(), userId: 'user-1', type: 'calculation' });
            store.add({ timestamp: Date.now(), userId: 'user-1', type: 'calibration' });
            store.add({ timestamp: Date.now(), userId: 'user-1', type: 'calculation' });

            const entries = store.query({ type: 'calculation' });

            expect(entries.length).toBe(2);
            expect(entries.every((e) => e.type === 'calculation')).toBe(true);
        });

        it('should query by date range', () => {
            const now = Date.now();
            store.add({ timestamp: now - 1000, userId: 'user-1' });
            store.add({ timestamp: now, userId: 'user-1' });
            store.add({ timestamp: now + 1000, userId: 'user-1' });

            const entries = store.query({
                from: now - 500,
                to: now + 500,
            });

            expect(entries.length).toBe(1);
        });
    });

    describe('User History', () => {
        it('should get user history sorted by date descending', () => {
            const now = Date.now();
            store.add({ timestamp: now - 2000, userId: 'user-1' });
            store.add({ timestamp: now - 1000, userId: 'user-1' });
            store.add({ timestamp: now, userId: 'user-1' });

            const history = store.getUserHistory('user-1');

            expect(history.length).toBe(3);
            expect(history[0].timestamp).toBe(now);
            expect(history[1].timestamp).toBe(now - 1000);
        });

        it('should limit user history', () => {
            const now = Date.now();
            for (let i = 0; i < 100; i++) {
                store.add({ timestamp: now - i * 1000, userId: 'user-1' });
            }

            const history = store.getUserHistory('user-1', 10);

            expect(history.length).toBe(10);
        });
    });

    describe('Score Delta', () => {
        it('should calculate score delta', () => {
            const now = Date.now();
            store.add({
                timestamp: now - 2 * 60 * 60 * 1000,
                userId: 'user-1',
                engineId: 'eng-1',
                type: 'calculation',
                finalScore: { score: 40 },
            });
            store.add({
                timestamp: now,
                userId: 'user-1',
                engineId: 'eng-1',
                type: 'calculation',
                finalScore: { score: 60 },
            });

            const delta = store.getScoreDelta('user-1', 'eng-1', 3);

            expect(delta.priorScore).toBe(40);
            expect(delta.currentScore).toBe(60);
            expect(delta.delta).toBe(20);
        });

        it('should return null if insufficient history', () => {
            store.add({
                timestamp: Date.now(),
                userId: 'user-1',
                engineId: 'eng-1',
                type: 'calculation',
                finalScore: { score: 50 },
            });

            const delta = store.getScoreDelta('user-1', 'eng-1', 24);

            expect(delta).toBeNull();
        });
    });

    describe('Calibration History', () => {
        it('should get calibration history', () => {
            store.add({
                timestamp: Date.now() - 1000,
                engineId: 'eng-1',
                type: 'calibration',
                reason: 'scheduled',
            });
            store.add({
                timestamp: Date.now(),
                engineId: 'eng-1',
                type: 'calibration',
                reason: 'drift_detected',
            });

            const history = store.getCalibrationHistory('eng-1');

            expect(history.length).toBe(2);
            expect(history[0].timestamp).toBeGreaterThan(history[1].timestamp); // Sorted descending
        });
    });

    describe('Pruning', () => {
        it('should prune old entries', () => {
            const now = Date.now();
            const oldDate = now - 100 * 24 * 60 * 60 * 1000; // 100 days ago

            store.add({ timestamp: oldDate, userId: 'user-1' });
            store.add({ timestamp: now, userId: 'user-1' });

            const result = store.pruneOlderThan(90);

            expect(result.removed).toBe(1);
            expect(result.remaining).toBe(1);
        });
    });

    describe('Export/Import', () => {
        it('should export and import entries', () => {
            store.add({
                timestamp: Date.now(),
                userId: 'user-1',
                engineId: 'eng-1',
                finalScore: { score: 50 },
            });

            const json = store.export();
            const newStore = new AuditTrailStore();
            const importResult = newStore.import(json);

            expect(importResult.success).toBe(true);
            expect(importResult.count).toBe(1);
            expect(newStore.query({}).length).toBe(1);
        });

        it('should handle invalid import', () => {
            const result = store.import('invalid json');

            expect(result.success).toBe(false);
            expect(result.error).toBeTruthy();
        });
    });
});

describe('FactorDrilldown', () => {
    let store;

    beforeEach(() => {
        store = new AuditTrailStore();
    });

    describe('Factor Timeline', () => {
        it('should get factor timeline', () => {
            const now = Date.now();

            for (let i = 0; i < 5; i++) {
                store.add({
                    timestamp: now - i * 60 * 60 * 1000,
                    userId: 'user-1',
                    engineId: 'eng-1',
                    type: 'calculation',
                    guardedScores: [
                        {
                            factorId: 'presence',
                            earnedPoints: 1.5 + i * 0.2,
                            maxPoints: 3,
                            confidence: 'high',
                        },
                    ],
                });
            }

            const timeline = FactorDrilldown.getFactorTimeline(store, 'user-1', 'eng-1', 'presence', 20);

            expect(timeline.length).toBe(5);
            expect(timeline[0].factorId).toBe('presence');
            expect(timeline.every((t) => typeof t.percentage === 'number')).toBe(true);
        });
    });

    describe('Improvement Opportunities', () => {
        it('should identify presence improvement opportunities', () => {
            const factorScore = {
                factorId: 'presence',
                earned: 1,
                max: 3,
                components: { activeSurfaces: 1, partialSurfaces: 1 },
            };

            const registryData = [
                { id: 's1', status: 'active' },
                { id: 's2', status: 'partial' },
            ];

            const opportunities = FactorDrilldown.getImprovementOpportunities(
                factorScore,
                registryData
            );

            expect(opportunities.length).toBeGreaterThan(0);
            expect(opportunities.some((o) => o.action === 'activate-partials')).toBe(true);
        });

        it('should identify amplification improvement opportunities', () => {
            const factorScore = {
                factorId: 'amplification',
                earned: 1,
                max: 5,
                components: {
                    totalApiConnections: 5,
                    dataComprehensionScore: 0.2,
                    reachPillarScore: 0.6,
                    messageComprehensivenessScore: 0.4,
                    uniqueHostCount: 1,
                    verifiedProofCount: 0,
                },
            };

            const opportunities = FactorDrilldown.getImprovementOpportunities(
                factorScore,
                []
            );

            expect(opportunities.some((o) => o.action === 'improve-data-comprehension')).toBe(true);
            expect(opportunities.some((o) => o.action === 'improve-message-comprehensiveness')).toBe(true);
            expect(opportunities.some((o) => o.action === 'expand-api-reach')).toBe(true);
        });

        it('should identify qualification improvement opportunities', () => {
            const factorScore = {
                factorId: 'qualification',
                earned: 0,
                max: 2,
                components: { qualifiedSurfaces: 0 },
            };

            const opportunities = FactorDrilldown.getImprovementOpportunities(
                factorScore,
                []
            );

            expect(opportunities.some((o) => o.action === 'audit-first-surface')).toBe(true);
        });

        it('should suggest verifying pending presence proofs', () => {
            const factorScore = {
                factorId: 'presence',
                earned: 1.6,
                max: 3,
                components: {
                    activeSurfaces: 2,
                    partialSurfaces: 0,
                    pendingOnlySurfaces: 2,
                    confidenceWeight: 0.7,
                },
            };

            const registryData = [
                { id: 's1', status: 'active' },
                { id: 's2', status: 'active' },
            ];

            const opportunities = FactorDrilldown.getImprovementOpportunities(
                factorScore,
                registryData
            );

            expect(opportunities.some((o) => o.action === 'verify-pending-proofs')).toBe(true);
        });

        it('should return info for maxed-out factor', () => {
            const factorScore = {
                factorId: 'presence',
                earned: 3,
                max: 3,
            };

            const opportunities = FactorDrilldown.getImprovementOpportunities(
                factorScore,
                []
            );

            expect(opportunities[0].type).toBe('info');
        });
    });

    describe('Next Milestone', () => {
        it('should identify next milestone', () => {
            const milestone = FactorDrilldown.getNextMilestone(40);

            expect(milestone.next).toBe('Growing');
            expect(milestone.nextScore).toBe(50);
            expect(milestone.pointsRemaining).toBe(10);
        });

        it('should handle optimized score', () => {
            const milestone = FactorDrilldown.getNextMilestone(100);

            expect(milestone.next).toBeNull();
            expect(milestone.pointsRemaining).toBe(0);
        });

        it('should provide milestone descriptions', () => {
            const milestone = FactorDrilldown.getNextMilestone(30);

            expect(milestone.current).toBe('Starter');
            expect(milestone.nextDescription).toBeTruthy();
        });
    });
});
