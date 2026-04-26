#!/usr/bin/env node

import { readFileSync } from 'node:fs';
import { gzipSync, brotliCompressSync, constants as zlibConstants } from 'node:zlib';

const FILE_PATH = process.env.PAYLOAD_PROBE_FILE || 'probe-cockpit.html';
const MAX_HTML_BYTES = Number(process.env.MAX_COCKPIT_HTML_BYTES || 1700000);
const MAX_INLINE_JSON_BYTES = Number(process.env.MAX_COCKPIT_INLINE_JSON_BYTES || 750000);
const MAX_KEY_CONSOLIDATED_DATA_BYTES = Number(
    process.env.MAX_KEY_CONSOLIDATED_DATA_BYTES || 650000
);
const MAX_KEY_RANKED_BYTES = Number(process.env.MAX_KEY_RANKED_BYTES || 70000);
const MAX_KEY_OPPORTUNITIES_BYTES = Number(process.env.MAX_KEY_OPPORTUNITIES_BYTES || 30000);
const MAX_KEY_SCATTER_BYTES = Number(process.env.MAX_KEY_SCATTER_BYTES || 25000);
const MAX_KEY_SPARKLINES_BYTES = Number(process.env.MAX_KEY_SPARKLINES_BYTES || 12000);

const TOP_LEVEL_KEY_BUDGETS = {
    consolidatedData: MAX_KEY_CONSOLIDATED_DATA_BYTES,
    ranked: MAX_KEY_RANKED_BYTES,
    opportunities: MAX_KEY_OPPORTUNITIES_BYTES,
    scatter: MAX_KEY_SCATTER_BYTES,
    sparklines: MAX_KEY_SPARKLINES_BYTES,
};

function fail(message) {
    console.error(`ERROR: ${message}`);
    process.exit(1);
}

function extractInlineCockpitJson(html) {
    const marker = 'window.__cockpitData';
    const idx = html.indexOf(marker);
    if (idx < 0) {
        return null;
    }

    const eq = html.indexOf('=', idx);
    const scriptEnd = html.indexOf('</script>', eq);
    if (eq < 0 || scriptEnd < 0 || scriptEnd <= eq) {
        return null;
    }

    const raw = html.slice(eq + 1, scriptEnd).trim().replace(/;\s*$/, '');
    return raw || null;
}

let html;
try {
    html = readFileSync(FILE_PATH, 'utf8');
} catch (error) {
    fail(`Could not read ${FILE_PATH}. Set PAYLOAD_PROBE_FILE or generate the probe first.`);
}

const htmlBytes = Buffer.byteLength(html, 'utf8');
const gzipBytes = gzipSync(Buffer.from(html), { level: 9 }).length;
const brotliBytes = brotliCompressSync(Buffer.from(html), {
    params: {
        [zlibConstants.BROTLI_PARAM_QUALITY]: 11,
    },
}).length;

const inlineJsonRaw = extractInlineCockpitJson(html);
const inlineJsonBytes = inlineJsonRaw ? Buffer.byteLength(inlineJsonRaw, 'utf8') : 0;

let topLevel = [];
let topLevelMap = {};
if (inlineJsonRaw) {
    try {
        const parsed = JSON.parse(inlineJsonRaw);
        topLevelMap = Object.fromEntries(
            Object.entries(parsed).map(([key, value]) => [key, Buffer.byteLength(JSON.stringify(value), 'utf8')])
        );
        topLevel = Object.entries(parsed)
            .map(([key, value]) => ({ key, bytes: Buffer.byteLength(JSON.stringify(value), 'utf8') }))
            .sort((a, b) => b.bytes - a.bytes)
            .slice(0, 10);
    } catch {
        // Keep gate focused on transfer-size budgets only.
    }
}

console.log('Cockpit payload budget report');
console.log(`- file: ${FILE_PATH}`);
console.log(`- htmlBytes: ${htmlBytes}`);
console.log(`- inlineCockpitJsonBytes: ${inlineJsonBytes}`);
console.log(`- gzipBytes: ${gzipBytes}`);
console.log(`- brotliBytes: ${brotliBytes}`);
console.log(`- maxHtmlBytes: ${MAX_HTML_BYTES}`);
console.log(`- maxInlineJsonBytes: ${MAX_INLINE_JSON_BYTES}`);
console.log('- topLevelBudgets:');
for (const [key, maxBytes] of Object.entries(TOP_LEVEL_KEY_BUDGETS)) {
    console.log(`  - ${key}: ${maxBytes}`);
}

if (topLevel.length) {
    console.log('- topLevelLargestKeys:');
    for (const item of topLevel) {
        console.log(`  - ${item.key}: ${item.bytes}`);
    }
}

if (htmlBytes > MAX_HTML_BYTES) {
    fail(`HTML payload ${htmlBytes} exceeds budget ${MAX_HTML_BYTES}`);
}

if (inlineJsonBytes > MAX_INLINE_JSON_BYTES) {
    fail(`Inline JSON payload ${inlineJsonBytes} exceeds budget ${MAX_INLINE_JSON_BYTES}`);
}

for (const [key, maxBytes] of Object.entries(TOP_LEVEL_KEY_BUDGETS)) {
    const bytes = topLevelMap[key];
    if (typeof bytes === 'number' && bytes > maxBytes) {
        fail(`Top-level payload key ${key} size ${bytes} exceeds budget ${maxBytes}`);
    }
}

console.log('Cockpit payload budget gate passed.');
