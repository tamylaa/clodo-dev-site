/**
 * Reseller Billing Store — D1-backed system of record for partner price books
 * and downstream invoice export records.
 */

import {
    DOWNSTREAM_INVOICE_EXPORTS_TABLE_SQL,
    QUERIES,
    RESELLER_PRICE_BOOK_ITEMS_TABLE_SQL,
    RESELLER_PRICE_BOOKS_TABLE_SQL,
} from './d1-schema.mjs';

const PRICE_BOOK_STATUSES = new Set(['draft', 'active', 'archived']);
const METRIC_CODES = new Set(['base_monthly', 'ai_call', 'ai_1k_token', 'seat', 'overage_flat']);
const BILLING_UNITS = new Set(['flat', 'month', 'call', '1k_tokens', 'seat']);
const INVOICE_FORMATS = new Set(['none', 'csv', 'json', 'pdf']);
const EXPORT_STATUSES = new Set(['generated', 'exported', 'failed']);
const _initializedDbs = new WeakSet();

function _nowSeconds() {
    return Math.floor(Date.now() / 1000);
}

function _safeText(value = '', max = 500) {
    return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function _safeUpperCurrency(value = 'USD') {
    const normalized = _safeText(value, 8).toUpperCase();
    return /^[A-Z]{3}$/.test(normalized) ? normalized : 'USD';
}

function _safeInt(value, fallback = 0) {
    const num = Number(value);
    return Number.isFinite(num) ? Math.max(0, Math.round(num)) : fallback;
}

function _safeJson(value, fallback = null) {
    if (value == null || value === '') {
        return fallback;
    }
    if (typeof value === 'object') {
        return value;
    }
    if (typeof value === 'string') {
        try {
            return JSON.parse(value);
        } catch {
            return fallback;
        }
    }
    return fallback;
}

function _normalizeDateToken(value, fallback = '') {
    const token = _safeText(value, 32);
    return /^\d{4}-\d{2}-\d{2}$/.test(token) ? token : fallback;
}

function _sanitizeToken(value = '', fallback = 'record') {
    const normalized = String(value || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 40);
    return normalized || fallback;
}

function _normalizeSiteScope(siteId = '') {
    const normalized = String(siteId || '').trim();
    if (!normalized || normalized.length > 180 || /\s/.test(normalized)) {
        throw new Error('A valid tenant/site scope is required for D1 reseller billing operations');
    }
    return normalized;
}

function _newId(prefix, siteId) {
    return `${prefix}_${_sanitizeToken(siteId, 'site')}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function _allRows(result) {
    if (Array.isArray(result)) {
        return result;
    }
    if (Array.isArray(result?.results)) {
        return result.results;
    }
    return [];
}

function _splitSqlStatements(sql = '') {
    return String(sql)
        .split(/;\s*(?:\r?\n|$)/)
        .map((statement) => statement.trim())
        .filter(Boolean);
}

async function _ensureReady(db) {
    if (!db?.prepare) {
        throw new Error('D1 database binding is required for reseller billing system of record');
    }
    if (_initializedDbs.has(db)) {
        return;
    }
    await ensureResellerBillingTables(db);
    _initializedDbs.add(db);
}

function _normalizeLineItems(input = [], priceBookId) {
    const rawItems = Array.isArray(input) ? input : [];
    return rawItems
        .map((item, index) => {
            const metricCode = METRIC_CODES.has(item?.metricCode) ? item.metricCode : null;
            if (!metricCode) {
                return null;
            }
            const billingUnit = BILLING_UNITS.has(item?.billingUnit) ? item.billingUnit : 'flat';
            return {
                id: _safeText(item?.id, 120) || `${priceBookId}_${metricCode}_${index + 1}`,
                priceBookId,
                metricCode,
                billingUnit,
                unitPriceCents: _safeInt(item?.unitPriceCents, 0),
                includedUnits: _safeInt(item?.includedUnits, 0),
                displayName: _safeText(item?.displayName, 120) || metricCode.replace(/_/g, ' '),
                metadata: _safeJson(item?.metadata, {}),
            };
        })
        .filter(Boolean);
}

function _deriveLineItemsFromUsagePricing(input = {}) {
    const usagePricing = input?.usagePricing || {};
    const items = [];

    if (Number(usagePricing?.baseMonthlyCents) > 0) {
        items.push({ metricCode: 'base_monthly', billingUnit: 'month', unitPriceCents: usagePricing.baseMonthlyCents });
    }
    if (Number(usagePricing?.aiCallCents) > 0 || Number(usagePricing?.includedAiCalls) > 0) {
        items.push({
            metricCode: 'ai_call',
            billingUnit: 'call',
            unitPriceCents: usagePricing.aiCallCents,
            includedUnits: usagePricing.includedAiCalls,
        });
    }
    if (Number(usagePricing?.ai1kTokenCents) > 0 || Number(usagePricing?.includedTokens) > 0) {
        items.push({
            metricCode: 'ai_1k_token',
            billingUnit: '1k_tokens',
            unitPriceCents: usagePricing.ai1kTokenCents,
            includedUnits: Math.ceil((Number(usagePricing.includedTokens) || 0) / 1000),
        });
    }

    return items;
}

export async function ensureResellerBillingTables(db) {
    for (const statement of [
        ..._splitSqlStatements(RESELLER_PRICE_BOOKS_TABLE_SQL),
        ..._splitSqlStatements(RESELLER_PRICE_BOOK_ITEMS_TABLE_SQL),
        ..._splitSqlStatements(DOWNSTREAM_INVOICE_EXPORTS_TABLE_SQL),
    ]) {
        await db.prepare(statement).run();
    }
}

export function normalizeResellerPriceBook(siteId, input = {}, options = {}) {
    const id = _safeText(input?.id, 120) || _newId('pb', siteId);
    const rawLineItems = Array.isArray(input?.lineItems) && input.lineItems.length
        ? input.lineItems
        : _deriveLineItemsFromUsagePricing(input);

    return {
        id,
        siteId,
        name: _safeText(input?.name, 120) || 'Default Reseller Price Book',
        currency: _safeUpperCurrency(input?.currency || options?.currency || 'USD'),
        status: PRICE_BOOK_STATUSES.has(input?.status) ? input.status : 'draft',
        notes: _safeText(input?.notes, 500),
        effectiveFrom: _normalizeDateToken(input?.effectiveFrom),
        effectiveTo: _normalizeDateToken(input?.effectiveTo),
        createdBy: _safeText(options?.updatedBy || input?.createdBy || 'system', 160),
        lineItems: _normalizeLineItems(rawLineItems, id),
    };
}

function _hydratePriceBookRecord(row = {}, lineItems = []) {
    if (!row?.id) {
        return null;
    }
    return {
        id: row.id,
        siteId: row.site_id,
        name: row.name,
        currency: row.currency || 'USD',
        status: row.status || 'draft',
        notes: row.notes || '',
        effectiveFrom: row.effective_from || '',
        effectiveTo: row.effective_to || '',
        createdBy: row.created_by || '',
        createdAt: Number(row.created_at || 0),
        updatedAt: Number(row.updated_at || 0),
        lineItems,
    };
}

function _hydrateInvoiceExportRecord(row = {}) {
    return {
        id: row.id,
        siteId: row.site_id,
        priceBookId: row.price_book_id || null,
        invoiceFormat: row.invoice_format || 'json',
        status: row.status || 'generated',
        periodStart: row.period_start,
        periodEnd: row.period_end,
        currency: row.currency || 'USD',
        estimatedWholesaleCents: Number(row.estimated_wholesale_cents || 0),
        estimatedRetailCents: Number(row.estimated_retail_cents || 0),
        estimatedMarginCents: Number(row.estimated_margin_cents || 0),
        usageSnapshot: _safeJson(row.usage_snapshot, {}),
        exportPayload: _safeJson(row.export_payload, {}),
        createdBy: row.created_by || '',
        createdAt: Number(row.created_at || 0),
        updatedAt: Number(row.updated_at || 0),
    };
}

export async function getResellerPriceBook(db, siteId, priceBookId) {
    await _ensureReady(db);
    const scopedSiteId = _normalizeSiteScope(siteId);
    const row = await db.prepare(QUERIES.getResellerPriceBookById).bind(scopedSiteId, priceBookId).first();
    if (!row) {
        return null;
    }
    const itemsResult = await db.prepare(QUERIES.listResellerPriceBookItems).bind(scopedSiteId, row.id).all();
    const lineItems = _allRows(itemsResult).map((item) => ({
        id: item.id,
        priceBookId: item.price_book_id,
        metricCode: item.metric_code,
        billingUnit: item.billing_unit,
        unitPriceCents: Number(item.unit_price_cents || 0),
        includedUnits: Number(item.included_units || 0),
        displayName: item.display_name || item.metric_code,
        metadata: _safeJson(item.metadata, {}),
        createdAt: Number(item.created_at || 0),
        updatedAt: Number(item.updated_at || 0),
    }));
    return _hydratePriceBookRecord(row, lineItems);
}

export async function getActiveResellerPriceBook(db, siteId) {
    await _ensureReady(db);
    const scopedSiteId = _normalizeSiteScope(siteId);
    const row = await db.prepare(QUERIES.getLatestResellerPriceBook).bind(scopedSiteId).first();
    if (!row) {
        return null;
    }
    return getResellerPriceBook(db, scopedSiteId, row.id);
}

export async function listResellerPriceBooks(db, siteId, options = {}) {
    await _ensureReady(db);
    const scopedSiteId = _normalizeSiteScope(siteId);
    const limit = Math.max(1, Math.min(Number(options.limit) || 10, 50));
    const result = await db.prepare(QUERIES.listResellerPriceBooks).bind(scopedSiteId, limit).all();
    const rows = _allRows(result);

    const books = [];
    for (const row of rows) {
        books.push(await getResellerPriceBook(db, scopedSiteId, row.id));
    }
    return books.filter(Boolean);
}

export async function upsertResellerPriceBook(db, siteId, input = {}, options = {}) {
    await _ensureReady(db);
    const scopedSiteId = _normalizeSiteScope(siteId);
    const now = _nowSeconds();
    const normalized = normalizeResellerPriceBook(scopedSiteId, input, options);

    await db.prepare(QUERIES.upsertResellerPriceBook).bind(
        normalized.id,
        scopedSiteId,
        normalized.name,
        normalized.currency,
        normalized.status,
        normalized.notes,
        normalized.effectiveFrom || null,
        normalized.effectiveTo || null,
        normalized.createdBy,
        now,
        now
    ).run();

    if (normalized.status === 'active') {
        await db.prepare(QUERIES.archiveOtherActiveResellerPriceBooks).bind(now, scopedSiteId, normalized.id).run();
    }

    await db.prepare(QUERIES.deleteResellerPriceBookItems).bind(scopedSiteId, normalized.id).run();
    for (const item of normalized.lineItems) {
        await db.prepare(QUERIES.insertResellerPriceBookItemScoped).bind(
            item.id,
            item.metricCode,
            item.billingUnit,
            item.unitPriceCents,
            item.includedUnits,
            item.displayName,
            JSON.stringify(item.metadata || {}),
            now,
            now,
            scopedSiteId,
            normalized.id
        ).run();
    }

    return getResellerPriceBook(db, scopedSiteId, normalized.id);
}

export async function getDownstreamInvoiceExport(db, siteId, exportId) {
    await _ensureReady(db);
    const scopedSiteId = _normalizeSiteScope(siteId);
    const row = await db.prepare(QUERIES.getDownstreamInvoiceExportById).bind(scopedSiteId, exportId).first();
    return row ? _hydrateInvoiceExportRecord(row) : null;
}

export async function getDownstreamInvoiceExportForPeriod(db, siteId, periodStart, periodEnd) {
    await _ensureReady(db);
    const scopedSiteId = _normalizeSiteScope(siteId);
    const normalizedPeriodStart = _normalizeDateToken(periodStart, '');
    const normalizedPeriodEnd = _normalizeDateToken(periodEnd, '');
    if (!normalizedPeriodStart || !normalizedPeriodEnd) {
        return null;
    }

    const row = await db
        .prepare(QUERIES.getDownstreamInvoiceExportByPeriod)
        .bind(scopedSiteId, normalizedPeriodStart, normalizedPeriodEnd)
        .first();
    return row ? _hydrateInvoiceExportRecord(row) : null;
}

export async function recordDownstreamInvoiceExport(db, siteId, input = {}, options = {}) {
    await _ensureReady(db);
    const scopedSiteId = _normalizeSiteScope(siteId);
    const now = _nowSeconds();
    const id = _safeText(input?.id, 120) || _newId('invexp', scopedSiteId);
    const invoiceFormat = INVOICE_FORMATS.has(input?.invoiceFormat) ? input.invoiceFormat : 'json';
    const status = EXPORT_STATUSES.has(input?.status) ? input.status : 'generated';
    const periodStart = _normalizeDateToken(input?.periodStart, new Date().toISOString().slice(0, 10));
    const periodEnd = _normalizeDateToken(input?.periodEnd, new Date().toISOString().slice(0, 10));
    const enforcePeriodUniqueness = options?.enforcePeriodUniqueness !== false;
    let scopedPriceBookId = _safeText(input?.priceBookId, 120) || null;

    if (scopedPriceBookId) {
        const owner = await db
            .prepare(QUERIES.getResellerPriceBookById)
            .bind(scopedSiteId, scopedPriceBookId)
            .first();
        if (!owner?.id) {
            scopedPriceBookId = null;
        }
    }

    if (enforcePeriodUniqueness) {
        const existing = await getDownstreamInvoiceExportForPeriod(
            db,
            scopedSiteId,
            periodStart,
            periodEnd
        );
        if (existing) {
            return existing;
        }
    }

    await db.prepare(QUERIES.insertDownstreamInvoiceExport).bind(
        id,
        scopedSiteId,
        scopedPriceBookId,
        invoiceFormat,
        status,
        periodStart,
        periodEnd,
        _safeUpperCurrency(input?.currency || 'USD'),
        _safeInt(input?.estimatedWholesaleCents, 0),
        _safeInt(input?.estimatedRetailCents, 0),
        _safeInt(input?.estimatedMarginCents, 0),
        JSON.stringify(_safeJson(input?.usageSnapshot, {})),
        JSON.stringify(_safeJson(input?.exportPayload, {})),
        _safeText(options?.createdBy || input?.createdBy || 'system', 160),
        now,
        now
    ).run();

    return getDownstreamInvoiceExport(db, scopedSiteId, id);
}

export async function listDownstreamInvoiceExports(db, siteId, options = {}) {
    await _ensureReady(db);
    const scopedSiteId = _normalizeSiteScope(siteId);
    const limit = Math.max(1, Math.min(Number(options.limit) || 20, 100));
    const result = await db.prepare(QUERIES.listDownstreamInvoiceExports).bind(scopedSiteId, limit).all();
    return _allRows(result).map((row) => _hydrateInvoiceExportRecord(row));
}
