/**
 * Admin Pricing Controls Dashboard - /admin/pricing
 *
 * Human-readable controls for pricing policy and contextual rule overrides
 * (country/stage/segment) without redeploying the worker.
 */

import { escapeHtml as esc } from '../../utils/sanitize.mjs';
import { createLogger } from '../../platform/logger.mjs';
import { SERVICE_NAMES } from '../../config/service-names.mjs';
import { isServiceBindingOrAdmin, jsonError } from '../../workers/middleware.mjs';
import {
  getLocalPricing,
  getPricingControls,
  savePricingControls,
  PRICING_CONTROL_KV_KEY,
  PRICING_CONTROL_SCHEMA_VERSION,
} from '../../workers/pricing-config.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'admin-pricing-dashboard' });

const DEFAULT_PREVIEW_CONTEXT = Object.freeze({
  country: 'US',
  stage: 'beta',
  segment: 'agency',
});

const DEFAULT_RULE_DRAFT = Object.freeze({
  id: 'beta-launch-promo',
  country: 'US',
  stage: 'beta',
  segment: 'agency',
  notes: 'Beta launch promotion for faster adoption',
  discountQuarterlyPct: 18,
  discountAnnualPct: 40,
  trialMultiplier: 1,
  tierMultiplier: 0.9,
  creditMultiplier: 1,
  addonMultiplier: 1,
  growthBadge: 'BETA OFFER',
  proBadge: 'SAVE 40%',
});

const RESELLER_GUIDANCE_ENDPOINT = '/api/tenants/:id/billing-reseller';

function normalizeToken(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '');
  return normalized || null;
}

function normalizeCountry(value) {
  if (typeof value !== 'string') {
    return null;
  }
  const cc = value.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(cc) ? cc : null;
}

function buildPreviewContextFromInput(input = {}) {
  return {
    country: normalizeCountry(input.country) || DEFAULT_PREVIEW_CONTEXT.country,
    stage: normalizeToken(input.stage),
    segment: normalizeToken(input.segment),
  };
}

function buildPreviewContext(url) {
  const context = buildPreviewContextFromInput({
    country: url.searchParams.get('country'),
    stage: url.searchParams.get('stage'),
    segment: url.searchParams.get('segment'),
  });
  return {
    country: context.country,
    stage: context.stage || DEFAULT_PREVIEW_CONTEXT.stage,
    segment: context.segment || DEFAULT_PREVIEW_CONTEXT.segment,
  };
}

function buildResellerGuidance(preview = {}) {
  const growthMonthly = Number(preview?.tiers?.growth?.prices?.monthly?.amount) || 2400;
  const proMonthly = Number(preview?.tiers?.pro?.prices?.monthly?.amount) || 4900;

  return {
    recommendedEndpoint: RESELLER_GUIDANCE_ENDPOINT,
    principles: [
      'Keep global pricing policy here and apply per-tenant reseller posture through the dedicated tenant endpoint.',
      'Use external portal mode when vendor visibility must stay hidden for partner-managed invoices.',
      'Enable usage reporting whenever downstream client invoicing or margin reconciliation is required.',
    ],
    modes: {
      direct: {
        label: 'Direct platform billing',
        portalMode: 'platform',
        vendorVisibility: 'visible',
        usageReportingEnabled: false,
        samplePayload: {
          mode: 'direct',
          portalMode: 'platform',
          vendorVisibility: 'visible',
          resellerMarginMode: 'none',
          usageReportingEnabled: false,
        },
      },
      hybrid: {
        label: 'Hybrid co-branded billing',
        portalMode: 'platform',
        vendorVisibility: 'co_branded',
        usageReportingEnabled: true,
        samplePayload: {
          mode: 'hybrid',
          portalMode: 'platform',
          vendorVisibility: 'co_branded',
          resellerMarginMode: 'fixed_pct',
          defaultMarkupPercent: 15,
          usageReportingEnabled: true,
          downstreamInvoiceFormat: 'csv',
          usagePricing: {
            baseMonthlyCents: Math.round(growthMonthly * 0.8),
          },
        },
      },
      reseller: {
        label: 'Partner-managed / white-label',
        portalMode: 'external',
        vendorVisibility: 'hidden',
        usageReportingEnabled: true,
        samplePayload: {
          mode: 'reseller',
          portalMode: 'external',
          partnerPortalUrl: 'https://partner.example.com/billing',
          partnerSupportEmail: 'billing@partner.example.com',
          vendorVisibility: 'hidden',
          resellerMarginMode: 'fixed_pct',
          defaultMarkupPercent: 25,
          usageReportingEnabled: true,
          downstreamInvoiceFormat: 'json',
          usagePricing: {
            baseMonthlyCents: Math.round(proMonthly * 0.72),
          },
        },
      },
    },
  };
}

export async function handleAdminPricing(c) {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized - admin access required', 403, c.req.raw);
  }

  const url = new URL(c.req.url);
  const accept = c.req.raw.headers.get('Accept') || '';
  const format =
    url.searchParams.get('format') || (accept.includes('application/json') ? 'json' : 'html');
  const previewContext = buildPreviewContext(url);

  const controls = await getPricingControls(c.env);
  const preview = await getLocalPricing(c.env, previewContext.country, {
    stage: previewContext.stage,
    segment: previewContext.segment,
  });
  const resellerGuidance = buildResellerGuidance(preview);

  if (format === 'json') {
    return c.json({
      ok: true,
      key: PRICING_CONTROL_KV_KEY,
      schemaVersion: PRICING_CONTROL_SCHEMA_VERSION,
      controls,
      previewContext,
      preview,
      resellerGuidance,
    });
  }

  const authHeader = c.req.raw.headers.get('Authorization') || '';
  return new Response(
    renderPricingDashboard({ controls, preview, previewContext, authHeader, resellerGuidance }),
    {
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    }
  );
}

export async function handleAdminPricingConfig(c) {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized - admin access required', 403, c.req.raw);
  }

  const controls = await getPricingControls(c.env);
  return c.json({
    ok: true,
    key: PRICING_CONTROL_KV_KEY,
    schemaVersion: PRICING_CONTROL_SCHEMA_VERSION,
    controls,
    resellerGuidance: buildResellerGuidance(),
  });
}

export async function handleAdminPricingSave(c) {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized - admin access required', 403, c.req.raw);
  }

  let body;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ ok: false, error: 'Invalid JSON body' }, 400);
  }

  const rawControls =
    body && typeof body === 'object' && body.controls && typeof body.controls === 'object'
      ? body.controls
      : body;

  const updatedBy =
    (body && typeof body.updatedBy === 'string' && body.updatedBy.trim()) ||
    c.req.raw.headers.get('x-admin-user') ||
    'admin';

  const controls = await savePricingControls(c.env, rawControls, updatedBy);

  const previewInput =
    body && body.previewContext && typeof body.previewContext === 'object'
      ? body.previewContext
      : {};
  const previewContext = buildPreviewContextFromInput(previewInput);

  const preview = await getLocalPricing(c.env, previewContext.country, {
    stage: previewContext.stage,
    segment: previewContext.segment,
  });

  return c.json({
    ok: true,
    message: 'Pricing controls updated',
    controls,
    preview,
    previewContext,
    resellerGuidance: buildResellerGuidance(preview),
  });
}

export async function handleAdminPricingReset(c) {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized - admin access required', 403, c.req.raw);
  }

  try {
    await c.env.KV_ANALYTICS?.delete(PRICING_CONTROL_KV_KEY);
  } catch (error) {
    logger.error(`[PricingAdmin] reset failed: ${error.message}`);
    return c.json({ ok: false, error: 'Failed to reset pricing controls' }, 500);
  }

  const controls = await getPricingControls(c.env);
  return c.json({ ok: true, message: 'Pricing controls reset to defaults', controls });
}

function renderPricingDashboard({
  controls,
  preview,
  previewContext,
  authHeader,
  resellerGuidance,
}) {
  const safeJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c');

  const initial = {
    controls,
    preview,
    previewContext,
    authHeader,
    resellerGuidance,
  };

  const tierRows = Object.entries(preview.tiers || {})
    .map(([tierId, tier]) => {
      const monthly = tier?.prices?.monthly?.display || '-';
      const quarterly = tier?.prices?.quarterly?.display || '-';
      const annual = tier?.prices?.annual?.display || '-';
      return `
        <tr>
          <td>${esc(tierId)}</td>
          <td>${esc(monthly)}</td>
          <td>${esc(quarterly)}</td>
          <td>${esc(annual)}</td>
        </tr>`;
    })
    .join('');

  const resellerModeCards = Object.entries(resellerGuidance?.modes || {})
    .map(
      ([modeKey, mode]) => `
      <article class="reseller-mode-card">
        <div class="mode-head">
          <strong>${esc(mode.label || modeKey)}</strong>
          <span class="mode-pill">${esc(modeKey)}</span>
        </div>
        <div class="hint">Portal: <code>${esc(mode.portalMode || 'platform')}</code> · Visibility: <code>${esc(mode.vendorVisibility || 'visible')}</code> · Usage reporting: <code>${String(Boolean(mode.usageReportingEnabled))}</code></div>
        <pre class="code-sample">${esc(JSON.stringify(mode.samplePayload || {}, null, 2))}</pre>
      </article>`
    )
    .join('');

  const resellerPrinciples = (resellerGuidance?.principles || [])
    .map((item) => `<li>${esc(item)}</li>`)
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Admin Pricing Controls</title>
  <style>
    :root {
      --bg: #f2f5f9;
      --surface: #ffffff;
      --ink: #18222f;
      --muted: #637286;
      --line: #d8e1eb;
      --brand: #0e7490;
      --brand-2: #0f766e;
      --accent: #f59e0b;
      --ok: #059669;
      --bad: #dc2626;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "Segoe UI", "Trebuchet MS", sans-serif;
      background:
        radial-gradient(1200px 500px at 80% -10%, rgba(14, 116, 144, 0.12), transparent 60%),
        radial-gradient(1000px 400px at 5% -20%, rgba(245, 158, 11, 0.12), transparent 65%),
        var(--bg);
      color: var(--ink);
      min-height: 100vh;
    }
    .wrap {
      width: min(1200px, 96vw);
      margin: 24px auto 48px;
      display: grid;
      gap: 16px;
    }
    .hero {
      background: linear-gradient(120deg, var(--brand), var(--brand-2));
      color: #fff;
      border-radius: 18px;
      padding: 20px 22px;
      box-shadow: 0 12px 30px rgba(14, 116, 144, 0.2);
    }
    .hero h1 { margin: 0 0 6px; font-size: 1.4rem; letter-spacing: 0.2px; }
    .hero p { margin: 0; opacity: 0.95; font-size: 0.92rem; }
    .hero .meta { margin-top: 8px; opacity: 0.9; font-size: 0.8rem; }

    .journey {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 10px;
      margin-top: 2px;
    }
    @media (max-width: 900px) {
      .journey { grid-template-columns: 1fr; }
    }
    .journey-step {
      border: 1px solid var(--line);
      border-radius: 12px;
      padding: 10px;
      background: #fbfdff;
    }
    .journey-step .title {
      font-size: 0.83rem;
      font-weight: 800;
      color: #0f3d59;
      margin-bottom: 4px;
    }
    .journey-step .desc {
      font-size: 0.79rem;
      color: var(--muted);
      line-height: 1.45;
    }
    .journey-note {
      margin-top: 10px;
      border-left: 4px solid var(--accent);
      background: #fffbeb;
      padding: 9px 10px;
      border-radius: 8px;
      color: #8a5b00;
      font-size: 0.8rem;
      line-height: 1.45;
    }

    .grid {
      display: grid;
      grid-template-columns: 1.25fr 1fr;
      gap: 16px;
    }
    @media (max-width: 980px) {
      .grid { grid-template-columns: 1fr; }
    }

    .card {
      background: var(--surface);
      border: 1px solid var(--line);
      border-radius: 14px;
      padding: 14px;
      box-shadow: 0 6px 20px rgba(21, 43, 70, 0.06);
    }
    .card h2 {
      margin: 0 0 10px;
      font-size: 1rem;
      letter-spacing: 0.2px;
    }
    .hint {
      color: var(--muted);
      font-size: 0.82rem;
      margin-bottom: 10px;
    }
    .row {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
      margin-bottom: 10px;
    }
    .row.three {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
    @media (max-width: 760px) {
      .row, .row.three { grid-template-columns: 1fr; }
    }

    label {
      display: grid;
      gap: 5px;
      font-size: 0.82rem;
      color: var(--muted);
    }
    input, select, textarea {
      width: 100%;
      border: 1px solid var(--line);
      border-radius: 10px;
      padding: 9px 10px;
      color: var(--ink);
      background: #fff;
      font: inherit;
      font-size: 0.86rem;
    }
    textarea { min-height: 90px; resize: vertical; }
    input:focus, select:focus, textarea:focus {
      outline: 2px solid rgba(14, 116, 144, 0.2);
      border-color: var(--brand);
    }

    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 8px;
    }
    button {
      border: none;
      border-radius: 10px;
      padding: 8px 12px;
      cursor: pointer;
      font-weight: 600;
      font-size: 0.84rem;
    }
    .btn-primary { background: var(--brand); color: #fff; }
    .btn-secondary { background: #e8eef5; color: #21364d; }
    .btn-danger { background: #fee2e2; color: var(--bad); }

    .rules {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.82rem;
    }
    .rules th,
    .rules td {
      border-bottom: 1px solid var(--line);
      text-align: left;
      padding: 8px 6px;
      vertical-align: top;
    }
    .rules th { color: var(--muted); font-weight: 600; }

    .preview-summary {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 10px;
      margin-bottom: 10px;
    }
    @media (max-width: 760px) {
      .preview-summary { grid-template-columns: 1fr; }
    }
    .pill {
      border: 1px solid var(--line);
      border-radius: 10px;
      padding: 8px 10px;
      background: #fbfdff;
    }
    .pill .k { color: var(--muted); font-size: 0.74rem; }
    .pill .v { font-weight: 700; margin-top: 2px; font-size: 0.9rem; }
    .pill.context-pill { grid-column: 1 / -1; }
    .mono {
      font-family: Consolas, "SFMono-Regular", Menlo, Monaco, monospace;
      font-size: 0.76rem;
      line-height: 1.45;
      word-break: break-word;
    }

    .price-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 0.82rem;
    }
    .price-table th,
    .price-table td {
      border-bottom: 1px solid var(--line);
      text-align: left;
      padding: 7px 6px;
    }

    .render-preview {
      margin-top: 12px;
      border: 1px solid var(--line);
      border-radius: 12px;
      padding: 10px;
      background: linear-gradient(160deg, #f7fbff, #f0f7fd);
    }
    .render-preview h3 {
      margin: 0 0 6px;
      font-size: 0.9rem;
      color: #103f5c;
    }
    .render-policy-meta {
      border: 1px solid #d5e5f1;
      border-radius: 9px;
      background: #ffffff;
      padding: 7px 9px;
      color: #37546b;
      font-size: 0.78rem;
      margin-bottom: 9px;
    }
    .render-grid,
    .render-credit-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 8px;
      margin-bottom: 8px;
    }
    @media (max-width: 760px) {
      .render-grid,
      .render-credit-grid { grid-template-columns: 1fr; }
    }
    .render-card,
    .render-credit-card {
      position: relative;
      border: 1px solid #d5e5f1;
      border-radius: 10px;
      background: #fff;
      padding: 9px;
    }
    .render-card .t,
    .render-credit-card .t {
      font-size: 0.86rem;
      font-weight: 700;
      color: #0f3d59;
      margin-bottom: 4px;
    }
    .render-card-badge {
      position: absolute;
      right: 8px;
      top: 8px;
      border-radius: 999px;
      padding: 2px 7px;
      font-size: 0.65rem;
      font-weight: 700;
      color: #065f46;
      background: #d1fae5;
      border: 1px solid #a7f3d0;
    }
    .render-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      border-bottom: 1px dashed #e2ebf3;
      padding: 4px 0;
      font-size: 0.78rem;
      color: #365067;
    }
    .render-row:last-child { border-bottom: none; }
    .render-row strong {
      font-size: 0.82rem;
      color: #0f3d59;
      font-weight: 700;
    }
    .render-save {
      border-radius: 999px;
      padding: 2px 7px;
      font-size: 0.64rem;
      font-weight: 700;
      background: #ecfdf5;
      border: 1px solid #a7f3d0;
      color: #047857;
      white-space: nowrap;
    }
    .render-note {
      margin-top: 4px;
      border-left: 3px solid #7dd3fc;
      background: #f0f9ff;
      border-radius: 7px;
      padding: 7px 9px;
      color: #0c4a6e;
      font-size: 0.74rem;
      line-height: 1.45;
    }
    .render-empty {
      color: #637286;
      font-size: 0.78rem;
      padding: 6px 0;
    }

    .status {
      margin-top: 8px;
      font-size: 0.82rem;
      color: var(--muted);
      min-height: 1.2em;
    }
    .status.ok { color: var(--ok); }
    .status.bad { color: var(--bad); }

    .save-indicator {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      border-radius: 999px;
      padding: 5px 10px;
      font-size: 0.78rem;
      font-weight: 700;
      border: 1px solid var(--line);
      background: #fbfdff;
      color: var(--muted);
    }
    .save-indicator.clean {
      color: #065f46;
      border-color: #a7f3d0;
      background: #ecfdf5;
    }
    .save-indicator.dirty {
      color: #92400e;
      border-color: #fcd34d;
      background: #fffbeb;
    }

    .template-row {
      margin-top: 8px;
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    .template-row button {
      background: #eef6fb;
      color: #10415f;
      border: 1px solid #cde4f3;
    }

    .draft-box {
      margin-top: 10px;
      border: 1px dashed #9cc4db;
      background: #f3f9fd;
      border-radius: 10px;
      padding: 9px 10px;
    }
    .draft-box .k {
      color: #285f81;
      font-size: 0.75rem;
      font-weight: 700;
      margin-bottom: 4px;
    }
    .draft-box .v {
      color: #16384f;
      font-size: 0.8rem;
      line-height: 1.45;
    }

    details.advanced {
      margin-top: 10px;
      border: 1px solid var(--line);
      border-radius: 10px;
      padding: 8px 10px;
      background: #fbfdff;
    }
    details.advanced summary {
      cursor: pointer;
      color: #13435f;
      font-size: 0.82rem;
      font-weight: 700;
      user-select: none;
    }
    details.advanced .hint {
      margin-top: 8px;
      margin-bottom: 8px;
      font-size: 0.78rem;
    }

    .reseller-rollout-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 10px;
      margin-top: 12px;
    }
    .reseller-mode-card {
      border: 1px solid #d8e7f2;
      border-radius: 12px;
      background: #fbfdff;
      padding: 10px;
    }
    .mode-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 8px;
      margin-bottom: 6px;
    }
    .mode-pill {
      border-radius: 999px;
      background: #e6f4fb;
      color: #0f5f87;
      font-size: 0.72rem;
      font-weight: 700;
      padding: 2px 8px;
      text-transform: capitalize;
    }
    .code-sample {
      margin: 8px 0 0;
      padding: 8px 10px;
      border-radius: 10px;
      background: #0f172a;
      color: #dbeafe;
      overflow: auto;
      font-size: 0.74rem;
      line-height: 1.45;
    }
    .rollout-list {
      margin: 8px 0 0 18px;
      color: var(--muted);
      font-size: 0.82rem;
      line-height: 1.55;
    }
  </style>
</head>
<body>
  <div class="wrap">
    <section class="hero">
      <h1>Pricing Controls Console</h1>
      <p>Tune pricing behavior by geography, launch stage, and user segment. Changes apply live to billing and checkout responses.</p>
      <div class="meta">
        KV key: ${esc(PRICING_CONTROL_KV_KEY)} | schema v${PRICING_CONTROL_SCHEMA_VERSION}
        ${controls.updatedAt ? ` | Last saved: ${new Date(controls.updatedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true })}${controls.updatedBy ? ` by ${esc(String(controls.updatedBy))}` : ''}` : ''}
      </div>
    </section>

    <section class="card">
      <h2>How To Use This (GTM-Friendly)</h2>
      <div class="journey">
        <div class="journey-step">
          <div class="title">1. Set target context</div>
          <div class="desc">Pick country, stage, and segment in Preview. This defines who gets the offer.</div>
        </div>
        <div class="journey-step">
          <div class="title">2. Stage a rule</div>
          <div class="desc">Use Rule Editor and click Add Rule. It is staged only until you save.</div>
        </div>
        <div class="journey-step">
          <div class="title">3. Publish and verify</div>
          <div class="desc">Click Save Pricing Controls, then open live billing with the same context.</div>
        </div>
      </div>
      <div class="journey-note">
        Important: Preview country is simulated here, but live billing country comes from the request geolocation header.
      </div>
    </section>

    <section class="card">
      <h2>Reseller Billing Rollout</h2>
      <p class="hint">Use this console for global pricing policy. Apply tenant-specific reseller posture through the dedicated control-plane endpoint so the system of record stays clean and auditable.</p>
      <div class="draft-box">
        <div class="k">Recommended tenant endpoint</div>
        <div class="v"><code>${esc(resellerGuidance?.recommendedEndpoint || RESELLER_GUIDANCE_ENDPOINT)}</code></div>
      </div>
      <ul class="rollout-list">${resellerPrinciples}</ul>
      <div class="reseller-rollout-grid">${resellerModeCards}</div>
    </section>

    <section class="grid">
      <div class="card">
        <h2>Step 1: Display Policy</h2>
        <p class="hint">Controls how discounts and per-credit values are presented. This is global.</p>
        <div class="row three">
          <label>
            Discount label mode
            <select id="policy-discount-mode">
              <option value="exact">Exact (SAVE 25%)</option>
              <option value="up_to">Up to (SAVE UP TO 25%)</option>
            </select>
          </label>
          <label>
            Per-credit decimals
            <select id="policy-credit-decimals">
              <option value="2">2 decimals</option>
              <option value="3">3 decimals</option>
              <option value="4">4 decimals</option>
            </select>
          </label>
          <label>
            Competitor pricing mode
            <select id="policy-competitor-mode">
              <option value="usd_benchmark">USD benchmark</option>
              <option value="localized_estimate">Localized estimate</option>
            </select>
          </label>
        </div>

        <h2 style="margin-top: 16px;">Step 2: Rule Editor</h2>
        <p class="hint">A rule activates when all filled conditions match. Blank condition fields mean "any".</p>

        <div class="template-row">
          <button id="template-beta-launch-btn" type="button">Template: Beta Launch Promo</button>
          <button id="template-agency-btn" type="button">Template: Agency Segment Push</button>
          <button id="template-reset-btn" type="button">Template: Reset Draft Defaults</button>
        </div>

        <div class="row three">
          <label>
            Country code
            <input id="rule-country" maxlength="2" placeholder="IN" />
          </label>
          <label>
            Launch stage
            <select id="rule-stage">
              <option value="">Any stage</option>
              <option value="alpha">alpha</option>
              <option value="beta">beta</option>
              <option value="launch">launch</option>
              <option value="growth">growth</option>
              <option value="ga">ga</option>
            </select>
          </label>
          <label>
            User segment
            <input id="rule-segment" placeholder="agency" />
          </label>
        </div>

        <div class="row">
          <label>
            Notes
            <input id="rule-notes" placeholder="Why this rule exists" />
          </label>
          <label>
            Rule id (auto if blank)
            <input id="rule-id" placeholder="launch-in-agency" />
          </label>
        </div>

        <div class="row three">
          <label>
            Quarterly discount override (%)
            <input id="rule-disc-quarterly" type="number" step="1" min="0" max="90" placeholder="18" />
          </label>
          <label>
            Annual discount override (%)
            <input id="rule-disc-annual" type="number" step="1" min="0" max="90" placeholder="40" />
          </label>
        </div>

        <div class="draft-box">
          <div class="k">Draft Summary</div>
          <div class="v" id="rule-draft-summary"></div>
        </div>

        <details class="advanced">
          <summary>Advanced controls (optional)</summary>
          <p class="hint">Use these when you need multiplier tuning or custom badge messaging.</p>

          <div class="row three">
            <label>
              Trial multiplier
              <input id="rule-trial-mult" type="number" step="0.01" min="0.1" max="3" value="1" />
            </label>
            <label>
              Tier multiplier (all tiers)
              <input id="rule-tier-mult" type="number" step="0.01" min="0.1" max="3" value="1" />
            </label>
            <label>
              Credit pack multiplier (all packs)
              <input id="rule-credit-mult" type="number" step="0.01" min="0.1" max="3" value="1" />
            </label>
          </div>

          <div class="row three">
            <label>
              Add-on multiplier
              <input id="rule-addon-mult" type="number" step="0.01" min="0.1" max="3" value="1" />
            </label>
          </div>

          <div class="row">
            <label>
              Growth credit badge override
              <input id="rule-badge-growth" placeholder="BEST VALUE" />
            </label>
            <label>
              Pro credit badge override
              <input id="rule-badge-pro" placeholder="SAVE 30%" />
            </label>
          </div>
        </details>

        <div class="actions">
          <button class="btn-primary" id="rule-upsert-btn">Stage Rule</button>
          <button class="btn-secondary" id="rule-clear-btn" type="button">Clear Draft</button>
        </div>
      </div>

      <div class="card">
        <h2>Step 3: Preview & Live Verification</h2>
        <p class="hint">Preview the live output that billing/checkout would receive for the selected context.</p>
        <div class="row three">
          <label>
            Country
            <input id="preview-country" maxlength="2" value="${esc(previewContext.country)}" />
          </label>
          <label>
            Stage
            <input id="preview-stage" value="${esc(previewContext.stage || '')}" />
          </label>
          <label>
            Segment
            <input id="preview-segment" value="${esc(previewContext.segment || '')}" />
          </label>
        </div>
        <div class="actions">
          <button class="btn-secondary" id="preview-refresh-btn" type="button">Refresh Preview</button>
          <button class="btn-secondary" id="preview-use-draft-btn" type="button">Use Draft Context In Preview</button>
          <button class="btn-secondary" id="open-live-btn" type="button">Open Live Billing With This Context</button>
        </div>

        <div class="preview-summary">
          <div class="pill"><div class="k">Currency</div><div class="v" id="preview-currency">${esc(preview.currency || 'USD')}</div></div>
          <div class="pill"><div class="k">Matched rule</div><div class="v" id="preview-rule">${esc(preview.displayPolicy?.matchedRuleId || 'none')}</div></div>
          <div class="pill"><div class="k">Credit decimals</div><div class="v" id="preview-decimals">${esc(String(preview.displayPolicy?.creditPerUnitDecimals || 3))}</div></div>
          <div class="pill context-pill">
            <div class="k">Effective context mapping</div>
            <div class="v mono" id="preview-context-string"></div>
            <div class="k" style="margin-top:6px;">Live URL context mapping</div>
            <div class="v mono" id="live-context-string"></div>
          </div>
        </div>

        <table class="price-table" id="preview-tier-table">
          <thead>
            <tr><th>Tier</th><th>Monthly</th><th>Quarterly</th><th>Annual</th></tr>
          </thead>
          <tbody>
            ${tierRows || '<tr><td colspan="4">No preview data</td></tr>'}
          </tbody>
        </table>

        <div class="render-preview" id="pricing-render-preview">
          <h3>Pricing Page Render Preview</h3>
          <p class="hint" style="margin-bottom:8px;">
            Visual approximation of how /pricing cards, discount labels, and per-credit values render for the current selections.
          </p>
          <div class="render-policy-meta" id="render-policy-meta">Loading preview policy...</div>
          <div class="render-grid" id="render-tier-grid"></div>
          <div class="render-credit-grid" id="render-credit-grid"></div>
          <div class="render-note mono" id="render-competitor-note"></div>
        </div>
      </div>
    </section>

    <section class="card">
      <h2>Active Rules</h2>
      <p class="hint">Rules are evaluated by specificity: country+stage+segment first, then less specific matches.</p>
      <table class="rules" id="rules-table">
        <thead>
          <tr>
            <th>Rule</th>
            <th>Conditions</th>
            <th>Multipliers</th>
            <th>Discounts</th>
            <th>Badges</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody></tbody>
      </table>

      <div class="actions" style="margin-top: 12px;">
        <button class="btn-primary" id="save-controls-btn" type="button">Save Pricing Controls</button>
        <button class="btn-secondary" id="save-open-live-btn" type="button">Save + Open Live</button>
        <button class="btn-danger" id="reset-controls-btn" type="button">Reset To Defaults</button>
        <span class="save-indicator clean" id="save-indicator">All changes saved</span>
      </div>
      <div class="status" id="status"></div>
    </section>
  </div>

  <script>
    const initial = ${safeJson(initial)};
    const previewDefaults = ${safeJson(DEFAULT_PREVIEW_CONTEXT)};
    const ruleDefaults = ${safeJson(DEFAULT_RULE_DRAFT)};

    const state = {
      controls: initial.controls || { displayPolicy: {}, rules: [] },
      preview: initial.preview || {},
      previewContext: initial.previewContext || previewDefaults,
      authHeader: initial.authHeader || '',
      isDirty: false,
    };

    let editingRuleId = null;

    function escapeHtml(value) {
      return String(value == null ? '' : value)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function setStatus(text, kind) {
      const el = document.getElementById('status');
      el.textContent = text || '';
      el.className = kind ? 'status ' + kind : 'status';
    }

    function setDirty(isDirty) {
      state.isDirty = Boolean(isDirty);
      const el = document.getElementById('save-indicator');
      if (!el) {
        return;
      }
      if (state.isDirty) {
        el.textContent = 'Unsaved staged changes';
        el.className = 'save-indicator dirty';
        return;
      }
      el.textContent = 'All changes saved';
      el.className = 'save-indicator clean';
    }

    function buildDefaultRuleDraft() {
      const context = state.previewContext || previewDefaults;
      return {
        ...ruleDefaults,
        country: normalizeCountry(context.country) || ruleDefaults.country,
        stage: normalizeToken(context.stage) || ruleDefaults.stage,
        segment: normalizeToken(context.segment) || ruleDefaults.segment,
      };
    }

    function applyRuleDraft(values) {
      const next = values || {};
      document.getElementById('rule-id').value = next.id || '';
      document.getElementById('rule-country').value = next.country || '';
      document.getElementById('rule-stage').value = next.stage || '';
      document.getElementById('rule-segment').value = next.segment || '';
      document.getElementById('rule-notes').value = next.notes || '';
      document.getElementById('rule-trial-mult').value = String(next.trialMultiplier == null ? 1 : next.trialMultiplier);
      document.getElementById('rule-tier-mult').value = String(next.tierMultiplier == null ? 1 : next.tierMultiplier);
      document.getElementById('rule-credit-mult').value = String(next.creditMultiplier == null ? 1 : next.creditMultiplier);
      document.getElementById('rule-addon-mult').value = String(next.addonMultiplier == null ? 1 : next.addonMultiplier);
      document.getElementById('rule-disc-quarterly').value =
        next.discountQuarterlyPct == null ? '' : String(next.discountQuarterlyPct);
      document.getElementById('rule-disc-annual').value =
        next.discountAnnualPct == null ? '' : String(next.discountAnnualPct);
      document.getElementById('rule-badge-growth').value = next.growthBadge || '';
      document.getElementById('rule-badge-pro').value = next.proBadge || '';
      document.getElementById('rule-upsert-btn').textContent = 'Stage Rule';
    }

    function applyTemplate(templateId) {
      if (templateId === 'beta-launch') {
        applyRuleDraft(buildDefaultRuleDraft());
      } else if (templateId === 'agency-push') {
        applyRuleDraft({
          id: 'agency-growth-push',
          country: 'US',
          stage: 'growth',
          segment: 'agency',
          notes: 'Agency-focused bundle for higher conversion',
          discountQuarterlyPct: 20,
          discountAnnualPct: 42,
          trialMultiplier: 1,
          tierMultiplier: 0.95,
          creditMultiplier: 0.9,
          addonMultiplier: 0.9,
          growthBadge: 'AGENCY VALUE',
          proBadge: 'SAVE 42%',
        });
      } else {
        clearRuleForm();
      }

      setDirty(true);
      renderDraftSummary();
      setStatus('Template loaded. Click Stage Rule, then Save Pricing Controls to publish.', 'ok');
    }

    function authHeaders() {
      const headers = { 'Content-Type': 'application/json' };
      if (state.authHeader) {
        headers.Authorization = state.authHeader;
      }
      return headers;
    }

    function readNumber(id, fallback) {
      const value = Number(document.getElementById(id).value);
      return Number.isFinite(value) ? value : fallback;
    }

    function normalizeToken(value) {
      if (!value) return null;
      const out = String(value).trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
      return out || null;
    }

    function normalizeCountry(value) {
      if (!value) return null;
      const out = String(value).trim().toUpperCase();
      return /^[A-Z]{2}$/.test(out) ? out : null;
    }

    function buildLiveBillingPath(context) {
      const stage = normalizeToken(context && context.stage);
      const segment = normalizeToken(context && context.segment);
      const qs = new URLSearchParams();
      if (stage) qs.set('stage', stage);
      if (segment) qs.set('segment', segment);
      const query = qs.toString();
      return '/my/billing' + (query ? '?' + query : '');
    }

    function renderContextMapping() {
      const context = state.previewContext || {};
      const country = normalizeCountry(context.country) || 'US';
      const stage = normalizeToken(context.stage) || 'any';
      const segment = normalizeToken(context.segment) || 'any';

      document.getElementById('preview-context-string').textContent =
        'preview => country=' + country + ', stage=' + stage + ', segment=' + segment;
      document.getElementById('live-context-string').textContent =
        'live => ' + buildLiveBillingPath(context) + ' (country comes from cf-ipcountry header)';
    }

    function fillPolicy() {
      const policy = state.controls.displayPolicy || {};
      document.getElementById('policy-discount-mode').value = policy.discountLabelMode || 'exact';
      document.getElementById('policy-credit-decimals').value = String(policy.creditPerUnitDecimals || 3);
      document.getElementById('policy-competitor-mode').value =
        policy.competitorPricingMode || 'usd_benchmark';
    }

    function readPolicy() {
      return {
        discountLabelMode: document.getElementById('policy-discount-mode').value,
        creditPerUnitDecimals: Number(document.getElementById('policy-credit-decimals').value || '3'),
        competitorPricingMode: document.getElementById('policy-competitor-mode').value,
      };
    }

    function getEffectiveDisplayPolicy(preview) {
      const previewPolicy = preview && preview.displayPolicy ? preview.displayPolicy : {};
      const stagedPolicy = state.controls.displayPolicy || {};
      return {
        discountLabelMode: stagedPolicy.discountLabelMode || previewPolicy.discountLabelMode || 'exact',
        creditPerUnitDecimals: Number(
          stagedPolicy.creditPerUnitDecimals || previewPolicy.creditPerUnitDecimals || 3
        ),
        competitorPricingMode:
          stagedPolicy.competitorPricingMode ||
          previewPolicy.competitorPricingMode ||
          'usd_benchmark',
      };
    }

    function formatSaveLabel(savedPercent, discountLabelMode) {
      const raw = String(savedPercent || '');
      const match = raw.match(/([0-9]+(?:[.][0-9]+)?)/);
      if (!match) {
        return '';
      }
      return (discountLabelMode === 'up_to' ? 'SAVE UP TO ' : 'SAVE ') + match[1] + '%';
    }

    function formatPerCredit(pack, preview, decimals) {
      const amount = Number(pack && pack.pricing && pack.pricing.amount);
      const credits = Number(pack && pack.credits);
      const cfg = (preview && preview.currencyConfig) || {};
      const symbol = cfg.symbol || '$';
      const subunits = Number(cfg.subunits) || 100;

      if (!Number.isFinite(amount) || !Number.isFinite(credits) || credits <= 0) {
        return pack && pack.perCredit ? String(pack.perCredit) : '-';
      }

      const value = amount / subunits / credits;
      return symbol + value.toFixed(Number.isFinite(decimals) ? decimals : 3);
    }

    function renderPricingPagePreview(preview) {
      const policyMeta = document.getElementById('render-policy-meta');
      const tierGrid = document.getElementById('render-tier-grid');
      const creditGrid = document.getElementById('render-credit-grid');
      const competitorNote = document.getElementById('render-competitor-note');
      if (!policyMeta || !tierGrid || !creditGrid || !competitorNote) {
        return;
      }

      const policy = getEffectiveDisplayPolicy(preview || {});
      const discountModeLabel =
        policy.discountLabelMode === 'up_to' ? 'Up to (SAVE UP TO X%)' : 'Exact (SAVE X%)';
      const competitorModeLabel =
        policy.competitorPricingMode === 'localized_estimate' ? 'Localized estimate' : 'USD benchmark';

      policyMeta.textContent =
        'Discount labels: ' +
        discountModeLabel +
        ' | Per-credit decimals: ' +
        policy.creditPerUnitDecimals +
        ' | Competitor pricing: ' +
        competitorModeLabel;

      const tiers = (preview && preview.tiers) || {};
      const tierOrder = ['free', 'starter', 'growth', 'pro'];
      const orderedTierIds = tierOrder
        .filter(function(id) {
          return Boolean(tiers[id]);
        })
        .concat(
          Object.keys(tiers).filter(function(id) {
            return !tierOrder.includes(id);
          })
        );

      const tierCards = orderedTierIds.map(function(tierId) {
        const tier = tiers[tierId] || {};
        const prices = tier.prices || {};
        const monthly = (prices.monthly && prices.monthly.display) || '-';
        const quarterly = (prices.quarterly && prices.quarterly.display) || '-';
        const annual = (prices.annual && prices.annual.display) || '-';
        const quarterlySave = formatSaveLabel(
          prices.quarterly && prices.quarterly.savedPercent,
          policy.discountLabelMode
        );
        const annualSave = formatSaveLabel(
          prices.annual && prices.annual.savedPercent,
          policy.discountLabelMode
        );
        const badgeHtml = tier.badge
          ? '<div class="render-card-badge">' + escapeHtml(tier.badge) + '</div>'
          : '';

        return (
          '<div class="render-card">' +
          badgeHtml +
          '<div class="t">' +
          escapeHtml(tier.name || tierId) +
          '</div>' +
          '<div class="render-row"><span>Monthly</span><strong>' +
          escapeHtml(monthly) +
          '</strong></div>' +
          '<div class="render-row"><span>Quarterly</span><strong>' +
          escapeHtml(quarterly) +
          '</strong>' +
          (quarterlySave ? '<span class="render-save">' + escapeHtml(quarterlySave) + '</span>' : '') +
          '</div>' +
          '<div class="render-row"><span>Annual</span><strong>' +
          escapeHtml(annual) +
          '</strong>' +
          (annualSave ? '<span class="render-save">' + escapeHtml(annualSave) + '</span>' : '') +
          '</div>' +
          '</div>'
        );
      });
      tierGrid.innerHTML = tierCards.join('') || '<div class="render-empty">No tier preview data</div>';

      const creditPacks = (preview && preview.creditPacks) || {};
      const creditCards = Object.entries(creditPacks).map(function(entry) {
        const pack = entry[1] || {};
        const badgeHtml = pack.badge
          ? '<div class="render-card-badge">' + escapeHtml(pack.badge) + '</div>'
          : '';
        const packPrice = (pack.pricing && pack.pricing.display) || '-';
        const perCredit = formatPerCredit(pack, preview, policy.creditPerUnitDecimals);
        const credits = Number(pack.credits) || 0;

        return (
          '<div class="render-credit-card">' +
          badgeHtml +
          '<div class="t">' +
          escapeHtml(pack.name || 'Credit pack') +
          '</div>' +
          '<div class="render-row"><span>Pack price</span><strong>' +
          escapeHtml(packPrice) +
          '</strong></div>' +
          '<div class="render-row"><span>Credits</span><strong>' +
          escapeHtml(String(credits)) +
          '</strong></div>' +
          '<div class="render-row"><span>Per credit</span><strong>' +
          escapeHtml(perCredit) +
          '</strong></div>' +
          '</div>'
        );
      });
      creditGrid.innerHTML =
        creditCards.join('') || '<div class="render-empty">No credit-pack preview data</div>';

      const growthMonthly =
        tiers && tiers.growth && tiers.growth.prices && tiers.growth.prices.monthly
          ? tiers.growth.prices.monthly.display
          : '-';
      competitorNote.textContent =
        'Competitor row mode on /pricing: ' +
        competitorModeLabel.toLowerCase() +
        '. Growth comparison row renders around ' +
        growthMonthly +
        '/mo, and per-credit values render at ' +
        policy.creditPerUnitDecimals +
        ' decimals.';
    }

    function renderDraftSummary() {
      const country = normalizeCountry(document.getElementById('rule-country').value) || 'any country';
      const stage = normalizeToken(document.getElementById('rule-stage').value) || 'any stage';
      const segment = normalizeToken(document.getElementById('rule-segment').value) || 'any segment';

      const q = readNumber('rule-disc-quarterly', NaN);
      const y = readNumber('rule-disc-annual', NaN);
      const tierMult = readNumber('rule-tier-mult', 1);
      const creditMult = readNumber('rule-credit-mult', 1);

      const effects = [];
      if (Number.isFinite(q)) effects.push('quarterly discount=' + q + '%');
      if (Number.isFinite(y)) effects.push('annual discount=' + y + '%');
      if (Math.abs(tierMult - 1) > 0.0001) effects.push('tier price x' + tierMult);
      if (Math.abs(creditMult - 1) > 0.0001) effects.push('credit pack price x' + creditMult);

      const text =
        'When country=' + country + ', stage=' + stage + ', segment=' + segment +
        ' -> ' + (effects.length ? effects.join('; ') : 'no price changes yet (fill discounts or advanced controls).');

      document.getElementById('rule-draft-summary').textContent = text;
    }

    function clearRuleForm() {
      editingRuleId = null;
      applyRuleDraft(buildDefaultRuleDraft());
      renderDraftSummary();
    }

    function loadRuleIntoForm(rule) {
      editingRuleId = rule.id;
      document.getElementById('rule-id').value = rule.id || '';
      document.getElementById('rule-country').value = rule.when && rule.when.country ? rule.when.country : '';
      document.getElementById('rule-stage').value = rule.when && rule.when.stage ? rule.when.stage : '';
      document.getElementById('rule-segment').value = rule.when && rule.when.segment ? rule.when.segment : '';
      document.getElementById('rule-notes').value = rule.notes || '';
      document.getElementById('rule-trial-mult').value = String(rule.multipliers && rule.multipliers.trial || 1);
      document.getElementById('rule-tier-mult').value = String(rule.multipliers && rule.multipliers.tiers && rule.multipliers.tiers._all || 1);
      document.getElementById('rule-credit-mult').value = String(rule.multipliers && rule.multipliers.credits && rule.multipliers.credits._all || 1);
      document.getElementById('rule-addon-mult').value = String(rule.multipliers && rule.multipliers.addons && rule.multipliers.addons._all || 1);
      document.getElementById('rule-disc-quarterly').value =
        rule.discountOverrides && rule.discountOverrides.quarterly != null
          ? String(Math.round(rule.discountOverrides.quarterly * 100))
          : '';
      document.getElementById('rule-disc-annual').value =
        rule.discountOverrides && rule.discountOverrides.annual != null
          ? String(Math.round(rule.discountOverrides.annual * 100))
          : '';
      document.getElementById('rule-badge-growth').value =
        rule.badgeOverrides && rule.badgeOverrides.creditPacks && rule.badgeOverrides.creditPacks.growth
          ? rule.badgeOverrides.creditPacks.growth
          : '';
      document.getElementById('rule-badge-pro').value =
        rule.badgeOverrides && rule.badgeOverrides.creditPacks && rule.badgeOverrides.creditPacks.pro
          ? rule.badgeOverrides.creditPacks.pro
          : '';
      document.getElementById('rule-upsert-btn').textContent = 'Update Staged Rule';
      renderDraftSummary();
    }

    function readRuleFromForm() {
      const quarterlyPct = readNumber('rule-disc-quarterly', NaN);
      const annualPct = readNumber('rule-disc-annual', NaN);

      const ruleIdInput = normalizeToken(document.getElementById('rule-id').value);
      const when = {
        country: normalizeCountry(document.getElementById('rule-country').value),
        stage: normalizeToken(document.getElementById('rule-stage').value),
        segment: normalizeToken(document.getElementById('rule-segment').value),
      };

      const creditPacks = {};
      const growthBadge = document.getElementById('rule-badge-growth').value.trim();
      const proBadge = document.getElementById('rule-badge-pro').value.trim();
      if (growthBadge) {
        creditPacks.growth = growthBadge;
      }
      if (proBadge) {
        creditPacks.pro = proBadge;
      }

      const discountOverrides = {};
      if (Number.isFinite(quarterlyPct)) {
        discountOverrides.quarterly = quarterlyPct / 100;
      }
      if (Number.isFinite(annualPct)) {
        discountOverrides.annual = annualPct / 100;
      }

      return {
        id: ruleIdInput || editingRuleId || ('rule_' + Date.now().toString(36)),
        enabled: true,
        notes: document.getElementById('rule-notes').value || '',
        when,
        multipliers: {
          trial: readNumber('rule-trial-mult', 1),
          tiers: { _all: readNumber('rule-tier-mult', 1) },
          credits: { _all: readNumber('rule-credit-mult', 1) },
          addons: { _all: readNumber('rule-addon-mult', 1) },
        },
        discountOverrides,
        badgeOverrides: { creditPacks },
      };
    }

    function renderRules() {
      const tbody = document.querySelector('#rules-table tbody');
      const rules = state.controls.rules || [];

      if (!rules.length) {
        tbody.innerHTML = '<tr><td colspan="6" style="color:#637286">No rules configured yet.</td></tr>';
        return;
      }

      tbody.innerHTML = rules
        .map(function(rule) {
          const conditions = [
            rule.when && rule.when.country ? 'country=' + rule.when.country : null,
            rule.when && rule.when.stage ? 'stage=' + rule.when.stage : null,
            rule.when && rule.when.segment ? 'segment=' + rule.when.segment : null,
          ].filter(Boolean).join(', ') || 'any';

          const multipliers = [
            'trial x' + ((rule.multipliers && rule.multipliers.trial) || 1),
            'tiers x' + ((rule.multipliers && rule.multipliers.tiers && rule.multipliers.tiers._all) || 1),
            'credits x' + ((rule.multipliers && rule.multipliers.credits && rule.multipliers.credits._all) || 1),
            'addons x' + ((rule.multipliers && rule.multipliers.addons && rule.multipliers.addons._all) || 1),
          ].join(' | ');

          const discounts = [
            rule.discountOverrides && rule.discountOverrides.quarterly != null
              ? 'Q ' + Math.round(rule.discountOverrides.quarterly * 100) + '%'
              : null,
            rule.discountOverrides && rule.discountOverrides.annual != null
              ? 'Y ' + Math.round(rule.discountOverrides.annual * 100) + '%'
              : null,
          ].filter(Boolean).join(' | ') || '-';

          const badges = [
            rule.badgeOverrides && rule.badgeOverrides.creditPacks && rule.badgeOverrides.creditPacks.growth
              ? 'growth: ' + rule.badgeOverrides.creditPacks.growth
              : null,
            rule.badgeOverrides && rule.badgeOverrides.creditPacks && rule.badgeOverrides.creditPacks.pro
              ? 'pro: ' + rule.badgeOverrides.creditPacks.pro
              : null,
          ].filter(Boolean).join(' | ') || '-';

          return '<tr>' +
            '<td><div><strong>' + escapeHtml(rule.id) + '</strong></div>' +
            '<div style="color:#637286; font-size:0.75rem;">' + escapeHtml(rule.notes || '') + '</div></td>' +
            '<td>' + escapeHtml(conditions) + '</td>' +
            '<td>' + escapeHtml(multipliers) + '</td>' +
            '<td>' + escapeHtml(discounts) + '</td>' +
            '<td>' + escapeHtml(badges) + '</td>' +
            '<td>' +
              '<button class="btn-secondary" style="padding:6px 8px;" onclick="window.__editRule(\\\'' + escapeHtml(rule.id) + '\\\')">Edit</button> ' +
              '<button class="btn-danger" style="padding:6px 8px;" onclick="window.__deleteRule(\\\'' + escapeHtml(rule.id) + '\\\')">Delete</button>' +
            '</td>' +
          '</tr>';
        })
        .join('');
    }

    function renderPreview(preview) {
      state.preview = preview;
      document.getElementById('preview-currency').textContent = preview.currency || 'USD';
      document.getElementById('preview-rule').textContent =
        preview.displayPolicy && preview.displayPolicy.matchedRuleId
          ? preview.displayPolicy.matchedRuleId
          : 'none';
      document.getElementById('preview-decimals').textContent =
        String(preview.displayPolicy && preview.displayPolicy.creditPerUnitDecimals || 3);

      const tbody = document.querySelector('#preview-tier-table tbody');
      const rows = Object.entries(preview.tiers || {})
        .map(function(entry) {
          const tierId = entry[0];
          const tier = entry[1] || {};
          const prices = tier.prices || {};
          return '<tr>' +
            '<td>' + escapeHtml(tierId) + '</td>' +
            '<td>' + escapeHtml((prices.monthly && prices.monthly.display) || '-') + '</td>' +
            '<td>' + escapeHtml((prices.quarterly && prices.quarterly.display) || '-') + '</td>' +
            '<td>' + escapeHtml((prices.annual && prices.annual.display) || '-') + '</td>' +
          '</tr>';
        })
        .join('');
      tbody.innerHTML = rows || '<tr><td colspan="4">No preview data</td></tr>';
      renderPricingPagePreview(preview || {});
    }

    async function refreshPreview() {
      const country =
        normalizeCountry(document.getElementById('preview-country').value) || previewDefaults.country;
      const stage = normalizeToken(document.getElementById('preview-stage').value);
      const segment = normalizeToken(document.getElementById('preview-segment').value);

      state.previewContext = { country, stage, segment };
      renderContextMapping();

      const qs = new URLSearchParams({ format: 'json', country: country });
      if (stage) qs.set('stage', stage);
      if (segment) qs.set('segment', segment);

      const resp = await fetch('/admin/pricing?' + qs.toString(), {
        headers: state.authHeader ? { Authorization: state.authHeader } : {},
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Failed to refresh preview');
      }
      renderPreview(data.preview || {});
      setStatus('Preview refreshed.', 'ok');
    }

    async function syncDraftContextToPreview() {
      const country =
        normalizeCountry(document.getElementById('rule-country').value) ||
        normalizeCountry(document.getElementById('preview-country').value) ||
        previewDefaults.country;
      const stage =
        normalizeToken(document.getElementById('rule-stage').value) ||
        normalizeToken(document.getElementById('preview-stage').value) ||
        previewDefaults.stage;
      const segment =
        normalizeToken(document.getElementById('rule-segment').value) ||
        normalizeToken(document.getElementById('preview-segment').value) ||
        previewDefaults.segment;

      document.getElementById('preview-country').value = country;
      document.getElementById('preview-stage').value = stage;
      document.getElementById('preview-segment').value = segment;
      state.previewContext = { country, stage, segment };
      renderContextMapping();
      await refreshPreview();
      setStatus('Preview synced from draft context.', 'ok');
    }

    async function saveControls() {
      state.controls.displayPolicy = readPolicy();

      const resp = await fetch('/admin/pricing/config', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          controls: state.controls,
          previewContext: state.previewContext,
          updatedBy: 'admin-dashboard',
        }),
      });

      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Failed to save controls');
      }

      state.controls = data.controls;
      renderRules();
      renderPreview(data.preview || {});
      fillPolicy();
      setDirty(false);
      setStatus('Pricing controls saved successfully.', 'ok');
    }

    async function resetControls() {
      if (!confirm('Reset pricing controls to defaults?')) {
        return;
      }

      const resp = await fetch('/admin/pricing/reset', {
        method: 'POST',
        headers: state.authHeader ? { Authorization: state.authHeader } : {},
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Failed to reset controls');
      }

      state.controls = data.controls;
      fillPolicy();
      clearRuleForm();
      renderRules();
      await refreshPreview();
      setDirty(false);
      setStatus('Pricing controls reset to defaults.', 'ok');
    }

    function upsertRule() {
      const nextRule = readRuleFromForm();
      const rules = Array.isArray(state.controls.rules) ? state.controls.rules.slice() : [];
      const idx = rules.findIndex(function(r) {
        return r.id === nextRule.id;
      });
      if (idx >= 0) {
        rules[idx] = nextRule;
      } else {
        rules.push(nextRule);
      }
      state.controls.rules = rules;
      renderRules();
      loadRuleIntoForm(nextRule);
      setDirty(true);
      setStatus('Rule staged (not live yet). Click Save Pricing Controls to publish.', 'ok');
    }

    function deleteRule(ruleId) {
      state.controls.rules = (state.controls.rules || []).filter(function(r) {
        return r.id !== ruleId;
      });
      renderRules();
      if (editingRuleId === ruleId) {
        clearRuleForm();
      }
      setDirty(true);
      setStatus('Rule removed from staged config. Save to persist.', 'ok');
    }

    window.__editRule = function(ruleId) {
      const rule = (state.controls.rules || []).find(function(r) {
        return r.id === ruleId;
      });
      if (!rule) return;
      loadRuleIntoForm(rule);
    };

    window.__deleteRule = function(ruleId) {
      if (!confirm('Delete rule ' + ruleId + '?')) {
        return;
      }
      deleteRule(ruleId);
    };

    document.getElementById('rule-upsert-btn').addEventListener('click', function() {
      try {
        upsertRule();
      } catch (error) {
        setStatus(error.message || 'Failed to stage rule', 'bad');
      }
    });

    document.getElementById('rule-clear-btn').addEventListener('click', clearRuleForm);

    [
      'rule-country',
      'rule-stage',
      'rule-segment',
      'rule-disc-quarterly',
      'rule-disc-annual',
      'rule-trial-mult',
      'rule-tier-mult',
      'rule-credit-mult',
      'rule-addon-mult',
    ].forEach(function(id) {
      const el = document.getElementById(id);
      if (!el) return;
      const eventName = el.tagName === 'SELECT' ? 'change' : 'input';
      el.addEventListener(eventName, renderDraftSummary);
    });

    document.getElementById('template-beta-launch-btn').addEventListener('click', function() {
      applyTemplate('beta-launch');
    });
    document.getElementById('template-agency-btn').addEventListener('click', function() {
      applyTemplate('agency-push');
    });
    document.getElementById('template-reset-btn').addEventListener('click', function() {
      applyTemplate('clear');
    });

    ['policy-discount-mode', 'policy-credit-decimals', 'policy-competitor-mode'].forEach(function(id) {
      document.getElementById(id).addEventListener('change', function() {
        state.controls.displayPolicy = readPolicy();
        renderPricingPagePreview(state.preview || {});
        setDirty(true);
        setStatus('Display policy staged (not live yet). Click Save Pricing Controls to publish.', 'ok');
      });
    });

    document.getElementById('save-controls-btn').addEventListener('click', async function() {
      try {
        await saveControls();
      } catch (error) {
        setStatus(error.message || 'Save failed', 'bad');
      }
    });

    document.getElementById('save-open-live-btn').addEventListener('click', async function() {
      try {
        await saveControls();
        const livePath = buildLiveBillingPath(state.previewContext || {});
        const win = window.open(livePath, '_blank', 'noopener');
        if (!win) {
          window.location.href = livePath;
        }
      } catch (error) {
        setStatus(error.message || 'Save + Open Live failed', 'bad');
      }
    });

    document.getElementById('reset-controls-btn').addEventListener('click', async function() {
      try {
        await resetControls();
      } catch (error) {
        setStatus(error.message || 'Reset failed', 'bad');
      }
    });

    document.getElementById('preview-refresh-btn').addEventListener('click', async function() {
      try {
        await refreshPreview();
      } catch (error) {
        setStatus(error.message || 'Preview refresh failed', 'bad');
      }
    });

    document.getElementById('preview-use-draft-btn').addEventListener('click', async function() {
      try {
        await syncDraftContextToPreview();
      } catch (error) {
        setStatus(error.message || 'Failed to sync draft context', 'bad');
      }
    });

    document.getElementById('open-live-btn').addEventListener('click', function() {
      const livePath = buildLiveBillingPath(state.previewContext || {});
      const win = window.open(livePath, '_blank', 'noopener');
      if (!win) {
        window.location.href = livePath;
      }
    });

    fillPolicy();
    clearRuleForm();
    renderRules();
    renderPreview(state.preview || {});
    renderContextMapping();
    renderDraftSummary();
    setDirty(false);
  </script>
</body>
</html>`;
}
