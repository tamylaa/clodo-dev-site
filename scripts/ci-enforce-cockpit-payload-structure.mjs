#!/usr/bin/env node

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildClientDataJSON } from '../src/visualization/cockpit/utils/data-helpers.mjs';

const BASELINE_PATH = resolve(process.cwd(), 'scripts/baselines/cockpit-payload-structure.json');
const UPDATE_MODE = process.argv.includes('--update');

function makeFixture() {
    return {
        ranked: [
            {
                id: 'rec-1',
                type: 'seo',
                title: 'Improve title tags',
                why: 'Low CTR on key pages',
                severity: 'high',
                rank: 1,
                effort: 'low',
                effortTime: '20min',
                pageCount: 2,
                pageDetails: [{ url: '/a' }],
                status: 'generated',
                actions: ['Update title'],
                evidence: 'CTR 1.2%',
                estimatedImpact: 'medium',
                category: 'content',
            },
        ],
        scatterData: { points: [] },
        geoData: { rows: [] },
        sparklineData: { sparklines: [] },
        health: { score: 70 },
        kpis: { clicks: 100, impressions: 1000, ctr: 3.2, position: 12.5 },
        meta: { siteDomain: 'example.com' },
        siteStats: { totalPages: 12 },
        keywordTrends: { improving: 3 },
        contentRewrites: [{ url: '/a', title: 'New title' }],
        aiForecasts: { predictions: [] },
        kpiTrend: { days: [] },
        actionEvents: [{ type: 'complete' }],
        diagnosis: { severity: 'warn' },
        consolidatedData: { summary: { totalClicks: 100 }, metadata: { lagDays: 2 } },
        opportunities: { pages: [{ id: 'opp-1', title: 'Opportunity', url: '/a', score: 5 }] },
        authContext: { isAuthenticated: true },
        payloadMeta: { schemaVersion: 'snapshot-v1' },
    };
}

function shapeOf(value) {
    if (Array.isArray(value)) {
        if (value.length === 0) {
            return { type: 'array', itemShape: null };
        }
        return { type: 'array', itemShape: shapeOf(value[0]) };
    }

    if (value === null) {
        return { type: 'null' };
    }

    if (typeof value === 'object') {
        const keys = Object.keys(value).sort();
        const fields = {};
        for (const key of keys) {
            fields[key] = shapeOf(value[key]);
        }
        return { type: 'object', keys, fields };
    }

    return { type: typeof value };
}

function fail(message) {
    console.error(`[payload-structure] ${message}`);
    process.exit(1);
}

const payload = JSON.parse(buildClientDataJSON(makeFixture(), { includeAllRecommendations: true }));
const currentShape = {
    generatedAt: new Date().toISOString(),
    shape: shapeOf(payload),
};

if (!existsSync(BASELINE_PATH) || UPDATE_MODE) {
    writeFileSync(BASELINE_PATH, JSON.stringify(currentShape, null, 2), 'utf8');
    console.log(`[payload-structure] baseline ${existsSync(BASELINE_PATH) ? 'updated' : 'created'} at ${BASELINE_PATH}`);
    process.exit(0);
}

const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'));
const baselineShape = JSON.stringify(baseline.shape);
const currentShapeJson = JSON.stringify(currentShape.shape);

if (baselineShape !== currentShapeJson) {
    fail(
        `shape drift detected. Run \"npm run ci:cockpit:payload-structure -- --update\" to accept intentional changes.`
    );
}

console.log('[payload-structure] shape matches baseline.');
