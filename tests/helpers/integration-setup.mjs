import { Buffer } from 'node:buffer';
import { Miniflare } from 'miniflare';

const TEST_WORKER_SCRIPT = `
export default {
  async fetch() {
    return new Response('ok');
  },
};
`;

const AUTOMATION_POLICY_SQL = `
CREATE TABLE IF NOT EXISTS automation_policies (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL UNIQUE,
  enabled INTEGER NOT NULL DEFAULT 1,
  timezone TEXT NOT NULL DEFAULT 'UTC',
  quiet_hours_start INTEGER,
  quiet_hours_end INTEGER,
  cooldown_minutes INTEGER NOT NULL DEFAULT 0,
  max_actions_per_day INTEGER,
  manual_pause_until INTEGER,
  manual_pause_reason TEXT,
  created_by TEXT,
  updated_by TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK (enabled IN (0, 1)),
  CHECK (quiet_hours_start IS NULL OR (quiet_hours_start >= 0 AND quiet_hours_start <= 23)),
  CHECK (quiet_hours_end IS NULL OR (quiet_hours_end >= 0 AND quiet_hours_end <= 23)),
  CHECK ((quiet_hours_start IS NULL AND quiet_hours_end IS NULL) OR (quiet_hours_start IS NOT NULL AND quiet_hours_end IS NOT NULL)),
  CHECK (cooldown_minutes >= 0),
  CHECK (max_actions_per_day IS NULL OR max_actions_per_day > 0),
  CHECK (manual_pause_until IS NULL OR manual_pause_until > 0)
);

CREATE TABLE IF NOT EXISTS policy_decisions (
  id TEXT PRIMARY KEY,
  site_id TEXT NOT NULL,
  policy_id TEXT,
  workflow TEXT NOT NULL,
  action_type TEXT NOT NULL,
  allowed INTEGER NOT NULL,
  reason TEXT NOT NULL,
  details_json TEXT,
  decision_date TEXT NOT NULL,
  decided_at INTEGER NOT NULL,
  CHECK (allowed IN (0, 1)),
  FOREIGN KEY (policy_id) REFERENCES automation_policies(id) ON DELETE SET NULL
);
`;

function createInMemoryKV(initialEntries = []) {
    const store = new Map(initialEntries);

    return {
        _store: store,
        async get(key, type) {
            const value = store.get(key);
            if (value === undefined) {
                return null;
            }
            if (type === 'json') {
                if (typeof value === 'string') {
                    try {
                        return JSON.parse(value);
                    } catch {
                        return null;
                    }
                }
                return value;
            }
            return value;
        },
        async put(key, value) {
            if (typeof value === 'string') {
                store.set(key, value);
            } else {
                store.set(key, JSON.stringify(value));
            }
        },
        async delete(key) {
            store.delete(key);
        },
        async list({ prefix = '', limit } = {}) {
            const keys = [];
            for (const key of store.keys()) {
                if (!prefix || key.startsWith(prefix)) {
                    keys.push({ name: key });
                    if (limit && keys.length >= limit) {
                        break;
                    }
                }
            }
            return { keys };
        },
    };
}

function buildRequest(url, { method = 'GET', headers = {}, body } = {}) {
    const requestHeaders = new Headers(headers);
    const init = { method, headers: requestHeaders };

    if (body !== undefined) {
        if (typeof body === 'string') {
            init.body = body;
        } else {
            if (!requestHeaders.has('Content-Type')) {
                requestHeaders.set('Content-Type', 'application/json');
            }
            init.body = JSON.stringify(body);
        }
    }

    return new Request(url, init);
}

export function createMainWorkerEnv(overrides = {}) {
    return {
        ADMIN_TOKEN: 'test-admin-token',
        ENCRYPTION_KEY: 'test-key-32chars-for-vitest-000',
        SITE_URL: 'http://localhost',
        FF_V1_PARITY_ENDPOINTS: 'true',
        KV_ANALYTICS: createInMemoryKV(),
        KV_NOTIFICATIONS: createInMemoryKV(),
        KV_HISTORY: createInMemoryKV(),
        ...overrides,
    };
}

export function createShopifyWorkerEnv(overrides = {}) {
    return {
        SHOPIFY_API_SECRET: 'shopify-test-secret',
        APP_URL: 'http://localhost',
        KV_SESSIONS: createInMemoryKV(),
        KV_SHOP_DATA: createInMemoryKV(),
        ...overrides,
    };
}

export async function callWorker(worker, env, path, options = {}) {
    const origin = options.origin || 'http://localhost';
    const url = `${origin}${path}`;
    const request = buildRequest(url, options);

    const deferred = [];
    const ctx = {
        waitUntil(promise) {
            deferred.push(Promise.resolve(promise));
        },
        passThroughOnException() { },
    };

    const response = await worker.fetch(request, env, ctx);
    const raw = await response.text();

    let body = null;
    if (raw) {
        try {
            body = JSON.parse(raw);
        } catch {
            body = raw;
        }
    }

    return {
        status: response.status,
        body,
        headers: response.headers,
        response,
        waitForBackground: async () => Promise.all(deferred),
    };
}

export async function signShopifyWebhook(secret, rawBody) {
    const key = await crypto.subtle.importKey(
        'raw',
        new TextEncoder().encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
    );

    const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody));
    return Buffer.from(signature).toString('base64');
}

export async function buildShopifyWebhookHeaders({
    secret,
    rawBody,
    topic = 'products/update',
    shop = 'example.myshopify.com',
    webhookId = 'test-webhook-id',
    extraHeaders = {},
}) {
    const hmac = await signShopifyWebhook(secret, rawBody);

    return {
        'Content-Type': 'application/json',
        'X-Shopify-Topic': topic,
        'X-Shopify-Shop-Domain': shop,
        'X-Shopify-Webhook-Id': webhookId,
        'X-Shopify-Hmac-Sha256': hmac,
        ...extraHeaders,
    };
}

export async function createAutomationPolicyHarness(bindingName = 'DB') {
    const mf = new Miniflare({
        modules: true,
        script: TEST_WORKER_SCRIPT,
        compatibilityDate: '2024-01-01',
        d1Databases: {
            [bindingName]: `${bindingName}-automation-policy-local`,
        },
    });

    const db = await mf.getD1Database(bindingName);

    for (const statement of AUTOMATION_POLICY_SQL.split(';')) {
        const sql = statement.trim();
        if (sql) {
            await db.prepare(sql).run();
        }
    }

    return { mf, db };
}

export async function disposeHarness(harness) {
    if (!harness?.mf) {
        return;
    }

    if (typeof harness.mf.dispose === 'function') {
        await harness.mf.dispose();
    }
}
