/**
 * Webhook Delivery Service
 *
 * Provides outbound webhook subscription management and event delivery for
 * white-label partners. Partners define their own endpoint URLs, event filters,
 * and receive payloads using the tenant's configured event namespace and field
 * naming (partner_safe mode suppresses vendor-specific field names).
 *
 * Storage: KV_NOTIFICATIONS — keys:
 *   webhook:sub:{tenantId}:{subscriptionId}  → subscription metadata
 *   webhook:subs:{tenantId}                  → list of subscriptionIds (JSON array)
 *   webhook:log:{subscriptionId}:{eventId}   → last delivery record (TTL 72h)
 *
 * Security:
 *   - Each subscription has a unique HMAC secret generated at creation time.
 *   - Delivery signs the payload with HMAC-SHA256; the secret is shown to the
 *     subscriber once and never returned again.
 *   - HTTP redirects on the target endpoint are NOT followed.
 *
 * @module tenancy/webhook-delivery-service
 */

// ── Constants ────────────────────────────────────────────────────────────────

export const WEBHOOK_STATUS = Object.freeze({
    ACTIVE: 'active',
    PAUSED: 'paused',
});

export const MAX_SUBSCRIPTIONS_PER_TENANT = 20;
export const DELIVERY_TIMEOUT_MS = 10_000;
export const MAX_DELIVERY_RETRIES = 3;
export const DELIVERY_LOG_TTL_SECONDS = 259_200; // 72 hours
const DELIVERY_INITIAL_BACKOFF_MS = 250;
const DELIVERY_MAX_BACKOFF_MS = 2_000;
const RETRYABLE_STATUS_CODES = Object.freeze([408, 425, 429, 500, 502, 503, 504]);

// ── Key Helpers ──────────────────────────────────────────────────────────────

function subKey(tenantId, subId) {
    return `webhook:sub:${tenantId}:${subId}`;
}

function subListKey(tenantId) {
    return `webhook:subs:${tenantId}`;
}

function logKey(subId, eventId) {
    return `webhook:log:${subId}:${eventId}`;
}

// ── Crypto Helpers ───────────────────────────────────────────────────────────

/**
 * Generate a cryptographically random webhook secret.
 * Returns a hex string (256-bit).
 *
 * @returns {Promise<string>}
 */
async function generateSecret() {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    return Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
}

/**
 * Generate a random subscription ID (short enough to be URL-safe).
 *
 * @returns {string}
 */
function generateSubId() {
    const bytes = new Uint8Array(12);
    crypto.getRandomValues(bytes);
    return Array.from(bytes)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
}

/**
 * Sign a payload with HMAC-SHA256 and return the hex digest.
 *
 * @param {string} secret - Hex secret
 * @param {string} body   - Raw JSON string to sign
 * @returns {Promise<string>} hex signature
 */
export async function signWebhookPayload(secret, body) {
    const enc = new TextEncoder();
    const keyMaterial = await crypto.subtle.importKey(
        'raw',
        enc.encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
    );
    const sigBuffer = await crypto.subtle.sign('HMAC', keyMaterial, enc.encode(body));
    return Array.from(new Uint8Array(sigBuffer))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
}

// ── Subscription CRUD ────────────────────────────────────────────────────────

/**
 * List all webhook subscriptions for a tenant.
 *
 * @param {KVNamespace} kv - KV_NOTIFICATIONS binding
 * @param {string} tenantId
 * @returns {Promise<object[]>} Array of subscription objects (secret omitted)
 */
export async function listWebhookSubscriptions(kv, tenantId) {
    const listRaw = await kv.get(subListKey(tenantId));
    if (!listRaw) {
        return [];
    }
    let ids;
    try {
        ids = JSON.parse(listRaw);
    } catch {
        return [];
    }
    if (!Array.isArray(ids) || ids.length === 0) {
        return [];
    }
    const entries = await Promise.all(
        ids.map(async (id) => {
            const raw = await kv.get(subKey(tenantId, id));
            if (!raw) return null;
            try {
                const sub = JSON.parse(raw);
                // Never return the secret after creation
                const { secret: _omit, ...safe } = sub;
                return safe;
            } catch {
                return null;
            }
        })
    );
    return entries.filter(Boolean);
}

/**
 * Create a new webhook subscription.
 *
 * @param {KVNamespace} kv
 * @param {string} tenantId
 * @param {{ url: string, events: string[], description?: string }} input
 * @returns {Promise<{ subscription: object, secret: string }>}
 *   `secret` is the HMAC signing secret — shown once on creation.
 */
export async function createWebhookSubscription(kv, tenantId, input) {
    // Guard: max subscriptions
    const existing = await listWebhookSubscriptions(kv, tenantId);
    if (existing.length >= MAX_SUBSCRIPTIONS_PER_TENANT) {
        throw Object.assign(new Error('Maximum number of webhook subscriptions reached.'), {
            code: 'QUOTA_EXCEEDED',
            status: 429,
        });
    }

    // Validate URL
    const url = String(input.url || '').trim();
    if (!/^https:\/\/.+/.test(url)) {
        throw Object.assign(new Error('Webhook URL must be an HTTPS endpoint.'), {
            code: 'INVALID_URL',
            status: 400,
        });
    }

    // Validate events filter
    const events = Array.isArray(input.events) && input.events.length > 0
        ? input.events.filter((e) => typeof e === 'string' && e.trim()).map((e) => e.trim())
        : ['*'];

    const id = generateSubId();
    const secret = await generateSecret();
    const now = new Date().toISOString();

    const sub = {
        id,
        tenantId,
        url,
        events,
        description: String(input.description || '').trim().slice(0, 200),
        status: WEBHOOK_STATUS.ACTIVE,
        createdAt: now,
        updatedAt: now,
        secret,
    };

    await kv.put(subKey(tenantId, id), JSON.stringify(sub));

    // Update the subscription list
    const listRaw = await kv.get(subListKey(tenantId));
    const ids = listRaw ? JSON.parse(listRaw) : [];
    ids.push(id);
    await kv.put(subListKey(tenantId), JSON.stringify(ids));

    const { secret: returnedSecret, ...safeSubForList } = sub;
    return { subscription: safeSubForList, secret: returnedSecret };
}

/**
 * Update a subscription's URL, events, description, or status.
 *
 * @param {KVNamespace} kv
 * @param {string} tenantId
 * @param {string} subId
 * @param {{ url?: string, events?: string[], description?: string, status?: string }} patch
 * @returns {Promise<object>} Updated subscription (no secret)
 */
export async function updateWebhookSubscription(kv, tenantId, subId, patch) {
    const raw = await kv.get(subKey(tenantId, subId));
    if (!raw) {
        throw Object.assign(new Error('Webhook subscription not found.'), {
            code: 'NOT_FOUND',
            status: 404,
        });
    }
    const sub = JSON.parse(raw);

    if (patch.url !== undefined) {
        const url = String(patch.url).trim();
        if (!/^https:\/\/.+/.test(url)) {
            throw Object.assign(new Error('Webhook URL must be an HTTPS endpoint.'), {
                code: 'INVALID_URL',
                status: 400,
            });
        }
        sub.url = url;
    }
    if (Array.isArray(patch.events) && patch.events.length > 0) {
        sub.events = patch.events.filter((e) => typeof e === 'string' && e.trim()).map((e) => e.trim());
    }
    if (patch.description !== undefined) {
        sub.description = String(patch.description).trim().slice(0, 200);
    }
    if (patch.status === WEBHOOK_STATUS.PAUSED || patch.status === WEBHOOK_STATUS.ACTIVE) {
        sub.status = patch.status;
    }
    sub.updatedAt = new Date().toISOString();

    await kv.put(subKey(tenantId, sub.id), JSON.stringify(sub));
    const { secret: _omit, ...safe } = sub;
    return safe;
}

/**
 * Delete a webhook subscription.
 *
 * @param {KVNamespace} kv
 * @param {string} tenantId
 * @param {string} subId
 * @returns {Promise<void>}
 */
export async function deleteWebhookSubscription(kv, tenantId, subId) {
    const raw = await kv.get(subKey(tenantId, subId));
    if (!raw) {
        throw Object.assign(new Error('Webhook subscription not found.'), {
            code: 'NOT_FOUND',
            status: 404,
        });
    }
    await kv.delete(subKey(tenantId, subId));

    const listRaw = await kv.get(subListKey(tenantId));
    if (listRaw) {
        const ids = JSON.parse(listRaw).filter((id) => id !== subId);
        await kv.put(subListKey(tenantId), JSON.stringify(ids));
    }
}

// ── Event Name Mapping ───────────────────────────────────────────────────────

/** Canonical → partner-safe event name map (mirrors communications.mjs) */
const PARTNER_SAFE_EVENT_MAP = Object.freeze({
    'outbound.email_sent': 'message.sent',
    'outbound.email_opened': 'message.opened',
    'outbound.email_clicked': 'message.clicked',
    'outbound.email_replied': 'message.replied',
    'outbound.email_bounced': 'message.bounced',
    'outbound.email_complained': 'message.complained',
    'outbound.unsubscribed': 'message.unsubscribed',
    'digest.sent': 'digest.sent',
    'trial.expiring': 'trial.expiring',
    'user.signup': 'account.created',
    'user.converted': 'account.converted',
    'plan.upgraded': 'billing.plan_upgraded',
    'plan.downgraded': 'billing.plan_downgraded',
});

/**
 * Resolve the outbound event name for a tenant.
 * When eventNameMode is 'partner_safe', maps canonical names and prepends namespace.
 *
 * @param {string} canonicalEvent
 * @param {object} webhookCommunicationsConfig - tenant.config.communications.webhooks
 * @returns {string}
 */
export function resolveOutboundEventName(canonicalEvent, webhookCommunicationsConfig = {}) {
    const mode = webhookCommunicationsConfig.eventNameMode ?? 'partner_safe';
    const namespace = String(webhookCommunicationsConfig.eventNamespace ?? 'partner').trim() || 'partner';

    if (mode !== 'partner_safe') {
        return canonicalEvent;
    }

    const mapped = PARTNER_SAFE_EVENT_MAP[canonicalEvent] ?? canonicalEvent;
    return `${namespace}.${mapped}`;
}

/**
 * Build the outbound webhook payload object.
 * Strips vendor-specific metadata when hideVendorMetadata is true.
 *
 * @param {string} eventName - Already resolved outbound event name
 * @param {object} data - Event data payload
 * @param {object} webhookCommunicationsConfig
 * @param {string} deliveryId - Unique delivery attempt ID
 * @returns {object}
 */
export function buildWebhookPayload(eventName, data, webhookCommunicationsConfig = {}, deliveryId) {
    const hideVendor = webhookCommunicationsConfig.hideVendorMetadata !== false;
    const senderName = String(webhookCommunicationsConfig.publicSenderName ?? '').trim();
    const baseUrl = String(webhookCommunicationsConfig.publicBaseUrl ?? '').trim();

    const payload = {
        id: deliveryId,
        event: eventName,
        timestamp: new Date().toISOString(),
        data: sanitizeWebhookPayload(data),
    };

    if (!hideVendor) {
        payload._source = 'visibility-analytics';
    }
    if (senderName) {
        payload.sender = senderName;
    }
    if (baseUrl) {
        payload.origin = baseUrl;
    }

    return sanitizeWebhookPayload(payload);
}

/**
 * Remove non-serializable and unsafe values from webhook payloads.
 *
 * @param {any} payload
 * @returns {object}
 */
export function sanitizeWebhookPayload(payload) {
    const MAX_DEPTH = 8;

    function sanitizeValue(value, depth) {
        if (depth > MAX_DEPTH) {
            return '[truncated]';
        }
        if (value === null) {
            return null;
        }
        if (Array.isArray(value)) {
            return value
                .map((entry) => sanitizeValue(entry, depth + 1))
                .filter((entry) => entry !== undefined);
        }
        if (value instanceof Date) {
            return value.toISOString();
        }

        const valueType = typeof value;
        if (valueType === 'string') {
            return value.length > 5_000 ? value.slice(0, 5_000) : value;
        }
        if (valueType === 'number') {
            return Number.isFinite(value) ? value : null;
        }
        if (valueType === 'boolean') {
            return value;
        }
        if (valueType === 'bigint') {
            return value.toString();
        }
        if (valueType === 'object') {
            const result = {};
            for (const [key, nested] of Object.entries(value)) {
                const sanitized = sanitizeValue(nested, depth + 1);
                if (sanitized !== undefined) {
                    result[key] = sanitized;
                }
            }
            return result;
        }

        return undefined;
    }

    const sanitizedRoot = sanitizeValue(payload, 0);
    if (!sanitizedRoot || typeof sanitizedRoot !== 'object' || Array.isArray(sanitizedRoot)) {
        return {};
    }
    return sanitizedRoot;
}

// ── Delivery ─────────────────────────────────────────────────────────────────

/**
 * Deliver a webhook event to all matching active subscriptions for a tenant.
 * Uses ctx.waitUntil() for non-blocking delivery when available.
 *
 * @param {KVNamespace} kv - KV_NOTIFICATIONS
 * @param {string} tenantId
 * @param {string} canonicalEvent - Canonical platform event name
 * @param {object} data - Event payload data
 * @param {object} webhookCommunicationsConfig - From tenant.config.communications.webhooks
 * @param {ExecutionContext|null} [ctx]
 * @returns {Promise<{ attempted: number, delivered: number }>}
 */
export async function deliverWebhookEvent(
    kv,
    tenantId,
    canonicalEvent,
    data,
    webhookCommunicationsConfig = {},
    ctx = null
) {
    const subscriptions = await listWebhookSubscriptions(kv, tenantId);
    const active = subscriptions.filter((s) => s.status === WEBHOOK_STATUS.ACTIVE);
    if (active.length === 0) {
        return { attempted: 0, delivered: 0 };
    }

    const outboundEvent = resolveOutboundEventName(canonicalEvent, webhookCommunicationsConfig);
    const deliveryId = `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
    const payload = buildWebhookPayload(outboundEvent, data, webhookCommunicationsConfig, deliveryId);
    const body = JSON.stringify(payload);

    // Filter subscriptions by event pattern
    const matched = active.filter((s) => {
        if (!Array.isArray(s.events) || s.events.includes('*')) return true;
        return s.events.some((e) => e === outboundEvent || e === canonicalEvent);
    });

    if (matched.length === 0) {
        return { attempted: 0, delivered: 0 };
    }

    // Retrieve secrets (need full subscription objects with secret)
    const matchedWithSecrets = await Promise.all(
        matched.map(async (s) => {
            const raw = await kv.get(subKey(tenantId, s.id));
            return raw ? JSON.parse(raw) : null;
        })
    );

    let delivered = 0;
    const deliveryWork = matchedWithSecrets
        .filter(Boolean)
        .map(async (sub) => {
            const signature = await signWebhookPayload(sub.secret, body);
            const success = await attemptDelivery(sub.url, body, signature, deliveryId);
            if (success) delivered++;

            // Write delivery log (best-effort, non-fatal)
            try {
                await kv.put(
                    logKey(sub.id, deliveryId),
                    JSON.stringify({
                        subId: sub.id,
                        tenantId,
                        event: outboundEvent,
                        deliveryId,
                        timestamp: new Date().toISOString(),
                        success,
                    }),
                    { expirationTtl: DELIVERY_LOG_TTL_SECONDS }
                );
            } catch {
                // log write failure is non-fatal
            }
        });

    if (ctx?.waitUntil) {
        ctx.waitUntil(Promise.allSettled(deliveryWork));
        return { attempted: matched.length, delivered: 0 }; // background — count unavailable
    }

    await Promise.allSettled(deliveryWork);
    return { attempted: matched.length, delivered };
}

/**
 * Attempt a single webhook delivery with timeout. Returns true on 2xx.
 *
 * @param {string} url
 * @param {string} body
 * @param {string} signature - hex HMAC-SHA256 signature
 * @param {string} deliveryId
 * @returns {Promise<boolean>}
 */
async function attemptDelivery(url, body, signature, deliveryId) {
    for (let attempt = 0; attempt < MAX_DELIVERY_RETRIES; attempt++) {
        try {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), DELIVERY_TIMEOUT_MS);
            let res;
            try {
                res = await fetch(url, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'X-Webhook-Signature': `sha256=${signature}`,
                        'X-Webhook-Delivery': deliveryId,
                        'User-Agent': 'VisibilityAnalytics-Webhook/1.0',
                    },
                    body,
                    redirect: 'manual', // never follow redirects from untrusted endpoints
                    signal: controller.signal,
                });
            } finally {
                clearTimeout(timer);
            }

            if (res.status >= 200 && res.status < 300) {
                return true;
            }
            if (!RETRYABLE_STATUS_CODES.includes(res.status) || attempt >= MAX_DELIVERY_RETRIES - 1) {
                return false;
            }
        } catch {
            if (attempt >= MAX_DELIVERY_RETRIES - 1) {
                return false;
            }
        }

        await waitForRetry(attempt);
    }

    return false;
}

function waitForRetry(attempt) {
    const delay = Math.min(
        DELIVERY_MAX_BACKOFF_MS,
        DELIVERY_INITIAL_BACKOFF_MS * Math.pow(2, Math.max(0, attempt))
    );
    return new Promise((resolve) => setTimeout(resolve, delay));
}
