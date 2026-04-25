/**
 * Billing Page Template — HTML builder for the billing/checkout page.
 *
 * Renders the 4-tier pricing model from pricing-engine.mjs:
 *   Free ($0) → Starter ($9/mo) → Growth ($24/mo) → Pro ($49/mo)
 *
 * Features:
 *   - Tier comparison cards with feature lists & period toggle
 *   - Credit top-up packs
 *   - Add-on marketplace (integrations)
 *   - Dual-gateway checkout (Stripe + Razorpay)
 *   - PPP-adjusted local pricing
 *   - Competitor comparison
 *   - Coupon support
 *
 * @module billing-page-template
 */

import { CREDIT_COSTS, COMPETITOR_REFERENCE } from '../../workers/pricing-config.mjs';
import {
  PLATFORM_DEFAULTS,
  brandCSSOverrides,
  brandScriptOverrides,
  getBrandFaviconHref,
} from '@internal/cloudflare-wl-platform/brand';
import { PAYMENT_URLS } from '../../config/api-constants.mjs';
import { NAV_ITEMS } from '../../config/page-nav.mjs';
import { escapeHtml as esc, sanitizeColor, escapeJsString } from '../../utils/sanitize.mjs';
import { TIER_ORDER } from '../../auth/tier-gate.mjs';

// =====================================================================
// BILLING PAGE HTML
// =====================================================================

function formatMoneyFromCents(cents = 0, symbol = '$') {
  const normalized = Number.isFinite(Number(cents)) ? Number(cents) : 0;
  return `${symbol}${(normalized / 100).toFixed(2)}`;
}

function buildPartnerBillingNotice(summary = {}, { isPublic = false, currencySymbol = '$' } = {}) {
  const portal = summary?.portal || {};
  const margins = summary?.margins || {};
  const usageReporting = summary?.usageReporting || {};
  const partnerPricing = summary?.partnerPricing || {};
  const partnerPricingPolicy = partnerPricing?.policy || {};
  const partnerInvoicePreview = partnerPricing?.invoicePreview || {};
  const riskFlags = Array.isArray(summary?.riskFlags)
    ? summary.riskFlags.filter(Boolean).slice(0, 2)
    : [];

  const hasPartnerBillingContext =
    Boolean(portal.partnerPortalUrl) ||
    Boolean(portal.partnerSupportEmail) ||
    Boolean(portal.whiteLabeled) ||
    Boolean(margins.enabled) ||
    Boolean(usageReporting.enabled);

  if (!hasPartnerBillingContext) {
    return '';
  }

  const supportBits = [];
  if (margins.enabled) {
    supportBits.push('Partner markup controls are active for this workspace.');
  }
  if (usageReporting.enabled) {
    supportBits.push('Usage rollups are enabled for downstream client invoicing.');
  }
  if (portal.partnerSupportEmail) {
    supportBits.push(
      `Need billing help? Email <a href="mailto:${esc(portal.partnerSupportEmail)}">${esc(portal.partnerSupportEmail)}</a>.`
    );
  }

  const logoHtml = portal.logoUrl
    ? `<img class="partner-billing-logo" src="${esc(portal.logoUrl)}" alt="Billing logo" loading="lazy" decoding="async" />`
    : '<span class="partner-billing-logo-placeholder" aria-hidden="true">B</span>';

  const quoteLineItems = Array.isArray(partnerInvoicePreview?.lineItems)
    ? partnerInvoicePreview.lineItems.filter(Boolean).slice(0, 3)
    : [];
  const quoteSummaryHtml = quoteLineItems.length
    ? `<div class="partner-pricing-estimate">
      Estimated ${esc(partnerPricingPolicy?.billingCycleLabel || 'billing cycle')} subtotal: <strong>${esc(
        formatMoneyFromCents(partnerInvoicePreview.subtotalCents || 0, currencySymbol)
      )}</strong>
    </div>
    <ul class="partner-pricing-lines">${quoteLineItems
      .map(
        (lineItem) =>
          `<li>${esc(lineItem.label || 'Line item')} - ${esc(formatMoneyFromCents(lineItem.totalCents || 0, currencySymbol))}</li>`
      )
      .join('')}</ul>`
    : '';

  const ctaHtml =
    portal.mode === 'external' && portal.ready && portal.partnerPortalUrl
      ? `<a class="btn btn-outline" href="${esc(portal.partnerPortalUrl)}" target="_blank" rel="noopener">Open partner billing portal</a>`
      : '';

  const portalReadinessHtml =
    portal.mode === 'external' && !portal.ready
      ? `<div class="partner-billing-warning">Portal configuration incomplete.${
          portal.partnerSupportEmail
            ? ` Contact <a href="mailto:${esc(portal.partnerSupportEmail)}">${esc(portal.partnerSupportEmail)}</a>.`
            : ''
        }</div>`
      : '';

  const riskHtml = riskFlags.length
    ? `<ul class="partner-billing-risks">${riskFlags
        .map((risk) => `<li>${esc(risk)}</li>`)
        .join('')}</ul>`
    : '';

  return `
  <section class="partner-billing-card" aria-label="Partner billing notice" style="--partner-accent:${escapeJsString(
    sanitizeColor(portal.primaryColor || '#3b82f6')
  )}">
    <div class="partner-billing-head">
      <div>
        ${logoHtml}
        <div class="partner-billing-title">${portal.partnerPortalUrl ? 'Partner-managed billing' : 'Billing support'}</div>
        <div class="partner-billing-copy">
          ${portal.whiteLabeled ? 'This workspace uses a white-labeled billing experience.' : 'Billing details for this workspace are managed centrally.'}
          ${isPublic ? ' Contact the partner team below for invoicing and plan questions.' : ' Use the support route below for plan or invoice questions.'}
        </div>
      </div>
      <div class="partner-billing-pills">
        <span class="partner-pill">${esc(portal.mode || 'platform')}</span>
        <span class="partner-pill">${portal.whiteLabeled ? 'white-labeled' : 'platform-managed'}</span>
      </div>
    </div>
    ${quoteSummaryHtml}
    ${portalReadinessHtml}
    <div class="partner-billing-meta">${supportBits.join(' ')}</div>
    ${ctaHtml}
    ${riskHtml}
  </section>`;
}

function buildBillingPage({
  workerUrl,
  email,
  pricing,
  gateways,
  subStatus,
  siteUrl,
  paymentResult,
  isPublic,
  brand: optBrand,
  billingResellerSummary,
}) {
  const brand = optBrand || PLATFORM_DEFAULTS;
  const _sub = subStatus || {};
  const isActive = _sub.active || false;
  const isExpired = _sub.expired || false;
  const sub = _sub.subscription || null;
  const credits = _sub.credits || 0;
  const remainingDays = _sub.remainingDays || 0;
  const sp = siteUrl ? `?site=${encodeURIComponent(siteUrl)}` : '';
  const isAuthenticated = Boolean(email);

  const currency = pricing.currency;
  const tiers = pricing.tiers;
  const trialPrice = pricing.trial;
  const currSym = pricing.currencyConfig?.symbol || '$';
  const fxRate = Number(pricing?.fxRate);
  const normalizedFxRate = Number.isFinite(fxRate) && fxRate > 0 ? fxRate : 1;

  const trialUsed = sub?.trialUsed || false;
  const partnerBillingHtml = buildPartnerBillingNotice(billingResellerSummary, {
    isPublic,
    currencySymbol: currSym,
  });

  // FX info line (only when a real non-default FX adjustment exists)
  const fxInfoHtml =
    normalizedFxRate !== 1
      ? `
    <div style="font-size:.7rem;color:var(--dim);margin-bottom:1rem;text-align:center;">
      Prices in ${currency} &bull; 1 USD = ${normalizedFxRate.toFixed(2)} ${currency} (live rate) &bull; PPP-adjusted for local affordability
    </div>`
      : '';

  // Payment result banner
  const bannerHtml =
    paymentResult === 'success'
      ? '<div class="banner success">&#x2705; Payment successful! Your access is now active.</div>'
      : paymentResult === 'cancelled'
        ? '<div class="banner warn">Payment was cancelled. You can try again anytime.</div>'
        : '';

  // Current status card
  const statusHtml = isActive
    ? `
    <div class="status-card active">
      <div class="status-header">
        <span class="badge badge-active">${esc(sub.plan === 'trial' ? 'TRIAL' : 'ACTIVE')}</span>
        <span class="status-plan">${esc(sub.plan === 'trial' ? '14-Day Trial' : sub.tierName || 'Cockpit Pro')}${sub.period ? ` (${esc(sub.period)})` : ''}</span>
      </div>
      <div class="status-grid">
        <div class="stat"><span class="stat-label">Remaining</span><span class="stat-value">${remainingDays} day${remainingDays !== 1 ? 's' : ''}</span></div>
        <div class="stat"><span class="stat-label">AI Credits</span><span class="stat-value">${credits}</span></div>
        <div class="stat"><span class="stat-label">Expires</span><span class="stat-value">${sub.expiresAt ? new Date(sub.expiresAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '-'}</span></div>
        <div class="stat"><span class="stat-label">Paid via</span><span class="stat-value" style="text-transform:capitalize">${esc(sub.gateway || '-')}</span></div>
      </div>
    </div>`
    : isExpired
      ? `
    <div class="status-card expired">
      <div class="status-header">
        <span class="badge badge-expired">EXPIRED</span>
        <span class="status-plan">Access expired ${new Date(subStatus.expiredAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
      </div>
      <div class="status-grid">
        <div class="stat"><span class="stat-label">AI Credits</span><span class="stat-value">${credits} (saved)</span></div>
      </div>
    </div>`
      : `
    <div class="status-card free">
      <div class="status-header">
        <span class="badge badge-free">FREE</span>
        <span class="status-plan">Explorer plan &mdash; limited features</span>
      </div>
      ${credits > 0 ? `<div class="status-grid"><div class="stat"><span class="stat-label">AI Credits</span><span class="stat-value">${credits} (saved)</span></div></div>` : ''}
    </div>`;

  // Build tier comparison cards — outcome-driven features
  // Pricing is a requirements discovery toolkit: help the user understand what outcome they need
  const tierFeatures = {
    free: [
      '1 site monitored',
      'Weekly SEO snapshot',
      '5 AI credits/mo',
      'GSC + PageSpeed data',
      'Share reports with anyone',
    ],
    starter: [
      'Everything in Free, plus:',
      '3 sites monitored',
      'Daily data refresh',
      '50 AI credits/mo',
      'Alerts when rankings change',
      'Export reports (PDF/CSV)',
      'Refer & earn 20% commission',
    ],
    growth: [
      'Everything in Starter, plus:',
      '10 sites monitored',
      '200 AI credits/mo',
      'AI-powered recommendations',
      '1-year data history',
      'Track share link engagement',
      'API access for automations',
    ],
    pro: [
      'Everything in Growth, plus:',
      '50 sites monitored',
      '500 AI credits/mo',
      'Real-time data refresh',
      '2-year data history',
      'All integrations included',
      'Priority support',
    ],
  };
  const tierIcons = {
    free: '&#x1F50D;',
    starter: '&#x1F680;',
    growth: '&#x1F4C8;',
    pro: '&#x26A1;',
  };
  const tierCardsHtml = TIER_ORDER.map((tierId) => {
    const t = tiers[tierId];
    if (!t) {
      return '';
    }
    const isFree = t.monthlyUSD === 0;
    const isPopular = tierId === 'growth';
    const isBest = tierId === 'pro';
    const badgeHtml = isPopular
      ? '<div class="card-badge pop-badge">MOST POPULAR</div>'
      : isBest
        ? '<div class="card-badge rec-badge">BEST VALUE</div>'
        : '';
    const priceHtml = isFree
      ? '<div class="card-price">Free</div><div class="card-per-mo">forever</div>'
      : `<div class="card-price tier-price" data-tier="${tierId}" data-monthly="${esc(t.prices.monthly.display)}" data-quarterly="${esc(t.prices.quarterly.display)}" data-annual="${esc(t.prices.annual.display)}" data-permo-quarterly="${esc(t.prices.quarterly.perMonth)}" data-permo-annual="${esc(t.prices.annual.perMonth)}">${esc(t.prices.monthly.display)}<small>/mo</small></div>
         <div class="card-per-mo tier-period-label" data-tier="${tierId}">billed monthly</div>`;

    const features = tierFeatures[tierId] || [];
    const featureListHtml = features
      .map((f) => {
        // "Everything in X, plus:" lines rendered as a tier-inheritance label, not a checkmark bullet
        if (f.startsWith('Everything in ')) {
          return `<li class="tier-inherit">${esc(f)}</li>`;
        }
        return `<li>${esc(f)}</li>`;
      })
      .join('');

    return `
    <div class="tier-card${isPopular ? ' popular' : ''}${isBest ? ' best' : ''}${isFree ? ' free-tier' : ''}" data-tier="${tierId}" ${isFree ? '' : `onclick="selectTier('${tierId}')"`}>
      ${badgeHtml}
      <div class="tier-icon">${tierIcons[tierId] || ''}</div>
      <h3>${esc(t.name)}</h3>
      <p class="tier-tagline">${esc(t.tagline)}</p>
      ${priceHtml}
      <ul class="card-features">${featureListHtml}</ul>
      ${isFree ? '<div class="tier-cta free-cta">Current plan</div>' : `<button class="tier-cta btn-select" onclick="selectTier('${tierId}'); event.stopPropagation();">Select ${esc(t.name)}</button>`}
    </div>`;
  }).join('');

  // Trial banner
  const trialBannerHtml = !trialUsed
    ? `
    <div class="trial-banner" onclick="selectTrial()">
      <div class="trial-inner">
        <div class="trial-icon">&#x1F381;</div>
        <div class="trial-text">
          <strong>Try Growth tier free for 14 days</strong> &mdash; ${esc(trialPrice.display)} one-time
          <br><span class="trial-sub">Full access to Growth features + 20 AI credits. No commitment.</span>
        </div>
        <button class="btn btn-trial" onclick="selectTrial(); event.stopPropagation();">Start Trial</button>
      </div>
    </div>`
    : '';

  // Credit pack cards
  const creditCardsHtml = Object.entries(pricing.creditPacks)
    .map(([key, cp]) => {
      const pp = cp.pricing;
      return `
    <div class="credit-card${cp.badge === 'BEST VALUE' ? ' recommended' : ''}" onclick="buyCredits('${cp.id}')">
      ${cp.badge ? `<div class="card-badge ${cp.badge === 'BEST VALUE' ? 'rec-badge' : 'save-badge'}">${cp.badge}</div>` : ''}
      <div class="credit-amount">${cp.credits}</div>
      <div class="credit-label">credits</div>
      <div class="credit-price">${esc(pp.display)}</div>
      <div class="credit-per">${esc(cp.perCredit)}/credit</div>
    </div>`;
    })
    .join('');

  // Add-on integration cards
  const addons = pricing.addons || {};
  const addonIntegrations = addons.integrations || {};
  const addonCardsHtml = Object.entries(addonIntegrations)
    .map(([key, addon]) => {
      const comingSoon = addon.comingSoon;
      return `
    <div class="addon-card${comingSoon ? ' coming-soon' : ''}" ${comingSoon ? '' : `onclick="toggleAddon('${key}')"`}>
      <div class="addon-name">${esc(addon.name)}</div>
      <div class="addon-desc">${esc(addon.description)}</div>
      <div class="addon-price">${comingSoon ? 'Coming soon' : `${esc(addon.pricing.display)}/mo`}</div>
    </div>`;
    })
    .join('');

  // Gateway section
  const gatewayHtml = gateways
    .map(
      (g) => `
    <label class="gw-option${g.recommended ? ' recommended' : ''}" data-gw="${g.id}">
      <input type="radio" name="gateway" value="${g.id}" ${g.recommended ? 'checked' : ''}>
      <span class="gw-icon">${g.icon}</span>
      <div><div class="gw-name">${esc(g.name)}</div><div class="gw-desc">${esc(g.desc)}</div></div>
    </label>`
    )
    .join('');

  // What credits buy
  const creditCostsHtml = Object.entries(CREDIT_COSTS)
    .map(([op, cost]) => {
      const label = op.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
      return `<div class="cost-row"><span>${esc(label)}</span><span class="cost-val">${cost} credit${cost > 1 ? 's' : ''}</span></div>`;
    })
    .join('');

  // Competitor comparison
  const competitorPricingMode = pricing.displayPolicy?.competitorPricingMode || 'usd_benchmark';
  const useLocalizedCompetitorPricing =
    competitorPricingMode === 'localized_estimate' &&
    pricing.currency !== 'USD' &&
    Number.isFinite(pricing.fxRate) &&
    Number.isFinite(pricing.pppFactor);

  const formatMinorDisplay = (minorUnits) => {
    const cc = pricing.currencyConfig || { symbol: '$', locale: 'en-US', subunits: 100 };
    const value = minorUnits / (cc.subunits || 100);
    try {
      const raw = new Intl.NumberFormat(cc.locale || 'en-US', {
        minimumFractionDigits: value < 1 ? 2 : 0,
        maximumFractionDigits: value < 1 ? 2 : 0,
      }).format(value);
      return `${cc.symbol || '$'}${raw}`;
    } catch {
      return `${cc.symbol || '$'}${Math.round(value)}`;
    }
  };

  const formatCompetitorDisplay = (usdMinorUnits) => {
    if (useLocalizedCompetitorPricing) {
      const localizedMinor = Math.max(
        0,
        Math.round(usdMinorUnits * Number(pricing.fxRate) * Number(pricing.pppFactor))
      );
      return formatMinorDisplay(localizedMinor);
    }
    return `$${Math.round(usdMinorUnits / 100)}`;
  };

  const competitorBenchmarks = [
    { name: 'Ahrefs Lite', usdMinor: COMPETITOR_REFERENCE?.ahrefs?.entry || 2900 },
    { name: 'Semrush Pro', usdMinor: COMPETITOR_REFERENCE?.semrush?.entry || 13995 },
    { name: 'Moz Standard', usdMinor: COMPETITOR_REFERENCE?.moz?.entry || 9900 },
  ];

  const competitorRows = competitorBenchmarks
    .map(
      (item) =>
        `<div class="comparison-row"><span>${esc(item.name)}</span><span class="comp-price">${esc(formatCompetitorDisplay(item.usdMinor))}/mo</span></div>`
    )
    .join('');

  const growthMonthlyDisplay =
    tiers?.growth?.prices?.monthly?.display || pricing?.periods?.monthly?.display || null;
  const growthComparisonDisplay = growthMonthlyDisplay ? `${growthMonthlyDisplay}/mo` : 'N/A';

  const competitorHtml = `
    ${competitorRows}
    <div class="comparison-row you"><span>${esc(brand.productName)} Growth</span><span class="comp-price our-price">${esc(growthComparisonDisplay)}</span></div>`;
  const brandCss = brandCSSOverrides(brand);
  const brandJs = brandScriptOverrides(brand);
  const faviconHref = getBrandFaviconHref(brand);

  return `<!DOCTYPE html><html lang="en" data-theme="dark"><head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pricing &mdash; ${esc(brand.productName)}</title>
<link rel="icon" href="${esc(faviconHref)}">
<script>try{if(localStorage.getItem('cockpit-theme')!=='dark'){document.documentElement.setAttribute('data-theme','light');}}catch(e){}</script>
<style>
:root{--bg:#0f172a;--card:#1e293b;--card2:#283548;--border:#334155;--text:#e2e8f0;--muted:#94a3b8;--dim:#64748b;--accent:#3b82f6;--glow:rgba(59,130,246,.2);--success:#10b981;--warn:#f59e0b;--danger:#ef4444;--purple:#8b5cf6;--gradient:linear-gradient(135deg,#3b82f6,#8b5cf6);} 
${brandCss}
[data-theme="light"]{--bg:#f8f9fb;--card:#ffffff;--card2:#f1f5f9;--border:#e2e8f0;--text:#1e293b;--muted:#64748b;--dim:#94a3b8;--glow:rgba(59,130,246,.08);}
*{margin:0;padding:0;box-sizing:border-box}
body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:var(--bg);color:var(--text);min-height:100vh}

/* Topbar */
.topbar{background:var(--card);border-bottom:1px solid var(--border);padding:0 1.5rem;height:52px;display:flex;align-items:center;justify-content:space-between;position:sticky;top:0;z-index:100}
.topbar-left{display:flex;align-items:center;gap:.6rem}
.logo{font-size:1.25rem;color:var(--accent)}.logo-text{font-weight:700;font-size:1rem}
.topbar-nav{display:flex;gap:1rem}
.topbar-nav a{color:var(--muted);text-decoration:none;font-size:.85rem;transition:color .2s}
.topbar-nav a:hover{color:var(--text)}.topbar-nav a.active{color:var(--accent);font-weight:600}

/* Layout */
.container{max-width:960px;margin:0 auto;padding:2rem 1.5rem 4rem}
h1{font-size:1.5rem;font-weight:700;margin-bottom:.3rem}
.subtitle{color:var(--muted);font-size:.9rem;margin-bottom:.5rem}
.value-prop{font-size:.8rem;color:var(--success);font-weight:500;margin-bottom:1.75rem}
.section-title{font-size:1.1rem;font-weight:600;margin:2rem 0 .75rem;display:flex;align-items:center;gap:.5rem}
.back-link{display:inline-flex;align-items:center;gap:.35rem;color:var(--muted);text-decoration:none;font-size:.85rem;margin-bottom:1.5rem}
.back-link:hover{color:var(--text)}

/* Banners */
.banner{padding:.85rem 1.1rem;border-radius:10px;font-size:.9rem;margin-bottom:1.25rem}
.banner.success{background:rgba(16,185,129,.1);border:1px solid rgba(16,185,129,.2);color:var(--success)}
.banner.warn{background:rgba(245,158,11,.1);border:1px solid rgba(245,158,11,.2);color:var(--warn)}

/* Status card */
.status-card{background:var(--card);border-radius:14px;padding:1.25rem 1.5rem;margin-bottom:1.5rem}
.status-card.active{border:1px solid var(--success)}.status-card.expired{border:1px solid var(--warn)}.status-card.free{border:1px solid var(--border)}
.status-header{display:flex;align-items:center;gap:.75rem;margin-bottom:.75rem}
.badge{padding:.2rem .6rem;border-radius:5px;font-size:.65rem;font-weight:700;letter-spacing:.5px}
.badge-active{background:rgba(16,185,129,.15);color:var(--success)}.badge-expired{background:rgba(245,158,11,.15);color:var(--warn)}.badge-free{background:rgba(148,163,184,.1);color:var(--muted)}
.status-plan{font-weight:600;font-size:.95rem}
.status-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(110px,1fr));gap:.6rem}
.stat{display:flex;flex-direction:column;gap:.15rem}
.stat-label{font-size:.65rem;text-transform:uppercase;letter-spacing:.5px;color:var(--dim)}
.stat-value{font-size:.9rem;font-weight:500}

/* Period toggle */
.period-toggle{display:flex;gap:0;background:var(--card);border:1px solid var(--border);border-radius:10px;padding:3px;margin-bottom:1.5rem;width:fit-content;margin-left:auto;margin-right:auto}
.period-btn{padding:.45rem 1rem;border-radius:8px;border:none;background:transparent;color:var(--muted);font-size:.8rem;font-weight:500;cursor:pointer;transition:all .2s;font-family:inherit;position:relative}
.period-btn.active{background:var(--accent);color:#fff}
.period-btn .save-tag{font-size:.6rem;color:var(--success);position:absolute;top:-2px;right:4px;font-weight:700}
.period-btn.active .save-tag{color:#fff}

/* Tier cards */
.tier-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:1rem;margin-bottom:1.5rem}
@media(max-width:800px){.tier-grid{grid-template-columns:repeat(2,1fr)}}
@media(max-width:480px){.tier-grid{grid-template-columns:1fr}}
.tier-card{background:var(--card);border:2px solid var(--border);border-radius:14px;padding:1.5rem 1.25rem;cursor:pointer;transition:all .2s;position:relative;text-align:center;display:flex;flex-direction:column}
.tier-card:hover{border-color:var(--accent);box-shadow:0 0 24px var(--glow);transform:translateY(-2px)}
.tier-card.selected{border-color:var(--accent);box-shadow:0 0 30px var(--glow)}
.tier-card.popular{border-color:var(--purple)}
.tier-card.popular:hover,.tier-card.popular.selected{border-color:var(--accent)}
.tier-card.free-tier{opacity:.85;cursor:default}.tier-card.free-tier:hover{transform:none;border-color:var(--border)}
.tier-icon{font-size:1.5rem;margin-bottom:.5rem}
.tier-card h3{font-size:1rem;margin-bottom:.25rem;font-weight:700}
.tier-tagline{font-size:.75rem;color:var(--dim);margin-bottom:.75rem}
.card-price{font-size:1.75rem;font-weight:800;margin-bottom:.1rem}
.card-price small{font-size:.8rem;font-weight:400;color:var(--muted)}
.card-per-mo{font-size:.75rem;color:var(--success);font-weight:500;margin-bottom:.75rem;min-height:1rem}
.card-features{list-style:none;text-align:left;margin-top:auto;padding-top:.75rem;border-top:1px solid var(--border);flex-grow:1}
.card-features li{font-size:.72rem;color:var(--muted);padding:.2rem 0;display:flex;gap:.4rem}
.card-features li::before{content:'\\2713';color:var(--success);font-weight:700;flex-shrink:0}
.card-features li.tier-inherit{font-size:.68rem;color:var(--accent);font-style:italic;margin-bottom:.25rem}
.card-features li.tier-inherit::before{content:'\\21B3';color:var(--accent)}
.card-badge{position:absolute;top:-.55rem;right:.75rem;font-size:.6rem;font-weight:700;letter-spacing:.5px;padding:.15rem .5rem;border-radius:4px}
.pop-badge{background:var(--purple);color:#fff}.rec-badge{background:var(--success);color:#fff}.save-badge{background:var(--success);color:#fff}

.tier-cta{display:block;margin-top:.75rem;padding:.5rem;border-radius:8px;font-size:.8rem;font-weight:600;text-align:center;cursor:pointer;transition:all .2s;border:none;font-family:inherit;width:100%}
.btn-select{background:var(--gradient);color:#fff}.btn-select:hover{box-shadow:0 4px 15px var(--glow)}
.free-cta{background:var(--card2);color:var(--dim);cursor:default}

/* Trial banner */
.trial-banner{background:linear-gradient(135deg,rgba(59,130,246,.08),rgba(139,92,246,.08));border:1px solid rgba(59,130,246,.2);border-radius:12px;padding:1rem 1.25rem;margin-bottom:1.5rem;cursor:pointer;transition:all .2s}
.trial-banner:hover{border-color:var(--accent);box-shadow:0 0 20px var(--glow)}
.trial-inner{display:flex;align-items:center;gap:1rem}
.trial-icon{font-size:1.5rem;flex-shrink:0}
.trial-text{flex:1;font-size:.85rem;color:var(--text)}
.trial-text strong{color:var(--accent)}
.trial-sub{font-size:.75rem;color:var(--dim)}
.btn-trial{background:var(--accent);color:#fff;border:none;padding:.5rem 1.2rem;border-radius:8px;font-size:.8rem;font-weight:600;cursor:pointer;flex-shrink:0;font-family:inherit}
.btn-trial:hover{box-shadow:0 4px 15px var(--glow)}

/* Credit cards */
.credit-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:1rem;margin-bottom:1.5rem}
.credit-card{background:var(--card);border:2px solid var(--border);border-radius:14px;padding:1.25rem .75rem;text-align:center;cursor:pointer;transition:all .2s;position:relative}
.credit-card:hover{border-color:var(--accent);box-shadow:0 0 20px var(--glow)}
.credit-card.recommended{border-color:var(--purple)}
.credit-card.selected{border-color:var(--accent);box-shadow:0 0 30px var(--glow)}
.credit-amount{font-size:2rem;font-weight:800;color:var(--accent)}
.credit-label{font-size:.7rem;color:var(--muted);text-transform:uppercase;letter-spacing:1px;margin-bottom:.5rem}
.credit-price{font-size:1.1rem;font-weight:700;margin-bottom:.15rem}
.credit-per{font-size:.7rem;color:var(--dim)}

/* Add-on cards */
.addon-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:.75rem;margin-bottom:1.5rem}
.addon-card{background:var(--card);border:1px solid var(--border);border-radius:10px;padding:.85rem 1rem;cursor:pointer;transition:all .2s}
.addon-card:hover{border-color:var(--accent)}.addon-card.selected{border-color:var(--success);background:rgba(16,185,129,.05)}
.addon-card.coming-soon{opacity:.5;cursor:default}
.addon-name{font-weight:600;font-size:.85rem;margin-bottom:.2rem}
.addon-desc{font-size:.7rem;color:var(--dim);margin-bottom:.4rem}
.addon-price{font-size:.8rem;color:var(--accent);font-weight:600}

/* Competitor comparison */
.comparison-table{background:var(--card);border:1px solid var(--border);border-radius:10px;padding:.85rem 1.25rem;margin:.75rem 0 1.5rem}
.comparison-row{display:flex;justify-content:space-between;padding:.35rem 0;font-size:.8rem;color:var(--muted)}
.comparison-row.you{color:var(--text);font-weight:600;border-top:1px solid var(--border);padding-top:.5rem;margin-top:.25rem}
.comp-price{font-weight:600;color:var(--dim)}.our-price{color:var(--success) !important}

/* Credit costs table */
.costs-table{display:grid;grid-template-columns:1fr auto;gap:.2rem .75rem;background:var(--card);border:1px solid var(--border);border-radius:10px;padding:1rem 1.25rem;margin:1rem 0 1.5rem;font-size:.8rem}
.cost-row{display:contents}.cost-row span:first-child{color:var(--muted)}.cost-val{color:var(--accent);font-weight:600;text-align:right}

/* Coupon */
.coupon-row{display:flex;gap:.5rem;margin-bottom:1.5rem}
.coupon-input{flex:1;background:var(--card2);border:1px solid var(--border);border-radius:8px;padding:.6rem .85rem;color:var(--text);font-size:.85rem;font-family:inherit;text-transform:uppercase;letter-spacing:1px}
.coupon-input::placeholder{text-transform:none;letter-spacing:0}
.coupon-input:focus{outline:none;border-color:var(--accent)}
.coupon-result{font-size:.8rem;margin-bottom:1rem;padding:.5rem .85rem;border-radius:6px}
.coupon-result.valid{background:rgba(16,185,129,.1);color:var(--success)}
.coupon-result.invalid{background:rgba(239,68,68,.1);color:var(--danger)}

/* Gateway */
.gw-options{display:flex;gap:.75rem;flex-wrap:wrap;margin-bottom:1.5rem}
.gw-option{display:flex;align-items:center;gap:.65rem;padding:.85rem 1rem;background:var(--card);border:2px solid var(--border);border-radius:10px;cursor:pointer;flex:1;min-width:200px;transition:all .2s}
.gw-option:hover,.gw-option.recommended{border-color:var(--accent)}
.gw-option input{accent-color:var(--accent)}
.gw-icon{font-size:1.5rem}.gw-name{font-weight:600;font-size:.85rem}.gw-desc{font-size:.7rem;color:var(--dim)}

/* Buttons */
.btn{display:inline-flex;align-items:center;justify-content:center;gap:.5rem;padding:.7rem 1.5rem;border-radius:10px;font-size:.9rem;font-weight:600;cursor:pointer;transition:all .2s;border:none;font-family:inherit}
.btn:disabled{opacity:.5;cursor:not-allowed}
.btn-gradient{background:var(--gradient);color:#fff;width:100%;padding:.85rem}.btn-gradient:hover:not(:disabled){box-shadow:0 5px 25px var(--glow);transform:translateY(-1px)}
.btn-outline{background:transparent;color:var(--accent);border:1px solid var(--accent);padding:.55rem 1rem;font-size:.8rem}
.btn-outline:hover{background:rgba(59,130,246,.1)}

/* Loading */
.overlay{display:none;position:fixed;inset:0;background:rgba(15,23,42,.85);z-index:1000;align-items:center;justify-content:center;flex-direction:column;gap:1rem}
.overlay.show{display:flex}
.spinner{width:40px;height:40px;border:3px solid var(--border);border-top-color:var(--accent);border-radius:50%;animation:spin .8s linear infinite}
@keyframes spin{to{transform:rotate(360deg)}}
.overlay-text{color:var(--muted);font-size:.85rem}

.secure-note{display:flex;align-items:center;gap:.5rem;color:var(--dim);font-size:.75rem;margin-top:.75rem;justify-content:center}
.partner-billing-card{--partner-accent:var(--accent);margin:0 0 1.25rem;padding:1rem 1.1rem;border:1px solid var(--partner-accent);border-radius:12px;background:linear-gradient(135deg,rgba(59,130,246,.08),rgba(139,92,246,.08))}
.partner-billing-head{display:flex;justify-content:space-between;gap:.75rem;align-items:flex-start;flex-wrap:wrap}
.partner-billing-logo{display:block;width:28px;height:28px;object-fit:contain;margin-bottom:.5rem;border-radius:6px;background:#fff;border:1px solid var(--border)}
.partner-billing-logo-placeholder{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;margin-bottom:.5rem;border-radius:6px;font-size:.72rem;font-weight:700;color:var(--partner-accent);border:1px solid var(--partner-accent)}
.partner-billing-title{font-size:.95rem;font-weight:700;margin-bottom:.25rem;color:var(--partner-accent)}
.partner-billing-copy,.partner-billing-meta{font-size:.8rem;line-height:1.5;color:var(--muted)}
.partner-billing-meta{margin-top:.5rem}
.partner-billing-pills{display:flex;gap:.4rem;flex-wrap:wrap}
.partner-pill{display:inline-flex;align-items:center;padding:.2rem .5rem;border-radius:999px;border:1px solid var(--partner-accent);color:var(--partner-accent);font-size:.68rem;font-weight:700;text-transform:capitalize}
.partner-pricing-estimate{margin:.55rem 0 .15rem;font-size:.8rem;color:var(--text)}
.partner-pricing-lines{margin:.1rem 0 .5rem 1rem;font-size:.76rem;color:var(--muted)}
.partner-pricing-lines li{margin:.16rem 0}
.partner-billing-warning{margin:.55rem 0 .2rem;padding:.45rem .65rem;border-radius:8px;background:rgba(245,158,11,.14);color:var(--warn);font-size:.78rem}
.partner-billing-risks{margin:.65rem 0 0 1rem;color:var(--warn);font-size:.76rem}
.partner-billing-risks li{margin:.2rem 0}
</style>
</head><body>

<header class="topbar">
  <div class="topbar-left"><span class="logo">&#x25C9;</span><span class="logo-text">${esc(brand.productName)}</span></div>
  <nav class="topbar-nav">
    ${
      isPublic
        ? `
    <a href="${workerUrl}/">Home</a>
    <a href="${workerUrl}/cockpit">Demo</a>
    <a href="${workerUrl}/pricing" class="active">Pricing</a>
    `
        : `
    <a href="${workerUrl}/my${sp}">Cockpit</a>
    <a href="${workerUrl}/my/settings${sp}">Settings</a>
    <a href="${workerUrl}${NAV_ITEMS.billing.path}${sp}" class="active">${NAV_ITEMS.billing.label}</a>
    <a href="${workerUrl}${NAV_ITEMS.shares.path}${sp}">${NAV_ITEMS.shares.label}</a>
    <a href="${workerUrl}${NAV_ITEMS.refer.path}">${NAV_ITEMS.refer.icon}\u00A0${NAV_ITEMS.refer.label}</a>
    `
    }
  </nav>
</header>

<div class="container">
  ${isPublic ? '' : `<a href="${workerUrl}/my${sp}" class="back-link">&larr; Back to Cockpit</a>`}

  ${bannerHtml}

  <h1>Pick your plan</h1>
  <p class="subtitle">Know exactly where your site stands — and what to do next.</p>
  <p class="value-prop">&#x2728; Start free, upgrade when you need more sites, AI credits, or deeper insights</p>

  ${isPublic ? '' : statusHtml}
  ${partnerBillingHtml}

  <!-- ═══ PERIOD TOGGLE ═══ -->
  <div class="period-toggle" id="period-toggle">
    <button class="period-btn active" data-period="monthly" onclick="setPeriod('monthly')">Monthly</button>
    <button class="period-btn" data-period="quarterly" onclick="setPeriod('quarterly')">Quarterly <span class="save-tag">-15%</span></button>
    <button class="period-btn" data-period="annual" onclick="setPeriod('annual')">Annual <span class="save-tag">-35%</span></button>
  </div>

  ${fxInfoHtml}

  <!-- ═══ TIER CARDS ═══ -->
  <div class="tier-grid" id="tier-grid">
    ${tierCardsHtml}
  </div>

  <!-- ═══ TRIAL ═══ -->
  ${trialBannerHtml}

  <!-- ═══ COMPETITOR COMPARISON ═══ -->
  <details style="margin-bottom:1.5rem">
    <summary style="color:var(--muted);font-size:.8rem;cursor:pointer">&#x1F4CA; How we compare to competitors</summary>
    <div class="comparison-table">${competitorHtml}</div>
  </details>

  <!-- ═══ AI CREDITS (collapsible) ═══ -->
  <details style="margin-bottom:1.5rem">
    <summary class="section-title" style="cursor:pointer;list-style:none;display:flex;align-items:center;gap:.5rem">&#x1F9E0; Need extra AI credits? <span style="font-size:.75rem;color:var(--dim);font-weight:400">&mdash; you have <strong style="color:var(--accent)">${credits}</strong></span></summary>
    <p style="color:var(--muted);font-size:.85rem;margin:.75rem 0 1rem">
      Credits power AI features: chat, content rewrites, forecasts. Buy what you need. Credits never expire.
    </p>
    <div class="credit-grid" id="credit-grid">
      ${creditCardsHtml}
    </div>
    <details style="margin-bottom:1rem">
      <summary style="color:var(--muted);font-size:.8rem;cursor:pointer">What do credits cost per operation?</summary>
      <div class="costs-table">${creditCostsHtml}</div>
    </details>
  </details>

  <!-- ═══ COUPON ═══ -->
  ${
    isPublic
      ? ''
      : `<div class="coupon-row">
    <input class="coupon-input" id="coupon-input" type="text" placeholder="Have a coupon code?" maxlength="20">
    <button class="btn btn-outline" onclick="applyCoupon()">Apply</button>
  </div>
  <div id="coupon-result"></div>`
  }

  <!-- ═══ PAY ═══ -->
  <div class="section-title" id="pay-section">&#x1F4B3; ${isPublic ? 'Get Started' : 'Pay with'}</div>
  ${isPublic ? '' : `<div class="gw-options">${gatewayHtml}</div>`}

  <button class="btn btn-gradient" id="pay-btn" onclick="pay()" disabled>
    ${isPublic ? 'Select a plan to get started' : 'Select a plan or credit pack above'}
  </button>

  <div class="secure-note">&#x1F512; Payments processed securely. We never store card details.</div>
</div>

<div class="overlay" id="overlay">
  <div class="spinner"></div>
  <div class="overlay-text" id="overlay-text">Preparing checkout...</div>
</div>

<script>
var state = {
  purchaseType: null,  // 'trial' | 'tier' | 'credits'
  tier: null,          // 'starter' | 'growth' | 'pro'
  period: 'monthly',   // 'monthly' | 'quarterly' | 'annual'
  pack: null,          // credit pack id
  addons: [],          // selected addon ids
  coupon: null,
};

function setPeriod(period) {
  state.period = period;
  document.querySelectorAll('.period-btn').forEach(function(b) {
    b.classList.toggle('active', b.dataset.period === period);
  });
  document.querySelectorAll('.tier-price').forEach(function(el) {
    if (period === 'monthly') el.innerHTML = el.dataset.monthly + '<small>/mo</small>';
    else if (period === 'quarterly') el.innerHTML = el.dataset.quarterly + '<small>/3mo</small>';
    else el.innerHTML = el.dataset.annual + '<small>/yr</small>';
  });
  document.querySelectorAll('.tier-period-label').forEach(function(el) {
    if (period === 'monthly') el.textContent = 'billed monthly';
    else if (period === 'quarterly') {
      var pe = document.querySelector('.tier-price[data-tier="' + el.dataset.tier + '"]');
      el.textContent = (pe ? pe.dataset.permoQuarterly : '');
    } else {
      var pe = document.querySelector('.tier-price[data-tier="' + el.dataset.tier + '"]');
      el.textContent = (pe ? pe.dataset.permoAnnual : '');
    }
  });
  updatePayButton();
}

function selectTier(tierId) {
  state.purchaseType = 'tier';
  state.tier = tierId;
  state.pack = null;
  document.querySelectorAll('.tier-card').forEach(function(el) { el.classList.remove('selected'); });
  document.querySelectorAll('.credit-card').forEach(function(el) { el.classList.remove('selected'); });
  var card = document.querySelector('.tier-card[data-tier="' + tierId + '"]');
  if (card) card.classList.add('selected');
  updatePayButton();
}

function selectTrial() {
  state.purchaseType = 'trial';
  state.tier = null;
  state.pack = null;
  document.querySelectorAll('.tier-card').forEach(function(el) { el.classList.remove('selected'); });
  document.querySelectorAll('.credit-card').forEach(function(el) { el.classList.remove('selected'); });
  updatePayButton();
}

function buyCredits(packId) {
  state.purchaseType = 'credits';
  state.pack = packId;
  state.tier = null;
  document.querySelectorAll('.tier-card').forEach(function(el) { el.classList.remove('selected'); });
  document.querySelectorAll('.credit-card').forEach(function(el) { el.classList.remove('selected'); });
  event.currentTarget.classList.add('selected');
  updatePayButton();
}

function toggleAddon(addonId) {
  var idx = state.addons.indexOf(addonId);
  if (idx === -1) state.addons.push(addonId);
  else state.addons.splice(idx, 1);
  event.currentTarget.classList.toggle('selected');
}

function updatePayButton() {
  var btn = document.getElementById('pay-btn');
  if (!state.purchaseType) return;
  btn.disabled = false;
  var isPublicMode = ${isPublic ? 'true' : 'false'};
  if (state.purchaseType === 'trial') {
    btn.textContent = isPublicMode ? 'Start Free Trial \u2192 Sign Up' : 'Start 14-Day Trial ${esc(trialPrice.display)}';
  } else if (state.purchaseType === 'tier') {
    var tierName = state.tier.charAt(0).toUpperCase() + state.tier.slice(1);
    btn.textContent = isPublicMode ? 'Get ' + tierName + ' \u2192 Sign Up' : 'Subscribe to ' + tierName + ' (' + state.period + ')';
  } else if (state.purchaseType === 'credits') {
    btn.textContent = isPublicMode ? 'Get Started \u2192 Sign Up' : 'Buy ' + state.pack + ' credits';
  }
  document.getElementById('pay-section').scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function applyCoupon() {
  var code = document.getElementById('coupon-input').value.trim();
  if (!code) return;
  var el = document.getElementById('coupon-result');
  try {
    var resp = await fetch('${workerUrl}/my/billing/coupon', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: code, purchaseType: state.purchaseType || 'tier', period: state.period, tier: state.tier })
    });
    var data = await resp.json();
    if (data.valid) {
      state.coupon = code.toUpperCase();
      el.className = 'coupon-result valid';
      el.textContent = '\\u2713 ' + data.description + ' \\u2014 ' + data.effect;
    } else {
      state.coupon = null;
      el.className = 'coupon-result invalid';
      el.textContent = data.error;
    }
  } catch (e) {
    el.className = 'coupon-result invalid';
    el.textContent = 'Error validating coupon';
  }
}

async function pay() {
  if (!state.purchaseType) return;
  ${
    isPublic
      ? `
  // Public mode: redirect to sign-up, preserving selected plan in URL
  var params = new URLSearchParams();
  params.set('plan', state.purchaseType === 'tier' ? state.tier : state.purchaseType);
  if (state.period) params.set('period', state.period);
  if (state.pack) params.set('pack', state.pack);
  window.location.href = '${workerUrl}/my?' + params.toString();
  return;
  `
      : ''
  }
  var gateway = document.querySelector('input[name=gateway]:checked')?.value || 'razorpay';
  var overlay = document.getElementById('overlay');
  overlay.classList.add('show');
  document.getElementById('overlay-text').textContent = 'Creating payment...';

  try {
    var resp = await fetch('${workerUrl}/my/billing/checkout', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        gateway: gateway,
        purchaseType: state.purchaseType,
        tier: state.tier,
        period: state.period,
        pack: state.pack,
        addons: state.addons,
        coupon: state.coupon
      })
    });
    if (!resp.ok) { var e = await resp.json(); throw new Error(e.error || 'Checkout failed'); }
    var data = await resp.json();

    // Coupon gave 100% off — already fulfilled
    if (data.fulfilled) { window.location.href = '${workerUrl}/my/billing?payment=success'; return; }

    if (data.gateway === 'stripe' && data.checkoutUrl) {
      window.location.href = data.checkoutUrl;
    } else if (data.gateway === 'razorpay') {
      openRazorpay(data);
    }
  } catch (e) { overlay.classList.remove('show'); alert(e.message); }
}

function openRazorpay(data) {
  var overlay = document.getElementById('overlay');
  function launch() {
    overlay.classList.remove('show');
    var rzp = new Razorpay({
      key: data.keyId, order_id: data.orderId, amount: data.amount, currency: data.currency,
      name: data.name, description: data.description,
      prefill: { email: data.email },
      theme: { color: '${escapeJsString(sanitizeColor(brand.primaryColor))}' },
      handler: function(response) {
        overlay.classList.add('show');
        document.getElementById('overlay-text').textContent = 'Verifying payment...';
        fetch('${workerUrl}/my/billing/verify', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            razorpay_order_id: response.razorpay_order_id,
            razorpay_payment_id: response.razorpay_payment_id,
            razorpay_signature: response.razorpay_signature,
            purchaseType: data.purchaseType,
            tier: data.tier,
            period: data.period,
            credits: data.credits,
            durationDays: data.durationDays,
            coupon: state.coupon
          })
        }).then(function(r) { return r.json(); }).then(function(res) {
          if (res.verified) { window.location.href = '${workerUrl}/my/billing?payment=success'; }
          else { alert('Verification failed. If you were charged, contact support.'); overlay.classList.remove('show'); }
        }).catch(function(e) { alert(e.message); overlay.classList.remove('show'); });
      },
      modal: { ondismiss: function() { overlay.classList.remove('show'); } }
    });
    rzp.open();
  }
  if (typeof Razorpay === 'undefined') {
    var s = document.createElement('script'); s.src = '${PAYMENT_URLS.RAZORPAY_CHECKOUT_JS}'; s.onload = launch; document.body.appendChild(s);
  } else { launch(); }
}
</script>
${brandJs ? `<script>${brandJs}</script>` : ''}
</body></html>`;
}

export { buildBillingPage };
