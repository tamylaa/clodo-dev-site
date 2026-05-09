// @ts-check
/**
 * Playwright global setup — ensures tests/e2e/storageState.json carries a
 * live production session before any e2e spec runs.
 *
 * Flow:
 *   1. If storageState.json exists and its __session cookie probes an
 *      authenticated settings surface, keep it.
 *   2. Otherwise, invoke scripts/playwright/save-storage.mjs to mint a fresh
 *      session in KV and rewrite storageState.json.
 *
 * Configuration:
 *   E2E_TEST_EMAIL    — required when regeneration is needed (no default, so
 *                       CI must declare it explicitly; falls back to EMAIL).
 *   BASE_URL          — default https://visibility.clodo.dev
 *   STORAGE_STATE     — override storageState path
 *   E2E_SESSION_PROBE_PATH — authenticated HTML page to probe; defaults to /my/settings
 *   E2E_SKIP_SESSION_REFRESH=1 — skip both probe and regeneration (for offline
 *                       dev runs that already have a trusted state file).
 *   E2E_FORCE_SESSION_REFRESH=1 — always regenerate, even if probe passes.
 */

import { execSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const configDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(configDir, '../..');

const BASE_URL = (process.env.BASE_URL || 'https://visibility.clodo.dev').replace(/\/$/, '');
const STORAGE_STATE = process.env.STORAGE_STATE || path.join(configDir, 'storageState.json');
const PROBE_PATH = process.env.E2E_SESSION_PROBE_PATH || '/my/settings';

function log(msg) {
    process.stdout.write(`[e2e:global-setup] ${msg}\n`);
}
function warn(msg) {
    process.stderr.write(`[e2e:global-setup] ${msg}\n`);
}

function readSessionId(storagePath) {
    try {
        const raw = fs.readFileSync(storagePath, 'utf8');
        const parsed = JSON.parse(raw);
        const cookie = (parsed?.cookies || []).find(
            (c) => c && c.name === '__session' && typeof c.value === 'string'
        );
        return cookie?.value || null;
    } catch {
        return null;
    }
}

async function probeSession(sessionId) {
    const url = `${BASE_URL}${PROBE_PATH}`;
    try {
        const res = await fetch(url, {
            method: 'GET',
            headers: {
                Cookie: `__session=${sessionId}`,
                Referer: `${BASE_URL}/cockpit?admin=1`,
                'User-Agent': 'e2e-global-setup',
                Accept: 'text/html',
            },
            redirect: 'manual',
        });
        const html = await res.text();
        const hasSettingsTitle = /<title>\s*Settings\b/i.test(html);
        const hasSettingsSurface =
            html.includes('id="outbound-card"') ||
            html.includes('/my/outbound/summary') ||
            html.includes('tenantSiteId');
        return {
            ok: res.status >= 200 && res.status < 300 && (hasSettingsTitle || hasSettingsSurface),
            status: res.status,
        };
    } catch (err) {
        return { ok: false, status: 0, error: err?.message || String(err) };
    }
}

function regenerate(email) {
    const script = path.join(repoRoot, 'scripts', 'playwright', 'save-storage.mjs');
    if (!fs.existsSync(script)) {
        throw new Error(`save-storage.mjs not found at ${script}`);
    }
    log(`regenerating storageState for ${email} via ${path.relative(repoRoot, script)}`);
    execSync(`node "${script}" --email "${email}"`, {
        stdio: 'inherit',
        cwd: repoRoot,
        env: {
            ...process.env,
            EMAIL: email,
            STORAGE: STORAGE_STATE,
            BASE_URL,
        },
    });
}

export default async function globalSetup() {
    if (process.env.E2E_SKIP_SESSION_REFRESH === '1') {
        log('E2E_SKIP_SESSION_REFRESH=1 — skipping session validation');
        return;
    }

    const force = process.env.E2E_FORCE_SESSION_REFRESH === '1';
    const existing = fs.existsSync(STORAGE_STATE) ? readSessionId(STORAGE_STATE) : null;

    if (!force && existing) {
        const { ok, status } = await probeSession(existing);
        if (ok) {
            log(`session ${existing.slice(0, 8)}… valid (GET ${PROBE_PATH} → ${status})`);
            return;
        }
        warn(`session probe failed (GET ${PROBE_PATH} → ${status}); regenerating`);
    } else if (force) {
        log('E2E_FORCE_SESSION_REFRESH=1 — regenerating unconditionally');
    } else {
        warn(`no storageState at ${STORAGE_STATE} — regenerating`);
    }

    const email = process.env.E2E_TEST_EMAIL || process.env.EMAIL;
    if (!email) {
        throw new Error(
            'E2E_TEST_EMAIL (or EMAIL) must be set to regenerate an e2e session. ' +
            'Set it in your shell/CI or pass E2E_SKIP_SESSION_REFRESH=1 to bypass.'
        );
    }

    regenerate(email);

    const refreshed = readSessionId(STORAGE_STATE);
    if (!refreshed) {
        throw new Error(`regeneration completed but no __session cookie found in ${STORAGE_STATE}`);
    }
    const { ok, status } = await probeSession(refreshed);
    if (!ok) {
        throw new Error(
            `regenerated session still failing probe GET ${PROBE_PATH} → ${status}. ` +
            'Check that KV_SESSIONS namespace id in config/wrangler.toml matches production ' +
            'and that wrangler has credentials for `kv key put --remote`.'
        );
    }
    log(`regenerated session ${refreshed.slice(0, 8)}… verified (GET ${PROBE_PATH} → ${status})`);
}
