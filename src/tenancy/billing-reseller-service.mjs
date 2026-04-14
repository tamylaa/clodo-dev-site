/**
 * Billing Reseller Service
 *
 * Produces an operator-friendly summary of partner-managed billing posture,
 * white-label portal readiness, margin configuration, and invoice-grade
 * usage estimates for downstream client billing.
 */

import {
    BILLING_PORTAL_MODE,
    BILLING_RESELLER_MODE,
    BILLING_VENDOR_VISIBILITY,
    computePartnerInvoiceAmount,
    computeResellerMargin,
    DOWNSTREAM_INVOICE_FORMAT,
    RESELLER_MARGIN_MODE,
    resolveBillingPortalDescriptor,
    resolvePartnerPricingPolicy,
    resolveBillingReseller,
} from '../config/billing-reseller.mjs';

function labelize(value = '', fallback = 'Not configured') {
    const text = String(value || fallback).replace(/_/g, ' ').trim();
    return text ? text.replace(/\b\w/g, (char) => char.toUpperCase()) : fallback;
}

export function resolveUsagePricingFromPriceBook(priceBook = null, fallback = {}) {
    const pricing = { ...(fallback || {}) };
    const lineItems = Array.isArray(priceBook?.lineItems) ? priceBook.lineItems : [];

    for (const item of lineItems) {
        if (item?.metricCode === 'base_monthly') {
            pricing.baseMonthlyCents = Math.max(0, Number(item.unitPriceCents) || 0);
        }
        if (item?.metricCode === 'ai_call') {
            pricing.aiCallCents = Math.max(0, Number(item.unitPriceCents) || 0);
            pricing.includedAiCalls = Math.max(0, Number(item.includedUnits) || 0);
        }
        if (item?.metricCode === 'ai_1k_token') {
            pricing.ai1kTokenCents = Math.max(0, Number(item.unitPriceCents) || 0);
            pricing.includedTokens = Math.max(0, Number(item.includedUnits) || 0) * 1000;
        }
    }

    return pricing;
}

export function estimateBillingResellerUsage(usage = {}, config = {}, options = {}) {
    const billingReseller = resolveBillingReseller(config);
    const calls = Math.max(0, Number(usage?.calls) || 0);
    const tokens = Math.max(0, Number(usage?.tokens) || 0);
    const pricing = resolveUsagePricingFromPriceBook(options.priceBook, billingReseller.usagePricing || {});

    const extraCalls = Math.max(0, calls - (pricing.includedAiCalls || 0));
    const extraTokens = Math.max(0, tokens - (pricing.includedTokens || 0));
    const extraTokenThousands = Math.ceil(extraTokens / 1000);

    const estimatedWholesaleCents =
        (pricing.baseMonthlyCents || 0) +
        extraCalls * (pricing.aiCallCents || 0) +
        extraTokenThousands * (pricing.ai1kTokenCents || 0);
    const margin = computeResellerMargin(estimatedWholesaleCents, billingReseller);

    return {
        period: usage?.period || '',
        calls,
        tokens,
        includedAiCalls: pricing.includedAiCalls || 0,
        includedTokens: pricing.includedTokens || 0,
        extraCalls,
        extraTokenThousands,
        estimatedWholesaleCents,
        estimatedRetailCents: margin.endClientCents,
        estimatedMarginCents: margin.marginCents,
        effectiveMarkupPercent: margin.effectiveMarkupPercent,
        lastUsed: usage?.lastUsed || null,
    };
}

export function buildBillingResellerSummary(config = {}, brand = {}, usage = null, options = {}) {
    const billingReseller = resolveBillingReseller(config?.billingReseller || config || {}, brand);
    const resellerEnabled =
        billingReseller.mode === BILLING_RESELLER_MODE.RESELLER ||
        billingReseller.mode === BILLING_RESELLER_MODE.HYBRID;
    const whiteLabeled =
        billingReseller.vendorVisibility === BILLING_VENDOR_VISIBILITY.HIDDEN &&
        billingReseller.portalMode === BILLING_PORTAL_MODE.EXTERNAL &&
        Boolean(billingReseller.partnerPortalUrl);
    const marginEnabled =
        resellerEnabled && billingReseller.resellerMarginMode !== RESELLER_MARGIN_MODE.NONE;
    const usageEstimate = estimateBillingResellerUsage(usage || {}, billingReseller, {
        priceBook: options.priceBook,
    });
    const partnerPricingPolicy = resolvePartnerPricingPolicy(billingReseller, brand);
    const partnerInvoicePreview = computePartnerInvoiceAmount(partnerPricingPolicy, {
        seats: partnerPricingPolicy.seatCount || 1,
        usage: {
            aiCalls: usageEstimate.calls || 0,
            totalUnits: usageEstimate.calls || 0,
        },
    });
    const portalDescriptor = resolveBillingPortalDescriptor(billingReseller, brand);

    const riskFlags = [];
    const nextSteps = [];

    if (!resellerEnabled) {
        nextSteps.push('Switch the tenant to reseller or hybrid mode before onboarding partner-managed client billing.');
    }

    if (
        billingReseller.portalMode === BILLING_PORTAL_MODE.EXTERNAL &&
        !billingReseller.partnerPortalUrl
    ) {
        riskFlags.push('External billing portal mode is enabled but no partner portal URL is configured.');
    }

    if (portalDescriptor.hasVendorLeaks) {
        riskFlags.push(
            `Vendor naming may leak in billing copy (${portalDescriptor.vendorLeaks.join(', ')}).`
        );
    }

    if (
        billingReseller.vendorVisibility === BILLING_VENDOR_VISIBILITY.HIDDEN &&
        !whiteLabeled
    ) {
        riskFlags.push('Vendor visibility is set to hidden but billing still falls back to a platform-managed touchpoint.');
    }

    if (resellerEnabled && !marginEnabled) {
        riskFlags.push('Reseller mode is enabled without a default wholesale markup or price-book rule.');
    }

    if (
        billingReseller.resellerMarginMode === RESELLER_MARGIN_MODE.CUSTOM_PRICEBOOK &&
        !options.priceBook &&
        !billingReseller.activePriceBookId
    ) {
        riskFlags.push('Custom price-book mode is configured but no active D1-backed price book is currently linked.');
    }

    if (billingReseller.usageReportingEnabled && usageEstimate.estimatedWholesaleCents === 0) {
        nextSteps.push('Add a wholesale base fee or per-usage prices so downstream invoices can be generated automatically.');
    }

    if (
        billingReseller.usageReportingEnabled &&
        billingReseller.downstreamInvoiceFormat === DOWNSTREAM_INVOICE_FORMAT.NONE
    ) {
        nextSteps.push('Choose a downstream invoice export format for partner finance and reconciliation workflows.');
    }

    if (!billingReseller.usageReportingEnabled) {
        nextSteps.push('Enable usage reporting if the partner needs invoice-grade downstream consumption rollups.');
    }

    if (portalDescriptor.portalMode === BILLING_PORTAL_MODE.EXTERNAL && !portalDescriptor.ready) {
        nextSteps.push('Portal configuration incomplete. Add a partner portal URL or switch to platform mode.');
    }

    return {
        billingReseller,
        partnerPricing: {
            policy: partnerPricingPolicy,
            invoicePreview: partnerInvoicePreview,
        },
        portal: {
            mode: portalDescriptor.portalMode,
            modeLabel: labelize(portalDescriptor.portalMode, 'Platform'),
            whiteLabeled,
            vendorVisibility: billingReseller.vendorVisibility,
            vendorVisibilityLabel: labelize(billingReseller.vendorVisibility, 'Visible'),
            partnerPortalUrl: portalDescriptor.portalUrl,
            partnerSupportEmail: portalDescriptor.supportEmail,
            supportLabel: portalDescriptor.supportLabel,
            ready: portalDescriptor.ready,
            vendorLeaks: portalDescriptor.vendorLeaks,
            hasVendorLeaks: portalDescriptor.hasVendorLeaks,
            logoUrl: portalDescriptor.logoUrl,
            primaryColor: portalDescriptor.primaryColor,
        },
        margins: {
            enabled: marginEnabled,
            mode: billingReseller.resellerMarginMode,
            modeLabel: labelize(billingReseller.resellerMarginMode, 'None'),
            defaultMarkupPercent: billingReseller.defaultMarkupPercent,
            fixedMarkupCents: billingReseller.fixedMarkupCents,
        },
        usageReporting: {
            enabled: Boolean(billingReseller.usageReportingEnabled),
            downstreamInvoiceFormat: billingReseller.downstreamInvoiceFormat,
            downstreamInvoiceFormatLabel: labelize(
                billingReseller.downstreamInvoiceFormat,
                'None'
            ),
            ...usageEstimate,
        },
        systemOfRecord: {
            activePriceBookId: options.priceBook?.id || billingReseller.activePriceBookId || null,
            activePriceBookName: options.priceBook?.name || null,
            activePriceBookStatus: options.priceBook?.status || null,
            invoiceExportCount: Array.isArray(options.invoiceExports) ? options.invoiceExports.length : 0,
            latestInvoiceExportId: Array.isArray(options.invoiceExports) && options.invoiceExports[0]
                ? options.invoiceExports[0].id
                : null,
        },
        riskFlags,
        nextSteps,
    };
}
