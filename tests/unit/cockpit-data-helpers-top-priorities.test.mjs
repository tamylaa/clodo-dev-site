/**
 * Unit tests for buildClientDataJSON top priorities limiting
 * Tests the new TOP_PRIORITIES_COUNT configuration
 */

import { describe, it, expect } from 'vitest';
import { buildClientDataJSON } from '../../src/visualization/cockpit/utils/data-helpers.mjs';
import { COCKPIT_CACHE } from '../../src/config/cockpit-cache-constants.mjs';

describe('buildClientDataJSON - Top Priorities Limiting', () => {
    const createMockRecommendation = (id, severity = 'medium') => ({
        id: `rec-${id}`,
        type: 'insight',
        title: `Recommendation ${id}`,
        why: `Reason ${id}`,
        severity,
        rank: id,
        effort: 'medium',
        effortTime: '2-4 hours',
        pageCount: 1,
        pageDetails: [],
        status: 'generated',
        actions: [],
        evidence: {},
        estimatedImpact: { clicks: 10 },
    });

    const createMockData = (recommendationCount = 10) => ({
        ranked: Array.from({ length: recommendationCount }, (_, i) =>
            createMockRecommendation(i + 1)
        ),
        kpis: {
            totalClicks: 1000,
            totalImpressions: 10000,
            avgPosition: 15,
            ctr: 10,
        },
        agentQueue: [],
    });

    it('should limit to TOP_PRIORITIES_COUNT by default', () => {
        const mockData = createMockData(20);
        const jsonString = buildClientDataJSON(mockData);
        const result = JSON.parse(jsonString);

        expect(result.ranked).toHaveLength(COCKPIT_CACHE.TOP_PRIORITIES_COUNT);
        expect(result.rankedTotal).toBe(20);
    });

    it('should return all recommendations when includeAllRecommendations is true', () => {
        const mockData = createMockData(20);
        const jsonString = buildClientDataJSON(mockData, { includeAllRecommendations: true });
        const result = JSON.parse(jsonString);

        expect(result.ranked).toHaveLength(20);
        expect(result.rankedTotal).toBe(20);
    });

    it('should include severity metadata', () => {
        const mockData = createMockData(10);
        mockData.ranked[0].severity = 'critical';
        mockData.ranked[1].severity = 'critical';
        mockData.ranked[2].severity = 'high';
        mockData.ranked[3].severity = 'high';
        mockData.ranked[4].severity = 'high';

        const jsonString = buildClientDataJSON(mockData);
        const result = JSON.parse(jsonString);

        expect(result.rankedBySeverity).toBeDefined();
        expect(result.rankedBySeverity.critical).toBe(2);
        expect(result.rankedBySeverity.high).toBe(3);
    });

    it('should preserve all required fields in limited output', () => {
        const mockData = createMockData(10);
        const jsonString = buildClientDataJSON(mockData);
        const result = JSON.parse(jsonString);

        const firstRec = result.ranked[0];
        expect(firstRec).toHaveProperty('id');
        expect(firstRec).toHaveProperty('title');
        expect(firstRec).toHaveProperty('severity');
        expect(firstRec).toHaveProperty('rank');
        expect(firstRec).toHaveProperty('effort');
        expect(firstRec).toHaveProperty('effortTime');
        expect(firstRec).toHaveProperty('pageCount');
    });

    it('should handle fewer recommendations than TOP_PRIORITIES_COUNT', () => {
        const mockData = createMockData(3);
        const jsonString = buildClientDataJSON(mockData);
        const result = JSON.parse(jsonString);

        expect(result.ranked).toHaveLength(3);
        expect(result.rankedTotal).toBe(3);
    });

    it('should handle empty recommendations array', () => {
        const mockData = createMockData(0);
        const jsonString = buildClientDataJSON(mockData);
        const result = JSON.parse(jsonString);

        expect(result.ranked).toHaveLength(0);
        expect(result.rankedTotal).toBe(0);
        expect(result.rankedBySeverity.critical).toBe(0);
    });

    it('should maintain order when limiting', () => {
        const mockData = createMockData(10);
        const jsonString = buildClientDataJSON(mockData);
        const result = JSON.parse(jsonString);

        expect(result.ranked[0].id).toBe('rec-1');
        expect(result.ranked[COCKPIT_CACHE.TOP_PRIORITIES_COUNT - 1].id).toBe(
            `rec-${COCKPIT_CACHE.TOP_PRIORITIES_COUNT}`
        );
    });

    it('should not mutate original data array', () => {
        const mockData = createMockData(10);
        const originalLength = mockData.ranked.length;
        const originalFirstId = mockData.ranked[0].id;

        buildClientDataJSON(mockData);

        expect(mockData.ranked).toHaveLength(originalLength);
        expect(mockData.ranked[0].id).toBe(originalFirstId);
    });

    it('should calculate severity counts from full array, not limited subset', () => {
        const mockData = createMockData(20);
        // Set severities beyond the top 5
        mockData.ranked[10].severity = 'critical';
        mockData.ranked[11].severity = 'critical';
        mockData.ranked[15].severity = 'high';

        const jsonString = buildClientDataJSON(mockData);
        const result = JSON.parse(jsonString);

        // Metadata should reflect full array, not just the top 5 returned
        expect(result.rankedBySeverity.critical).toBe(2);
        expect(result.rankedBySeverity.high).toBe(1);
    });

    it('should support backward compatibility via options parameter', () => {
        const mockData = createMockData(15);

        // Old behavior (new default): top 5
        const jsonLimited = buildClientDataJSON(mockData);
        const limited = JSON.parse(jsonLimited);
        expect(limited.ranked).toHaveLength(COCKPIT_CACHE.TOP_PRIORITIES_COUNT);

        // Explicit opt-in: all recommendations
        const jsonFull = buildClientDataJSON(mockData, { includeAllRecommendations: true });
        const full = JSON.parse(jsonFull);
        expect(full.ranked).toHaveLength(15);

        // Explicit opt-out: top 5
        const jsonExplicitLimited = buildClientDataJSON(mockData, {
            includeAllRecommendations: false,
        });
        const explicitLimited = JSON.parse(jsonExplicitLimited);
        expect(explicitLimited.ranked).toHaveLength(COCKPIT_CACHE.TOP_PRIORITIES_COUNT);
    });
});
