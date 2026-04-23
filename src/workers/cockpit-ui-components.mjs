/**
 * Cockpit UI Components — Injected HTML elements for user cockpit
 *
 * These are injected post-render into the cockpit HTML:
 *   - Setup status banner (data source progress)
 *   - Credit balance badge bar
 *   - Support footer
 *   - Upgrade nudge toast
 */

import { APP_BRAND_DEFAULTS as PLATFORM_DEFAULTS } from '../config/app-brand.mjs';
import {
  IN_APP_MESSAGE_STYLE,
  resolveCommunications,
  resolveInAppMessagePolicy,
} from '../config/communications.mjs';
import { escapeHtml, sanitizeUrl } from '../utils/sanitize.mjs';
import { t } from '../i18n/index.mjs';

/* ── Shared styles for cockpit injected UI ── */
const COMPONENT_STYLES = `
<style id="cockpit-ui-component-styles">
  /* ── Setup Status Banner ── */
  .setup-banner { background:linear-gradient(135deg, var(--bg-card,#1e293b) 0%, var(--bg-body,#0f172a) 100%); border-bottom:1px solid var(--border,#334155); padding:0.75rem 1.5rem; font-family:var(--font,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif); position:relative; z-index:90; }
  .setup-banner-inner { max-width:920px; margin:0 auto; display:flex; align-items:center; gap:1rem; flex-wrap:wrap; }
  .setup-banner-ring { flex-shrink:0; position:relative; width:40px; height:40px; }
  .setup-banner-ring-label { position:absolute; inset:0; display:flex; align-items:center; justify-content:center; font-size:0.65rem; font-weight:700; color:var(--text-primary,#e2e8f0); }
  .setup-banner-content { flex:1; min-width:180px; }
  .setup-banner-title { font-size:0.85rem; font-weight:600; color:var(--text-primary,#f8fafc); margin-bottom:0.25rem; }
  .setup-banner-pills { display:flex; flex-wrap:wrap; gap:0.35rem; }
  .setup-pill { display:inline-flex; align-items:center; gap:0.2rem; padding:0.15rem 0.5rem; border-radius:99px; font-size:0.7rem; font-weight:500; white-space:nowrap; }
  .setup-pill.connected { background:rgba(16,185,129,0.15); color:var(--success,#6ee7b7); }
  .setup-pill.missing { background:rgba(245,158,11,0.1); color:var(--warning,#fbbf24); }
  .setup-banner-actions { display:flex; gap:0.5rem; flex-shrink:0; flex-wrap:wrap; }
  .setup-banner-btn { display:inline-flex; align-items:center; gap:0.4rem; padding:0.5rem 1rem; border-radius:8px; font-size:0.85rem; font-weight:600; text-decoration:none; transition:all 0.2s; white-space:nowrap; }
  .setup-banner-btn.primary { background:var(--accent,#3b82f6); color:#fff; }
  .setup-banner-btn.primary:hover { background:var(--accent-hover,#2563eb); }
  .setup-banner-btn.secondary { background:linear-gradient(135deg,#8b5cf6,#3b82f6); color:#fff; }
  .setup-banner-btn.secondary:hover { opacity:0.9; }
  .setup-banner-dismiss { background:none; border:none; color:var(--text-tertiary,#64748b); font-size:1.2rem; cursor:pointer; padding:0.25rem; line-height:1; }
  .setup-banner-dismiss:hover { color:var(--text-secondary,#94a3b8); }

  /* ── Credit Status Bar ── */
  .credit-bar { background:var(--bg-body,#0f172a); border-bottom:1px solid var(--border,#1e293b); padding:0.4rem 1.5rem; font-family:var(--font,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif); font-size:0.8rem; color:var(--text-secondary,#94a3b8); }
  .credit-bar-inner { max-width:920px; margin:0 auto; display:flex; align-items:center; justify-content:space-between; gap:1rem; flex-wrap:wrap; }
  .credit-bar-left { display:flex; align-items:center; gap:1rem; flex-wrap:wrap; }
  .credit-plan-badge { display:inline-flex; align-items:center; gap:0.3rem; padding:0.15rem 0.5rem; border-radius:6px; font-weight:600; font-size:0.7rem; letter-spacing:0.3px; text-transform:uppercase; }
  .credit-balance-link { display:inline-flex; align-items:center; gap:0.35rem; text-decoration:none; font-weight:600; transition:opacity 0.2s; }
  .credit-balance-link:hover { opacity:0.8; }
  .credit-warning { font-size:0.75rem; font-weight:500; }
  .credit-warning a { color:var(--accent,#3b82f6); text-decoration:underline; }
  .credit-manage-link { color:var(--text-tertiary,#64748b); font-size:0.75rem; text-decoration:none; transition:color 0.2s; white-space:nowrap; }
  .credit-manage-link:hover { color:var(--text-primary,#e2e8f0); }

  /* ── Banner responsive ── */
  @media(max-width:768px) {
    .setup-banner { padding:0.5rem 1rem; }
    .setup-banner-inner { gap:0.75rem; }
    .setup-banner-ring { width:32px; height:32px; }
    .setup-banner-ring-label { font-size:0.55rem; }
    .setup-banner-actions { width:100%; }
    .setup-banner-btn { flex:1; justify-content:center; font-size:0.8rem; padding:0.4rem 0.75rem; }
    .credit-bar { padding:0.4rem 1rem; }
    .credit-bar-inner { justify-content:center; }
  }
  @media(max-width:480px) {
    .setup-banner-ring { display:none; }
    .setup-banner-title { font-size:0.8rem; }
    .setup-pill { font-size:0.6rem; padding:0.1rem 0.4rem; }
    .credit-bar-left { gap:0.5rem; }
    .credit-plan-badge { font-size:0.6rem; }
  }
</style>
`;
/**
 * Build a setup status banner showing connected/missing data sources.
 */
export function buildSetupStatusBanner(
  workerUrl,
  siteUrl,
  userEmail,
  sources,
  brand = PLATFORM_DEFAULTS,
  communicationsConfig = {}
) {
  const communications = resolveCommunications(communicationsConfig, brand);
  const inApp = communications.inApp;
  const messagePolicy = resolveInAppMessagePolicy(communications);
  const items = [
    { key: 'gsc', label: t('setup.source.gsc'), icon: '\uD83D\uDD0D', connected: sources.gsc },
    { key: 'bing', label: t('setup.source.bing'), icon: '\uD83D\uDD0E', connected: sources.bing },
    {
      key: 'cloudflare',
      label: t('setup.source.cloudflare'),
      icon: '\u2601\uFE0F',
      connected: sources.cloudflare,
    },
    { key: 'ai', label: t('setup.source.ai'), icon: '\uD83E\uDD16', connected: sources.ai },
    {
      key: 'pageSpeed',
      label: t('setup.source.pageSpeed'),
      icon: '\u26A1',
      connected: sources.pageSpeed,
    },
    {
      key: 'contentAudit',
      label: t('setup.source.contentAudit'),
      icon: '\uD83D\uDCDD',
      connected: sources.contentAudit,
    },
  ];

  const connectedCount = items.filter((i) => i.connected).length;
  const totalCount = items.length;
  const allConnected = connectedCount === totalCount;
  const pct = Math.round((connectedCount / totalCount) * 100);

  const pillsHtml = items
    .map((i) => {
      const cls = i.connected ? 'setup-pill connected' : 'setup-pill missing';
      const dot = i.connected ? '\u2713' : '\u25CB';
      return `<span class="${cls}">${dot} ${escapeHtml(i.label)}</span>`;
    })
    .join('');

  if (allConnected) {
    return '';
  }
  const hasCustomSetupCopy = Boolean(inApp.setupBannerTitle || inApp.setupBannerBody);
  if (
    messagePolicy.shouldSuppressMessage('setup_banner', {
      isPlatformAuthored: !hasCustomSetupCopy,
      hasCustomCopy: hasCustomSetupCopy,
    })
  ) {
    return '';
  }

  const ringSize = 40;
  const r = 16;
  const strokeColor = pct >= 50 ? 'var(--accent,#3b82f6)' : 'var(--warning,#f59e0b)';
  const titleText =
    inApp.setupBannerTitle ||
    t('setup.banner.title', { connected: connectedCount, total: totalCount });
  const dismissLabel = inApp.dismissLabel || t('common.dismiss');
  const secondaryLabel = inApp.supportCtaLabel || t('setup.banner.aiCredits');
  const bannerStyle =
    inApp.bannerStyle === IN_APP_MESSAGE_STYLE.MINIMAL
      ? 'background:var(--bg-card,#111827);border-bottom:1px solid var(--border,#334155);'
      : '';
  const bannerBody = inApp.setupBannerBody
    ? `<div style="font-size:0.78rem;color:var(--text-muted,#94a3b8);margin-top:0.3rem;">${escapeHtml(inApp.setupBannerBody)}</div>`
    : `<div class="setup-banner-pills">${pillsHtml}</div>`;

  return `${COMPONENT_STYLES}
<div id="setup-status-banner" class="setup-banner" style="${bannerStyle}">
  <div class="setup-banner-inner">
    <div class="setup-banner-ring">
      <svg width="${ringSize}" height="${ringSize}" viewBox="0 0 ${ringSize} ${ringSize}" aria-hidden="true">
        <circle cx="20" cy="20" r="${r}" fill="none" stroke="var(--border,#334155)" stroke-width="3" />
        <circle cx="20" cy="20" r="${r}" fill="none" stroke="${strokeColor}" stroke-width="3"
          stroke-dasharray="${pct} ${100 - pct}" stroke-dashoffset="25" stroke-linecap="round"
          transform="rotate(-90 20 20)" />
      </svg>
      <span class="setup-banner-ring-label">${connectedCount}/${totalCount}</span>
    </div>
    <div class="setup-banner-content">
      <div class="setup-banner-title">${escapeHtml(titleText)}</div>
      ${bannerBody}
    </div>
    <div class="setup-banner-actions">
      <a href="${workerUrl}/my/settings?site=${encodeURIComponent(siteUrl)}" class="setup-banner-btn primary">
        \u2699\uFE0F ${t('setup.banner.setupSources')}
      </a>
      <a href="${workerUrl}/my/billing?site=${encodeURIComponent(siteUrl)}" class="setup-banner-btn secondary">
        \uD83E\uDDE0 ${escapeHtml(secondaryLabel)}
      </a>
    </div>
    <button onclick="this.closest('#setup-status-banner').style.display='none';try{sessionStorage.setItem('setup-banner-dismissed','1')}catch(e){}"
      class="setup-banner-dismiss" title="${escapeHtml(dismissLabel)}" aria-label="${escapeHtml(dismissLabel)}">&times;</button>
  </div>
</div>
<script>try{if(sessionStorage.getItem('setup-banner-dismissed')==='1'){var _b=document.getElementById('setup-status-banner');if(_b)_b.style.display='none';}}catch(e){}</script
  </div>
</div>`;
}

/**
 * Build a credit balance + plan status badge bar.
 */
export function buildCreditBadge(workerUrl, siteUrl, subStatus) {
  const credits = subStatus.credits || 0;
  const plan = subStatus.plan || 'free';
  const active = subStatus.active;
  const remainingDays = subStatus.remainingDays || 0;
  const sp = siteUrl ? `?site=${encodeURIComponent(siteUrl)}` : '';

  const isLow = credits > 0 && credits <= 5;
  const isExpiring = active && remainingDays > 0 && remainingDays <= 3;
  const creditColor =
    credits === 0
      ? 'var(--danger,#ef4444)'
      : isLow
        ? 'var(--warning,#f59e0b)'
        : 'var(--accent,#3b82f6)';
  const planLabel =
    plan === 'trial'
      ? t('billing.plan.trial')
      : plan === 'base'
        ? t('billing.plan.pro')
        : plan === 'expired'
          ? t('billing.plan.expired')
          : t('billing.plan.free');
  const planColor = active
    ? 'var(--success,#10b981)'
    : plan === 'expired'
      ? 'var(--warning,#f59e0b)'
      : 'var(--text-tertiary,#64748b)';

  let warningHtml = '';
  if (credits === 0 && active) {
    warningHtml = `<span class="credit-warning" style="color:var(--danger,#ef4444);">\u26A0 ${t('credits.noCredits')} \u2014 <a href="${workerUrl}/my/billing${sp}">${t('credits.topUp')}</a></span>`;
  } else if (isLow) {
    warningHtml = `<span class="credit-warning" style="color:var(--warning,#f59e0b);">\u26A0 ${t('credits.lowCredits')} \u2014 <a href="${workerUrl}/my/billing${sp}">${t('credits.topUp')}</a></span>`;
  }
  if (isExpiring) {
    warningHtml += `<span class="credit-warning" style="color:var(--warning,#f59e0b);margin-left:0.5rem;">\u23F0 ${t('credits.expiring', { days: remainingDays })} \u2014 <a href="${workerUrl}/my/billing${sp}">${t('credits.renew')}</a></span>`;
  }
  if (!active && plan !== 'free') {
    warningHtml = `<span class="credit-warning" style="color:var(--warning,#f59e0b);">${t('credits.planExpired')} \u2014 <a href="${workerUrl}/my/billing${sp}">${t('credits.reactivate')}</a></span>`;
  }

  return `
<div id="credit-status-bar" class="credit-bar">
  <div class="credit-bar-inner">
    <div class="credit-bar-left">
      <span class="credit-plan-badge" style="background:${planColor}22;color:${planColor};">
        ${escapeHtml(planLabel)}${active && remainingDays > 0 ? ` &bull; ${remainingDays}d` : ''}
      </span>
      <a href="${workerUrl}/my/billing${sp}" class="credit-balance-link" style="color:${creditColor};">
        \uD83E\uDDE0 ${credits} ${t('credits.label', { count: credits })}
      </a>
      ${warningHtml}
    </div>
    <a href="${workerUrl}/my/billing${sp}" class="credit-manage-link">
      ${t('credits.manageBilling')} &rarr;
    </a>
  </div>
</div>`;
}

/**
 * Build a slim support & community footer bar for the cockpit.
 */
export function buildSupportFooter(workerUrl, siteUrl, brand = PLATFORM_DEFAULTS) {
  const sp = siteUrl ? `?site=${encodeURIComponent(siteUrl)}` : '';
  const helpUrl = sanitizeUrl(brand.helpCenterUrl || brand.supportPortalUrl || brand.docsUrl);
  const helpLabel = brand.helpCenterUrl || brand.supportPortalUrl ? 'Help Centre' : 'Docs';
  return `
<div id="cockpit-support-footer" style="
  background:#0c1222; border-top:1px solid #1e293b;
  padding:12px 1.5rem;
  font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;
  font-size:0.75rem; color:#64748b;
  display:flex; align-items:center; justify-content:center;
  gap:1.5rem; flex-wrap:wrap;
">
  <span style="font-weight:600;color:#94a3b8;">Need help?</span>
  <a href="${helpUrl}" target="_blank" style="color:#3b82f6;text-decoration:none;display:inline-flex;align-items:center;gap:4px;transition:opacity 0.2s;" onmouseover="this.style.opacity='0.8'" onmouseout="this.style.opacity='1'">
    📚 ${helpLabel}
  </a>
  <a href="mailto:${escapeHtml(brand.supportEmail)}" style="color:#3b82f6;text-decoration:none;display:inline-flex;align-items:center;gap:4px;transition:opacity 0.2s;" onmouseover="this.style.opacity='0.8'" onmouseout="this.style.opacity='1'">
    📧 Support
  </a>
  <a href="${sanitizeUrl(brand.socialUrl)}" target="_blank" style="color:#3b82f6;text-decoration:none;display:inline-flex;align-items:center;gap:4px;transition:opacity 0.2s;" onmouseover="this.style.opacity='0.8'" onmouseout="this.style.opacity='1'">
    𝕏 ${escapeHtml(brand.socialHandle)}
  </a>
  <a href="mailto:${escapeHtml(brand.feedbackEmail)}?subject=${encodeURIComponent(brand.productName + ' Feedback')}" style="color:#3b82f6;text-decoration:none;display:inline-flex;align-items:center;gap:4px;transition:opacity 0.2s;" onmouseover="this.style.opacity='0.8'" onmouseout="this.style.opacity='1'">
    💬 Feedback
  </a>
  <a href="${workerUrl}/my/settings${sp}" style="color:#3b82f6;text-decoration:none;display:inline-flex;align-items:center;gap:4px;transition:opacity 0.2s;" onmouseover="this.style.opacity='0.8'" onmouseout="this.style.opacity='1'">
    ⚙️ Settings
  </a>
</div>`;
}

/**
 * Build contextual upgrade nudge based on user's plan/credit status.
 */
export function buildUpgradeNudge(workerUrl, siteUrl, subStatus) {
  const credits = subStatus.credits || 0;
  const plan = subStatus.plan || 'free';
  const active = subStatus.active;
  const remainingDays = subStatus.remainingDays || 0;
  const sp = siteUrl ? `?site=${encodeURIComponent(siteUrl)}` : '';
  const billingUrl = `${workerUrl}/my/billing${sp}`;

  let nudgeHtml = '';
  let nudgeBg = '';
  let nudgeIcon = '';

  if (!active && plan === 'expired') {
    nudgeIcon = '⏰';
    nudgeBg = 'linear-gradient(135deg, #dc2626, #b91c1c)';
    nudgeHtml = `Your plan has expired. <a href="${billingUrl}" style="color:#fff;text-decoration:underline;font-weight:700;">Reactivate now</a> to keep your data.`;
  } else if (active && plan === 'trial' && remainingDays <= 3) {
    nudgeIcon = '⏰';
    nudgeBg = 'linear-gradient(135deg, #f59e0b, #d97706)';
    nudgeHtml = `${remainingDays} day${remainingDays !== 1 ? 's' : ''} left on trial. <a href="${billingUrl}" style="color:#fff;text-decoration:underline;font-weight:700;">Upgrade to Pro</a> — from $5/mo.`;
  } else if (active && credits === 0) {
    nudgeIcon = '🧠';
    nudgeBg = 'linear-gradient(135deg, #f59e0b, #d97706)';
    nudgeHtml = `AI credits depleted. <a href="${billingUrl}" style="color:#fff;text-decoration:underline;font-weight:700;">Top up</a> to keep using AI features.`;
  } else if (active && credits > 0 && credits <= 3) {
    nudgeIcon = '🧠';
    nudgeBg = 'linear-gradient(135deg, #3b82f6, #6366f1)';
    nudgeHtml = `${credits} AI credit${credits !== 1 ? 's' : ''} remaining. <a href="${billingUrl}" style="color:#fff;text-decoration:underline;font-weight:700;">Top up</a> before they run out.`;
  } else {
    return '';
  }

  return `
<div id="upgrade-nudge" style="
  position:fixed; bottom:16px; right:16px; z-index:1000;
  max-width:380px; background:${nudgeBg};
  border-radius:14px; padding:14px 18px;
  box-shadow:0 8px 32px rgba(0,0,0,0.4);
  font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;
  font-size:0.85rem; color:#fff; line-height:1.5;
  display:flex; align-items:flex-start; gap:10px;
  animation:nudgeSlideIn 0.4s ease-out;
">
  <span style="font-size:1.4rem;flex-shrink:0;margin-top:2px;">${nudgeIcon}</span>
  <div style="flex:1;">${nudgeHtml}</div>
  <button onclick="this.closest('#upgrade-nudge').style.display='none'" style="
    background:rgba(255,255,255,0.2);border:none;color:#fff;cursor:pointer;
    border-radius:50%;width:22px;height:22px;display:flex;align-items:center;justify-content:center;
    font-size:14px;flex-shrink:0;transition:background 0.2s;
  " onmouseover="this.style.background='rgba(255,255,255,0.3)'" onmouseout="this.style.background='rgba(255,255,255,0.2)'">&times;</button>
</div>
<style>
  @keyframes nudgeSlideIn {
    from { transform:translateY(20px) scale(0.95); opacity:0; }
    to { transform:translateY(0) scale(1); opacity:1; }
  }
  /* Prevent toast from overlapping scrollable content */
  body { padding-bottom:80px; }
  @media(max-width:640px) {
    #upgrade-nudge { bottom:70px; right:8px; left:8px; max-width:none; }
    body { padding-bottom:120px; }
  }
</style>`;
}

/**
 * Build a post-login first-run welcome banner.
 * Shown once on first authenticated cockpit visit; dismissed via button
 * which sets `user:{email}:first-run-seen` in KV (server-side via dismiss endpoint).
 *
 * @param {string} headline - The user's current Pulse headline
 * @param {string} productName - Brand product name (already escaped upstream)
 * @returns {string} HTML banner string for afterHeader injection
 */
export function buildFirstRunBanner(headline, productName, communicationsConfig = {}) {
  const communications = resolveCommunications(communicationsConfig, { productName });
  const messagePolicy = resolveInAppMessagePolicy(communications);
  const hasCustomWelcomeCopy = Boolean(communications.inApp.welcomeHeadline);
  if (
    messagePolicy.shouldSuppressMessage('welcome_banner', {
      isPlatformAuthored: !hasCustomWelcomeCopy,
      hasCustomCopy: hasCustomWelcomeCopy,
    })
  ) {
    return '';
  }
  const safeHeadline = escapeHtml(headline || 'Your first insight is loading…');
  const safeName = escapeHtml(productName);
  const welcomeTitle = escapeHtml(
    communications.inApp.welcomeHeadline || `Welcome to ${productName}!`
  );
  const dismissLabel = escapeHtml(communications.inApp.dismissLabel || 'Got it');
  return `
<div id="first-run-banner" style="
  background: linear-gradient(135deg, #1e3a5f 0%, #0f172a 100%);
  border-bottom: 2px solid #3b82f6;
  padding: 1rem 1.5rem;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  position: relative;
  z-index: 90;
  animation: firstRunSlideDown 0.5s ease-out;
">
  <div style="max-width:1400px; margin:0 auto;">
    <div style="display:flex; align-items:flex-start; gap:1rem; flex-wrap:wrap;">
      <div style="flex-shrink:0; font-size:2rem; line-height:1;">&#x1F44B;</div>
      <div style="flex:1; min-width:240px;">
        <div style="font-size:1rem; font-weight:700; color:#f8fafc; margin-bottom:0.35rem;">
          ${welcomeTitle}
        </div>
        <div style="font-size:0.85rem; color:#cbd5e1; margin-bottom:0.5rem;">
          Here's your first headline &rarr; <strong style="color:#f8fafc;">${safeHeadline}</strong>
        </div>
        <div style="font-size:0.8rem; color:#94a3b8; display:flex; align-items:center; gap:0.75rem; flex-wrap:wrap;">
          <span style="display:inline-flex; align-items:center; gap:4px;">
            <span style="color:#3b82f6; font-weight:600;">1.</span> Read your insight
          </span>
          <span style="color:#334155;">&rarr;</span>
          <span style="display:inline-flex; align-items:center; gap:4px;">
            <span style="color:#3b82f6; font-weight:600;">2.</span> Take the action
          </span>
          <span style="color:#334155;">&rarr;</span>
          <span style="display:inline-flex; align-items:center; gap:4px;">
            <span style="color:#3b82f6; font-weight:600;">3.</span> Measure the impact
          </span>
          <span style="color:#334155;">&rarr;</span>
          <span style="display:inline-flex; align-items:center; gap:4px;">
            <span style="color:#3b82f6; font-weight:600;">4.</span> Repeat
          </span>
        </div>
      </div>
      <button onclick="dismissFirstRun()" style="
        flex-shrink:0; background:rgba(59,130,246,0.15); border:1px solid #3b82f6;
        color:#93c5fd; padding:0.4rem 0.75rem; border-radius:8px;
        font-size:0.8rem; font-weight:600; cursor:pointer;
        transition:all 0.2s; align-self:center;
      " onmouseover="this.style.background='rgba(59,130,246,0.25)'" onmouseout="this.style.background='rgba(59,130,246,0.15)'">
        ${dismissLabel}
      </button>
    </div>
  </div>
</div>
<style>
  @keyframes firstRunSlideDown {
    from { transform:translateY(-100%); opacity:0; }
    to { transform:translateY(0); opacity:1; }
  }
</style>
<script>
  function dismissFirstRun() {
    const banner = document.getElementById('first-run-banner');
    if (banner) {
      banner.style.transition = 'opacity 0.3s, transform 0.3s';
      banner.style.opacity = '0';
      banner.style.transform = 'translateY(-20px)';
      setTimeout(() => banner.remove(), 300);
    }
    // Persist dismissal server-side
    fetch('/my/settings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ firstRunDismissed: true }),
    }).catch(() => {});
  }
</script>`;
}
