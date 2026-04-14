/**
 * Auth Audit Export Utilities
 *
 * Shared export logic used by tenant APIs and scheduled SIEM webhook delivery.
 */

import { AUTH_AUDIT_EXPORT_FORMAT } from '../config/auth-identity.mjs';
import { OAuthAuditLogger } from '../oauth/audit-logger.mjs';

function normalizeDays(value, fallback = 7) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) {
        return fallback;
    }
    return Math.max(1, Math.min(Math.floor(parsed), 90));
}

function normalizeBoolean(value) {
    return ['1', 'true', 'yes', 'on'].includes(String(value || '').trim().toLowerCase());
}

function toDateString(date) {
    return new Date(date).toISOString().split('T')[0];
}

function escapeCef(value = '') {
    return String(value || '')
        .replace(/\\/g, '\\\\')
        .replace(/\|/g, '\\|')
        .replace(/=/g, '\\=')
        .replace(/\r?\n/g, '\\n');
}

function resolveSeverity(log = {}) {
    if (!log.success || log.errorMessage) {
        return 8;
    }
    if (log.action === 'permission_denied') {
        return 7;
    }
    return 3;
}

function toCefLine(siteId, log = {}) {
    const action = String(log.action || 'unknown').trim() || 'unknown';
    const userId = String(log.userId || 'unknown').trim() || 'unknown';
    const provider = String(log.provider || 'unknown').trim() || 'unknown';
    const timestampMs = Date.parse(log.timestamp || '') || Date.now();
    const message = log.errorMessage
        ? String(log.errorMessage)
        : log.success === false
            ? 'operation_failed'
            : 'operation_success';

    return [
        'CEF:0',
        'VisibilityAnalytics',
        'AuthAudit',
        '1.0',
        escapeCef(action),
        escapeCef(action),
        String(resolveSeverity(log)),
    ].join('|') +
        ` rt=${timestampMs}` +
        ` suser=${escapeCef(userId)}` +
        ` cs1Label=provider cs1=${escapeCef(provider)}` +
        ` cs2Label=tenant cs2=${escapeCef(siteId)}` +
        ` msg=${escapeCef(message)}`;
}

function buildJsonl(siteId, logs = []) {
    return logs
        .map((entry) => JSON.stringify({ siteId, eventType: 'auth', ...entry }))
        .join('\n');
}

function buildCef(siteId, logs = []) {
    return logs.map((entry) => toCefLine(siteId, entry)).join('\n');
}

export async function exportAuthAuditLog(env, siteId, options = {}) {
    if (!siteId) {
        throw new Error('siteId is required for auth audit export');
    }

    const formatPreference = String(
        options.formatPreference || AUTH_AUDIT_EXPORT_FORMAT.JSONL
    ).toLowerCase();
    const days = normalizeDays(options.days, 7);
    const provider = String(options.provider || '').trim();
    const action = String(options.action || '').trim();
    const errorsOnly = normalizeBoolean(options.errorsOnly);
    const sinceTimestampMs = Number(options.sinceTimestampMs || 0);

    const endDate = new Date();
    const startDate = options.startDate
        ? new Date(options.startDate)
        : new Date(Date.now() - (days - 1) * 24 * 60 * 60 * 1000);

    const logger = new OAuthAuditLogger(env, siteId);
    const fetched = await logger.getLogs({
        startDate: toDateString(startDate),
        endDate: toDateString(endDate),
        provider: provider || undefined,
        action: action || undefined,
        errorsOnly,
    });

    const chronological = [...fetched].reverse();
    const filtered = sinceTimestampMs > 0
        ? chronological.filter((entry) => (Date.parse(entry.timestamp || '') || 0) > sinceTimestampMs)
        : chronological;

    const latestEventAtMs = filtered.reduce((maxValue, entry) => {
        const ts = Date.parse(entry.timestamp || '') || 0;
        return ts > maxValue ? ts : maxValue;
    }, 0);

    const jsonl = buildJsonl(siteId, filtered);
    const cef = buildCef(siteId, filtered);

    return {
        siteId,
        count: filtered.length,
        logs: filtered,
        jsonl,
        cef,
        days,
        formatPreference,
        exportedAt: new Date().toISOString(),
        startDate: toDateString(startDate),
        endDate: toDateString(endDate),
        latestEventAtMs,
    };
}

export async function postAuthAuditWebhook(webhookUrl, exportBundle, options = {}) {
    if (!webhookUrl) {
        throw new Error('webhookUrl is required');
    }

    const payload = {
        siteId: exportBundle.siteId,
        exportedAt: exportBundle.exportedAt,
        count: exportBundle.count,
        formatPreference: exportBundle.formatPreference,
        jsonl: exportBundle.jsonl,
        cef: exportBundle.cef,
        startDate: exportBundle.startDate,
        endDate: exportBundle.endDate,
        meta: {
            source: options.source || 'scheduled-handler',
            runId: options.runId || '',
        },
    };

    const headers = {
        'Content-Type': 'application/json; charset=utf-8',
    };

    if (typeof options.authToken === 'string' && options.authToken.trim()) {
        headers.Authorization = `Bearer ${options.authToken.trim()}`;
    }

    const response = await fetch(webhookUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
    });

    if (!response.ok) {
        throw new Error(`audit_webhook_http_${response.status}`);
    }

    return {
        ok: true,
        status: response.status,
    };
}

export default {
    exportAuthAuditLog,
    postAuthAuditWebhook,
};
