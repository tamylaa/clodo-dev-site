/**
 * Domain Automation Orchestrator
 *
 * Scheduled-safe orchestration layer for domain-control reconciliation.
 * Adds staleness windows, rate limiting, idempotent apply behavior, and
 * operational telemetry/alerts around domain lifecycle transitions.
 */

import {
    listAllTenants,
    resolveTenantContextForSite,
} from '@internal/cloudflare-wl-platform/tenancy';
import { loadConfig, saveConfig } from '@internal/cloudflare-wl-platform/config';
import {
    DOMAIN_CONTROL_STATUS,
    EMAIL_AUTH_STATUS,
} from '@internal/cloudflare-wl-platform/domain';
import { TTL, TTL_MS } from '../config/ttl.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';
import { createLogger } from '../platform/logger.mjs';
import { emitPlatformEvent } from '../platform/event-bus.mjs';
import {
    buildDomainControlConfigLayers,
    resolveDomainControlFromConfig,
} from './domain-control-service.mjs';
import { getLiveDomainAutomationSummary } from './domain-automation-service.mjs';

const logger = createLogger({
    service: SERVICE_NAMES.CORE,
    component: 'domain-automation-orchestrator',
});

const STATUS_FIELDS = Object.freeze(['domainStatus', 'sslStatus', 'emailAuthStatus']);

export const DOMAIN_AUTOMATION_CONSTANTS = Object.freeze({
    STATE_KEY_PREFIX: 'domain-automation:state:',
    LOCK_KEY_PREFIX: 'domain-automation:lock:',
    ALERT_KEY_PREFIX: 'domain-automation:alert:',
    STATE_TTL_SECONDS: TTL.DAYS_30,
    ALERT_TTL_SECONDS: TTL.DAYS_30,
    LOCK_TTL_SECONDS: 15 * 60,
    DEFAULT_MIN_INTERVAL_MS: 15 * 60 * 1000,
    DEFAULT_STALE_AFTER_MS: TTL_MS.SIX_HOURS,
    DEFAULT_ERROR_RETRY_MS: TTL_MS.ONE_HOUR,
    DEFAULT_PROLONGED_NON_ACTIVE_MS: TTL_MS.ONE_DAY,
    DEFAULT_ALERT_COOLDOWN_MS: TTL_MS.SIX_HOURS,
    MAX_SITE_SCAN: 500,
});

function parsePositiveInt(value, fallback) {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function safeIsoDate(value) {
    if (typeof value !== 'string' || !value.trim()) {
        return '';
    }
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? new Date(parsed).toISOString() : '';
}

function safeEpochMs(value) {
    const parsed = Date.parse(String(value || ''));
    return Number.isFinite(parsed) ? parsed : 0;
}

function resolveWindowConfig(env = {}) {
    return {
        minIntervalMs: parsePositiveInt(
            env.DOMAIN_AUTOMATION_MIN_INTERVAL_MS,
            DOMAIN_AUTOMATION_CONSTANTS.DEFAULT_MIN_INTERVAL_MS
        ),
        staleAfterMs: parsePositiveInt(
            env.DOMAIN_AUTOMATION_STALE_AFTER_MS,
            DOMAIN_AUTOMATION_CONSTANTS.DEFAULT_STALE_AFTER_MS
        ),
        errorRetryMs: parsePositiveInt(
            env.DOMAIN_AUTOMATION_ERROR_RETRY_MS,
            DOMAIN_AUTOMATION_CONSTANTS.DEFAULT_ERROR_RETRY_MS
        ),
        prolongedNonActiveMs: parsePositiveInt(
            env.DOMAIN_AUTOMATION_PROLONGED_NON_ACTIVE_MS,
            DOMAIN_AUTOMATION_CONSTANTS.DEFAULT_PROLONGED_NON_ACTIVE_MS
        ),
        alertCooldownMs: parsePositiveInt(
            env.DOMAIN_AUTOMATION_ALERT_COOLDOWN_MS,
            DOMAIN_AUTOMATION_CONSTANTS.DEFAULT_ALERT_COOLDOWN_MS
        ),
    };
}

export function domainAutomationStateKey(siteId = '') {
    return `${DOMAIN_AUTOMATION_CONSTANTS.STATE_KEY_PREFIX}${String(siteId || '').trim()}`;
}

function domainAutomationLockKey(siteId = '') {
    return `${DOMAIN_AUTOMATION_CONSTANTS.LOCK_KEY_PREFIX}${String(siteId || '').trim()}`;
}

function domainAutomationAlertKey(siteId = '') {
    return `${DOMAIN_AUTOMATION_CONSTANTS.ALERT_KEY_PREFIX}${String(siteId || '').trim()}`;
}

async function readState(env, siteId) {
    const key = domainAutomationStateKey(siteId);
    const raw = await env?.KV_ANALYTICS?.get?.(key, 'json');
    if (!raw || typeof raw !== 'object') {
        return {
            siteId,
            lastCheckedAt: '',
            lastSuccessAt: '',
            lastErrorAt: '',
            lastErrorMessage: '',
            lastAppliedAt: '',
            lastAlertAt: '',
            nonActiveSince: '',
            consecutiveErrorCount: 0,
            lastObserved: {
                domainStatus: DOMAIN_CONTROL_STATUS.UNCONFIGURED,
                sslStatus: DOMAIN_CONTROL_STATUS.UNCONFIGURED,
                emailAuthStatus: EMAIL_AUTH_STATUS.UNCONFIGURED,
            },
            lastProvider: '',
            version: 1,
        };
    }

    return {
        siteId,
        lastCheckedAt: safeIsoDate(raw.lastCheckedAt),
        lastSuccessAt: safeIsoDate(raw.lastSuccessAt),
        lastErrorAt: safeIsoDate(raw.lastErrorAt),
        lastErrorMessage: String(raw.lastErrorMessage || ''),
        lastAppliedAt: safeIsoDate(raw.lastAppliedAt),
        lastAlertAt: safeIsoDate(raw.lastAlertAt),
        nonActiveSince: safeIsoDate(raw.nonActiveSince),
        consecutiveErrorCount: Number(raw.consecutiveErrorCount) || 0,
        lastObserved: {
            domainStatus:
                String(raw?.lastObserved?.domainStatus || DOMAIN_CONTROL_STATUS.UNCONFIGURED),
            sslStatus: String(raw?.lastObserved?.sslStatus || DOMAIN_CONTROL_STATUS.UNCONFIGURED),
            emailAuthStatus:
                String(raw?.lastObserved?.emailAuthStatus || EMAIL_AUTH_STATUS.UNCONFIGURED),
        },
        lastProvider: String(raw.lastProvider || ''),
        version: 1,
    };
}

async function writeState(env, siteId, state) {
    if (!env?.KV_ANALYTICS?.put) {
        return;
    }
    await env.KV_ANALYTICS.put(
        domainAutomationStateKey(siteId),
        JSON.stringify({ ...state, siteId, version: 1 }),
        { expirationTtl: DOMAIN_AUTOMATION_CONSTANTS.STATE_TTL_SECONDS }
    );
}

async function tryAcquireLease(env, siteId, runId, nowMs) {
    const kv = env?.KV_ANALYTICS;
    if (!kv?.get || !kv?.put) {
        return { acquired: true, leaseKey: '' };
    }

    const leaseKey = domainAutomationLockKey(siteId);
    const existing = await kv.get(leaseKey, 'json');
    const existingUntil = Number(existing?.expiresAtMs) || 0;
    if (existing && existing.runId && existing.runId !== runId && existingUntil > nowMs) {
        return { acquired: false, leaseKey };
    }

    await kv.put(
        leaseKey,
        JSON.stringify({
            runId,
            expiresAtMs: nowMs + DOMAIN_AUTOMATION_CONSTANTS.LOCK_TTL_SECONDS * 1000,
            updatedAt: new Date(nowMs).toISOString(),
        }),
        { expirationTtl: DOMAIN_AUTOMATION_CONSTANTS.LOCK_TTL_SECONDS }
    );

    return { acquired: true, leaseKey };
}

async function releaseLease(env, leaseKey) {
    if (!leaseKey || !env?.KV_ANALYTICS?.delete) {
        return;
    }
    await env.KV_ANALYTICS.delete(leaseKey).catch(() => { });
}

function isNonActiveDomainState(domainControl = {}) {
    const domainConfigured = Boolean(domainControl?.appHostname);
    const emailConfigured = Boolean(domainControl?.sendingDomain);
    const domainHealthy =
        domainControl?.domainStatus === DOMAIN_CONTROL_STATUS.ACTIVE &&
        domainControl?.sslStatus === DOMAIN_CONTROL_STATUS.ACTIVE;
    const emailHealthy =
        !emailConfigured || domainControl?.emailAuthStatus === EMAIL_AUTH_STATUS.ACTIVE;

    if (!domainConfigured && !emailConfigured) {
        return false;
    }

    return !domainHealthy || !emailHealthy;
}

function statusSnapshot(domainControl = {}) {
    return {
        domainStatus: String(domainControl?.domainStatus || DOMAIN_CONTROL_STATUS.UNCONFIGURED),
        sslStatus: String(domainControl?.sslStatus || DOMAIN_CONTROL_STATUS.UNCONFIGURED),
        emailAuthStatus: String(domainControl?.emailAuthStatus || EMAIL_AUTH_STATUS.UNCONFIGURED),
    };
}

function diffStatuses(previous = {}, next = {}) {
    const changes = [];
    for (const field of STATUS_FIELDS) {
        const before = String(previous?.[field] || '');
        const after = String(next?.[field] || '');
        if (before !== after) {
            changes.push({ field, before, after });
        }
    }
    return changes;
}

function shouldRunNow(state, nowMs, windows, options = {}) {
    if (options.force === true) {
        return { run: true, reason: 'forced' };
    }

    const lastCheckedAtMs = safeEpochMs(state.lastCheckedAt);
    if (!lastCheckedAtMs) {
        return { run: true, reason: 'first_check' };
    }

    const sinceLastCheckMs = Math.max(0, nowMs - lastCheckedAtMs);
    if (sinceLastCheckMs < windows.minIntervalMs) {
        return {
            run: false,
            reason: 'rate_limited',
            nextCheckInMs: windows.minIntervalMs - sinceLastCheckMs,
        };
    }

    const hasRecentError =
        safeEpochMs(state.lastErrorAt) > 0 &&
        safeEpochMs(state.lastErrorAt) >= safeEpochMs(state.lastSuccessAt);

    if (hasRecentError && sinceLastCheckMs >= windows.errorRetryMs) {
        return { run: true, reason: 'error_retry' };
    }

    if (sinceLastCheckMs >= windows.staleAfterMs) {
        return { run: true, reason: 'stale' };
    }

    return {
        run: false,
        reason: 'fresh',
        nextCheckInMs: windows.staleAfterMs - sinceLastCheckMs,
    };
}

async function emitTransitionEvents(env, siteId, changes = [], automation = {}) {
    if (!Array.isArray(changes) || changes.length === 0) {
        return;
    }

    await Promise.all(
        changes.map(async (change) => {
            await emitPlatformEvent(
                env,
                'domain.lifecycle_transition',
                {
                    siteId,
                    field: change.field,
                    before: change.before,
                    after: change.after,
                    automation: {
                        provider: String(automation?.emailAuth?.provider || ''),
                        cloudflareSupported: Boolean(automation?.supported?.cloudflare),
                        emailAuthSupported: Boolean(automation?.supported?.emailAuth),
                    },
                },
                {
                    node: 'visibility-analytics',
                }
            ).catch(() => { });
        })
    );
}

async function sendNonActiveAlert(env, payload) {
    const webhook =
        String(env?.DOMAIN_AUTOMATION_ALERT_WEBHOOK_URL || env?.SLACK_WEBHOOK_URL || '').trim();

    const title = 'Domain Automation Alert';
    const details = [
        `Tenant: ${payload.siteId}`,
        `Domain: ${payload.domainStatus}`,
        `SSL: ${payload.sslStatus}`,
        `Email auth: ${payload.emailAuthStatus}`,
        `Non-active since: ${payload.nonActiveSince}`,
        `Duration hours: ${payload.durationHours}`,
    ].join('\n');

    if (webhook) {
        try {
            const response = await fetch(webhook, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ text: `⚠ ${title}\n${details}` }),
            });
            if (response.ok) {
                return { delivered: true, channel: 'webhook' };
            }
        } catch {
            // fall back to KV alert record below
        }
    }

    if (env?.KV_ANALYTICS?.put) {
        await env.KV_ANALYTICS.put(
            domainAutomationAlertKey(payload.siteId),
            JSON.stringify({
                ...payload,
                alertType: 'prolonged_non_active',
                createdAt: new Date().toISOString(),
            }),
            { expirationTtl: DOMAIN_AUTOMATION_CONSTANTS.ALERT_TTL_SECONDS }
        );
    }

    return { delivered: false, channel: 'kv' };
}

function buildReconcilePatch(current = {}, observed = {}) {
    return {
        ...current,
        domainStatus: observed.domainStatus || current.domainStatus,
        sslStatus: observed.sslStatus || current.sslStatus,
        emailAuthStatus: observed.emailAuthStatus || current.emailAuthStatus,
    };
}

function hasStatusDelta(current = {}, observed = {}) {
    return diffStatuses(statusSnapshot(current), statusSnapshot(observed)).length > 0;
}

async function applyStatusDelta(env, siteId, latestConfig, observedDomainControl, audit = {}) {
    const currentDomainControl = resolveDomainControlFromConfig(latestConfig || {});
    if (!hasStatusDelta(currentDomainControl, observedDomainControl)) {
        return { applied: false, changedFields: [] };
    }

    const desiredDomainControl = buildReconcilePatch(currentDomainControl, observedDomainControl);
    const domainLayers = buildDomainControlConfigLayers(desiredDomainControl);
    const validation = await saveConfig(
        env,
        siteId,
        {
            ...(latestConfig || {}),
            ...domainLayers,
        },
        {
            merge: false,
            audit: {
                actor: 'system:scheduled-domain-automation',
                source: 'domain-automation-orchestrator',
                reason: 'scheduled_domain_reconcile',
                scope: 'domain-control',
                category: 'white-label',
                ...(audit || {}),
            },
        }
    );

    return {
        applied: true,
        changedFields: diffStatuses(statusSnapshot(currentDomainControl), statusSnapshot(desiredDomainControl)).map(
            (item) => item.field
        ),
        validation,
    };
}

export async function runDomainAutomationForTenant(tenant, env = {}, options = {}) {
    const siteId = String(tenant?.siteId || options.siteId || '').trim();
    if (!siteId) {
        return { siteId: '', checked: false, skipped: true, reason: 'missing_site_id' };
    }

    const nowMs = Number(options.nowMs) || Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const windows = resolveWindowConfig(env);
    const runId = String(options.runId || `domain-auto-${siteId}-${nowMs}`);

    const state = await readState(env, siteId);
    const decision = shouldRunNow(state, nowMs, windows, options);
    if (!decision.run) {
        return {
            siteId,
            checked: false,
            skipped: true,
            reason: decision.reason,
            nextCheckInMs: decision.nextCheckInMs || 0,
            state,
        };
    }

    const lease = await tryAcquireLease(env, siteId, runId, nowMs);
    if (!lease.acquired) {
        return {
            siteId,
            checked: false,
            skipped: true,
            reason: 'locked',
            state,
        };
    }

    try {
        const baselineDomainControl = resolveDomainControlFromConfig(tenant?.config || {});
        const liveSummary = await getLiveDomainAutomationSummary(baselineDomainControl, env, {
            emailProvider: tenant?.config?.email?.provider,
        });

        const latestConfig = await loadConfig(env, siteId, { skipCache: true }).catch(() => tenant?.config || {});
        const applyResult = await applyStatusDelta(
            env,
            siteId,
            latestConfig,
            liveSummary.domainControl || {},
            {
                requestId: String(options.requestId || ''),
            }
        );

        const previousObserved = statusSnapshot(state.lastObserved || {});
        const nextObserved = statusSnapshot(liveSummary.domainControl || {});
        const transitions = diffStatuses(previousObserved, nextObserved);
        if (transitions.length > 0) {
            await emitTransitionEvents(env, siteId, transitions, liveSummary.automation || {});
        }

        const hasAutomationError =
            Boolean(liveSummary?.automation?.customHostname?.error) ||
            Boolean(liveSummary?.automation?.emailAuth?.error);
        const nonActive = isNonActiveDomainState(liveSummary.domainControl || {});
        const nonActiveSince = nonActive ? state.nonActiveSince || nowIso : '';
        let lastAlertAt = state.lastAlertAt || '';

        if (nonActive && nonActiveSince) {
            const durationMs = nowMs - safeEpochMs(nonActiveSince);
            const canAlert =
                durationMs >= windows.prolongedNonActiveMs &&
                (!lastAlertAt || nowMs - safeEpochMs(lastAlertAt) >= windows.alertCooldownMs);

            if (canAlert) {
                const payload = {
                    siteId,
                    domainStatus: nextObserved.domainStatus,
                    sslStatus: nextObserved.sslStatus,
                    emailAuthStatus: nextObserved.emailAuthStatus,
                    nonActiveSince,
                    durationHours: Number((durationMs / TTL_MS.ONE_HOUR).toFixed(2)),
                };

                await sendNonActiveAlert(env, payload);
                await emitPlatformEvent(
                    env,
                    'domain.lifecycle_non_active_alert',
                    payload,
                    { node: 'visibility-analytics' }
                ).catch(() => { });
                lastAlertAt = nowIso;
            }
        }

        const nextState = {
            ...state,
            siteId,
            lastCheckedAt: nowIso,
            lastSuccessAt: hasAutomationError ? state.lastSuccessAt : nowIso,
            lastErrorAt: hasAutomationError ? nowIso : state.lastErrorAt,
            lastErrorMessage: hasAutomationError
                ? [
                    String(liveSummary?.automation?.customHostname?.error || ''),
                    String(liveSummary?.automation?.emailAuth?.error || ''),
                ]
                    .filter(Boolean)
                    .join(' | ')
                : '',
            lastAppliedAt: applyResult.applied ? nowIso : state.lastAppliedAt,
            lastAlertAt,
            nonActiveSince,
            consecutiveErrorCount: hasAutomationError ? (Number(state.consecutiveErrorCount) || 0) + 1 : 0,
            lastObserved: nextObserved,
            lastProvider: String(liveSummary?.automation?.emailAuth?.provider || state.lastProvider || ''),
        };

        await writeState(env, siteId, nextState);

        return {
            siteId,
            checked: true,
            skipped: false,
            reason: decision.reason,
            applied: applyResult.applied,
            changedFields: applyResult.changedFields || [],
            transitions,
            summary: liveSummary,
            state: nextState,
        };
    } catch (error) {
        const nextState = {
            ...state,
            siteId,
            lastCheckedAt: nowIso,
            lastErrorAt: nowIso,
            lastErrorMessage: String(error?.message || error),
            consecutiveErrorCount: (Number(state.consecutiveErrorCount) || 0) + 1,
        };
        await writeState(env, siteId, nextState);

        await emitPlatformEvent(
            env,
            'domain.lifecycle_reconcile_failed',
            {
                siteId,
                error: String(error?.message || error),
            },
            { node: 'visibility-analytics' }
        ).catch(() => { });

        logger.warn('[DomainAutomation] Reconcile failed', {
            siteId,
            error: String(error?.message || error),
        });

        return {
            siteId,
            checked: true,
            skipped: false,
            applied: false,
            reason: 'error',
            error: String(error?.message || error),
            state: nextState,
        };
    } finally {
        await releaseLease(env, lease.leaseKey);
    }
}

export async function runDomainAutomationForAllTenants(env = {}, options = {}) {
    const siteIds = await listAllTenants(env);
    const limitedSiteIds = siteIds.slice(0, DOMAIN_AUTOMATION_CONSTANTS.MAX_SITE_SCAN);
    const results = [];

    for (const siteId of limitedSiteIds) {
        try {
            const tenant = await resolveTenantContextForSite(env, siteId);
            const result = await runDomainAutomationForTenant(tenant, env, {
                ...options,
                siteId,
                runId: options.runId || `domain-auto-batch-${Date.now()}`,
            });
            results.push(result);
        } catch (error) {
            results.push({
                siteId,
                checked: true,
                skipped: false,
                applied: false,
                reason: 'error',
                error: String(error?.message || error),
            });
        }
    }

    return {
        total: limitedSiteIds.length,
        checked: results.filter((item) => item.checked).length,
        applied: results.filter((item) => item.applied).length,
        skipped: results.filter((item) => item.skipped).length,
        errors: results.filter((item) => item.reason === 'error').length,
        results,
    };
}

export function summarizeDomainObservability(samples = [], nowMs = Date.now()) {
    const buckets = {
        domainStatus: {
            unconfigured: 0,
            pending_dns: 0,
            provisioning: 0,
            active: 0,
            error: 0,
            other: 0,
        },
        sslStatus: {
            unconfigured: 0,
            pending_dns: 0,
            provisioning: 0,
            active: 0,
            error: 0,
            other: 0,
        },
        emailAuthStatus: {
            unconfigured: 0,
            pending_dns: 0,
            verifying: 0,
            active: 0,
            error: 0,
            other: 0,
        },
        staleness: {
            fresh: 0,
            warming: 0,
            stale: 0,
            critical: 0,
            never_checked: 0,
        },
    };

    for (const sample of samples) {
        const observed = sample?.lastObserved || {};

        for (const [bucketKey, field] of [
            ['domainStatus', 'domainStatus'],
            ['sslStatus', 'sslStatus'],
            ['emailAuthStatus', 'emailAuthStatus'],
        ]) {
            const value = String(observed[field] || 'unconfigured').toLowerCase();
            if (Object.prototype.hasOwnProperty.call(buckets[bucketKey], value)) {
                buckets[bucketKey][value] += 1;
            } else {
                buckets[bucketKey].other += 1;
            }
        }

        const lastCheckedAtMs = safeEpochMs(sample?.lastCheckedAt);
        if (!lastCheckedAtMs) {
            buckets.staleness.never_checked += 1;
            continue;
        }

        const ageMs = Math.max(0, nowMs - lastCheckedAtMs);
        if (ageMs <= TTL_MS.SIX_HOURS) {
            buckets.staleness.fresh += 1;
        } else if (ageMs <= TTL_MS.ONE_DAY) {
            buckets.staleness.warming += 1;
        } else if (ageMs <= TTL_MS.THREE_DAYS) {
            buckets.staleness.stale += 1;
        } else {
            buckets.staleness.critical += 1;
        }
    }

    return buckets;
}

export async function collectDomainAutomationStates(env = {}, siteIds = []) {
    const states = [];
    for (const siteId of siteIds) {
        const state = await readState(env, siteId);
        states.push(state);
    }
    return states;
}

export default {
    DOMAIN_AUTOMATION_CONSTANTS,
    domainAutomationStateKey,
    runDomainAutomationForTenant,
    runDomainAutomationForAllTenants,
    summarizeDomainObservability,
    collectDomainAutomationStates,
};
