/**
 * Growth Context API helpers
 *
 * Deterministic, message-safe payload builders for downstream growth workers.
 */

import {
    getLeadProfile,
    getEventJournal,
    resolveShopToEmail,
    resolveEmailToShops,
    getHealthStats,
} from './event-bus.mjs';
import { hashEmail } from '../shared/pii-safe.mjs';

function _toInt(value, fallback) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function _safeWindowDays(days) {
    return Math.max(1, Math.min(365, _toInt(days, 30)));
}

function _toTs(value) {
    const ts = Date.parse(value || '');
    return Number.isFinite(ts) ? ts : null;
}

function _truncate(str, max = 120) {
    return typeof str === 'string' ? str.slice(0, max) : '';
}

async function _maskEmail(email) {
    if (!email) {
        return null;
    }
    const hash = await hashEmail(email);
    return `email:${hash.slice(0, 12)}`;
}

function _maskShop(shop) {
    if (!shop) {
        return null;
    }
    const parts = String(shop).split('.').filter(Boolean);
    if (parts.length < 3) {
        return 'shop:masked';
    }
    return `shop:${parts[0].slice(0, 2)}***.${parts.slice(-2).join('.')}`;
}

async function _resolveSubject(env, { email, shop, tenantId }) {
    let resolvedEmail = email || null;
    let resolvedShop = shop || null;

    if (!resolvedEmail && resolvedShop) {
        resolvedEmail = await resolveShopToEmail(env, resolvedShop, tenantId);
    }
    if (!resolvedShop && resolvedEmail) {
        const shops = await resolveEmailToShops(env, resolvedEmail, tenantId);
        resolvedShop = shops[0] || null;
    }

    return {
        email: resolvedEmail,
        shop: resolvedShop,
        key: resolvedEmail || resolvedShop || null,
    };
}

function _eventMatchesSubject(event, subject) {
    const e = event?.identity?.email;
    const s = event?.identity?.shop;
    return Boolean(
        (subject.email && e && subject.email === e) || (subject.shop && s && subject.shop === s)
    );
}

function _emptyAdoption(windowDays, subject) {
    return {
        subject,
        windowDays,
        totalEvents: 0,
        uniqueEvents: 0,
        lastSeen: null,
        byStage: {},
        topEvents: [],
    };
}

export async function buildAdoptionSummary(env, { email, shop, tenantId, windowDays = 30 }) {
    const resolved = await _resolveSubject(env, { email, shop, tenantId });
    if (!resolved.key) {
        return _emptyAdoption(windowDays, { email: null, shop: null, key: null });
    }

    const boundedDays = _safeWindowDays(windowDays);
    const since = Date.now() - boundedDays * 24 * 60 * 60 * 1000;
    const stream = await getEventJournal(env, { limit: 500, tenantId });
    const subjectEvents = (stream.events || [])
        .filter((e) => _eventMatchesSubject(e, resolved))
        .filter((e) => {
            const ts = _toTs(e.timestamp);
            return ts !== null && ts >= since;
        });

    const byStage = {};
    const eventCounts = {};
    let lastSeenTs = null;
    for (const event of subjectEvents) {
        const stage = event.plgStage || 'unknown';
        byStage[stage] = (byStage[stage] || 0) + 1;
        eventCounts[event.event] = (eventCounts[event.event] || 0) + 1;
        const ts = _toTs(event.timestamp);
        if (ts !== null && (lastSeenTs === null || ts > lastSeenTs)) {
            lastSeenTs = ts;
        }
    }

    const topEvents = Object.entries(eventCounts)
        .map(([event, count]) => ({ event, count }))
        .sort((a, b) => b.count - a.count || a.event.localeCompare(b.event))
        .slice(0, 20);

    return {
        subject: {
            email: await _maskEmail(resolved.email),
            shop: _maskShop(resolved.shop),
            key: await _maskEmail(resolved.email || resolved.shop),
        },
        windowDays: boundedDays,
        totalEvents: subjectEvents.length,
        uniqueEvents: Object.keys(eventCounts).length,
        lastSeen: lastSeenTs ? new Date(lastSeenTs).toISOString() : null,
        byStage,
        topEvents,
    };
}

export async function buildHealthBrief(env, { email, shop, tenantId, windowDays = 30 }) {
    const resolved = await _resolveSubject(env, { email, shop, tenantId });
    const profile = await getLeadProfile(env, { email: resolved.email, shop: resolved.shop }, tenantId);
    const adoption = await buildAdoptionSummary(env, {
        email: resolved.email,
        shop: resolved.shop,
        tenantId,
        windowDays,
    });
    const busHealth = await getHealthStats(env);
    const lastSeenTs = _toTs(profile?.lastSeen || adoption.lastSeen);
    const freshnessHours =
        lastSeenTs === null ? null : Math.max(0, Math.floor((Date.now() - lastSeenTs) / 3600000));

    return {
        subject: adoption.subject,
        windowDays: adoption.windowDays,
        segment: profile?.pqlSegment || 'cold',
        pqlScore: _toInt(profile?.pqlScore, 0),
        lifecycle: {
            firstSeen: profile?.firstSeen || null,
            lastSeen: profile?.lastSeen || adoption.lastSeen,
            freshnessHours,
            lastEvent: _truncate(profile?.lastEvent || '', 120) || null,
        },
        adoption: {
            totalEvents: adoption.totalEvents,
            uniqueEvents: adoption.uniqueEvents,
            byStage: adoption.byStage,
            topEvents: adoption.topEvents.slice(0, 10),
        },
        pipeline: {
            forwardingSuccessRate: busHealth.forwardingSuccessRate || 'N/A',
            persistenceSuccessRate: busHealth.persistenceSuccessRate || 'N/A',
            avgFreshnessMs: _toInt(busHealth.avgFreshnessMs, 0),
        },
    };
}

async function _listLeadProfiles(env, tenantId, maxRecords = 200) {
    if (!env?.KV_ANALYTICS) {
        return [];
    }

    const prefix = tenantId ? `${tenantId}:lead:` : 'lead:';
    const rows = [];
    let cursor = undefined;

    while (rows.length < maxRecords) {
        const listed = await env.KV_ANALYTICS.list({ prefix, limit: Math.min(1000, maxRecords), cursor });
        const keys = listed?.keys || [];
        if (keys.length === 0) {
            break;
        }

        for (const key of keys) {
            const value = await env.KV_ANALYTICS.get(key.name, 'json').catch(() => null);
            if (value) {
                rows.push(value);
                if (rows.length >= maxRecords) {
                    break;
                }
            }
        }

        if (!listed?.cursor || listed.cursor === cursor) {
            break;
        }
        cursor = listed.cursor;
    }

    return rows;
}

export async function buildSegmentExport(env, { tenantId, segments = [], limit = 200 }) {
    const normalizedSegments = (Array.isArray(segments) ? segments : [])
        .map((s) => String(s).trim().toLowerCase())
        .filter(Boolean);
    const allowed = new Set(['cold', 'warm', 'hot', 'pql']);
    const selected = normalizedSegments.filter((s) => allowed.has(s));
    const maxRecords = Math.max(1, Math.min(1000, _toInt(limit, 200)));

    const profiles = await _listLeadProfiles(env, tenantId, maxRecords * 2);
    const filtered = profiles
        .filter((p) => !selected.length || selected.includes(String(p?.pqlSegment || 'cold')))
        .sort((a, b) => {
            const scoreDelta = _toInt(b?.pqlScore, 0) - _toInt(a?.pqlScore, 0);
            if (scoreDelta !== 0) {
                return scoreDelta;
            }
            const aTs = _toTs(a?.lastSeen) || 0;
            const bTs = _toTs(b?.lastSeen) || 0;
            return bTs - aTs;
        })
        .slice(0, maxRecords);

    const rows = [];
    for (const profile of filtered) {
        rows.push({
            segment: String(profile?.pqlSegment || 'cold'),
            pqlScore: _toInt(profile?.pqlScore, 0),
            eventCount: _toInt(profile?.eventCount, 0),
            email: await _maskEmail(profile?.email || null),
            shop: _maskShop(profile?.shop || null),
            lastSeen: profile?.lastSeen || null,
            lastEvent: _truncate(profile?.lastEvent || '', 120) || null,
        });
    }

    return {
        segments: selected,
        count: rows.length,
        rows,
    };
}