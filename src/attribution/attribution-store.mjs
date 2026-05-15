import { hashEmail } from '../shared/pii-safe.mjs';

const DEFAULT_LOOKBACK_DAYS = 30;
const TIME_DECAY_HALF_LIFE_DAYS = 7;

function nowIso() {
    return new Date().toISOString();
}

function safeNumber(value, fallback = 0) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
}

function normalizeTenantId(value) {
    const normalized = String(value || '').trim();
    return normalized || null;
}

function normalizeOptionalText(value) {
    const normalized = String(value || '').trim();
    return normalized || null;
}

function normalizeTouchTimestamp(value) {
    if (!value) {
        return nowIso();
    }
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
        return nowIso();
    }
    return parsed.toISOString();
}

function normalizeChannel(value) {
    const normalized = String(value || '').trim().toLowerCase();
    if (!normalized) return 'unknown';
    if (normalized.includes('email')) return 'email';
    if (normalized.includes('push')) return 'push';
    if (normalized.includes('whatsapp')) return 'whatsapp';
    if (normalized.includes('sms')) return 'sms';
    if (normalized.includes('social')) return 'social';
    if (normalized.includes('search')) return 'search';
    return normalized;
}

function normalizeScore(value, fallback = 0.5) {
    const parsed = safeNumber(value, fallback);
    return Math.max(0, Math.min(1, parsed));
}

function normalizeEvidence(value) {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
        return value;
    }
    return {};
}

async function buildContactKey({ contactEmail, contactKey, contactId, visitorId }) {
    if (contactKey) {
        return String(contactKey).trim();
    }

    const normalizedEmail = String(contactEmail || '').trim().toLowerCase();
    if (normalizedEmail) {
        const emailHash = await hashEmail(normalizedEmail);
        return `email:${emailHash}`;
    }

    const normalizedContactId = String(contactId || '').trim();
    if (normalizedContactId) {
        return `contact:${normalizedContactId.toLowerCase()}`;
    }

    const normalizedVisitorId = String(visitorId || '').trim();
    if (normalizedVisitorId) {
        return `visitor:${normalizedVisitorId}`;
    }

    return null;
}

function buildSnapshotId({ conversionId, touchId, modelName }) {
    return `${conversionId}:${touchId}:${modelName}`;
}

function normalizeWeightRows(rows) {
    const positives = rows
        .map((row) => ({ ...row, rawWeight: safeNumber(row.rawWeight, 0) }))
        .filter((row) => row.rawWeight > 0);

    const totalWeight = positives.reduce((sum, row) => sum + row.rawWeight, 0);
    if (totalWeight <= 0) {
        return [];
    }

    return positives.map((row) => ({
        ...row,
        creditWeight: row.rawWeight / totalWeight,
    }));
}

function buildFirstTouchWeights(touches) {
    if (!touches.length) return [];
    return [{ touch: touches[0], rawWeight: 1 }];
}

function buildLastTouchWeights(touches) {
    if (!touches.length) return [];
    return [{ touch: touches[touches.length - 1], rawWeight: 1 }];
}

function buildLinearWeights(touches) {
    if (!touches.length) return [];
    return touches.map((touch) => ({ touch, rawWeight: 1 }));
}

function buildTimeDecayWeights(touches, conversionTs) {
    const conversionMs = new Date(conversionTs).getTime();
    return touches.map((touch) => {
        const touchMs = new Date(touch.touch_ts).getTime();
        const deltaDays = Math.max(0, (conversionMs - touchMs) / (1000 * 60 * 60 * 24));
        const rawWeight = Math.pow(0.5, deltaDays / TIME_DECAY_HALF_LIFE_DAYS);
        return {
            touch,
            rawWeight,
            deltaDays,
        };
    });
}

function buildPositionBasedWeights(touches) {
    if (!touches.length) return [];
    if (touches.length === 1) {
        return [{ touch: touches[0], rawWeight: 1 }];
    }
    if (touches.length === 2) {
        return touches.map((touch) => ({ touch, rawWeight: 0.5 }));
    }

    const first = touches[0];
    const last = touches[touches.length - 1];
    const middle = touches.slice(1, -1);
    const middleWeight = middle.length > 0 ? 0.2 / middle.length : 0;
    const rows = [
        { touch: first, rawWeight: 0.4 },
        ...middle.map((touch) => ({ touch, rawWeight: middleWeight })),
        { touch: last, rawWeight: 0.4 },
    ];
    return rows;
}

function buildObservedWeights(touches, conversionEvidence = {}) {
    const outboundRef = String(conversionEvidence?.outboundRef || '').trim();
    if (!outboundRef) {
        return [];
    }

    const matched = touches.filter((touch) => String(touch.outbound_ref || '').trim() === outboundRef);
    if (!matched.length) {
        return [];
    }

    return matched.map((touch) => ({ touch, rawWeight: 1 }));
}

async function safeAll(statement) {
    try {
        const result = await statement.all();
        return Array.isArray(result?.results) ? result.results : [];
    } catch (error) {
        if (/no such table/i.test(String(error?.message || ''))) {
            return [];
        }
        throw error;
    }
}

async function safeRun(statement) {
    try {
        await statement.run();
        return true;
    } catch (error) {
        if (/no such table/i.test(String(error?.message || ''))) {
            return false;
        }
        throw error;
    }
}

export async function observeAttributionTouch(env, payload = {}) {
    if (!env?.DB) {
        return { ok: false, reason: 'db_unavailable' };
    }

    const tenantId = normalizeTenantId(payload.tenantId || payload.siteId);
    if (!tenantId) {
        return { ok: false, reason: 'tenant_missing' };
    }

    const contactKey = await buildContactKey(payload);
    if (!contactKey) {
        return { ok: false, reason: 'contact_key_missing' };
    }

    const touchId = normalizeOptionalText(payload.touchId) || crypto.randomUUID();
    const touchTs = normalizeTouchTimestamp(payload.touchTs || payload.timestamp);
    const confidenceScore = normalizeScore(payload.confidenceScore, 0.6);
    const channel = normalizeChannel(payload.channel);
    const evidence = normalizeEvidence(payload.evidence);

    const inserted = await safeRun(
        env.DB.prepare(
            `INSERT OR REPLACE INTO contact_attribution_touches (
         touch_id, tenant_id, site_id, contact_key, visitor_id, outbound_ref,
         correlation_id, channel, source, medium, campaign, content, referrer,
         country, touch_ts, confidence_score, evidence_json, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))`
        ).bind(
            touchId,
            tenantId,
            normalizeOptionalText(payload.siteId) || tenantId,
            contactKey,
            normalizeOptionalText(payload.visitorId),
            normalizeOptionalText(payload.outboundRef),
            normalizeOptionalText(payload.correlationId),
            channel,
            normalizeOptionalText(payload.source),
            normalizeOptionalText(payload.medium),
            normalizeOptionalText(payload.campaign),
            normalizeOptionalText(payload.content),
            normalizeOptionalText(payload.referrer),
            normalizeOptionalText(payload.country),
            touchTs,
            confidenceScore,
            JSON.stringify(evidence)
        )
    );

    return {
        ok: inserted,
        tenantId,
        touchId,
        contactKey,
        touchTs,
        channel,
        confidenceScore,
    };
}

export async function observeConversionEvent(env, payload = {}) {
    if (!env?.DB) {
        return { ok: false, reason: 'db_unavailable' };
    }

    const tenantId = normalizeTenantId(payload.tenantId || payload.siteId);
    if (!tenantId) {
        return { ok: false, reason: 'tenant_missing' };
    }

    const contactKey = await buildContactKey(payload);
    if (!contactKey) {
        return { ok: false, reason: 'contact_key_missing' };
    }

    const conversionId = normalizeOptionalText(payload.conversionId) || crypto.randomUUID();
    const conversionTs = normalizeTouchTimestamp(payload.conversionTs || payload.timestamp);
    const evidence = normalizeEvidence(payload.evidence);

    const inserted = await safeRun(
        env.DB.prepare(
            `INSERT OR REPLACE INTO contact_conversion_events (
         conversion_id, tenant_id, site_id, contact_key, conversion_type,
         conversion_value, conversion_currency, conversion_ts, source_worker,
         correlation_id, evidence_json, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))`
        ).bind(
            conversionId,
            tenantId,
            normalizeOptionalText(payload.siteId) || tenantId,
            contactKey,
            normalizeOptionalText(payload.conversionType) || 'conversion',
            payload.conversionValue == null ? null : safeNumber(payload.conversionValue, 0),
            normalizeOptionalText(payload.conversionCurrency),
            conversionTs,
            normalizeOptionalText(payload.sourceWorker),
            normalizeOptionalText(payload.correlationId),
            JSON.stringify(evidence)
        )
    );

    return {
        ok: inserted,
        tenantId,
        conversionId,
        contactKey,
        conversionTs,
    };
}

export async function computeAttributionCreditsForConversion(env, payload = {}) {
    if (!env?.DB) {
        return { ok: false, reason: 'db_unavailable', credits: [] };
    }

    const tenantId = normalizeTenantId(payload.tenantId || payload.siteId);
    const conversionId = normalizeOptionalText(payload.conversionId);
    const contactKey = normalizeOptionalText(payload.contactKey);
    const conversionTs = normalizeTouchTimestamp(payload.conversionTs);
    if (!tenantId || !conversionId || !contactKey) {
        return { ok: false, reason: 'missing_inputs', credits: [] };
    }

    const lookbackDays = Math.max(1, Math.min(90, Number.parseInt(payload.lookbackDays || DEFAULT_LOOKBACK_DAYS, 10) || DEFAULT_LOOKBACK_DAYS));
    const conversionEvidence = normalizeEvidence(payload.conversionEvidence);

    const touches = await safeAll(
        env.DB.prepare(
            `SELECT touch_id, channel, source, touch_ts, outbound_ref, confidence_score
       FROM contact_attribution_touches
       WHERE tenant_id = ?
         AND contact_key = ?
         AND touch_ts <= ?
         AND touch_ts >= datetime(?, ?)
       ORDER BY touch_ts ASC`
        ).bind(tenantId, contactKey, conversionTs, conversionTs, `-${lookbackDays} days`)
    );

    if (!touches.length) {
        return { ok: true, reason: 'no_touches', credits: [] };
    }

    const modelBuilders = [
        {
            modelName: 'first_touch',
            decayPolicy: 'none',
            rows: buildFirstTouchWeights(touches),
        },
        {
            modelName: 'last_touch',
            decayPolicy: 'none',
            rows: buildLastTouchWeights(touches),
        },
        {
            modelName: 'linear',
            decayPolicy: 'uniform',
            rows: buildLinearWeights(touches),
        },
        {
            modelName: 'time_decay',
            decayPolicy: `half_life_${TIME_DECAY_HALF_LIFE_DAYS}d`,
            rows: buildTimeDecayWeights(touches, conversionTs),
        },
        {
            modelName: 'position_based',
            decayPolicy: 'u_shaped_40_20_40',
            rows: buildPositionBasedWeights(touches),
        },
        {
            modelName: 'observed',
            decayPolicy: 'outbound_ref_match',
            rows: buildObservedWeights(touches, conversionEvidence),
        },
    ];

    const writtenCredits = [];
    const computedAt = nowIso();

    for (const model of modelBuilders) {
        const normalized = normalizeWeightRows(model.rows);
        for (const row of normalized) {
            const touch = row.touch;
            const creditWeight = Math.max(0, Math.min(1, row.creditWeight));
            const attributionStrength =
                creditWeight >= 0.7
                    ? 'high'
                    : creditWeight >= 0.35
                        ? 'medium'
                        : 'low';

            const snapshotId = buildSnapshotId({
                conversionId,
                touchId: touch.touch_id,
                modelName: model.modelName,
            });

            const evidenceJson = {
                model: model.modelName,
                lookbackDays,
                decayPolicy: model.decayPolicy,
                rawWeight: Number(safeNumber(row.rawWeight, creditWeight).toFixed(6)),
                creditWeight: Number(creditWeight.toFixed(6)),
                touchChannel: touch.channel,
                touchSource: touch.source,
                touchTs: touch.touch_ts,
                touchConfidenceScore: normalizeScore(touch.confidence_score, 0),
            };

            const inserted = await safeRun(
                env.DB.prepare(
                    `INSERT OR REPLACE INTO attribution_credit_snapshots (
             id, tenant_id, site_id, conversion_id, touch_id, model_name,
             lookback_days, decay_policy, credit_weight, attribution_strength,
             evidence_json, computed_at, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))`
                ).bind(
                    snapshotId,
                    tenantId,
                    normalizeOptionalText(payload.siteId) || tenantId,
                    conversionId,
                    touch.touch_id,
                    model.modelName,
                    lookbackDays,
                    model.decayPolicy,
                    Number(creditWeight.toFixed(6)),
                    attributionStrength,
                    JSON.stringify(evidenceJson),
                    computedAt
                )
            );

            if (inserted) {
                writtenCredits.push({
                    id: snapshotId,
                    modelName: model.modelName,
                    touchId: touch.touch_id,
                    creditWeight: Number(creditWeight.toFixed(6)),
                    attributionStrength,
                });
            }
        }
    }

    return {
        ok: true,
        conversionId,
        computedAt,
        credits: writtenCredits,
    };
}

export async function getAttributionHealthSummary(env, options = {}) {
    if (!env?.DB) {
        return {
            source: 'attribution-d1',
            available: false,
            reason: 'db_unavailable',
            windowDays: Math.max(1, Math.min(90, Number.parseInt(options.windowDays || 30, 10) || 30)),
        };
    }

    const tenantId = normalizeTenantId(options.tenantId || options.siteId);
    const siteId = normalizeTenantId(options.siteId || options.tenantId);
    const windowDays = Math.max(1, Math.min(90, Number.parseInt(options.windowDays || 30, 10) || 30));
    if (!tenantId) {
        return {
            source: 'attribution-d1',
            available: false,
            reason: 'tenant_missing',
            windowDays,
        };
    }

    const [touchRow, conversionRow, creditedRow, channelRows, modelRows] = await Promise.all([
        safeAll(
            env.DB.prepare(
                `SELECT
           COUNT(*) AS touches,
           SUM(CASE WHEN confidence_score >= 0.7 THEN 1 ELSE 0 END) AS high_confidence_touches,
           COUNT(DISTINCT contact_key) AS touched_contacts
         FROM contact_attribution_touches
         WHERE tenant_id = ?
           AND touch_ts >= datetime('now', ?)`
            ).bind(tenantId, `-${windowDays} days`)
        ),
        safeAll(
            env.DB.prepare(
                `SELECT
           COUNT(*) AS conversions,
           COUNT(DISTINCT contact_key) AS converted_contacts
         FROM contact_conversion_events
         WHERE tenant_id = ?
           AND conversion_ts >= datetime('now', ?)`
            ).bind(tenantId, `-${windowDays} days`)
        ),
        safeAll(
            env.DB.prepare(
                `SELECT COUNT(DISTINCT conversion_id) AS credited_conversions
         FROM attribution_credit_snapshots
         WHERE tenant_id = ?
           AND computed_at >= datetime('now', ?)`
            ).bind(tenantId, `-${windowDays} days`)
        ),
        safeAll(
            env.DB.prepare(
                `SELECT
           t.channel AS channel,
           COUNT(*) AS touch_count,
           SUM(CASE WHEN t.confidence_score >= 0.7 THEN 1 ELSE 0 END) AS high_confidence,
           SUM(CASE WHEN s.model_name = 'time_decay' THEN s.credit_weight ELSE 0 END) AS time_decay_credit,
           SUM(CASE WHEN s.model_name = 'last_touch' THEN s.credit_weight ELSE 0 END) AS last_touch_credit
         FROM contact_attribution_touches t
         LEFT JOIN attribution_credit_snapshots s
           ON s.tenant_id = t.tenant_id
          AND s.touch_id = t.touch_id
          AND s.computed_at >= datetime('now', ?)
         WHERE t.tenant_id = ?
           AND t.touch_ts >= datetime('now', ?)
         GROUP BY t.channel
         ORDER BY time_decay_credit DESC, touch_count DESC
         LIMIT 10`
            ).bind(`-${windowDays} days`, tenantId, `-${windowDays} days`)
        ),
        safeAll(
            env.DB.prepare(
                `SELECT model_name, COUNT(*) AS rows_written, AVG(credit_weight) AS avg_credit
         FROM attribution_credit_snapshots
         WHERE tenant_id = ?
           AND computed_at >= datetime('now', ?)
         GROUP BY model_name
         ORDER BY rows_written DESC`
            ).bind(tenantId, `-${windowDays} days`)
        ),
    ]);

    const touches = safeNumber(touchRow?.[0]?.touches, 0);
    const highConfidenceTouches = safeNumber(touchRow?.[0]?.high_confidence_touches, 0);
    const touchedContacts = safeNumber(touchRow?.[0]?.touched_contacts, 0);
    const conversions = safeNumber(conversionRow?.[0]?.conversions, 0);
    const convertedContacts = safeNumber(conversionRow?.[0]?.converted_contacts, 0);
    const creditedConversions = safeNumber(creditedRow?.[0]?.credited_conversions, 0);

    const coverage = conversions > 0 ? Math.max(0, Math.min(1, creditedConversions / conversions)) : 0;
    const confidenceRatio = touches > 0 ? Math.max(0, Math.min(1, highConfidenceTouches / touches)) : 0;

    const byChannel = (Array.isArray(channelRows) ? channelRows : []).map((row) => ({
        channel: String(row?.channel || 'unknown'),
        touchCount: safeNumber(row?.touch_count, 0),
        highConfidenceTouches: safeNumber(row?.high_confidence, 0),
        timeDecayCredit: Number(safeNumber(row?.time_decay_credit, 0).toFixed(6)),
        lastTouchCredit: Number(safeNumber(row?.last_touch_credit, 0).toFixed(6)),
    }));

    const modelMix = (Array.isArray(modelRows) ? modelRows : []).map((row) => ({
        modelName: String(row?.model_name || 'unknown'),
        rowsWritten: safeNumber(row?.rows_written, 0),
        avgCredit: Number(safeNumber(row?.avg_credit, 0).toFixed(6)),
    }));

    const totalChannels = byChannel.length;
    const channelsWithCredit = byChannel.filter((row) => row.timeDecayCredit > 0 || row.lastTouchCredit > 0).length;

    return {
        source: 'attribution-d1',
        available: true,
        tenantId,
        siteId,
        windowDays,
        totals: {
            touches,
            highConfidenceTouches,
            touchedContacts,
            conversions,
            convertedContacts,
            creditedConversions,
        },
        coverage: {
            conversionCoverage: Number(coverage.toFixed(3)),
            confidenceRatio: Number(confidenceRatio.toFixed(3)),
            channelsWithCredit,
            totalChannels,
            channelCoverage: totalChannels > 0 ? Number((channelsWithCredit / totalChannels).toFixed(3)) : 0,
        },
        byChannel,
        modelMix,
        generatedAt: nowIso(),
    };
}
