#!/usr/bin/env node

import fs from 'fs';
import path from 'path';
import { chromium, devices } from '@playwright/test';

const args = new Map();
for (const arg of process.argv.slice(2)) {
    if (!arg.startsWith('--')) {
        continue;
    }
    const eqIndex = arg.indexOf('=');
    if (eqIndex === -1) {
        args.set(arg.slice(2), 'true');
    } else {
        args.set(arg.slice(2, eqIndex), arg.slice(eqIndex + 1));
    }
}

const baseUrl = args.get('base-url') || process.env.BASE_URL || 'https://visibility.clodo.dev';
const storageStatePath = args.get('storage') || process.env.STORAGE_STATE || 'tests/e2e/storageState.json';
const writeOutput = args.get('write-output') === 'true';

function hasStorageState() {
    return fs.existsSync(storageStatePath);
}

async function pageHasCockpitData(page) {
    return page.evaluate(() => {
        const data = window.__cockpitData;
        if (!data || typeof data !== 'object') {
            return false;
        }
        return Boolean(data.kpis || data.meta || data.kpiTrend);
    });
}

async function loadCockpitEntry(page, preferredPath = '/my') {
    const candidates = [preferredPath, '/cockpit'];
    for (const candidate of candidates) {
        await page.goto(baseUrl + candidate, { waitUntil: 'domcontentloaded', timeout: 15000 });
        await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => { });
        if (await pageHasCockpitData(page)) {
            return candidate;
        }
    }
    return null;
}

async function runMobileQa() {
    const browser = await chromium.launch({ headless: true });
    const result = {
        entryPath: null,
        hasCockpitData: false,
        tabChecks: [],
        overflowItems: [],
        consoleErrors: [],
    };

    try {
        const contextOptions = {
            ...devices['Pixel 7'],
        };
        if (hasStorageState()) {
            contextOptions.storageState = storageStatePath;
        }
        const context = await browser.newContext(contextOptions);
        const page = await context.newPage();

        page.on('pageerror', (error) => {
            result.consoleErrors.push(String(error?.message || error));
        });
        page.on('console', (message) => {
            if (message.type() === 'error') {
                result.consoleErrors.push(message.text());
            }
        });

        result.entryPath = await loadCockpitEntry(page);
        result.hasCockpitData = Boolean(result.entryPath);

        if (result.hasCockpitData) {
            const tabs = ['pulse', 'action', 'explore', 'ai'];
            for (const view of tabs) {
                const tab = page.locator(`.nav-tab[data-view="${view}"]`).first();
                const tabVisible = await tab.isVisible().catch(() => false);
                if (tabVisible) {
                    await tab.click({ timeout: 5000 }).catch(() => { });
                } else {
                    await page.evaluate((targetView) => {
                        if (typeof window.switchViewWithContext === 'function') {
                            window.switchViewWithContext(targetView);
                            return;
                        }
                        if (typeof window.switchView === 'function') {
                            window.switchView(targetView);
                        }
                    }, view);
                }
                await page.waitForTimeout(500);
                result.tabChecks.push({
                    view,
                    selected: await tab.getAttribute('aria-selected'),
                    panelHidden: await page.locator(`#view-${view}`).getAttribute('aria-hidden'),
                });
            }

            const openedOverflow = await page.evaluate(() => {
                const button = document.querySelector('button[aria-label="More actions"]');
                if (!button) {
                    return false;
                }
                button.click();
                return true;
            });
            if (openedOverflow) {
                await page.waitForTimeout(300);
                result.overflowItems = await page.locator('#overflow-menu .overflow-item').allTextContents();
            }
        }

        await context.close();
    } finally {
        await browser.close();
    }

    return result;
}

async function runTimingCapture() {
    const browser = await chromium.launch({ headless: true });
    const result = {
        entryPath: null,
        hasCockpitData: false,
        domContentLoadedMs: null,
        timeToCockpitDataMs: null,
        observedLoadingInterstitial: false,
        finalTitle: null,
    };

    try {
        const contextOptions = { viewport: { width: 1440, height: 900 } };
        if (hasStorageState()) {
            contextOptions.storageState = storageStatePath;
        }
        const context = await browser.newContext(contextOptions);
        const page = await context.newPage();
        const startedAt = Date.now();

        result.entryPath = await loadCockpitEntry(page, '/my');
        result.hasCockpitData = Boolean(result.entryPath);

        if (result.hasCockpitData) {
            const dcl = await page.evaluate(() => {
                const entries = performance.getEntriesByType('navigation');
                return entries.length ? entries[0].domContentLoadedEventEnd : null;
            });
            result.domContentLoadedMs = dcl == null ? null : Math.round(dcl);

            let readyAt = null;
            for (let attempt = 0; attempt < 150; attempt += 1) {
                if (await pageHasCockpitData(page)) {
                    readyAt = Date.now();
                    break;
                }
                await page.waitForTimeout(100);
            }

            result.timeToCockpitDataMs = readyAt == null ? null : readyAt - startedAt;
            result.observedLoadingInterstitial = await page.evaluate(() => {
                const text = document.body?.innerText || '';
                return /preparing your dashboard|search console data|pulling your Search Console/i.test(text);
            });
            result.finalTitle = await page.title();
        }

        await context.close();
    } finally {
        await browser.close();
    }

    return result;
}

async function fetchAuditScenario(scenario) {
    const response = await fetch(baseUrl + scenario.path, {
        method: scenario.method,
        headers: scenario.headers,
        body: scenario.body,
    });
    const text = await response.text();
    return {
        name: scenario.name,
        status: response.status,
        contentType: response.headers.get('content-type'),
        containsExpectedText: text.includes(scenario.expectedText),
        expectedText: scenario.expectedText,
    };
}

async function runAuditMatrix() {
    const scenarios = [
        {
            name: 'api_invalid_protocol',
            method: 'GET',
            path: '/api/audit?url=ftp://example.com/file',
            headers: {},
            body: undefined,
            expectedText: 'Only HTTP and HTTPS URLs are supported.',
        },
        {
            name: 'api_private_ip',
            method: 'GET',
            path: '/api/audit?url=http://127.0.0.1',
            headers: {},
            body: undefined,
            expectedText: 'Cannot audit internal or private network addresses.',
        },
        {
            name: 'api_internal_suffix',
            method: 'GET',
            path: '/api/audit?url=http://printer.local/status',
            headers: {},
            body: undefined,
            expectedText: 'Cannot audit internal or private network addresses.',
        },
        {
            name: 'html_single_label',
            method: 'POST',
            path: '/audit',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ url: 'http://intranet/dashboard' }),
            expectedText: 'Invalid URL format. Please enter a valid website address.',
        },
        {
            name: 'html_private_host',
            method: 'POST',
            path: '/audit',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({ url: 'http://localhost/admin' }),
            expectedText: 'Cannot audit internal or private network addresses.',
        },
    ];

    const results = [];
    for (const scenario of scenarios) {
        results.push(await fetchAuditScenario(scenario));
    }
    return results;
}

const output = {
    baseUrl,
    storageStatePresent: hasStorageState(),
    mobileQa: await runMobileQa(),
    timingCapture: await runTimingCapture(),
    auditMatrix: await runAuditMatrix(),
};

if (writeOutput) {
    const fileName = `product-hunt-smoke.${Date.now()}.json`;
    fs.writeFileSync(path.resolve(fileName), JSON.stringify(output, null, 2));
    output.outputFile = fileName;
}

console.log(JSON.stringify(output, null, 2));