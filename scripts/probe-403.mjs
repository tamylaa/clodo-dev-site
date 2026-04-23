#!/usr/bin/env node
/**
 * Read-only diagnostic: open /cockpit?admin=1 with the e2e storageState
 * cookie and log every non-2xx response + failed request, then switch
 * through each tab to catch lazy-loaded endpoints.
 *
 * Usage:
 *   node scripts/probe-403.mjs
 */

import { chromium } from '@playwright/test';
import fs from 'fs';

const BASE = 'https://visibility.clodo.dev';
const STORAGE = 'tests/e2e/storageState.json';
const OUT = 'probe-403.log';

const storage = JSON.parse(fs.readFileSync(STORAGE, 'utf8'));
const log = [];

function record(entry) {
    log.push(entry);
    console.log(entry);
}

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ storageState: storage });
const page = await ctx.newPage();

page.on('response', async (resp) => {
    const status = resp.status();
    if (status >= 400) {
        const url = resp.url();
        let body = '';
        try { body = (await resp.text()).slice(0, 300); } catch { body = '<no body>'; }
        record(`[RESP ${status}] ${resp.request().method()} ${url}\n           body: ${body.replace(/\s+/g, ' ').slice(0, 200)}`);
    }
});
page.on('requestfailed', (req) => {
    record(`[FAIL] ${req.method()} ${req.url()} — ${req.failure()?.errorText || 'unknown'}`);
});
page.on('pageerror', (err) => record(`[PAGEERROR] ${err.message}`));
page.on('console', (msg) => {
    if (msg.type() === 'error') record(`[CONSOLE.ERROR] ${msg.text()}`);
});

record(`=== probe started ${new Date().toISOString()} ===`);
record(`--- goto ${BASE}/cockpit?admin=1 ---`);
try {
    await page.goto(`${BASE}/cockpit?admin=1`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => { });
} catch (e) { record(`[GOTO ERROR] ${e.message}`); }

for (const view of ['action', 'explore', 'pulse']) {
    record(`--- switch to ${view} ---`);
    try {
        await page.evaluate((v) => {
            const btn = document.querySelector(`.nav-tab[data-view="${v}"]`);
            if (btn) btn.click();
        }, view);
        await page.waitForTimeout(1500);
    } catch (e) { record(`[SWITCH ${view} ERROR] ${e.message}`); }
}

record(`=== probe complete ===`);
fs.writeFileSync(OUT, log.join('\n'), 'utf8');
console.log(`\nSaved ${OUT} (${log.length} entries)`);

await browser.close();
