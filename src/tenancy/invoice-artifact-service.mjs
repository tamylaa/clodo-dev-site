/**
 * Invoice Artifact Service
 *
 * Generates downloadable JSON, CSV, and lightweight PDF artifacts for
 * D1-backed downstream reseller invoice export records.
 *
 * Contract note:
 * - These files support partner reconciliation and operational handoff.
 * - They are lightweight export artifacts, not a guarantee of jurisdiction-specific,
 *   tax-compliant invoicing on their own.
 */

const SUPPORTED_ARTIFACT_FORMATS = Object.freeze(['json', 'csv', 'pdf']);

function safeString(value = '', max = 160) {
    return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

function safeInt(value, fallback = 0) {
    const num = Number(value);
    return Number.isFinite(num) ? Math.round(num) : fallback;
}

function sanitizeToken(value = '', fallback = 'invoice') {
    const normalized = String(value || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9_-]/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 80);
    return normalized || fallback;
}

function resolveFormat(value = 'json') {
    const normalized = safeString(value, 12).toLowerCase();
    return SUPPORTED_ARTIFACT_FORMATS.includes(normalized) ? normalized : 'json';
}

function escapeCsv(value) {
    const text = value == null ? '' : String(value);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function formatCurrency(cents = 0, currency = 'USD') {
    const normalizedCurrency = safeString(currency, 8).toUpperCase() || 'USD';
    const amount = (safeInt(cents, 0) || 0) / 100;
    try {
        return new Intl.NumberFormat('en-US', {
            style: 'currency',
            currency: normalizedCurrency,
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        }).format(amount);
    } catch {
        return `${normalizedCurrency} ${amount.toFixed(2)}`;
    }
}

function escapePdfText(value = '') {
    return String(value || '')
        .replace(/\\/g, '\\\\')
        .replace(/\(/g, '\\(')
        .replace(/\)/g, '\\)')
        .replace(/\r?\n/g, ' ');
}

function normalizeLineItems(invoiceExport = {}, options = {}) {
    const payloadItems = Array.isArray(invoiceExport?.exportPayload?.lineItems)
        ? invoiceExport.exportPayload.lineItems
        : [];
    const fallbackItems = Array.isArray(options?.priceBook?.lineItems)
        ? options.priceBook.lineItems.map((item) => ({
            metricCode: item.metricCode,
            label: item.displayName || item.metricCode,
            billingUnit: item.billingUnit,
            unitPriceCents: item.unitPriceCents,
            includedUnits: item.includedUnits,
        }))
        : [];

    const sourceItems = payloadItems.length ? payloadItems : fallbackItems;
    if (sourceItems.length) {
        return sourceItems.map((item) => ({
            metricCode: safeString(item?.metricCode, 80),
            label: safeString(item?.label || item?.displayName || item?.metricCode, 120),
            billingUnit: safeString(item?.billingUnit, 40) || 'flat',
            unitPriceCents: safeInt(item?.unitPriceCents, 0),
            includedUnits: safeInt(item?.includedUnits, 0),
        }));
    }

    return [
        {
            metricCode: 'base_monthly',
            label: 'Base monthly wholesale fee',
            billingUnit: 'month',
            unitPriceCents: safeInt(invoiceExport?.estimatedWholesaleCents, 0),
            includedUnits: 1,
        },
    ];
}

function normalizeInvoiceRecord(invoiceExport = {}, options = {}) {
    const exportPayload = typeof invoiceExport?.exportPayload === 'object' && invoiceExport.exportPayload
        ? invoiceExport.exportPayload
        : {};
    const usage = typeof exportPayload?.usage === 'object' && exportPayload.usage
        ? exportPayload.usage
        : {};
    const totals = typeof exportPayload?.totals === 'object' && exportPayload.totals
        ? exportPayload.totals
        : {};

    return {
        id: safeString(invoiceExport?.id, 120) || 'invoice-export',
        siteId: safeString(invoiceExport?.siteId || options?.siteId, 120) || 'tenant',
        siteName: safeString(exportPayload?.siteName || options?.siteName || options?.brandName, 160),
        brandName: safeString(exportPayload?.brandName || options?.brandName || options?.siteName, 160),
        partnerSupportEmail: safeString(
            exportPayload?.partnerSupportEmail || options?.partnerSupportEmail,
            160
        ),
        invoiceNumber: safeString(exportPayload?.invoiceNumber, 120) || 'INV-UNSPECIFIED',
        invoiceFormat: resolveFormat(invoiceExport?.invoiceFormat || options?.defaultFormat || 'json'),
        periodStart: safeString(invoiceExport?.periodStart || exportPayload?.periodStart, 32),
        periodEnd: safeString(invoiceExport?.periodEnd || exportPayload?.periodEnd, 32),
        currency: safeString(invoiceExport?.currency || exportPayload?.currency, 8).toUpperCase() || 'USD',
        priceBookId: safeString(invoiceExport?.priceBookId || exportPayload?.priceBookId, 120),
        priceBookName: safeString(exportPayload?.priceBookName || options?.priceBook?.name, 160),
        generatedAt: safeString(exportPayload?.generatedAt || invoiceExport?.createdAt, 60),
        estimatedWholesaleCents: safeInt(
            totals?.estimatedWholesaleCents ?? invoiceExport?.estimatedWholesaleCents,
            0
        ),
        estimatedRetailCents: safeInt(
            totals?.estimatedRetailCents ?? invoiceExport?.estimatedRetailCents,
            0
        ),
        estimatedMarginCents: safeInt(
            totals?.estimatedMarginCents ?? invoiceExport?.estimatedMarginCents,
            0
        ),
        usage: {
            calls: safeInt(usage?.calls, 0),
            tokens: safeInt(usage?.tokens, 0),
            extraCalls: safeInt(usage?.extraCalls, 0),
            extraTokenThousands: safeInt(usage?.extraTokenThousands, 0),
        },
        lineItems: normalizeLineItems(invoiceExport, options),
        raw: invoiceExport,
    };
}

function buildFileBaseName(record) {
    return [
        'invoice',
        sanitizeToken(record.siteId, 'tenant'),
        sanitizeToken(record.periodStart, 'start'),
        sanitizeToken(record.periodEnd, 'end'),
    ].join('-');
}

function buildCsvBody(record) {
    const rows = [
        [
            'Invoice Number',
            'Site ID',
            'Site Name',
            'Period Start',
            'Period End',
            'Currency',
            'Price Book ID',
            'Price Book Name',
            'Wholesale Total',
            'Retail Total',
            'Margin Total',
            'Calls',
            'Tokens',
            'Partner Support Email',
        ],
        [
            record.invoiceNumber,
            record.siteId,
            record.siteName,
            record.periodStart,
            record.periodEnd,
            record.currency,
            record.priceBookId,
            record.priceBookName,
            formatCurrency(record.estimatedWholesaleCents, record.currency),
            formatCurrency(record.estimatedRetailCents, record.currency),
            formatCurrency(record.estimatedMarginCents, record.currency),
            record.usage.calls,
            record.usage.tokens,
            record.partnerSupportEmail,
        ],
        [],
        ['Line Item Code', 'Label', 'Billing Unit', 'Unit Price', 'Included Units'],
        ...record.lineItems.map((item) => [
            item.metricCode,
            item.label,
            item.billingUnit,
            formatCurrency(item.unitPriceCents, record.currency),
            item.includedUnits,
        ]),
    ];

    return rows.map((row) => row.map(escapeCsv).join(',')).join('\n');
}

function buildPdfBytes(record) {
    const lines = [
        `${record.brandName || record.siteName || record.siteId} Invoice Export`,
        `Invoice Number: ${record.invoiceNumber}`,
        `Site: ${record.siteName || record.siteId} (${record.siteId})`,
        `Period: ${record.periodStart} to ${record.periodEnd}`,
        `Currency: ${record.currency}`,
        `Price Book: ${record.priceBookName || record.priceBookId || 'Default pricing'}`,
        `Wholesale Total: ${formatCurrency(record.estimatedWholesaleCents, record.currency)}`,
        `Retail Total: ${formatCurrency(record.estimatedRetailCents, record.currency)}`,
        `Margin Total: ${formatCurrency(record.estimatedMarginCents, record.currency)}`,
        `Usage: ${record.usage.calls} calls / ${record.usage.tokens} tokens`,
        '',
        'Line Items:',
        ...record.lineItems.map(
            (item) => `- ${item.label}: ${formatCurrency(item.unitPriceCents, record.currency)} per ${item.billingUnit}`
        ),
    ].slice(0, 40);

    const stream = [
        'BT',
        '/F1 12 Tf',
        '50 760 Td',
        '14 TL',
        ...lines.flatMap((line, index) => (
            index === lines.length - 1
                ? [`(${escapePdfText(line)}) Tj`]
                : [`(${escapePdfText(line)}) Tj`, 'T*']
        )),
        'ET',
    ].join('\n');

    const encoder = new TextEncoder();
    const objects = [
        '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj',
        '2 0 obj\n<< /Type /Pages /Count 1 /Kids [3 0 R] >>\nendobj',
        '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj',
        '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj',
        `5 0 obj\n<< /Length ${encoder.encode(stream).length} >>\nstream\n${stream}\nendstream\nendobj`,
    ];

    let pdf = '%PDF-1.4\n';
    const offsets = [];
    for (const object of objects) {
        offsets.push(pdf.length);
        pdf += `${object}\n`;
    }

    const xrefOffset = pdf.length;
    pdf += `xref\n0 ${objects.length + 1}\n`;
    pdf += '0000000000 65535 f \n';
    for (const offset of offsets) {
        pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
    }
    pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

    return encoder.encode(pdf);
}

export function buildInvoiceExportDownloadMetadata(invoiceExport = {}, options = {}) {
    const record = normalizeInvoiceRecord(invoiceExport, options);
    const baseName = buildFileBaseName(record);
    const encodedSiteId = encodeURIComponent(record.siteId || options?.siteId || 'tenant');
    const encodedExportId = encodeURIComponent(record.id || 'invoice-export');
    const basePath = `/api/tenants/${encodedSiteId}/billing-reseller/invoice-exports/${encodedExportId}/download`;

    return {
        defaultFormat: record.invoiceFormat,
        availableFormats: [...SUPPORTED_ARTIFACT_FORMATS],
        fileNames: {
            json: `${baseName}.json`,
            csv: `${baseName}.csv`,
            pdf: `${baseName}.pdf`,
        },
        downloadUrls: {
            json: `${basePath}?format=json`,
            csv: `${basePath}?format=csv`,
            pdf: `${basePath}?format=pdf`,
        },
    };
}

export function buildInvoiceExportArtifactBundle(invoiceExport = {}, options = {}) {
    const record = normalizeInvoiceRecord(invoiceExport, options);
    const download = buildInvoiceExportDownloadMetadata(record, options);

    return {
        record,
        download,
        json: {
            format: 'json',
            fileName: download.fileNames.json,
            contentType: 'application/json; charset=utf-8',
            body: JSON.stringify(
                {
                    siteId: record.siteId,
                    siteName: record.siteName,
                    brandName: record.brandName,
                    invoiceNumber: record.invoiceNumber,
                    periodStart: record.periodStart,
                    periodEnd: record.periodEnd,
                    currency: record.currency,
                    priceBookId: record.priceBookId,
                    priceBookName: record.priceBookName,
                    estimatedWholesaleCents: record.estimatedWholesaleCents,
                    estimatedRetailCents: record.estimatedRetailCents,
                    estimatedMarginCents: record.estimatedMarginCents,
                    usage: record.usage,
                    lineItems: record.lineItems,
                },
                null,
                2
            ),
        },
        csv: {
            format: 'csv',
            fileName: download.fileNames.csv,
            contentType: 'text/csv; charset=utf-8',
            body: buildCsvBody(record),
        },
        pdf: {
            format: 'pdf',
            fileName: download.fileNames.pdf,
            contentType: 'application/pdf',
            body: buildPdfBytes(record),
        },
    };
}

export function selectInvoiceExportArtifact(bundle, format = 'json') {
    const normalizedFormat = resolveFormat(format);
    return bundle?.[normalizedFormat] || bundle?.json;
}
