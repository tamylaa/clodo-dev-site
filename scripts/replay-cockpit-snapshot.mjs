#!/usr/bin/env node

import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { computeCockpitData, renderCockpit } from '../src/visualization/cockpit/cockpit-renderer.mjs';

function usage() {
    console.log('Usage: node scripts/replay-cockpit-snapshot.mjs <snapshot.json> [--out-html <file>]');
}

const args = process.argv.slice(2);
if (args.length === 0) {
    usage();
    process.exit(1);
}

const inputPath = resolve(process.cwd(), args[0]);
const outIdx = args.indexOf('--out-html');
const outHtmlPath = outIdx >= 0 && args[outIdx + 1] ? resolve(process.cwd(), args[outIdx + 1]) : null;

const raw = readFileSync(inputPath, 'utf8');
const snapshot = JSON.parse(raw);

const analyticsData = snapshot.analyticsData || snapshot;
const computed = computeCockpitData(analyticsData);

const summary = {
    inputFile: inputPath,
    timestamp: new Date().toISOString(),
    health: computed.health,
    kpis: computed.kpis,
    hasDiagnosis: Boolean(computed.diagnosis),
    diagnosisTemplate: computed.diagnosis?.templateId || null,
    diagnosisSeverity: computed.diagnosis?.severity || null,
    rankedCount: Array.isArray(computed.ranked) ? computed.ranked.length : 0,
    aiSource: computed.payloadMeta?.families?.aiForecasts?.source || 'none',
    aiHasPredictions: Boolean(computed.aiForecasts?.predictions?.length),
    staleAi: Boolean(computed.aiResultMeta?.stale),
    payloadSchemaVersion: computed.payloadMeta?.schemaVersion || null,
};

console.log(JSON.stringify(summary, null, 2));

if (outHtmlPath) {
    const html = renderCockpit(analyticsData, computed);
    writeFileSync(outHtmlPath, html, 'utf8');
    console.log(`Wrote replay HTML to ${outHtmlPath}`);
}
