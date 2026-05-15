import { getSessionUser, userSiteId } from '../workers/session.mjs';
import {
    DistributionSurfaceRegistryUpsertSchema,
    DistributionSurfaceStoredSchema,
} from '../validation/schemas.mjs';
import { isPrivateOrReserved } from '../shared/ssrf-guard.mjs';

const DISTRIBUTION_SURFACE_KEY_SUFFIX = 'distribution-surfaces';
const DISTRIBUTION_SELECTED_SITE_KEY_SUFFIX = 'selected-site';
const DISTRIBUTION_SURFACE_SCHEMA_VERSION = 'distribution-surfaces.v2';
const DISTRIBUTION_SURFACE_TTL_SECONDS = 30 * 24 * 60 * 60;
const DISTRIBUTION_PROOF_VERIFY_TIMEOUT_MS = 7000;
const DISTRIBUTION_PROOF_VERIFY_CONCURRENCY = 4;
const DISTRIBUTION_PROOF_VERIFY_UA =
    'VisibilityAnalytics-ProofVerifier/1.0 (+https://visibility.clodo.dev)';

const VALID_STATUSES = new Set(['active', 'partial', 'not_active']);
const VALID_PROOF_STATUSES = new Set(['pending', 'verified', 'failed']);
const VALID_PROOF_SOURCES = new Set(['manual', 'auto-prefill', 'auto-verify']);

export const DISTRIBUTION_SURFACE_IDS = Object.freeze([
    'information_presence',
    'discovery_presence',
    'visual_content_presence',
    'conversational_presence',
    'reputational_presence',
    'transactional_presence',
]);

function distributionSurfaceLegacyKey(email) {
    return `user:${email}:${DISTRIBUTION_SURFACE_KEY_SUFFIX}`;
}

function distributionSurfaceScopedKey(email, scopeKey) {
    return `user:${email}:${DISTRIBUTION_SURFACE_KEY_SUFFIX}:${scopeKey}`;
}

function distributionSurfaceKey(email, scopeKey = null) {
    if (scopeKey) {
        return distributionSurfaceScopedKey(email, scopeKey);
    }
    return distributionSurfaceLegacyKey(email);
}

function selectedSiteKey(email) {
    return `user:${email}:${DISTRIBUTION_SELECTED_SITE_KEY_SUFFIX}`;
}

function normalizeDistributionScopeValue(rawValue) {
    const value = String(rawValue || '').trim();
    if (!value) {
        return '';
    }

    if (value.startsWith('sc-domain:')) {
        return value.slice('sc-domain:'.length).trim().replace(/\/+$/, '').toLowerCase();
    }

    try {
        if (/^https?:\/\//i.test(value)) {
            const parsed = new URL(value);
            return `${parsed.hostname}${parsed.pathname || ''}`
                .replace(/\/+$/, '')
                .toLowerCase();
        }
    } catch {
        // Fall through to raw token normalization.
    }

    return value
        .replace(/^https?:\/\//i, '')
        .replace(/\/+$/, '')
        .trim()
        .toLowerCase();
}

function extractRequestedScopeFromRequest(request) {
    if (!request?.url) {
        return '';
    }

    try {
        const parsed = new URL(request.url);
        const requestedSite = parsed.searchParams.get('site');
        if (!requestedSite) {
            return '';
        }
        return normalizeDistributionScopeValue(requestedSite);
    } catch {
        return '';
    }
}

export async function resolveDistributionSurfaceScope(env, email, options = {}) {
    const explicitSiteId = normalizeDistributionScopeValue(options?.explicitSiteId);
    const explicitSiteUrl = normalizeDistributionScopeValue(options?.explicitSiteUrl);
    const requestSite = extractRequestedScopeFromRequest(options?.request);

    let selectedSite = '';
    if (!explicitSiteId && !explicitSiteUrl && !requestSite && env?.KV_ANALYTICS && email) {
        const selected = await env.KV_ANALYTICS
            .get(selectedSiteKey(email))
            .catch(() => null);
        selectedSite = normalizeDistributionScopeValue(selected);
    }

    const tenantSiteId = normalizeDistributionScopeValue(options?.tenantContext?.siteId);
    const fallbackUserSiteId = email ? normalizeDistributionScopeValue(userSiteId(email)) : '';

    const scopeKey =
        explicitSiteId ||
        explicitSiteUrl ||
        requestSite ||
        selectedSite ||
        tenantSiteId ||
        fallbackUserSiteId;

    let source = 'legacy';
    if (explicitSiteId) {
        source = 'site_id';
    } else if (explicitSiteUrl) {
        source = 'explicit_site';
    } else if (requestSite) {
        source = 'request_site';
    } else if (selectedSite) {
        source = 'selected_site';
    } else if (tenantSiteId) {
        source = 'tenant';
    } else if (fallbackUserSiteId) {
        source = 'user';
    }

    return {
        scopeKey: scopeKey || null,
        source,
    };
}

function dedupeEntries(entries = []) {
    const byId = new Map();
    for (const entry of entries) {
        if (!entry || typeof entry !== 'object') continue;
        if (!DISTRIBUTION_SURFACE_IDS.includes(entry.id)) continue;
        byId.set(entry.id, entry);
    }
    return DISTRIBUTION_SURFACE_IDS.filter((id) => byId.has(id)).map((id) => byId.get(id));
}

function normalizeIsoDatetime(value) {
    if (!value) return null;
    const ms = Date.parse(String(value));
    if (!Number.isFinite(ms)) return null;
    return new Date(ms).toISOString();
}

function normalizeProofUrl(raw) {
    const value = String(raw || '').trim();
    if (!value) return null;
    try {
        const parsed = new URL(value);
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
            return null;
        }
        parsed.hash = '';
        parsed.pathname = parsed.pathname.replace(/\/+$|^$/g, parsed.pathname === '/' ? '/' : '');
        if (!parsed.pathname) {
            parsed.pathname = '/';
        }
        return parsed.toString();
    } catch {
        return null;
    }
}

function proofUrlKey(rawUrl) {
    const normalized = normalizeProofUrl(rawUrl);
    if (!normalized) {
        return String(rawUrl || '').trim().toLowerCase();
    }
    try {
        const parsed = new URL(normalized);
        const path = parsed.pathname === '/' ? '/' : parsed.pathname.replace(/\/+$/, '');
        const host = String(parsed.hostname || '').trim().toLowerCase().replace(/^www\./, '');
        return `${parsed.protocol}//${host}${path}${parsed.search}`.toLowerCase();
    } catch {
        return normalized.toLowerCase();
    }
}

function dedupeProofUrls(urls = [], max = 10) {
    const out = [];
    const seen = new Set();
    for (const raw of Array.isArray(urls) ? urls : []) {
        const normalized = normalizeProofUrl(raw);
        if (!normalized) continue;
        const key = proofUrlKey(normalized);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(normalized);
        if (out.length >= max) break;
    }
    return out;
}

function normalizeProofRecord(record, fallbackUrl = null) {
    const normalizedUrl = normalizeProofUrl(record?.url || fallbackUrl || '');
    if (!normalizedUrl) {
        return null;
    }

    const rawStatus = String(record?.status || 'pending');
    const status = VALID_PROOF_STATUSES.has(rawStatus) ? rawStatus : 'pending';
    const source = VALID_PROOF_SOURCES.has(record?.source) ? record.source : 'manual';
    const httpStatus = Number.isFinite(Number(record?.httpStatus))
        ? Math.max(0, Math.min(999, Number(record.httpStatus)))
        : null;

    const checkedAt = normalizeIsoDatetime(record?.checkedAt);
    const verifiedAt = status === 'verified' ? normalizeIsoDatetime(record?.verifiedAt || checkedAt) : null;
    const finalUrl = normalizeProofUrl(record?.finalUrl || normalizedUrl) || normalizedUrl;
    const error = record?.error ? String(record.error).slice(0, 160) : null;

    return {
        url: normalizedUrl,
        status,
        httpStatus,
        checkedAt,
        verifiedAt,
        finalUrl,
        source,
        error,
    };
}

function normalizeProofRecords(proofChecks = [], proofUrls = []) {
    const byKey = new Map();

    for (const rawRecord of Array.isArray(proofChecks) ? proofChecks : []) {
        const normalized = normalizeProofRecord(rawRecord, rawRecord?.url);
        if (!normalized) continue;
        byKey.set(proofUrlKey(normalized.url), normalized);
    }

    for (const rawUrl of Array.isArray(proofUrls) ? proofUrls : []) {
        const normalizedUrl = normalizeProofUrl(rawUrl);
        if (!normalizedUrl) continue;
        const key = proofUrlKey(normalizedUrl);
        if (!byKey.has(key)) {
            byKey.set(
                key,
                normalizeProofRecord(
                    {
                        url: normalizedUrl,
                        status: 'pending',
                        source: 'manual',
                    },
                    normalizedUrl
                )
            );
        }
    }

    return Array.from(byKey.values()).slice(0, 24);
}

function countVerifiedProofs(proofChecks = []) {
    return (Array.isArray(proofChecks) ? proofChecks : []).filter((record) => record?.status === 'verified')
        .length;
}

function deriveSurfaceStatus({
    existingStatus = 'not_active',
    requestedStatus = null,
    apiConnectedCount = 0,
    proofUrls = [],
    proofChecks = [],
    proofTouched = false,
}) {
    const safeExisting = VALID_STATUSES.has(existingStatus) ? existingStatus : 'not_active';
    const safeRequested = VALID_STATUSES.has(requestedStatus) ? requestedStatus : null;
    const apiCount = Math.max(0, Number(apiConnectedCount || 0));
    const urlCount = Array.isArray(proofUrls) ? proofUrls.length : 0;
    const verifiedCount = countVerifiedProofs(proofChecks);

    if (apiCount > 0 || verifiedCount > 0) {
        return 'active';
    }

    if (urlCount > 0) {
        return 'partial';
    }

    if (proofTouched) {
        return safeRequested === 'partial' ? 'partial' : 'not_active';
    }

    return safeExisting;
}

function buildDefaultEntries() {
    return DISTRIBUTION_SURFACE_IDS.map((id) => ({
        id,
        status: 'not_active',
        apiConnectedCount: 0,
        pageUrlCount: 0,
        proofUrls: [],
        proofChecks: [],
        lastAuditedAt: null,
        updatedAt: null,
        notes: null,
        channelHints: [],
    }));
}

function normalizeStoredRegistry(raw) {
    const parsed = DistributionSurfaceStoredSchema.safeParse(raw || {});
    if (!parsed.success) {
        return {
            schemaVersion: DISTRIBUTION_SURFACE_SCHEMA_VERSION,
            updatedAt: null,
            entries: buildDefaultEntries(),
        };
    }

    const defaultById = new Map(buildDefaultEntries().map((entry) => [entry.id, entry]));
    const storedById = new Map(
        dedupeEntries(parsed.data.entries).map((entry) => [entry.id, entry])
    );

    const entries = DISTRIBUTION_SURFACE_IDS.map((id) => {
        const defaults = defaultById.get(id);
        const stored = storedById.get(id) || {};

        const proofUrls = dedupeProofUrls(stored.proofUrls || defaults.proofUrls, 10);
        const proofChecks = normalizeProofRecords(stored.proofChecks || defaults.proofChecks, proofUrls);
        const status = deriveSurfaceStatus({
            existingStatus: stored.status || defaults.status,
            requestedStatus: stored.status || defaults.status,
            apiConnectedCount: stored.apiConnectedCount ?? defaults.apiConnectedCount,
            proofUrls,
            proofChecks,
            proofTouched: false,
        });

        return {
            ...defaults,
            ...stored,
            status,
            apiConnectedCount: Math.max(0, Number((stored.apiConnectedCount ?? defaults.apiConnectedCount) || 0)),
            pageUrlCount: Math.max(0, Number((stored.pageUrlCount ?? defaults.pageUrlCount) || 0)),
            proofUrls,
            proofChecks,
            lastAuditedAt: normalizeIsoDatetime(stored.lastAuditedAt),
            updatedAt: normalizeIsoDatetime(stored.updatedAt),
            notes: stored.notes == null ? null : String(stored.notes).slice(0, 500),
            channelHints: Array.isArray(stored.channelHints)
                ? stored.channelHints.map((hint) => String(hint || '').slice(0, 120)).filter(Boolean).slice(0, 12)
                : [],
        };
    });

    return {
        schemaVersion: parsed.data.schemaVersion || DISTRIBUTION_SURFACE_SCHEMA_VERSION,
        updatedAt: normalizeIsoDatetime(parsed.data.updatedAt),
        entries,
    };
}

async function probeProofUrl(url) {
    const normalizedUrl = normalizeProofUrl(url);
    if (!normalizedUrl) {
        return {
            ok: false,
            status: 0,
            finalUrl: null,
            error: 'invalid_url',
        };
    }

    try {
        const parsed = new URL(normalizedUrl);
        if (isPrivateOrReserved(parsed.hostname)) {
            return {
                ok: false,
                status: 0,
                finalUrl: null,
                error: 'blocked_private_host',
            };
        }
    } catch {
        return {
            ok: false,
            status: 0,
            finalUrl: null,
            error: 'invalid_url',
        };
    }

    const probeHeaders = {
        'User-Agent': DISTRIBUTION_PROOF_VERIFY_UA,
        Accept: 'text/html,application/xhtml+xml,*/*',
    };

    const runFetch = async (method, extraHeaders = null) => {
        const response = await fetch(normalizedUrl, {
            method,
            redirect: 'follow',
            headers: extraHeaders ? { ...probeHeaders, ...extraHeaders } : probeHeaders,
            signal: AbortSignal.timeout(DISTRIBUTION_PROOF_VERIFY_TIMEOUT_MS),
        });
        const finalUrl = normalizeProofUrl(response.url || normalizedUrl) || normalizedUrl;
        const finalHost = new URL(finalUrl).hostname;
        if (isPrivateOrReserved(finalHost)) {
            return {
                ok: false,
                status: response.status,
                finalUrl,
                error: 'blocked_private_redirect',
            };
        }

        return {
            ok: response.status >= 200 && response.status < 300,
            status: response.status,
            finalUrl,
            error: null,
        };
    };

    try {
        const head = await runFetch('HEAD');
        if (head.ok) {
            return head;
        }
        const fallbackGet = await runFetch('GET', { Range: 'bytes=0-0' });
        return fallbackGet;
    } catch (error) {
        return {
            ok: false,
            status: 0,
            finalUrl: null,
            error: error?.name === 'TimeoutError' || error?.name === 'AbortError'
                ? 'timeout'
                : String(error?.message || 'fetch_failed').slice(0, 160),
        };
    }
}

async function verifyProofTargetsAndPersist(env, email, targets = [], scope = null) {
    if (!env?.KV_ANALYTICS || !email || !Array.isArray(targets) || targets.length === 0) {
        return;
    }

    const uniqueTargets = [];
    const seen = new Set();
    for (const target of targets) {
        const id = String(target?.id || '').trim();
        if (!DISTRIBUTION_SURFACE_IDS.includes(id)) continue;
        const normalizedUrl = normalizeProofUrl(target?.url || '');
        if (!normalizedUrl) continue;
        const dedupeKey = `${id}|${proofUrlKey(normalizedUrl)}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        uniqueTargets.push({ id, url: normalizedUrl });
    }

    if (!uniqueTargets.length) {
        return;
    }

    const currentRegistry = await loadUserDistributionSurfaceRegistry(env, email, scope);
    const byId = new Map(currentRegistry.entries.map((entry) => [entry.id, { ...entry }]));
    let didMutate = false;

    const verificationResults = await mapWithConcurrency(
        uniqueTargets,
        DISTRIBUTION_PROOF_VERIFY_CONCURRENCY,
        async (target) => {
            const result = await probeProofUrl(target.url);
            return {
                id: target.id,
                url: target.url,
                result,
                checkedAt: new Date().toISOString(),
            };
        }
    );

    for (const verification of verificationResults) {
        const entry = byId.get(verification.id);
        if (!entry) continue;

        const proofUrls = dedupeProofUrls([...(entry.proofUrls || []), verification.url], 10);
        const proofChecks = normalizeProofRecords(entry.proofChecks, proofUrls);
        const checkMap = new Map(proofChecks.map((record) => [proofUrlKey(record.url), record]));

        checkMap.set(proofUrlKey(verification.url), {
            url: verification.url,
            status: verification.result.ok ? 'verified' : 'failed',
            httpStatus: Number.isFinite(Number(verification.result.status))
                ? Number(verification.result.status)
                : 0,
            checkedAt: verification.checkedAt,
            verifiedAt: verification.result.ok ? verification.checkedAt : null,
            finalUrl: verification.result.finalUrl || verification.url,
            source: 'auto-verify',
            error: verification.result.error || null,
        });

        const mergedChecks = Array.from(checkMap.values()).slice(0, 24);
        const nextStatus = deriveSurfaceStatus({
            existingStatus: entry.status,
            requestedStatus: entry.status,
            apiConnectedCount: entry.apiConnectedCount,
            proofUrls,
            proofChecks: mergedChecks,
            proofTouched: true,
        });

        byId.set(verification.id, {
            ...entry,
            status: nextStatus,
            proofUrls,
            proofChecks: mergedChecks,
            lastAuditedAt: verification.checkedAt,
            updatedAt: verification.checkedAt,
        });
        didMutate = true;
    }

    if (!didMutate) {
        return;
    }

    const nextRegistry = {
        schemaVersion: DISTRIBUTION_SURFACE_SCHEMA_VERSION,
        updatedAt: new Date().toISOString(),
        entries: DISTRIBUTION_SURFACE_IDS.map((id) => {
            const entry = byId.get(id);
            if (!entry) {
                return buildDefaultEntries().find((item) => item.id === id);
            }
            return {
                ...entry,
                proofUrls: dedupeProofUrls(entry.proofUrls, 10),
                proofChecks: normalizeProofRecords(entry.proofChecks, entry.proofUrls),
            };
        }),
    };

    await env.KV_ANALYTICS.put(distributionSurfaceKey(email, scope?.scopeKey || null), JSON.stringify(nextRegistry), {
        expirationTtl: DISTRIBUTION_SURFACE_TTL_SECONDS,
    });
}

async function mapWithConcurrency(items, concurrency, worker) {
    const input = Array.isArray(items) ? items : [];
    if (!input.length) return [];

    const limit = Math.max(1, Number(concurrency || 1));
    const out = new Array(input.length);
    let index = 0;

    async function runWorker() {
        while (index < input.length) {
            const current = index;
            index += 1;
            out[current] = await worker(input[current], current);
        }
    }

    const workers = [];
    const workerCount = Math.min(limit, input.length);
    for (let i = 0; i < workerCount; i += 1) {
        workers.push(runWorker());
    }
    await Promise.all(workers);
    return out;
}

export async function loadUserDistributionSurfaceRegistry(env, email, scopeOptions = null) {
    if (!env?.KV_ANALYTICS || !email) {
        return {
            schemaVersion: DISTRIBUTION_SURFACE_SCHEMA_VERSION,
            updatedAt: null,
            entries: buildDefaultEntries(),
        };
    }
    const scope = typeof scopeOptions === 'string'
        ? { scopeKey: normalizeDistributionScopeValue(scopeOptions) || null }
        : scopeOptions && typeof scopeOptions === 'object' && Object.prototype.hasOwnProperty.call(scopeOptions, 'scopeKey')
            ? scopeOptions
            : await resolveDistributionSurfaceScope(env, email, scopeOptions || {});

    let raw = null;
    if (scope?.scopeKey) {
        raw = await env.KV_ANALYTICS
            .get(distributionSurfaceKey(email, scope.scopeKey), 'json')
            .catch(() => null);
    }

    if (!raw) {
        raw = await env.KV_ANALYTICS.get(distributionSurfaceLegacyKey(email), 'json').catch(() => null);
    }

    return normalizeStoredRegistry(raw);
}

export async function handleGetDistributionSurfaces(request, env, tenantContext = null) {
    const sessionUser = await getSessionUser(request, env);
    if (!sessionUser) {
        return new Response(JSON.stringify({ error: 'Not authenticated' }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
        });
    }

    const scope = await resolveDistributionSurfaceScope(env, sessionUser.email, {
        request,
        tenantContext,
    });
    const registry = await loadUserDistributionSurfaceRegistry(env, sessionUser.email, scope);
    return new Response(JSON.stringify({
        ok: true,
        data: registry,
        meta: {
            scopeKey: scope.scopeKey,
            scopeSource: scope.source,
        },
    }), {
        headers: {
            'Content-Type': 'application/json',
            'Cache-Control': 'private, no-store, max-age=0, must-revalidate',
            Pragma: 'no-cache',
        },
    });
}

export async function handleUpsertDistributionSurfaces(request, env, executionCtx = null, tenantContext = null) {
    const sessionUser = await getSessionUser(request, env);
    if (!sessionUser) {
        return new Response(JSON.stringify({ error: 'Not authenticated' }), {
            status: 401,
            headers: { 'Content-Type': 'application/json' },
        });
    }

    let body;
    try {
        body = await request.json();
    } catch {
        return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
            status: 400,
            headers: { 'Content-Type': 'application/json' },
        });
    }

    const rawEntries = Array.isArray(body?.entries) ? body.entries : [];
    const parsed = DistributionSurfaceRegistryUpsertSchema.safeParse({ entries: rawEntries });
    if (!parsed.success) {
        return new Response(
            JSON.stringify({
                error: 'Invalid distribution surface payload',
                details: parsed.error.issues,
            }),
            {
                status: 400,
                headers: { 'Content-Type': 'application/json' },
            }
        );
    }

    const verifyProofUrls = body?.verifyProofUrls !== false;
    const recheckFailedProofs = body?.recheckFailedProofs === true;

    const scope = await resolveDistributionSurfaceScope(env, sessionUser.email, {
        request,
        tenantContext,
    });
    const now = new Date().toISOString();
    const existing = await loadUserDistributionSurfaceRegistry(env, sessionUser.email, scope);
    const byId = new Map(existing.entries.map((entry) => [entry.id, entry]));

    const rawById = new Map(
        dedupeEntries(rawEntries)
            .filter((entry) => entry && typeof entry === 'object' && entry.id)
            .map((entry) => [String(entry.id), entry])
    );

    const verificationTargets = [];

    for (const incoming of dedupeEntries(parsed.data.entries)) {
        const current = byId.get(incoming.id) || buildDefaultEntries().find((entry) => entry.id === incoming.id);
        const rawIncoming = rawById.get(String(incoming.id)) || {};

        const hasStatusInput = Object.prototype.hasOwnProperty.call(rawIncoming, 'status');
        const hasApiCountInput = Object.prototype.hasOwnProperty.call(rawIncoming, 'apiConnectedCount');
        const hasPageCountInput = Object.prototype.hasOwnProperty.call(rawIncoming, 'pageUrlCount');
        const hasProofUrlsInput = Object.prototype.hasOwnProperty.call(rawIncoming, 'proofUrls');
        const hasProofChecksInput = Object.prototype.hasOwnProperty.call(rawIncoming, 'proofChecks');
        const hasLastAuditedInput = Object.prototype.hasOwnProperty.call(rawIncoming, 'lastAuditedAt');
        const hasNotesInput = Object.prototype.hasOwnProperty.call(rawIncoming, 'notes');
        const hasChannelHintsInput = Object.prototype.hasOwnProperty.call(rawIncoming, 'channelHints');

        const requestedStatus = hasStatusInput ? incoming.status : current.status;
        const apiConnectedCount = hasApiCountInput
            ? Math.max(0, Number(incoming.apiConnectedCount || 0))
            : Math.max(0, Number(current.apiConnectedCount || 0));

        const providedProofUrls = hasProofUrlsInput ? incoming.proofUrls : current.proofUrls;
        const proofUrls = dedupeProofUrls(providedProofUrls, 10);

        const providedProofChecks = hasProofChecksInput ? incoming.proofChecks : current.proofChecks;
        const proofChecks = normalizeProofRecords(providedProofChecks, proofUrls);

        const pageUrlCountRaw = hasPageCountInput
            ? Number(incoming.pageUrlCount || 0)
            : Number(current.pageUrlCount || 0);
        const pageUrlCount = Math.max(pageUrlCountRaw, proofUrls.length > 0 ? 1 : 0, 0);

        const nextStatus = deriveSurfaceStatus({
            existingStatus: current.status,
            requestedStatus,
            apiConnectedCount,
            proofUrls,
            proofChecks,
            proofTouched: hasProofUrlsInput || hasProofChecksInput,
        });

        const nextEntry = {
            ...current,
            id: incoming.id,
            status: nextStatus,
            apiConnectedCount,
            pageUrlCount,
            proofUrls,
            proofChecks,
            lastAuditedAt: hasLastAuditedInput
                ? normalizeIsoDatetime(incoming.lastAuditedAt)
                : normalizeIsoDatetime(current.lastAuditedAt),
            updatedAt: now,
            notes: hasNotesInput
                ? incoming.notes == null
                    ? null
                    : String(incoming.notes).slice(0, 500)
                : current.notes || null,
            channelHints: hasChannelHintsInput
                ? Array.isArray(incoming.channelHints)
                    ? incoming.channelHints.map((hint) => String(hint || '').slice(0, 120)).filter(Boolean).slice(0, 12)
                    : []
                : Array.isArray(current.channelHints)
                    ? current.channelHints.slice(0, 12)
                    : [],
        };

        byId.set(incoming.id, nextEntry);

        if (verifyProofUrls && (hasProofUrlsInput || hasProofChecksInput)) {
            for (const url of proofUrls) {
                verificationTargets.push({ id: incoming.id, url });
            }
        }

        if (verifyProofUrls && recheckFailedProofs) {
            for (const record of proofChecks) {
                if (record?.status === 'failed' && record?.url) {
                    verificationTargets.push({ id: incoming.id, url: record.url });
                }
            }
        }
    }

    const nextRegistry = {
        schemaVersion: DISTRIBUTION_SURFACE_SCHEMA_VERSION,
        updatedAt: now,
        entries: DISTRIBUTION_SURFACE_IDS.map((id) => {
            const entry = byId.get(id);
            if (entry) {
                return {
                    ...entry,
                    proofUrls: dedupeProofUrls(entry.proofUrls, 10),
                    proofChecks: normalizeProofRecords(entry.proofChecks, entry.proofUrls),
                };
            }
            return {
                id,
                status: 'not_active',
                apiConnectedCount: 0,
                pageUrlCount: 0,
                proofUrls: [],
                proofChecks: [],
                lastAuditedAt: null,
                updatedAt: null,
                notes: null,
                channelHints: [],
            };
        }),
    };

    await env.KV_ANALYTICS.put(distributionSurfaceKey(sessionUser.email, scope.scopeKey), JSON.stringify(nextRegistry), {
        expirationTtl: DISTRIBUTION_SURFACE_TTL_SECONDS,
    });

    if (
        verifyProofUrls &&
        verificationTargets.length > 0 &&
        executionCtx &&
        typeof executionCtx.waitUntil === 'function'
    ) {
        executionCtx.waitUntil(
            verifyProofTargetsAndPersist(env, sessionUser.email, verificationTargets, scope)
        );
    }

    return new Response(
        JSON.stringify({
            ok: true,
            data: nextRegistry,
            meta: {
                scopeKey: scope.scopeKey,
                scopeSource: scope.source,
                verificationQueued:
                    verifyProofUrls && executionCtx && typeof executionCtx.waitUntil === 'function'
                        ? verificationTargets.length
                        : 0,
            },
        }),
        {
            headers: { 'Content-Type': 'application/json' },
        }
    );
}
