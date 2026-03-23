/**
 * Answer Surface Trendline (Phase 3-B)
 *
 * Produces grouped ownership snapshots (geo/aeo/aio) and persists
 * daily/weekly/monthly rollups to R2.
 */

const GROUPS = ['geo', 'aeo', 'aio', 'pz'];

const GEO_RE = /\b(near me|nearby|map|maps|directions|local|location|city|service area)\b/i;
const AEO_RE = /^(what|how|why|when|where|who|can|does|is|should|will)\b/i;
const AIO_RE = /\b(ai|overview|assistant|chatgpt|copilot|gemini|llm|generative)\b/i;

/**
 * Build an answer-surface ownership snapshot.
 *
 * @param {Object} consolidatedData
 * @param {Object} options
 * @param {string} options.tenantId
 * @param {string} options.siteId
 * @param {string} [options.querySetId]
 * @param {string} [options.window]
 * @param {Object} [options.dimensions]
 * @param {Date} [options.capturedAt]
 * @returns {Object}
 */
export function buildOwnershipSnapshot(consolidatedData, options) {
    const {
        tenantId,
        siteId,
        querySetId = 'default',
        window = 'daily',
        dimensions = {},
        capturedAt = new Date(),
    } = options || {};

    if (!tenantId || !siteId) {
        throw new Error('buildOwnershipSnapshot requires tenantId and siteId');
    }

    const queries = consolidatedData?.gsc?.queries || consolidatedData?.queries || [];
    const groups = {
        geo: { owned: 0, eligible: 0, share: 0 },
        aeo: { owned: 0, eligible: 0, share: 0 },
        aio: { owned: 0, eligible: 0, share: 0 },
        pz:  { owned: 0, eligible: 0, share: 0 },
    };

    for (const q of queries) {
        const query = String(q?.query || '').trim();
        const impressions = q?.impressions || 0;
        if (!query || impressions <= 0) { continue; }

        const matched = _classifyGroups(query);
        for (const group of matched) {
            groups[group].eligible += 1;
            if (_isOwned(q)) {
                groups[group].owned += 1;
            }
        }
    }

    // Position-zero group: question queries tracked at position ≤ 1 (featured
    // snippet capture). Handled separately because its owned threshold (pos ≤ 1)
    // differs from the other groups (pos ≤ 3 via _isOwned).
    for (const q of queries) {
        const query = String(q?.query || '').trim();
        const impressions = q?.impressions || 0;
        if (!query || impressions <= 0) { continue; }
        if (!AEO_RE.test(query)) { continue; }
        const pos = Number(q?.position || 0);
        if (!Number.isFinite(pos) || pos <= 0) { continue; }
        groups.pz.eligible += 1;
        if (pos <= 1) { groups.pz.owned += 1; }
    }

    for (const group of GROUPS) {
        const g = groups[group];
        g.share = g.eligible > 0 ? Number((g.owned / g.eligible).toFixed(4)) : 0;
    }

    return {
        schemaVersion: 1,
        tenantId,
        siteId,
        capturedAt: capturedAt.toISOString(),
        window,
        querySetId,
        groups,
        dimensions,
    };
}

/**
 * Aggregate ownership snapshots into a rollup document.
 *
 * @param {Object[]} snapshots
 * @param {Object} options
 * @param {'daily'|'weekly'|'monthly'} options.period
 * @param {string} options.periodKey
 * @param {string} options.tenantId
 * @param {string} options.siteId
 * @param {Object|null} [options.previousRollup]
 * @returns {Object}
 */
export function aggregateOwnershipSnapshots(snapshots, options) {
    const {
        period,
        periodKey,
        tenantId,
        siteId,
        previousRollup = null,
    } = options || {};

    if (!period || !periodKey || !tenantId || !siteId) {
        throw new Error('aggregateOwnershipSnapshots requires period, periodKey, tenantId, siteId');
    }

    const usable = Array.isArray(snapshots) ? snapshots.filter(Boolean) : [];
    const groups = {};

    for (const group of GROUPS) {
        const totals = usable.reduce((acc, s) => {
            const g = s?.groups?.[group];
            if (!g) { return acc; }
            acc.owned += Number(g.owned || 0);
            acc.eligible += Number(g.eligible || 0);
            return acc;
        }, { owned: 0, eligible: 0 });

        const share = totals.eligible > 0 ? totals.owned / totals.eligible : 0;
        const prevShare = previousRollup?.groups?.[group]?.share;

        groups[group] = {
            share: Number(share.toFixed(4)),
            delta: Number((share - Number(prevShare || 0)).toFixed(4)),
            samples: totals.eligible,
        };
    }

    return {
        schemaVersion: 1,
        period,
        periodKey,
        tenantId,
        siteId,
        groups,
        generatedAt: new Date().toISOString(),
    };
}

/**
 * Persist snapshot + rollups to R2. Safe no-op if R2 binding is absent.
 *
 * @param {Object} r2
 * @param {Object} consolidatedData
 * @param {Object} options
 * @param {string} options.tenantId
 * @param {string} options.siteId
 * @param {string} [options.querySetId]
 * @param {Object} [options.dimensions]
 * @param {Date} [options.capturedAt]
 * @returns {Promise<Object|null>}
 */
export async function persistOwnershipTrendlineToR2(r2, consolidatedData, options) {
    if (!r2) { return null; }

    const capturedAt = options?.capturedAt || new Date();
    const snapshot = buildOwnershipSnapshot(consolidatedData, {
        ...options,
        capturedAt,
        window: 'daily',
    });

    const keys = buildOwnershipKeys(snapshot, capturedAt);

    await r2.put(keys.snapshot, JSON.stringify(snapshot), {
        httpMetadata: { contentType: 'application/json' },
    });

    const previousDaily = await _readJson(r2, keys.previousDaily);
    const dailyRollup = aggregateOwnershipSnapshots([snapshot], {
        period: 'daily',
        periodKey: keys.periods.daily,
        tenantId: snapshot.tenantId,
        siteId: snapshot.siteId,
        previousRollup: previousDaily,
    });

    await r2.put(keys.dailyRollup, JSON.stringify(dailyRollup), {
        httpMetadata: { contentType: 'application/json' },
    });

    const previousWeekly = await _readJson(r2, keys.previousWeekly);
    const weeklyRollup = aggregateOwnershipSnapshots([snapshot], {
        period: 'weekly',
        periodKey: keys.periods.weekly,
        tenantId: snapshot.tenantId,
        siteId: snapshot.siteId,
        previousRollup: previousWeekly,
    });

    await r2.put(keys.weeklyRollup, JSON.stringify(weeklyRollup), {
        httpMetadata: { contentType: 'application/json' },
    });

    const previousMonthly = await _readJson(r2, keys.previousMonthly);
    const monthlyRollup = aggregateOwnershipSnapshots([snapshot], {
        period: 'monthly',
        periodKey: keys.periods.monthly,
        tenantId: snapshot.tenantId,
        siteId: snapshot.siteId,
        previousRollup: previousMonthly,
    });

    await r2.put(keys.monthlyRollup, JSON.stringify(monthlyRollup), {
        httpMetadata: { contentType: 'application/json' },
    });

    return { snapshot, dailyRollup, weeklyRollup, monthlyRollup, keys };
}

/**
 * Load latest ownership trendline rollups from R2.
 *
 * Returns a normalized contract for cockpit consumption.
 *
 * @param {Object} r2
 * @param {Object} options
 * @param {string} options.tenantId
 * @param {string} options.siteId
 * @param {Date} [options.capturedAt]
 * @returns {Promise<Object|null>}
 */
export async function loadOwnershipRollupsFromR2(r2, options) {
    if (!r2) { return null; }

    const capturedAt = options?.capturedAt || new Date();
    const tenantId = options?.tenantId;
    const siteId = options?.siteId;
    if (!tenantId || !siteId) { return null; }

    const keys = buildOwnershipKeys({ tenantId, siteId, querySetId: 'default' }, capturedAt);

    const [daily, weekly, monthly, previousDaily] = await Promise.all([
        _readJson(r2, keys.dailyRollup),
        _readJson(r2, keys.weeklyRollup),
        _readJson(r2, keys.monthlyRollup),
        _readJson(r2, keys.previousDaily),
    ]);

    const normalizedDaily = normalizeOwnershipRollup(daily, previousDaily);
    const normalizedWeekly = normalizeOwnershipRollup(weekly, null);
    const normalizedMonthly = normalizeOwnershipRollup(monthly, null);

    if (!normalizedDaily && !normalizedWeekly && !normalizedMonthly) {
        return null;
    }

    return {
        schemaVersion: 1,
        tenantId,
        siteId,
        periods: keys.periods,
        rollups: {
            daily: normalizedDaily,
            weekly: normalizedWeekly,
            monthly: normalizedMonthly,
        },
        generatedAt: new Date().toISOString(),
    };
}

/**
 * Normalize rollup groups to include confidenceHint for UI rendering.
 *
 * @param {Object|null} rollup
 * @param {Object|null} previousFallback
 * @returns {Object|null}
 */
export function normalizeOwnershipRollup(rollup, previousFallback = null) {
    if (!rollup || !rollup.groups) { return null; }

    const groups = {};
    for (const group of GROUPS) {
        const g = rollup.groups[group] || {};
        const prevShare = previousFallback?.groups?.[group]?.share;
        const samples = Number(g.samples || 0);
        const share = Number(g.share || 0);
        const computedDelta = Number((share - Number(prevShare || 0)).toFixed(4));

        groups[group] = {
            share: Number(share.toFixed(4)),
            delta: Number.isFinite(g.delta) ? Number(g.delta) : computedDelta,
            samples,
            confidenceHint: _confidenceHint(samples),
        };
    }

    return {
        period: rollup.period,
        periodKey: rollup.periodKey,
        groups,
        generatedAt: rollup.generatedAt || null,
    };
}

/**
 * Build deterministic R2 keys for snapshot and rollups.
 *
 * @param {Object} snapshot
 * @param {Date} capturedAt
 * @returns {Object}
 */
export function buildOwnershipKeys(snapshot, capturedAt) {
    const tenantId = snapshot.tenantId;
    const siteId = snapshot.siteId;
    const ts = _toIsoSafe(capturedAt);

    const yyyy = ts.slice(0, 4);
    const mm = ts.slice(5, 7);
    const dd = ts.slice(8, 10);

    const dateOnly = `${yyyy}-${mm}-${dd}`;
    const isoWeek = _isoWeekKey(capturedAt);
    const prevDate = _shiftDate(capturedAt, -1);
    const prevDateKey = _dateKey(prevDate);
    const prevWeek = _shiftDate(capturedAt, -7);
    const prevMonth = _prevMonth(capturedAt);

    const querySetId = snapshot.querySetId || 'default';

    return {
        snapshot: `ownership/v1/snapshots/${tenantId}/${siteId}/${yyyy}/${mm}/${dd}/${ts}-${querySetId}.json`,
        dailyRollup: `ownership/v1/rollups/daily/${tenantId}/${siteId}/${yyyy}/${mm}/${dd}.json`,
        weeklyRollup: `ownership/v1/rollups/weekly/${tenantId}/${siteId}/${isoWeek}.json`,
        monthlyRollup: `ownership/v1/rollups/monthly/${tenantId}/${siteId}/${yyyy}-${mm}.json`,
        previousDaily: `ownership/v1/rollups/daily/${tenantId}/${siteId}/${prevDateKey.slice(0, 4)}/${prevDateKey.slice(5, 7)}/${prevDateKey.slice(8, 10)}.json`,
        previousWeekly: `ownership/v1/rollups/weekly/${tenantId}/${siteId}/${_isoWeekKey(prevWeek)}.json`,
        previousMonthly: `ownership/v1/rollups/monthly/${tenantId}/${siteId}/${prevMonth}.json`,
        periods: {
            daily: dateOnly,
            weekly: isoWeek,
            monthly: `${yyyy}-${mm}`,
        },
    };
}

function _classifyGroups(query) {
    const groups = [];
    if (GEO_RE.test(query)) { groups.push('geo'); }
    if (AEO_RE.test(query)) { groups.push('aeo'); }
    if (AIO_RE.test(query)) { groups.push('aio'); }

    // Keep coverage deterministic: unmatched queries still contribute to AEO as generic answer intent.
    if (groups.length === 0) { groups.push('aeo'); }
    return groups;
}

function _isOwned(queryRow) {
    const position = Number(queryRow?.position || 0);
    if (!Number.isFinite(position) || position <= 0) { return false; }
    return position <= 3;
}

async function _readJson(r2, key) {
    try {
        const obj = await r2.get(key);
        if (!obj) { return null; }
        return await obj.json();
    } catch {
        return null;
    }
}

function _toIsoSafe(value) {
    return new Date(value).toISOString().replace(/[:.]/g, '-');
}

function _shiftDate(date, dayDelta) {
    const d = new Date(date);
    d.setUTCDate(d.getUTCDate() + dayDelta);
    return d;
}

function _dateKey(date) {
    return new Date(date).toISOString().slice(0, 10);
}

function _prevMonth(date) {
    const d = new Date(date);
    d.setUTCMonth(d.getUTCMonth() - 1);
    const y = d.getUTCFullYear();
    const m = String(d.getUTCMonth() + 1).padStart(2, '0');
    return `${y}-${m}`;
}

function _confidenceHint(samples) {
    if (samples >= 80) { return 'high'; }
    if (samples >= 25) { return 'medium'; }
    return 'low';
}

function _isoWeekKey(date) {
    const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
    d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
    const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
    const week = Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
    return `${d.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}
