#!/usr/bin/env node

import { readFileSync } from 'node:fs';

const FILE_PATH = process.env.PAYLOAD_PROBE_FILE || 'probe-cockpit.html';

const VIEW_BUDGETS = {
    'view-pulse': Number(process.env.MAX_VIEW_PULSE_BYTES || 120000),
    'view-action': Number(process.env.MAX_VIEW_ACTION_BYTES || 120000),
    'view-explore': Number(process.env.MAX_VIEW_EXPLORE_BYTES || 800000),
    'view-ai': Number(process.env.MAX_VIEW_AI_BYTES || 250000),
    'view-growth': Number(process.env.MAX_VIEW_GROWTH_BYTES || 800000),
    'view-agent': Number(process.env.MAX_VIEW_AGENT_BYTES || 200000),
};

function fail(message) {
    console.error(`ERROR: ${message}`);
    process.exit(1);
}

function extractViewBlock(html, id) {
    const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(
        `<(?<tag>main|section)\\b[^>]*\\bid=["']${escaped}["'][^>]*>[\\s\\S]*?<\\/\\k<tag>>`,
        'i'
    );
    const match = html.match(re);
    return match ? match[0] : null;
}

let html;
try {
    html = readFileSync(FILE_PATH, 'utf8');
} catch {
    fail(`Could not read ${FILE_PATH}. Set PAYLOAD_PROBE_FILE or generate the probe first.`);
}

const results = [];
let hasFailures = false;

console.log('Cockpit per-view budget report');
console.log(`- file: ${FILE_PATH}`);

for (const [viewId, maxBytes] of Object.entries(VIEW_BUDGETS)) {
    const block = extractViewBlock(html, viewId);
    if (!block) {
        results.push({ viewId, found: false, bytes: 0, maxBytes, status: 'missing' });
        continue;
    }

    const bytes = Buffer.byteLength(block, 'utf8');
    const status = bytes > maxBytes ? 'overflow' : 'ok';
    if (status === 'overflow') {
        hasFailures = true;
    }

    results.push({ viewId, found: true, bytes, maxBytes, status });
}

for (const row of results) {
    if (!row.found) {
        console.log(`- ${row.viewId}: missing (skipped)`);
        continue;
    }
    console.log(`- ${row.viewId}: ${row.bytes}/${row.maxBytes} (${row.status})`);
}

if (hasFailures) {
    fail('One or more cockpit view blocks exceed budget.');
}

console.log('Cockpit per-view budget gate passed.');
