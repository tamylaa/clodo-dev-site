/**
 * Extracted billing reseller and invoice-export handlers for tenant routes.
 *
 * Keeps the route dispatcher in `tenant-api.mjs` focused on URL matching while
 * grouping D1-backed billing posture, price-book, and artifact flows together.
 */

import { saveConfig } from '@internal/cloudflare-wl-platform/config';
import {
    USAGE_EVENT_TYPE,
    aggregateTenantUsage,
    buildDownstreamInvoiceRecord,
    computeResellerMargin,
    RESELLER_MARGIN_MODE,
    resolveBillingReseller,
} from '../config/billing-reseller.mjs';
import {
    getActiveResellerPriceBook,
    getDownstreamInvoiceExport,
    getResellerPriceBook,
    listDownstreamInvoiceExports,
    listResellerPriceBooks,
    recordDownstreamInvoiceExport,
    upsertResellerPriceBook,
} from '../database/reseller-billing-store.mjs';
import { createAIMeter } from './ai-meter.mjs';
import { buildBillingResellerSummary } from './billing-reseller-service.mjs';
import {
    buildInvoiceExportArtifactBundle,
    buildInvoiceExportDownloadMetadata,
    selectInvoiceExportArtifact,
} from './invoice-artifact-service.mjs';
import { resolveTenantContextForSite } from '@internal/cloudflare-wl-platform/tenancy';

function defaultJson(payload, status = 200) {
    return new Response(JSON.stringify(payload), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
}

async function defaultTenantExists(env, siteId) {
    if (!env?.KV_ANALYTICS?.get || !siteId) {
        return true;
    }

    const registry = await env.KV_ANALYTICS.get(`tenant-registry:${siteId}`, { type: 'json' }).catch(
        () => null
    );
    return Boolean(registry?.siteId || registry?.id || registry);
}

function requireHelpers(helpers = {}) {
    return {
        tenantExists: helpers.tenantExists || defaultTenantExists,
        json: helpers.json || defaultJson,
        getTenantRegistryEntry: helpers.getTenantRegistryEntry,
        buildTenantSiteSeed: helpers.buildTenantSiteSeed,
        buildAuditContext: helpers.buildAuditContext,
    };
}

function normalizePeriodToken(value = '') {
    const token = String(value || '').trim();
    return /^\d{4}-\d{2}$/.test(token) ? token : '';
}

function buildPeriodWindow(periodToken = '') {
    const normalized = normalizePeriodToken(periodToken);
    if (!normalized) {
        return { period: '', periodStart: '', periodEnd: '' };
    }

    const [year, month] = normalized.split('-').map((part) => Number(part));
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();

    return {
        period: normalized,
        periodStart: `${normalized}-01`,
        periodEnd: `${normalized}-${String(lastDay).padStart(2, '0')}`,
    };
}

export async function loadTenantBillingSystemOfRecord(env, siteId) {
    if (!env?.DB?.prepare) {
        return {
            enabled: false,
            priceBook: null,
            priceBooks: [],
            invoiceExports: [],
        };
    }

    const priceBook = await getActiveResellerPriceBook(env.DB, siteId).catch(() => null);
    const priceBooks = await listResellerPriceBooks(env.DB, siteId, { limit: 10 }).catch(() => []);
    const invoiceExports = await listDownstreamInvoiceExports(env.DB, siteId, { limit: 10 }).catch(
        () => []
    );

    return {
        enabled: true,
        priceBook,
        priceBooks,
        invoiceExports,
    };
}

export function buildTenantBillingInvoicePayload({
    siteId,
    tenant,
    periodStart,
    periodEnd,
    priceBook,
    summary,
}) {
    const usageReporting = summary?.usageReporting || {};
    const invoiceNumber = `INV-${String(siteId || 'site').toUpperCase()}-${String(periodStart || '').replace(/[^0-9]/g, '')}`;
    const siteName = tenant?.config?.site?.name || siteId;
    const _brand = tenant?.getBrand?.();
    const brandName = _brand?.productName || siteName;
    const lineItems =
        Array.isArray(priceBook?.lineItems) && priceBook.lineItems.length
            ? priceBook.lineItems.map((item) => ({
                metricCode: item.metricCode,
                label: item.displayName || item.metricCode,
                billingUnit: item.billingUnit,
                unitPriceCents: item.unitPriceCents,
                includedUnits: item.includedUnits,
            }))
            : [
                {
                    metricCode: 'base_monthly',
                    label: 'Base monthly wholesale fee',
                    billingUnit: 'month',
                    unitPriceCents: usageReporting.estimatedWholesaleCents,
                    includedUnits: 1,
                },
            ];

    return {
        invoiceNumber,
        siteId,
        siteName,
        brandName,
        priceBookId: priceBook?.id || null,
        priceBookName: priceBook?.name || '',
        partnerSupportEmail:
            summary?.billingReseller?.partnerSupportEmail || _brand?.supportEmail || '',
        generatedAt: new Date().toISOString(),
        periodStart,
        periodEnd,
        currency: priceBook?.currency || 'USD',
        totals: {
            estimatedWholesaleCents: usageReporting.estimatedWholesaleCents || 0,
            estimatedRetailCents: usageReporting.estimatedRetailCents || 0,
            estimatedMarginCents: usageReporting.estimatedMarginCents || 0,
        },
        usage: {
            calls: usageReporting.calls || 0,
            tokens: usageReporting.tokens || 0,
            extraCalls: usageReporting.extraCalls || 0,
            extraTokenThousands: usageReporting.extraTokenThousands || 0,
        },
        lineItems,
    };
}

export function buildInvoiceArtifactContext(tenant, siteId, priceBook = null) {
    const _brand = tenant?.getBrand?.();
    return {
        siteId,
        siteName: tenant?.config?.site?.name || siteId,
        brandName: _brand?.productName || siteId,
        partnerSupportEmail:
            tenant?.config?.billingReseller?.partnerSupportEmail ||
            _brand?.supportEmail ||
            '',
        priceBook,
    };
}

export function decorateInvoiceExportForResponse(invoiceExport, siteId, options = {}) {
    if (!invoiceExport?.id) {
        return invoiceExport;
    }

    return {
        ...invoiceExport,
        artifacts: buildInvoiceExportDownloadMetadata(invoiceExport, {
            siteId,
            ...options,
        }),
    };
}

async function loadTenantBillingInvoiceExportContext(env, siteId, exportId) {
    const tenant = await resolveTenantContextForSite(env, siteId);
    const invoiceExport = await getDownstreamInvoiceExport(env.DB, siteId, exportId);
    if (!invoiceExport) {
        return null;
    }

    const priceBook = invoiceExport.priceBookId
        ? await getResellerPriceBook(env.DB, siteId, invoiceExport.priceBookId).catch(() => null)
        : await getActiveResellerPriceBook(env.DB, siteId).catch(() => null);

    return {
        tenant,
        priceBook,
        invoiceExport,
        artifactContext: buildInvoiceArtifactContext(tenant, siteId, priceBook),
    };
}

export async function getTenantUsageWithBilling(env, siteId, helpers = {}) {
    const { tenantExists, json } = requireHelpers(helpers);
    if (typeof tenantExists === 'function') {
        const exists = await tenantExists(env, siteId);
        if (!exists) {
            return json({ error: `Tenant '${siteId}' not found` }, 404);
        }
    }

    const tenant = await resolveTenantContextForSite(env, siteId);
    const meter = createAIMeter(tenant);
    const summary = await meter.getSummary();
    const systemOfRecord = await loadTenantBillingSystemOfRecord(env, siteId);
    const billingSummary = buildBillingResellerSummary(
        tenant?.config?.billingReseller || {},
        tenant?.config?.branding || {},
        summary,
        {
            priceBook: systemOfRecord.priceBook,
            invoiceExports: systemOfRecord.invoiceExports,
        }
    );

    return json({
        siteId,
        usage: summary,
        billableEstimate: billingSummary.usageReporting,
        systemOfRecord: billingSummary.systemOfRecord,
    });
}

export async function getTenantBillingReseller(env, siteId, helpers = {}) {
    const { tenantExists, json } = requireHelpers(helpers);
    const exists = await tenantExists(env, siteId);
    if (!exists) {
        return json({ error: `Tenant '${siteId}' not found` }, 404);
    }

    const tenant = await resolveTenantContextForSite(env, siteId);
    const meter = createAIMeter(tenant);
    const usage = await meter.getSummary();
    const systemOfRecord = await loadTenantBillingSystemOfRecord(env, siteId);
    const summary = buildBillingResellerSummary(
        tenant?.config?.billingReseller || {},
        tenant?.config?.branding || {},
        usage,
        {
            priceBook: systemOfRecord.priceBook,
            invoiceExports: systemOfRecord.invoiceExports,
        }
    );

    return json({
        siteId,
        priceBook: systemOfRecord.priceBook,
        recentInvoiceExports: systemOfRecord.invoiceExports,
        ...summary,
    });
}

export async function updateTenantBillingReseller(request, env, siteId, helpers = {}) {
    const { tenantExists, json, getTenantRegistryEntry, buildTenantSiteSeed, buildAuditContext } =
        requireHelpers(helpers);
    let body;
    try {
        body = await request.json();
    } catch {
        return json({ error: 'Invalid JSON body' }, 400);
    }

    const exists = await tenantExists(env, siteId);
    if (!exists) {
        return json({ error: `Tenant '${siteId}' not found` }, 404);
    }

    const registry = await getTenantRegistryEntry(env, siteId);
    const tenant = await resolveTenantContextForSite(env, siteId);
    const normalizedBillingReseller = resolveBillingReseller(
        body?.billingReseller || body || {},
        tenant?.config?.branding || {}
    );
    const validation = await saveConfig(
        env,
        siteId,
        {
            site: buildTenantSiteSeed(siteId, registry, tenant),
            billingReseller: normalizedBillingReseller,
        },
        {
            merge: true,
            audit: buildAuditContext(request, {
                reason: 'tenant_billing_reseller_update',
                scope: 'billing-reseller',
                category: 'tenant-admin',
            }),
        }
    );
    const meter = createAIMeter(tenant);
    const usage = await meter.getSummary();
    const systemOfRecord = await loadTenantBillingSystemOfRecord(env, siteId);
    const summary = buildBillingResellerSummary(
        normalizedBillingReseller,
        tenant?.config?.branding || {},
        usage,
        {
            priceBook: systemOfRecord.priceBook,
            invoiceExports: systemOfRecord.invoiceExports,
        }
    );

    return json({
        success: true,
        siteId,
        validation,
        ...summary,
        message: `Billing reseller policy updated for tenant '${siteId}'`,
    });
}

export async function getTenantBillingPriceBook(env, siteId, helpers = {}) {
    const { tenantExists, json } = requireHelpers(helpers);
    const exists = await tenantExists(env, siteId);
    if (!exists) {
        return json({ error: `Tenant '${siteId}' not found` }, 404);
    }
    if (!env?.DB?.prepare) {
        return json({ error: 'D1 billing system of record is not configured' }, 503);
    }

    const tenant = await resolveTenantContextForSite(env, siteId);
    const priceBook = await getActiveResellerPriceBook(env.DB, siteId);
    const priceBooks = await listResellerPriceBooks(env.DB, siteId, { limit: 10 });
    const invoiceExports = await listDownstreamInvoiceExports(env.DB, siteId, { limit: 10 });
    const artifactContext = buildInvoiceArtifactContext(tenant, siteId, priceBook);
    const decoratedExports = invoiceExports.map((entry) =>
        decorateInvoiceExportForResponse(entry, siteId, artifactContext)
    );

    return json({
        siteId,
        priceBook,
        priceBooks,
        exports: decoratedExports,
        systemOfRecord: {
            enabled: true,
            hasActivePriceBook: Boolean(priceBook),
            exportCount: invoiceExports.length,
        },
    });
}

export async function updateTenantBillingPriceBook(request, env, siteId, helpers = {}) {
    const { tenantExists, json, getTenantRegistryEntry, buildTenantSiteSeed, buildAuditContext } =
        requireHelpers(helpers);
    let body;
    try {
        body = await request.json();
    } catch {
        return json({ error: 'Invalid JSON body' }, 400);
    }

    const exists = await tenantExists(env, siteId);
    if (!exists) {
        return json({ error: `Tenant '${siteId}' not found` }, 404);
    }
    if (!env?.DB?.prepare) {
        return json({ error: 'D1 billing system of record is not configured' }, 503);
    }

    const tenant = await resolveTenantContextForSite(env, siteId);
    const registry = await getTenantRegistryEntry(env, siteId);
    const priceBook = await upsertResellerPriceBook(env.DB, siteId, body?.priceBook || body || {}, {
        updatedBy: request.headers.get('X-Actor-Email') || 'tenant-admin',
    });

    let validation = null;
    let normalizedBillingReseller = tenant?.config?.billingReseller || {};
    if (priceBook?.status === 'active') {
        normalizedBillingReseller = resolveBillingReseller(
            {
                ...(tenant?.config?.billingReseller || {}),
                activePriceBookId: priceBook.id,
                resellerMarginMode:
                    tenant?.config?.billingReseller?.resellerMarginMode === 'none'
                        ? 'custom_pricebook'
                        : tenant?.config?.billingReseller?.resellerMarginMode,
            },
            tenant?.config?.branding || {}
        );

        validation = await saveConfig(
            env,
            siteId,
            {
                site: buildTenantSiteSeed(siteId, registry, tenant),
                billingReseller: normalizedBillingReseller,
            },
            {
                merge: true,
                audit: buildAuditContext(request, {
                    reason: 'tenant_billing_pricebook_update',
                    scope: 'billing-reseller-pricebook',
                    category: 'tenant-admin',
                }),
            }
        );
    }

    const invoiceExports = await listDownstreamInvoiceExports(env.DB, siteId, { limit: 10 });
    const summary = buildBillingResellerSummary(
        normalizedBillingReseller,
        tenant?.config?.branding || {},
        null,
        {
            priceBook,
            invoiceExports,
        }
    );

    return json({
        success: true,
        siteId,
        validation,
        priceBook,
        exports: invoiceExports,
        ...summary,
        message: `Reseller price book updated for tenant '${siteId}'`,
    });
}

export async function listTenantBillingInvoiceExports(env, siteId, helpers = {}) {
    const { tenantExists, json } = requireHelpers(helpers);
    const exists = await tenantExists(env, siteId);
    if (!exists) {
        return json({ error: `Tenant '${siteId}' not found` }, 404);
    }
    if (!env?.DB?.prepare) {
        return json({ error: 'D1 billing system of record is not configured' }, 503);
    }

    const tenant = await resolveTenantContextForSite(env, siteId);
    const exports = await listDownstreamInvoiceExports(env.DB, siteId, { limit: 20 });
    const priceBook = await getActiveResellerPriceBook(env.DB, siteId);
    const artifactContext = buildInvoiceArtifactContext(tenant, siteId, priceBook);
    const decoratedExports = exports.map((entry) =>
        decorateInvoiceExportForResponse(entry, siteId, artifactContext)
    );

    return json({
        siteId,
        priceBook,
        exports: decoratedExports,
        systemOfRecord: {
            enabled: true,
            hasActivePriceBook: Boolean(priceBook),
            exportCount: exports.length,
        },
    });
}

export async function createTenantBillingInvoiceExport(request, env, siteId, helpers = {}) {
    const { tenantExists, json } = requireHelpers(helpers);
    let body;
    try {
        body = await request.json();
    } catch {
        body = {};
    }

    const exists = await tenantExists(env, siteId);
    if (!exists) {
        return json({ error: `Tenant '${siteId}' not found` }, 404);
    }
    if (!env?.DB?.prepare) {
        return json({ error: 'D1 billing system of record is not configured' }, 503);
    }

    const tenant = await resolveTenantContextForSite(env, siteId);
    const meter = createAIMeter(tenant);
    const usage = await meter.getSummary();
    const priceBook = await getActiveResellerPriceBook(env.DB, siteId);
    if (!priceBook) {
        return json({ error: 'No active reseller price book found for this tenant' }, 409);
    }

    const fallbackPeriod = normalizePeriodToken(usage?.period) || new Date().toISOString().slice(0, 7);
    const requestedPeriod =
        normalizePeriodToken(body?.period) ||
        normalizePeriodToken(String(body?.periodStart || '').slice(0, 7)) ||
        fallbackPeriod;
    const periodWindow = buildPeriodWindow(requestedPeriod);

    const periodStart = String(body?.periodStart || periodWindow.periodStart).slice(0, 10);
    const periodEnd = String(body?.periodEnd || periodWindow.periodEnd).slice(0, 10);

    let usageAggregate = await aggregateTenantUsage(env, siteId, {
        period: requestedPeriod,
    });
    if (
        (usageAggregate?.eventCount || 0) === 0 &&
        ((Number(usage?.calls) || 0) > 0 || (Number(usage?.tokens) || 0) > 0)
    ) {
        usageAggregate = {
            ...usageAggregate,
            totals: {
                ...(usageAggregate?.totals || {}),
                [USAGE_EVENT_TYPE.AI_CALL]: Number(usage?.calls) || 0,
                [USAGE_EVENT_TYPE.TOKEN_CONSUMED]: Number(usage?.tokens) || 0,
            },
        };
    }

    const normalizedBillingReseller = resolveBillingReseller(
        {
            ...(tenant?.config?.billingReseller || {}),
            activePriceBookId: priceBook.id,
        },
        tenant?.config?.branding || {}
    );

    const usageForSummary = {
        period: requestedPeriod,
        calls: Number(usageAggregate?.totals?.[USAGE_EVENT_TYPE.AI_CALL] || 0),
        tokens: Number(usageAggregate?.totals?.[USAGE_EVENT_TYPE.TOKEN_CONSUMED] || 0),
        lastUsed: usage?.lastUsed || null,
    };

    const invoiceExports = await listDownstreamInvoiceExports(env.DB, siteId, { limit: 10 });
    const summary = buildBillingResellerSummary(
        normalizedBillingReseller,
        tenant?.config?.branding || {},
        usageForSummary,
        {
            priceBook,
            invoiceExports,
        }
    );

    let downstreamInvoiceRecord = buildDownstreamInvoiceRecord(
        usageAggregate,
        normalizedBillingReseller,
        tenant?.config?.branding || {},
        {
            invoiceNumber: `INV-${String(siteId || 'site').toUpperCase()}-${String(periodStart || '').replace(/[^0-9]/g, '')}`,
            notes: body?.notes || body?.invoiceMemo || '',
        }
    );

    if (normalizedBillingReseller.resellerMarginMode === RESELLER_MARGIN_MODE.CUSTOM_PRICEBOOK) {
        const adjustedWholesaleCents = Math.max(
            0,
            Number(summary?.usageReporting?.estimatedWholesaleCents) ||
            Number(downstreamInvoiceRecord?.subtotalCents) ||
            0
        );
        const adjustedMargin = computeResellerMargin(adjustedWholesaleCents, normalizedBillingReseller);
        downstreamInvoiceRecord = {
            ...downstreamInvoiceRecord,
            subtotalCents: adjustedWholesaleCents,
            marginCents: adjustedMargin.marginCents,
            totalCents: adjustedMargin.endClientCents,
            effectiveMarkupPercent: adjustedMargin.effectiveMarkupPercent,
        };
    }

    const exportPayload = buildTenantBillingInvoicePayload({
        siteId,
        tenant,
        periodStart,
        periodEnd,
        priceBook,
        summary,
    });
    exportPayload.totals = {
        estimatedWholesaleCents: Number(downstreamInvoiceRecord?.subtotalCents) || 0,
        estimatedRetailCents: Number(downstreamInvoiceRecord?.totalCents) || 0,
        estimatedMarginCents: Number(downstreamInvoiceRecord?.marginCents) || 0,
    };
    exportPayload.usage = {
        calls: Number(usageAggregate?.totals?.[USAGE_EVENT_TYPE.AI_CALL] || 0),
        tokens: Number(usageAggregate?.totals?.[USAGE_EVENT_TYPE.TOKEN_CONSUMED] || 0),
        extraCalls: Number(summary?.usageReporting?.extraCalls || 0),
        extraTokenThousands: Number(summary?.usageReporting?.extraTokenThousands || 0),
        eventCount: Number(usageAggregate?.eventCount || 0),
    };
    exportPayload.downstreamInvoiceRecord = downstreamInvoiceRecord;

    const downstreamFormatHint =
        body?.invoiceFormat ||
        downstreamInvoiceRecord?.format ||
        summary?.usageReporting?.downstreamInvoiceFormat ||
        'json';

    const invoiceExport = await recordDownstreamInvoiceExport(
        env.DB,
        siteId,
        {
            priceBookId: priceBook.id,
            invoiceFormat: downstreamFormatHint,
            periodStart,
            periodEnd,
            currency: priceBook.currency || 'USD',
            estimatedWholesaleCents: downstreamInvoiceRecord?.subtotalCents,
            estimatedRetailCents: downstreamInvoiceRecord?.totalCents,
            estimatedMarginCents: downstreamInvoiceRecord?.marginCents,
            usageSnapshot: {
                period: usageAggregate?.period || requestedPeriod,
                eventCount: usageAggregate?.eventCount || 0,
                totals: usageAggregate?.totals || {},
            },
            exportPayload,
        },
        {
            createdBy: request.headers.get('X-Actor-Email') || 'tenant-admin',
        }
    );

    const artifactContext = buildInvoiceArtifactContext(tenant, siteId, priceBook);
    const decoratedInvoiceExport = decorateInvoiceExportForResponse(
        invoiceExport,
        siteId,
        artifactContext
    );

    return json(
        {
            success: true,
            siteId,
            priceBook,
            invoiceExport: decoratedInvoiceExport,
            artifacts: decoratedInvoiceExport?.artifacts || null,
            exportPayload,
            ...summary,
            message: `Downstream invoice export recorded for tenant '${siteId}'`,
        },
        201
    );
}

export async function getTenantBillingInvoiceExport(env, siteId, exportId, helpers = {}) {
    const { tenantExists, json } = requireHelpers(helpers);
    const exists = await tenantExists(env, siteId);
    if (!exists) {
        return json({ error: `Tenant '${siteId}' not found` }, 404);
    }
    if (!env?.DB?.prepare) {
        return json({ error: 'D1 billing system of record is not configured' }, 503);
    }

    const context = await loadTenantBillingInvoiceExportContext(env, siteId, exportId);
    if (!context) {
        return json({ error: `Invoice export '${exportId}' not found for tenant '${siteId}'` }, 404);
    }

    const decoratedInvoiceExport = decorateInvoiceExportForResponse(
        context.invoiceExport,
        siteId,
        context.artifactContext
    );

    return json({
        siteId,
        priceBook: context.priceBook,
        invoiceExport: decoratedInvoiceExport,
        artifacts: decoratedInvoiceExport?.artifacts || null,
        systemOfRecord: {
            enabled: true,
            hasActivePriceBook: Boolean(context.priceBook),
        },
    });
}

export async function downloadTenantBillingInvoiceExport(
    env,
    siteId,
    exportId,
    searchParams = new URLSearchParams(),
    helpers = {}
) {
    const { tenantExists, json } = requireHelpers(helpers);
    const exists = await tenantExists(env, siteId);
    if (!exists) {
        return json({ error: `Tenant '${siteId}' not found` }, 404);
    }
    if (!env?.DB?.prepare) {
        return json({ error: 'D1 billing system of record is not configured' }, 503);
    }

    const requestedFormat = String(searchParams.get('format') || 'json')
        .trim()
        .toLowerCase();
    if (!['json', 'csv', 'pdf'].includes(requestedFormat)) {
        return json({ error: `Unsupported invoice export format '${requestedFormat}'` }, 400);
    }

    const context = await loadTenantBillingInvoiceExportContext(env, siteId, exportId);
    if (!context) {
        return json({ error: `Invoice export '${exportId}' not found for tenant '${siteId}'` }, 404);
    }

    const bundle = buildInvoiceExportArtifactBundle(context.invoiceExport, {
        siteId,
        ...context.artifactContext,
    });
    const artifact = selectInvoiceExportArtifact(bundle, requestedFormat);

    return new Response(artifact.body, {
        status: 200,
        headers: {
            'Content-Type': artifact.contentType,
            'Content-Disposition': `attachment; filename="${artifact.fileName}"`,
            'Cache-Control': 'no-store',
            'X-Invoice-Export-Id': context.invoiceExport.id,
        },
    });
}
