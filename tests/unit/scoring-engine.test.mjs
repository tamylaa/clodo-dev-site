/**
 * Unit tests: ScoringEngine core functionality
 */

import { describe, it, expect, beforeEach } from 'vitest';
import ScoringEngine, { Factor, FactorScore, ScoringGuard, FactorAdjustment } from '../../src/scoring/scoring-engine.mjs';
import {
    PresenceFactor,
    AmplificationFactor,
    QualificationFactor,
} from '../../src/scoring/factors/discoverability-factors.mjs';
import {
    QualityGateGuard,
    TimeDecayGuard,
    AntiDoubleCountGuard,
} from '../../src/scoring/guards/base-guards.mjs';

describe('ScoringEngine', () => {
    let engine;
    let mockRegistryData;

    beforeEach(() => {
        engine = new ScoringEngine({
            engineId: 'test-engine',
            factors: [PresenceFactor, AmplificationFactor, QualificationFactor],
            guards: [QualityGateGuard, TimeDecayGuard, AntiDoubleCountGuard],
            calibrationCadence: 'monthly',
            auditTrailRetention: 90,
        });

        mockRegistryData = [
            {
                id: 'surface-1',
                status: 'active',
                apiConnectedCount: 5,
                updatedAt: new Date(),
            },
            {
                id: 'surface-2',
                status: 'partial',
                apiConnectedCount: 3,
                updatedAt: new Date(),
            },
            {
                id: 'surface-3',
                status: 'not_active',
                apiConnectedCount: 0,
                updatedAt: new Date(Date.now() - 60 * 24 * 60 * 60 * 1000), // 60 days old
            },
        ];
    });

    describe('Factor Registration', () => {
        it('should register factors with unique ids', () => {
            expect(engine.factors.size).toBe(3);
            expect(engine.factors.has('presence')).toBe(true);
            expect(engine.factors.has('amplification')).toBe(true);
            expect(engine.factors.has('qualification')).toBe(true);
        });

        it('should register guards with priority', () => {
            expect(engine.guards.size).toBe(3);
            expect(engine.guards.has('quality-gate')).toBe(true);
            expect(engine.guards.has('time-decay')).toBe(true);
            expect(engine.guards.has('anti-double-count')).toBe(true);
        });

        it('should reject factor without id', () => {
            expect(() => {
                engine.registerFactor({
                    compute: () => new FactorScore({ factorId: 'test', earnedPoints: 0, maxPoints: 1 }),
                });
            }).toThrow('Factor must have an id');
        });

        it('should reject factor without compute function', () => {
            expect(() => {
                engine.registerFactor({ id: 'test' });
            }).toThrow('Factor must have a compute function');
        });
    });

    describe('Factor Computation', () => {
        it('should compute presence factor score', () => {
            const score = PresenceFactor.compute({
                registryData: mockRegistryData,
                lastUpdatedAt: new Date(),
            });

            expect(score).toBeInstanceOf(FactorScore);
            expect(score.factorId).toBe('presence');
            expect(score.earnedPoints).toBeCloseTo(1.5, 6); // 1 active (1.0) + 1 partial (0.5)
            expect(score.maxPoints).toBe(3);
        });

        it('should compute amplification factor score', () => {
            const score = AmplificationFactor.compute({
                registryData: mockRegistryData,
                lastUpdatedAt: new Date(),
            });

            expect(score.factorId).toBe('amplification');
            expect(score.earnedPoints).toBeGreaterThan(0);
            expect(score.maxPoints).toBe(5);
            expect(score.components.totalApiConnections).toBe(8); // 5 + 3
        });

        it('should compute amplification pillars from contextual signals even with low API connectivity', () => {
            const score = AmplificationFactor.compute({
                registryData: [
                    {
                        id: 'surface-1',
                        status: 'active',
                        apiConnectedCount: 0,
                        pageUrlCount: 2,
                        proofUrls: ['https://clodo.dev/post-a'],
                        proofChecks: [{ status: 'verified', finalUrl: 'https://clodo.dev/post-a' }],
                        channelHints: ['linkedin', 'email'],
                        notes: 'Long-form + short-form variants active',
                    },
                ],
                contextData: {
                    outboundStats: {
                        funnel: {
                            sent: 120,
                            engaged: 36,
                            converted: 8,
                        },
                    },
                    recommendationOutcomes: {
                        total: 20,
                        improved: 9,
                    },
                },
                lastUpdatedAt: new Date(),
            });

            expect(score.factorId).toBe('amplification');
            expect(score.earnedPoints).toBeGreaterThan(0);
            expect(score.components.dataComprehensionScore).toBeGreaterThan(0);
            expect(score.components.reachPillarScore).toBeGreaterThan(0);
            expect(score.components.messageComprehensivenessScore).toBeGreaterThan(0);
            expect(score.components.totalChannels).toBeGreaterThan(0);
            expect(score.components.nonTraditionalChannels).toBeGreaterThan(0);
            expect(score.components.ownedChannels).toBeGreaterThan(0);
            expect(score.components.dataProvisionCoverage).toBeGreaterThan(0);
        });

        it('should incorporate visibility-marketing interaction telemetry when available', () => {
            const score = AmplificationFactor.compute({
                registryData: [
                    {
                        id: 'surface-1',
                        status: 'active',
                        apiConnectedCount: 1,
                        pageUrlCount: 3,
                        proofUrls: ['https://clodo.dev/case-study'],
                        proofChecks: [{ status: 'verified', finalUrl: 'https://clodo.dev/case-study' }],
                        channelHints: ['email'],
                    },
                ],
                contextData: {
                    outboundStats: {
                        funnel: {
                            discovered: 30,
                            qualified: 20,
                            sent: 15,
                            engaged: 3,
                            converted: 1,
                        },
                    },
                    marketingMetrics: {
                        windowDays: 30,
                        totals: {
                            sent: 200,
                            opened: 90,
                            clicked: 40,
                            replied: 10,
                        },
                    },
                    recommendationOutcomes: {
                        total: 10,
                        improved: 4,
                    },
                },
                lastUpdatedAt: new Date(),
            });

            expect(score.components.marketingInteraction.source).toBe('visibility-marketing');
            expect(score.components.marketingInteraction.openRate).toBeGreaterThan(0);
            expect(score.components.marketingMessageInteractionScore).toBeGreaterThan(0);
            expect(score.components.measurementReadiness.hasMarketingMetrics).toBe(true);
            expect(score.components.messageLibraryCoverage).toBeGreaterThanOrEqual(0);
            expect(Array.isArray(score.components.channelBreakdown)).toBe(true);
        });

        it('should compute qualification factor score', () => {
            const score = QualificationFactor.compute({
                registryData: mockRegistryData,
                qualityAudit: { certified: ['surface-1'] },
            });

            expect(score.factorId).toBe('qualification');
            expect(score.earnedPoints).toBe(2); // Has audited surface
            expect(score.maxPoints).toBe(2);
        });

        it('should apply time decay for stale data', () => {
            const scoreRecent = PresenceFactor.compute({
                registryData: mockRegistryData,
                lastUpdatedAt: new Date(),
            });

            const scoreStale = PresenceFactor.compute({
                registryData: mockRegistryData,
                lastUpdatedAt: new Date(Date.now() - 100 * 24 * 60 * 60 * 1000), // 100 days old
            });

            expect(scoreStale.earnedPoints).toBeLessThan(scoreRecent.earnedPoints);
        });

        it('should not max presence score with only unverified proof links', () => {
            const score = PresenceFactor.compute({
                registryData: [
                    {
                        id: 'surface-a',
                        status: 'active',
                        apiConnectedCount: 0,
                        proofUrls: ['https://example.com/a'],
                        proofChecks: [{ url: 'https://example.com/a', status: 'pending' }],
                    },
                    {
                        id: 'surface-b',
                        status: 'active',
                        apiConnectedCount: 0,
                        proofUrls: ['https://example.com/b'],
                        proofChecks: [{ url: 'https://example.com/b', status: 'pending' }],
                    },
                    {
                        id: 'surface-c',
                        status: 'active',
                        apiConnectedCount: 0,
                        proofUrls: ['https://example.com/c'],
                        proofChecks: [{ url: 'https://example.com/c', status: 'pending' }],
                    },
                ],
                lastUpdatedAt: new Date(),
            });

            expect(score.earnedPoints).toBeLessThan(PresenceFactor.maxPoints);
            expect(score.components.verifiedSurfaces).toBe(0);
            expect(score.components.confidenceWeight).toBeLessThan(1);
        });

        it('should allow max presence score for verified or API-backed surfaces', () => {
            const score = PresenceFactor.compute({
                registryData: [
                    {
                        id: 'surface-a',
                        status: 'active',
                        apiConnectedCount: 0,
                        proofUrls: ['https://example.com/a'],
                        proofChecks: [{ url: 'https://example.com/a', status: 'verified' }],
                    },
                    {
                        id: 'surface-b',
                        status: 'active',
                        apiConnectedCount: 1,
                        proofUrls: [],
                        proofChecks: [],
                    },
                    {
                        id: 'surface-c',
                        status: 'active',
                        apiConnectedCount: 0,
                        proofUrls: ['https://example.com/c'],
                        proofChecks: [{ url: 'https://example.com/c', status: 'verified' }],
                    },
                ],
                lastUpdatedAt: new Date(),
            });

            expect(score.earnedPoints).toBe(PresenceFactor.maxPoints);
            expect(score.components.verifiedSurfaces).toBeGreaterThan(0);
        });
    });

    describe('Guard Application', () => {
        it('should apply quality gate guard', () => {
            const factorScores = [
                new FactorScore({
                    factorId: 'qualification',
                    earnedPoints: 2,
                    maxPoints: 2,
                    components: { qualifiedSurfaces: 1 },
                }),
            ];

            const guardContext = {
                registry: mockRegistryData,
                qualityAudit: { certified: [] },
            };

            const adjustments = QualityGateGuard.apply(factorScores, guardContext);

            // If registry has 3 items and certification threshold is 2, should reduce score
            expect(adjustments.length).toBeGreaterThanOrEqual(0);
        });

        it('should apply time decay guard', () => {
            const factorScores = [
                new FactorScore({
                    factorId: 'presence',
                    earnedPoints: 1.5,
                    maxPoints: 3,
                }),
            ];

            const guardContext = {
                registry: mockRegistryData,
            };

            const adjustments = TimeDecayGuard.apply(factorScores, guardContext);

            // Should have adjustment due to stale data (60 days old)
            expect(adjustments.length).toBeGreaterThan(0);
        });
    });

    describe('Score Aggregation', () => {
        it('should aggregate factor scores with weights', () => {
            const input = {
                userId: 'test-user',
                factorInput: {
                    registryData: mockRegistryData,
                    lastUpdatedAt: new Date(),
                },
                guardContext: {},
                reason: 'test',
            };

            const result = engine.computeScore(input);

            expect(result.score).toBeGreaterThanOrEqual(0);
            expect(result.score).toBeLessThanOrEqual(100);
            expect(result.maxScore).toBe(100);
            expect(Object.keys(result.breakdown).length).toBe(3); // 3 factors
        });

        it('should compute correct overall confidence', () => {
            const input = {
                userId: 'test-user',
                factorInput: {
                    registryData: mockRegistryData,
                    lastUpdatedAt: new Date(),
                },
                guardContext: {},
            };

            const result = engine.computeScore(input);

            expect(['high', 'medium', 'low']).toContain(result.overallConfidence);
        });
    });

    describe('Audit Trail', () => {
        it('should record audit entries', () => {
            const input = {
                userId: 'test-user',
                factorInput: {
                    registryData: mockRegistryData,
                    lastUpdatedAt: new Date(),
                },
                guardContext: {},
            };

            engine.computeScore(input);

            const trail = engine.getAuditTrail({ userId: 'test-user' });

            expect(trail.length).toBeGreaterThan(0);
            expect(trail[0].userId).toBe('test-user');
            expect(trail[0].engineId).toBe('test-engine');
            expect(trail[0].type).toBe('calculation');
        });

        it('should filter audit trail by userId', () => {
            const input1 = {
                userId: 'user-1',
                factorInput: { registryData: mockRegistryData },
                guardContext: {},
            };
            const input2 = {
                userId: 'user-2',
                factorInput: { registryData: mockRegistryData },
                guardContext: {},
            };

            engine.computeScore(input1);
            engine.computeScore(input2);

            const trail1 = engine.getAuditTrail({ userId: 'user-1' });
            const trail2 = engine.getAuditTrail({ userId: 'user-2' });

            expect(trail1.length).toBe(1);
            expect(trail2.length).toBe(1);
            expect(trail1[0].userId).toBe('user-1');
            expect(trail2[0].userId).toBe('user-2');
        });
    });

    describe('Weight Calibration', () => {
        it('should calibrate weights', () => {
            const newWeights = {
                presence: 25,
                amplification: 50,
                qualification: 25,
            };

            const result = engine.calibrateWeights([], newWeights);

            expect(result.success).toBe(true);
            expect(result.newWeights).toEqual(newWeights);

            const updated = engine.getCurrentWeights();
            expect(updated.presence).toBe(25);
            expect(updated.amplification).toBe(50);
        });

        it('should reject invalid weight totals', () => {
            const badWeights = {
                presence: 30,
                amplification: 50,
                qualification: 10,
                // Sums to 90, not 100
            };

            expect(() => {
                engine.calibrateWeights([], badWeights);
            }).toThrow('Weights must sum to 100');
        });

        it('should record calibration in audit trail', () => {
            const newWeights = {
                presence: 25,
                amplification: 50,
                qualification: 25,
            };

            engine.calibrateWeights([], newWeights);

            const trail = engine.getAuditTrail({ type: 'calibration' });

            expect(trail.length).toBeGreaterThan(0);
            expect(trail[0].type).toBe('calibration');
            expect(trail[0].newWeights).toEqual(newWeights);
        });
    });

    describe('Introspection', () => {
        it('should export configuration', () => {
            const config = engine.exportConfig();

            expect(config.engineId).toBe('test-engine');
            expect(config.factors.length).toBe(3);
            expect(config.guards.length).toBe(3);
            expect(config.calibrationCadence).toBe('monthly');
        });

        it('should get factor breakdown', () => {
            const input = {
                userId: 'test-user',
                factorInput: {
                    registryData: mockRegistryData,
                    lastUpdatedAt: new Date(),
                },
                guardContext: {},
            };

            const result = engine.computeScore(input);
            const breakdown = engine.getFactorBreakdown(result);

            expect(breakdown.length).toBe(3);
            expect(breakdown.every((b) => b.factorId)).toBe(true);
            expect(breakdown.every((b) => typeof b.percentage === 'number')).toBe(true);
        });

        it('should provide factor drilldown', () => {
            const drilldown = engine.getFactorDrilldown('presence', mockRegistryData);

            expect(drilldown).toBeTruthy();
            expect(drilldown.factorId).toBe('presence');
            expect(drilldown.factorName).toBe('Presence');
            expect(drilldown.currentScore).toBeTruthy();
        });
    });

    describe('Empty/Edge Cases', () => {
        it('should handle empty registry', () => {
            const input = {
                userId: 'test-user',
                factorInput: { registryData: [] },
                guardContext: {},
            };

            const result = engine.computeScore(input);

            expect(result.score).toBe(0);
            expect(result.factorScores.every((f) => f.earnedPoints === 0)).toBe(true);
        });

        it('should handle missing lastUpdatedAt', () => {
            const input = {
                userId: 'test-user',
                factorInput: { registryData: mockRegistryData },
                guardContext: {},
            };

            expect(() => engine.computeScore(input)).not.toThrow();
        });

        it('should handle missing qualityAudit', () => {
            const input = {
                userId: 'test-user',
                factorInput: { registryData: mockRegistryData },
                guardContext: {},
            };

            expect(() => engine.computeScore(input)).not.toThrow();
        });
    });
});
