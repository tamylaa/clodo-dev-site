/** Scheduled CoreEvent telemetry quality monitor. */

import { buildTelemetryHealth } from './telemetry-health.mjs';
import { createLogger } from './logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';

const log = createLogger({ service: SERVICE_NAMES.SCHEDULED_HANDLER, component: 'telemetry-quality-monitor' });

const QUALITY_LAST_RUN_KEY = 'telemetry:quality:last-run';
const QUALITY_ALERT_STATE_KEY = 'telemetry:quality:alert:last';
const QUALITY_RESULT_TTL_SECONDS = 7 * 24 * 3600;
const ALERT_DEFAULTS = Object.freeze({
    cooldownSeconds: 6 * 3600,
    maxTenants: 10,
});

function _alertWebhookUrl(env) {
    return String(
        env?.TELEMETRY_QUALITY_ALERT_WEBHOOK_URL ||
        env?.TELEMETRY_ALERT_WEBHOOK_URL ||
        env?.ALERT_WEBHOOK_URL ||
        env?.SLACK_WEBHOOK_URL ||
        ''
    ).trim();
}

function _alertCooldownSeconds(env) {
    const configured = Number(env?.TELEMETRY_QUALITY_ALERT_COOLDOWN_SECONDS);
    return Number.isFinite(configured) && configured >= 0 ? configured : ALERT_DEFAULTS.cooldownSeconds;
}

function _degradedTenants(results) {
    return results.filter((tenant) =>
        Number(tenant.confidenceScore || 0) < 75 || tenant.measurementState === 'missing'
    );
}

function _alertSignature(tenants) {
    return tenants
        .map((tenant) => `${tenant.tenantId}:${tenant.confidenceScore}:${tenant.measurementState}:${tenant.recommendedTier}`)
        .sort()
        .join('|');
}

async function _sendTelemetryQualityAlert(env, summary) {
    const webhookUrl = _alertWebhookUrl(env);
    const degradedTenants = _degradedTenants(summary.tenants || []);
    if (!webhookUrl) {
        return { sent: false, skipped: true, reason: 'webhook_not_configured' };
    }
    if (degradedTenants.length === 0) {
        return { sent: false, skipped: true, reason: 'no_degraded_tenants' };
    }

    const now = new Date();
    const signature = _alertSignature(degradedTenants);
    const cooldownSeconds = _alertCooldownSeconds(env);
    if (env?.KV_ANALYTICS?.get && cooldownSeconds > 0) {
        try {
            const previous = await env.KV_ANALYTICS.get(QUALITY_ALERT_STATE_KEY, 'json');
            const previousSentAt = previous?.sentAt ? new Date(previous.sentAt).getTime() : 0;
            const withinCooldown = previousSentAt && now.getTime() - previousSentAt < cooldownSeconds * 1000;
            if (previous?.signature === signature && withinCooldown) {
                return { sent: false, skipped: true, reason: 'cooldown_active' };
            }
        } catch {
            // Alerting should remain best-effort when KV read fails.
        }
    }

    const payload = {
        text: `Telemetry quality degraded: ${degradedTenants.length}/${summary.checked} tenant(s) need attention`,
        type: 'telemetry.quality_degraded',
        severity: degradedTenants.some((tenant) => tenant.measurementState === 'missing') ? 'critical' : 'warning',
        generatedAt: now.toISOString(),
        checked: summary.checked,
        degraded: degradedTenants.length,
        tenants: degradedTenants.slice(0, ALERT_DEFAULTS.maxTenants),
        blocks: [
            {
                type: 'header',
                text: { type: 'plain_text', text: 'Telemetry Quality Degraded' },
            },
            {
                type: 'section',
                text: {
                    type: 'mrkdwn',
                    text: degradedTenants
                        .slice(0, ALERT_DEFAULTS.maxTenants)
                        .map((tenant) => `*${tenant.tenantId}*: confidence ${tenant.confidenceScore}, state ${tenant.measurementState}, tier ${tenant.recommendedTier}`)
                        .join('\n'),
                },
            },
        ],
    };

    try {
        const response = await fetch(webhookUrl, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                ...(env?.TELEMETRY_QUALITY_ALERT_SECRET ? { Authorization: `Bearer ${env.TELEMETRY_QUALITY_ALERT_SECRET}` } : {}),
            },
            body: JSON.stringify(payload),
        });
        if (!response.ok) {
            return { sent: false, skipped: false, reason: `webhook_${response.status}` };
        }
        if (env?.KV_ANALYTICS?.put) {
            await env.KV_ANALYTICS.put(
                QUALITY_ALERT_STATE_KEY,
                JSON.stringify({ signature, sentAt: now.toISOString(), degraded: degradedTenants.length }),
                { expirationTtl: Math.max(cooldownSeconds, QUALITY_RESULT_TTL_SECONDS) }
            ).catch(() => { });
        }
        return { sent: true, skipped: false, degraded: degradedTenants.length };
    } catch (err) {
        log.warn('[TelemetryQuality] Alert delivery failed:', err.message);
        return { sent: false, skipped: false, reason: err.message };
    }
}

async function _tenantIdsFromDb(env) {
    if (!env?.DB?.prepare) {
        return [];
    }
    try {
        const result = await env.DB.prepare(
            `SELECT tenant_id FROM telemetry_tenants WHERE active = 1
       UNION
       SELECT site_id AS tenant_id FROM outbound_tenant_config WHERE site_id IS NOT NULL
       LIMIT 200`
        ).all();
        return (result?.results || []).map((row) => row.tenant_id).filter(Boolean);
    } catch (err) {
        log.warn('[TelemetryQuality] Tenant list failed:', err.message);
        return [];
    }
}

export async function runTelemetryQualityMonitor(env, { windowHours = 24 } = {}) {
    const tenants = await _tenantIdsFromDb(env);
    if (tenants.length === 0) {
        return { checked: 0, degraded: 0, tenants: [] };
    }

    const results = [];
    let degraded = 0;
    for (const tenantId of tenants) {
        const health = await buildTelemetryHealth(env, { tenantId, windowHours });
        const isDegraded = health.confidenceScore < 75 || health.measurementState === 'missing';
        if (isDegraded) {
            degraded++;
        }
        results.push({
            tenantId,
            confidenceScore: health.confidenceScore,
            measurementState: health.measurementState,
            recommendedTier: health.autonomy?.recommendedTier || 'observe_only',
            caveats: health.caveats || [],
        });
    }

    const summary = { checked: tenants.length, degraded, tenants: results };

    if (env?.KV_ANALYTICS?.put) {
        await env.KV_ANALYTICS.put(
            QUALITY_LAST_RUN_KEY,
            JSON.stringify({ ...summary, generatedAt: new Date().toISOString() }),
            { expirationTtl: QUALITY_RESULT_TTL_SECONDS }
        ).catch(() => { });
    }

    const alert = await _sendTelemetryQualityAlert(env, summary);

    return { ...summary, alert };
}