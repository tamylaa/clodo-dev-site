function normalizeMarketingScopeToken(rawValue) {
    let value = String(rawValue || '').trim();
    if (!value) {
        return '';
    }

    if (value.startsWith('sc-domain:')) {
        value = value.slice('sc-domain:'.length).trim();
    }

    try {
        if (/^https?:\/\//i.test(value)) {
            const parsed = new URL(value);
            value = `${parsed.hostname}${parsed.pathname || ''}`;
        }
    } catch {
        // Keep raw fallback token when URL parsing fails.
    }

    return value
        .replace(/^https?:\/\//i, '')
        .replace(/\/+$/, '')
        .trim()
        .toLowerCase();
}

function pickScopeFromPayload(payload, data) {
    const candidates = [
        data?.siteId,
        data?.tenantId,
        data?.scope?.siteId,
        data?.scope?.tenantId,
        payload?.siteId,
        payload?.tenantId,
        payload?.scope?.siteId,
        payload?.scope?.tenantId,
    ];

    for (const candidate of candidates) {
        const normalized = normalizeMarketingScopeToken(candidate);
        if (normalized) {
            return normalized;
        }
    }

    return '';
}

function toObject(value) {
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
}

/**
 * Pulls outbound interaction metrics from visibility-marketing with strict scope validation.
 * Returns null on any transport, parsing, or scope mismatch issue (fail-open behavior).
 */
export async function fetchTenantMarketingMetrics({
    env,
    outboundSiteId,
    windowDays = 30,
    caller = 'visibility-analytics',
    logger = null,
} = {}) {
    if (!env?.MARKETING?.fetch) {
        return null;
    }

    const scopedSiteId = normalizeMarketingScopeToken(outboundSiteId);
    if (!scopedSiteId) {
        return null;
    }

    const safeWindowDays = Math.max(1, Math.min(120, Number(windowDays || 30)));
    const requestUrl = new URL('https://internal/api/internal/outbound/metrics');
    requestUrl.searchParams.set('windowDays', String(safeWindowDays));
    requestUrl.searchParams.set('siteId', scopedSiteId);

    try {
        const response = await env.MARKETING.fetch(
            new Request(requestUrl.toString(), {
                method: 'GET',
                headers: {
                    'cf-worker': caller,
                    'X-Site-Id': scopedSiteId,
                    ...(env.INTERNAL_SECRET ? { 'X-Internal-Secret': env.INTERNAL_SECRET } : {}),
                },
            })
        );

        if (!response.ok) {
            return null;
        }

        const payload = await response.json().catch(() => null);
        const data = payload?.data || payload;
        if (!data || typeof data !== 'object') {
            return null;
        }

        const returnedScope = pickScopeFromPayload(payload, data);
        if (!returnedScope || returnedScope !== scopedSiteId) {
            if (logger && typeof logger.warn === 'function') {
                logger.warn(
                    `[MarketingMetrics] Dropping telemetry due to scope mismatch (expected=${scopedSiteId}, actual=${returnedScope || 'none'})`
                );
            }
            return null;
        }

        return {
            source: 'visibility-marketing',
            fetchedAt: new Date().toISOString(),
            windowDays: safeWindowDays,
            siteId: scopedSiteId,
            scope: { siteId: scopedSiteId },
            totals: toObject(data?.totals),
            statusCounts: toObject(data?.statusCounts),
        };
    } catch {
        return null;
    }
}

export { normalizeMarketingScopeToken };
