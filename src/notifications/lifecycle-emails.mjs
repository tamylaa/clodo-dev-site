/**
 * Lifecycle Email Templates
 * 
 * Branded, responsive email templates for the entire user journey:
 * welcome, onboarding drip, trial expiring, plan expired, credit alerts,
 * milestone celebrations, and re-engagement.
 *
 * Each builder returns { subject, html, text } ready for email-sender.js
 */

// ─── Shared Styles & Layout ──────────────────────────────────────────

import { resolveBrand, PLATFORM_DEFAULTS } from '../config/brand.mjs';
import { CDN_URLS } from '../config/api-constants.mjs';

/** @type {Readonly<Brand>|null} Default brand cache (no-tenant fallback) */
let _defaultBrand = null;

/**
 * Build the email-specific BRAND object from a resolved brand.
 * If no brand is passed, uses PLATFORM_DEFAULTS (cached for performance).
 * @param {Readonly<Brand>} [brand] — Pre-resolved brand from resolveBrand()
 * @returns {Object} Email-template-ready BRAND object
 */
function getEmailBrand(brand) {
  const b = brand || (_defaultBrand ??= resolveBrand());
  return {
    name: b.productName,
    tagline: b.tagline,
    color: b.primaryColor,
    gradient: 'linear-gradient(135deg, #3b82f6, #8b5cf6)',
    bg: '#0f172a',
    cardBg: '#1e293b',
    text: '#e2e8f0',
    muted: '#94a3b8',
    success: b.successColor,
    warning: '#f59e0b',
    danger: '#ef4444',
    xHandle: b.socialHandle,
    supportEmail: b.supportEmail,
    docsUrl: b.docsUrl,
    xUrl: b.socialUrl,
    copyrightHolder: b.copyrightHolder,
  };
}

// Keep backward-compatible module-scope BRAND for internal helpers that
// are always called within a builder (which seeds the brand via getEmailBrand).
// This gets overwritten per-call by each builder — not used concurrently.
let BRAND = getEmailBrand();

/**
 * Wraps email body content in a branded layout with header, footer, and unsubscribe.
 */
function wrapEmail(bodyHtml, { preheader = '', cockpitUrl = '', unsubscribeUrl = '' } = {}) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${BRAND.name}</title>
<!--[if !mso]><!-->
<style>
  @import url('${CDN_URLS.GOOGLE_FONTS_INTER}');
</style>
<!--<![endif]-->
</head>
<body style="margin:0;padding:0;background:#0f172a;font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#e2e8f0;">
${preheader ? `<div style="display:none;max-height:0;overflow:hidden;">${escHtml(preheader)}</div>` : ''}

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0f172a;">
<tr><td align="center" style="padding:24px 16px;">

<!-- Container -->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;">

<!-- Header -->
<tr><td style="padding:24px 0;text-align:center;">
  <div style="font-size:24px;font-weight:700;background:${BRAND.gradient};-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text;">
    📊 ${BRAND.name}
  </div>
  <div style="font-size:13px;color:${BRAND.muted};margin-top:4px;">${BRAND.tagline}</div>
</td></tr>

<!-- Body Card -->
<tr><td style="background:${BRAND.cardBg};border:1px solid #334155;border-radius:16px;padding:32px 28px;">
${bodyHtml}
</td></tr>

<!-- Footer -->
<tr><td style="padding:24px 0;text-align:center;font-size:12px;color:#64748b;line-height:1.8;">
  <div style="margin-bottom:12px;">
    ${cockpitUrl ? `<a href="${cockpitUrl}" style="color:${BRAND.color};text-decoration:none;font-weight:600;">Open Cockpit</a> &nbsp;·&nbsp;` : ''}
    <a href="${BRAND.docsUrl}" style="color:${BRAND.color};text-decoration:none;">Docs</a> &nbsp;·&nbsp;
    <a href="${BRAND.xUrl}" style="color:${BRAND.color};text-decoration:none;">Follow ${BRAND.xHandle}</a> &nbsp;·&nbsp;
    <a href="mailto:${BRAND.supportEmail}" style="color:${BRAND.color};text-decoration:none;">Support</a>
  </div>
  <div>
    ${BRAND.name} by ${BRAND.copyrightHolder} &mdash; Making SEO less painful<br>
    ${unsubscribeUrl ? `<a href="${unsubscribeUrl}" style="color:#64748b;text-decoration:underline;">Unsubscribe from these emails</a>` : 'Reply to this email to reach us directly.'}
  </div>
</td></tr>

</table>
</td></tr>
</table>
</body>
</html>`;
}

/** CTA button HTML */
function ctaButton(text, url, { secondary = false } = {}) {
  const bg = secondary ? 'transparent' : BRAND.gradient;
  const border = secondary ? `2px solid ${BRAND.color}` : 'none';
  const color = secondary ? BRAND.color : '#ffffff';
  return `
<div style="text-align:center;margin:24px 0 8px;">
  <a href="${url}" style="display:inline-block;padding:14px 32px;background:${bg};color:${color};border:${border};border-radius:10px;font-size:15px;font-weight:700;text-decoration:none;letter-spacing:0.3px;">
    ${text}
  </a>
</div>`;
}

/** Stat card for emails */
function statCard(icon, label, value) {
  return `
<td style="text-align:center;padding:12px 8px;">
  <div style="font-size:22px;">${icon}</div>
  <div style="font-size:20px;font-weight:700;color:#f8fafc;margin:4px 0;">${value}</div>
  <div style="font-size:12px;color:${BRAND.muted};">${label}</div>
</td>`;
}

/** Numbered step */
function step(num, title, desc) {
  return `
<div style="display:flex;align-items:flex-start;gap:12px;margin-bottom:16px;">
  <div style="flex-shrink:0;width:28px;height:28px;border-radius:50%;background:${BRAND.gradient};color:#fff;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:700;">${num}</div>
  <div>
    <div style="font-weight:600;color:#f8fafc;font-size:14px;margin-bottom:2px;">${title}</div>
    <div style="font-size:13px;color:${BRAND.muted};line-height:1.5;">${desc}</div>
  </div>
</div>`;
}

function escHtml(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }


// ═══════════════════════════════════════════════════════════════════
// WELCOME EMAIL — sent immediately on first GSC connect
// ═══════════════════════════════════════════════════════════════════

export function buildWelcomeEmail({ email, cockpitUrl, billingUrl, settingsUrl, trialActivated = true, credits = 20, brand: optBrand }) {
  BRAND = getEmailBrand(optBrand);
  const subject = `🎉 Welcome to ${BRAND.name} — your SEO autopilot is ready`;
  const preheader = `Your free trial is active with ${credits} AI credits. See what's happening with your site.`;

  const bodyHtml = `
<h1 style="font-size:22px;font-weight:700;color:#f8fafc;margin:0 0 8px;">Welcome aboard! 🚀</h1>
<p style="font-size:15px;color:${BRAND.muted};line-height:1.6;margin:0 0 24px;">
  Your Google Search Console is connected and ${trialActivated ? `your <strong style="color:${BRAND.success};">free 14-day trial</strong> is now active with <strong style="color:${BRAND.color};">${credits} AI credits</strong>` : 'your cockpit is ready'}.
  We're already analyzing your site's visibility data.
</p>

<!-- What you get -->
<div style="background:#0f172a;border:1px solid #334155;border-radius:12px;padding:20px;margin-bottom:24px;">
  <div style="font-size:14px;font-weight:700;color:#f8fafc;margin-bottom:16px;">✨ What's included in your trial</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
  <tr>
    ${statCard('🔍', 'Live Rankings', 'Daily')}
    ${statCard('🧠', 'AI Credits', String(credits))}
    ${statCard('📊', 'Full Cockpit', 'Unlocked')}
    ${statCard('📈', 'SEO Insights', 'Real-time')}
  </tr>
  </table>
</div>

<!-- Quick start steps -->
<div style="font-size:14px;font-weight:700;color:#f8fafc;margin-bottom:16px;">🏁 Quick start (2 minutes)</div>
${step(1, 'Open your Cockpit', 'See your live Pulse KPIs, keyword trends, and position changes right now.')}
${step(2, 'Ask the AI a question', 'Try "What are my fastest-growing keywords?" in the AI tab.')}
${step(3, 'Add more data sources', 'Connect Cloudflare, PageSpeed, or Bing for richer insights.')}

${ctaButton('Open My Cockpit →', cockpitUrl)}
${ctaButton('Configure Data Sources', settingsUrl, { secondary: true })}

<div style="background:rgba(59,130,246,0.1);border:1px solid rgba(59,130,246,0.2);border-radius:10px;padding:16px;margin-top:24px;font-size:13px;line-height:1.6;">
  <strong style="color:${BRAND.color};">💡 Pro tip:</strong> Your daily SEO report is generated every morning automatically.
  <a href="${settingsUrl}" style="color:${BRAND.color};text-decoration:underline;">Change the schedule</a> in settings.
</div>
`;

  const text = `Welcome to ${BRAND.name}!

Your Google Search Console is connected and your free trial is active with ${credits} AI credits.

Quick start:
1. Open your Cockpit: ${cockpitUrl}
2. Ask the AI: "What are my fastest-growing keywords?"
3. Add data sources: ${settingsUrl}

Your daily SEO report runs every morning automatically.

Need help? Reply to this email or visit ${BRAND.docsUrl}
Follow us: ${BRAND.xUrl}`;

  return {
    subject,
    html: wrapEmail(bodyHtml, { preheader, cockpitUrl, unsubscribeUrl: `${settingsUrl}#email-prefs` }),
    text
  };
}


// ═══════════════════════════════════════════════════════════════════
// DAY 1 — "Your first insights are ready"
// ═══════════════════════════════════════════════════════════════════

export function buildDay1Email({ email, cockpitUrl, topKeywords = [], totalImpressions = 0, brand: optBrand }) {
  BRAND = getEmailBrand(optBrand);
  const subject = `📊 Your first SEO insights are in — here's what we found`;
  const preheader = `${totalImpressions > 0 ? totalImpressions.toLocaleString() + ' impressions tracked. ' : ''}See your keyword trends.`;

  const keywordRows = topKeywords.slice(0, 5).map(kw => `
<tr>
  <td style="padding:8px 12px;font-size:13px;color:#f8fafc;border-bottom:1px solid #334155;">${escHtml(kw.query || kw.keyword || '')}</td>
  <td style="padding:8px 12px;font-size:13px;color:${BRAND.muted};text-align:right;border-bottom:1px solid #334155;">${(kw.position || 0).toFixed(1)}</td>
  <td style="padding:8px 12px;font-size:13px;color:${BRAND.muted};text-align:right;border-bottom:1px solid #334155;">${(kw.clicks || 0).toLocaleString()}</td>
</tr>`).join('');

  const bodyHtml = `
<h1 style="font-size:20px;font-weight:700;color:#f8fafc;margin:0 0 8px;">Your first day's insights 📊</h1>
<p style="font-size:14px;color:${BRAND.muted};line-height:1.6;margin:0 0 20px;">
  We've been crunching your Search Console data overnight. Here's a quick peek at what your site looks like in Google.
</p>

${totalImpressions > 0 ? `
<div style="background:#0f172a;border:1px solid #334155;border-radius:12px;padding:16px;margin-bottom:20px;text-align:center;">
  <div style="font-size:28px;font-weight:700;color:#f8fafc;">${totalImpressions.toLocaleString()}</div>
  <div style="font-size:12px;color:${BRAND.muted};">total impressions tracked</div>
</div>` : ''}

${keywordRows ? `
<div style="font-size:14px;font-weight:600;color:#f8fafc;margin-bottom:8px;">🔑 Your top keywords</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0f172a;border:1px solid #334155;border-radius:10px;overflow:hidden;margin-bottom:20px;">
<tr style="background:#334155;">
  <th style="padding:8px 12px;text-align:left;font-size:12px;color:${BRAND.muted};font-weight:600;">Keyword</th>
  <th style="padding:8px 12px;text-align:right;font-size:12px;color:${BRAND.muted};font-weight:600;">Position</th>
  <th style="padding:8px 12px;text-align:right;font-size:12px;color:${BRAND.muted};font-weight:600;">Clicks</th>
</tr>
${keywordRows}
</table>` : ''}

${ctaButton('See Full Dashboard →', cockpitUrl)}

<p style="font-size:13px;color:${BRAND.muted};margin-top:16px;line-height:1.5;">
  💡 <strong>Tomorrow:</strong> We'll send you actionable tips to improve your rankings. Your cockpit updates daily with fresh data.
</p>`;

  const text = `Your first day's insights are ready!

${totalImpressions > 0 ? `Total impressions tracked: ${totalImpressions.toLocaleString()}` : ''}

Top keywords:
${topKeywords.slice(0, 5).map(kw => `- ${kw.query || kw.keyword}: position ${(kw.position || 0).toFixed(1)}, ${(kw.clicks || 0)} clicks`).join('\n')}

See your full dashboard: ${cockpitUrl}

Tomorrow: We'll send you actionable tips to improve your rankings.`;

  return {
    subject,
    html: wrapEmail(bodyHtml, { preheader, cockpitUrl }),
    text
  };
}


// ═══════════════════════════════════════════════════════════════════
// DAY 3 — Actionable tips
// ═══════════════════════════════════════════════════════════════════

export function buildDay3Email({ email, cockpitUrl, settingsUrl, creditsUsed = 0, creditsRemaining = 20, brand: optBrand }) {
  BRAND = getEmailBrand(optBrand);
  const subject = `🎯 3 quick wins to boost your rankings`;
  const preheader = `AI-powered tips based on your site data. ${creditsRemaining} credits remaining.`;

  const bodyHtml = `
<h1 style="font-size:20px;font-weight:700;color:#f8fafc;margin:0 0 8px;">3 quick wins for your site 🎯</h1>
<p style="font-size:14px;color:${BRAND.muted};line-height:1.6;margin:0 0 24px;">
  After analyzing 3 days of data, here are AI-powered moves you can make right now:
</p>

${step(1, 'Ask AI for content rewrites', 'Open the AI tab and say "Rewrite my title tags for higher CTR." Uses 3 credits per rewrite — worth every one.')}
${step(2, 'Check position changes', 'The Pulse tab shows which keywords moved up or down yesterday. Focus on pages ranking 5-15 (striking distance).')}
${step(3, 'Connect more data sources', 'Each source unlocks new cockpit sections. PageSpeed adds Core Web Vitals, Cloudflare adds visitor counts.')}

<div style="background:#0f172a;border:1px solid #334155;border-radius:12px;padding:16px;margin:20px 0;display:flex;justify-content:space-between;">
  <div style="text-align:center;flex:1;">
    <div style="font-size:20px;font-weight:700;color:${creditsUsed > 0 ? BRAND.success : BRAND.muted};">${creditsUsed}</div>
    <div style="font-size:11px;color:${BRAND.muted};">Credits Used</div>
  </div>
  <div style="text-align:center;flex:1;">
    <div style="font-size:20px;font-weight:700;color:${BRAND.color};">${creditsRemaining}</div>
    <div style="font-size:11px;color:${BRAND.muted};">Remaining</div>
  </div>
</div>

${creditsUsed === 0 ? `
<div style="background:rgba(245,158,11,0.1);border:1px solid rgba(245,158,11,0.2);border-radius:10px;padding:14px;font-size:13px;color:${BRAND.warning};margin-bottom:16px;">
  ⚠️ You haven't used any AI credits yet! Try the AI tab — it's like having an SEO consultant on demand.
</div>` : ''}

${ctaButton('Open AI Chat →', cockpitUrl + '#ai')}

<p style="font-size:13px;color:${BRAND.muted};margin-top:16px;line-height:1.5;">
  📫 <strong>Day 7:</strong> We'll send your weekly visibility recap with trend analysis.
</p>`;

  const text = `3 quick wins for your site:

1. Ask AI for content rewrites — "Rewrite my title tags for higher CTR"
2. Check position changes in the Pulse tab
3. Connect more data sources for richer insights

Credits used: ${creditsUsed} | Remaining: ${creditsRemaining}

${creditsUsed === 0 ? "You haven't used any AI credits yet! Try the AI tab.\n" : ''}
Open your cockpit: ${cockpitUrl}`;

  return {
    subject,
    html: wrapEmail(bodyHtml, { preheader, cockpitUrl }),
    text
  };
}


// ═══════════════════════════════════════════════════════════════════
// DAY 7 — Weekly recap
// ═══════════════════════════════════════════════════════════════════

export function buildDay7Email({ email, cockpitUrl, billingUrl, trialDaysLeft = 7, creditsRemaining = 0, impressionsDelta = 0, clicksDelta = 0, brand: optBrand }) {
  BRAND = getEmailBrand(optBrand);
  const subject = `📈 Your weekly SEO recap — ${impressionsDelta >= 0 ? '+' : ''}${impressionsDelta}% impressions`;
  const preheader = `Week 1 complete. ${trialDaysLeft} trial days left. See your trends.`;

  const impColor = impressionsDelta >= 0 ? BRAND.success : BRAND.danger;
  const clickColor = clicksDelta >= 0 ? BRAND.success : BRAND.danger;

  const bodyHtml = `
<h1 style="font-size:20px;font-weight:700;color:#f8fafc;margin:0 0 8px;">Week 1 recap 📈</h1>
<p style="font-size:14px;color:${BRAND.muted};line-height:1.6;margin:0 0 20px;">
  Your first full week of visibility tracking is complete. Here's how your site performed:
</p>

<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0f172a;border:1px solid #334155;border-radius:12px;margin-bottom:24px;">
<tr>
  <td style="text-align:center;padding:20px 12px;width:50%;">
    <div style="font-size:13px;color:${BRAND.muted};margin-bottom:4px;">Impressions</div>
    <div style="font-size:26px;font-weight:700;color:${impColor};">${impressionsDelta >= 0 ? '↑' : '↓'} ${Math.abs(impressionsDelta)}%</div>
  </td>
  <td style="text-align:center;padding:20px 12px;width:50%;border-left:1px solid #334155;">
    <div style="font-size:13px;color:${BRAND.muted};margin-bottom:4px;">Clicks</div>
    <div style="font-size:26px;font-weight:700;color:${clickColor};">${clicksDelta >= 0 ? '↑' : '↓'} ${Math.abs(clicksDelta)}%</div>
  </td>
</tr>
</table>

<div style="background:rgba(139,92,246,0.1);border:1px solid rgba(139,92,246,0.2);border-radius:10px;padding:16px;margin-bottom:20px;">
  <div style="font-size:14px;font-weight:600;color:#a78bfa;margin-bottom:4px;">⏰ ${trialDaysLeft} days left in your trial</div>
  <div style="font-size:13px;color:${BRAND.muted};line-height:1.5;">
    ${creditsRemaining > 0
      ? `You still have <strong style="color:${BRAND.color};">${creditsRemaining} AI credits</strong>. Use them before your trial ends!`
      : `Your AI credits are used up. <a href="${billingUrl}" style="color:${BRAND.color};text-decoration:underline;">Get more credits</a> to keep the insights flowing.`
    }
  </div>
</div>

${ctaButton('View Full Trends →', cockpitUrl)}
${ctaButton('See Plans & Pricing', billingUrl, { secondary: true })}
`;

  const text = `Week 1 Recap

Impressions: ${impressionsDelta >= 0 ? '+' : ''}${impressionsDelta}%
Clicks: ${clicksDelta >= 0 ? '+' : ''}${clicksDelta}%

${trialDaysLeft} days left in your trial. ${creditsRemaining > 0 ? creditsRemaining + ' AI credits remaining.' : 'AI credits used up.'}

View trends: ${cockpitUrl}
See plans: ${billingUrl}`;

  return {
    subject,
    html: wrapEmail(bodyHtml, { preheader, cockpitUrl }),
    text
  };
}


// ═══════════════════════════════════════════════════════════════════
// TRIAL EXPIRING — 3 days / 1 day before trial ends
// ═══════════════════════════════════════════════════════════════════

export function buildTrialExpiringEmail({ email, cockpitUrl, billingUrl, daysLeft = 3, creditsRemaining = 0, keywordsTracked = 0, brand: optBrand }) {
  BRAND = getEmailBrand(optBrand);
  const subject = daysLeft <= 1
    ? `⚠️ Your trial expires tomorrow — don't lose your data`
    : `⏰ ${daysLeft} days left on your trial — upgrade to keep going`;
  const preheader = `${keywordsTracked} keywords being tracked. Upgrade now to keep your history.`;

  const urgency = daysLeft <= 1 ? BRAND.danger : BRAND.warning;

  const bodyHtml = `
<h1 style="font-size:20px;font-weight:700;color:#f8fafc;margin:0 0 8px;">
  ${daysLeft <= 1 ? 'Your trial expires tomorrow ⚠️' : `${daysLeft} days left on your trial ⏰`}
</h1>
<p style="font-size:14px;color:${BRAND.muted};line-height:1.6;margin:0 0 20px;">
  Your ${BRAND.name} trial ${daysLeft <= 1 ? 'ends tomorrow' : `has ${daysLeft} days remaining`}.
  Here's what you'll lose access to:
</p>

<div style="background:#0f172a;border:1px solid ${urgency}44;border-radius:12px;padding:16px;margin-bottom:20px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
  <tr>
    ${statCard('🔑', 'Keywords', String(keywordsTracked || 'All'))}
    ${statCard('🧠', 'AI Credits', String(creditsRemaining))}
    ${statCard('📊', 'Daily Reports', 'Paused')}
  </tr>
  </table>
</div>

<div style="font-size:14px;font-weight:600;color:#f8fafc;margin-bottom:12px;">What happens when trial ends:</div>
<ul style="font-size:13px;color:${BRAND.muted};line-height:2;padding-left:20px;margin:0 0 20px;">
  <li>Cockpit access is <strong style="color:${BRAND.danger};">paused</strong></li>
  <li>AI features become unavailable</li>
  <li>Daily email reports stop</li>
  <li>Your data is preserved for 30 days</li>
</ul>

<div style="font-size:14px;font-weight:600;color:${BRAND.success};margin-bottom:12px;">Upgrade and keep everything:</div>
<ul style="font-size:13px;color:${BRAND.muted};line-height:2;padding-left:20px;margin:0 0 20px;">
  <li>Pro plan starts at <strong style="color:#f8fafc;">$5/month</strong></li>
  <li>Includes 50 AI credits/month</li>
  <li>Full cockpit + daily reports</li>
  <li>Priority support</li>
</ul>

${ctaButton('Upgrade Now — Keep My Data →', billingUrl)}

<p style="font-size:12px;color:#64748b;text-align:center;margin-top:16px;">
  Questions? Reply to this email or DM us <a href="${BRAND.xUrl}" style="color:${BRAND.color};text-decoration:none;">${BRAND.xHandle}</a>
</p>`;

  const text = `Your trial ${daysLeft <= 1 ? 'expires tomorrow' : `has ${daysLeft} days left`}.

Keywords tracked: ${keywordsTracked || 'All'}
AI credits remaining: ${creditsRemaining}

What happens: Cockpit access paused, AI unavailable, daily reports stop. Data preserved 30 days.

Upgrade: Pro plan from $5/month with 50 AI credits.

Upgrade now: ${billingUrl}
Questions? ${BRAND.supportEmail}`;

  return {
    subject,
    html: wrapEmail(bodyHtml, { preheader, cockpitUrl }),
    text
  };
}


// ═══════════════════════════════════════════════════════════════════
// PLAN EXPIRED — sent when trial or plan expires
// ═══════════════════════════════════════════════════════════════════

export function buildPlanExpiredEmail({ email, cockpitUrl, billingUrl, planName = 'trial', brand: optBrand }) {
  BRAND = getEmailBrand(optBrand);
  const subject = `😔 Your ${planName} has expired — we saved your data`;
  const preheader = 'Your cockpit data is preserved. Reactivate anytime to pick up where you left off.';

  const bodyHtml = `
<h1 style="font-size:20px;font-weight:700;color:#f8fafc;margin:0 0 8px;">Your ${planName} has ended 😔</h1>
<p style="font-size:14px;color:${BRAND.muted};line-height:1.6;margin:0 0 24px;">
  Your ${BRAND.name} ${planName} access has expired, but <strong style="color:${BRAND.success};">your data is safe</strong>.
  We'll keep your analytics history for 30 days so you can pick up right where you left off.
</p>

<div style="background:#0f172a;border:1px solid #334155;border-radius:12px;padding:20px;margin-bottom:24px;">
  <div style="font-size:14px;font-weight:600;color:#f8fafc;margin-bottom:12px;">Reactivate to get:</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
  <tr>
    ${statCard('📊', 'Full Cockpit', 'Access')}
    ${statCard('🧠', 'AI Credits', '50/mo')}
    ${statCard('📧', 'Daily Reports', 'Resumed')}
  </tr>
  </table>
</div>

${ctaButton('Reactivate My Account →', billingUrl)}

<p style="font-size:13px;color:${BRAND.muted};text-align:center;margin-top:20px;line-height:1.5;">
  Not ready? No worries. Your data stays safe, and you can come back anytime within 30 days.<br>
  We'd love to hear what we could do better — just reply to this email.
</p>`;

  const text = `Your ${planName} has expired.

Your data is safe — we'll keep it for 30 days.

Reactivate to get:
- Full cockpit access
- 50 AI credits/month
- Daily email reports

Reactivate: ${billingUrl}

Not ready? Reply to tell us what we could improve.`;

  return {
    subject,
    html: wrapEmail(bodyHtml, { preheader, cockpitUrl }),
    text
  };
}


// ═══════════════════════════════════════════════════════════════════
// CREDIT LOW — when credits drop below 5
// ═══════════════════════════════════════════════════════════════════

export function buildCreditLowEmail({ email, cockpitUrl, billingUrl, creditsRemaining = 3, brand: optBrand }) {
  BRAND = getEmailBrand(optBrand);
  const subject = `🧠 ${creditsRemaining} AI credit${creditsRemaining !== 1 ? 's' : ''} remaining — top up?`;
  const preheader = `You're running low on AI credits. Top up to keep using AI features.`;

  const bodyHtml = `
<h1 style="font-size:20px;font-weight:700;color:#f8fafc;margin:0 0 8px;">Running low on AI credits 🧠</h1>
<p style="font-size:14px;color:${BRAND.muted};line-height:1.6;margin:0 0 20px;">
  You have <strong style="color:${BRAND.warning};">${creditsRemaining} credit${creditsRemaining !== 1 ? 's' : ''}</strong> left.
  AI chat costs 1 credit, rewrites cost 3, and deep analysis costs 5.
</p>

<div style="background:#0f172a;border:1px solid #334155;border-radius:12px;padding:16px;margin-bottom:20px;">
  <div style="font-size:13px;font-weight:600;color:#f8fafc;margin-bottom:12px;">Credit packs:</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
  <tr>
    <td style="text-align:center;padding:12px;"><div style="font-size:18px;font-weight:700;color:#f8fafc;">50</div><div style="font-size:11px;color:${BRAND.muted};">Starter</div></td>
    <td style="text-align:center;padding:12px;border-left:1px solid #334155;"><div style="font-size:18px;font-weight:700;color:#f8fafc;">200</div><div style="font-size:11px;color:${BRAND.muted};">Growth</div></td>
    <td style="text-align:center;padding:12px;border-left:1px solid #334155;"><div style="font-size:18px;font-weight:700;color:#f8fafc;">500</div><div style="font-size:11px;color:${BRAND.muted};">Pro</div></td>
  </tr>
  </table>
</div>

${ctaButton('Top Up Credits →', billingUrl)}`;

  const text = `You have ${creditsRemaining} AI credit${creditsRemaining !== 1 ? 's' : ''} left.

AI chat: 1 credit | Rewrites: 3 | Deep analysis: 5

Top up: ${billingUrl}`;

  return {
    subject,
    html: wrapEmail(bodyHtml, { preheader, cockpitUrl }),
    text
  };
}


// ═══════════════════════════════════════════════════════════════════
// MILESTONE — usage celebration
// ═══════════════════════════════════════════════════════════════════

export function buildMilestoneEmail({ email, cockpitUrl, milestone, value, billingUrl, brand: optBrand }) {
  BRAND = getEmailBrand(optBrand);
  const milestones = {
    first_ai: { icon: '🧠', title: 'First AI insight!', desc: 'You just used the AI engine for the first time.' },
    ten_queries: { icon: '🔑', title: '10+ keywords tracked!', desc: 'Your keyword coverage is growing — nice work.' },
    week_streak: { icon: '🔥', title: '7-day streak!', desc: 'You\'ve checked your cockpit every day for a week.' },
    credits_used_10: { icon: '⚡', title: '10 AI credits used!', desc: 'You\'re getting great value from AI insights.' },
  };

  const m = milestones[milestone] || { icon: '🎉', title: `Milestone: ${milestone}`, desc: `You reached ${value}!` };

  const subject = `${m.icon} ${m.title} — ${BRAND.name}`;
  const preheader = m.desc;

  const bodyHtml = `
<div style="text-align:center;margin-bottom:24px;">
  <div style="font-size:48px;margin-bottom:8px;">${m.icon}</div>
  <h1 style="font-size:22px;font-weight:700;color:#f8fafc;margin:0 0 8px;">${m.title}</h1>
  <p style="font-size:14px;color:${BRAND.muted};line-height:1.5;margin:0;">${m.desc}</p>
</div>

${ctaButton('Keep Going →', cockpitUrl)}

<p style="font-size:12px;color:#64748b;text-align:center;margin-top:20px;">
  Share your progress: <a href="${BRAND.xUrl}" style="color:${BRAND.color};text-decoration:none;">${BRAND.xHandle}</a>
</p>`;

  const text = `${m.icon} ${m.title}\n${m.desc}\n\nKeep going: ${cockpitUrl}`;

  return {
    subject,
    html: wrapEmail(bodyHtml, { preheader, cockpitUrl }),
    text
  };
}


// ═══════════════════════════════════════════════════════════════════
// RE-ENGAGEMENT — sent 7 days after plan expired if no reactivation
// ═══════════════════════════════════════════════════════════════════

export function buildReEngagementEmail({ email, cockpitUrl, billingUrl, brand: optBrand }) {
  BRAND = getEmailBrand(optBrand);
  const subject = `👋 We miss you — here's what changed since you left`;
  const preheader = 'Your SEO data has been piling up. Come back and see what happened.';

  const bodyHtml = `
<h1 style="font-size:20px;font-weight:700;color:#f8fafc;margin:0 0 8px;">Things have changed since you left 👋</h1>
<p style="font-size:14px;color:${BRAND.muted};line-height:1.6;margin:0 0 24px;">
  Google has been indexing changes to your site, and your rankings have moved.
  ${BRAND.name} can show you exactly what happened — if you come back.
</p>

<div style="background:#0f172a;border:1px solid #334155;border-radius:12px;padding:20px;margin-bottom:24px;">
  <div style="font-size:14px;font-weight:600;color:#f8fafc;margin-bottom:12px;">Since you've been away:</div>
  <ul style="font-size:13px;color:${BRAND.muted};line-height:2;padding-left:20px;margin:0;">
    <li>Google may have changed your rankings</li>
    <li>New keywords could be emerging</li>
    <li>Competitors didn't stop optimizing</li>
    <li>We added new features to the cockpit</li>
  </ul>
</div>

${ctaButton('See What Changed →', billingUrl)}

<p style="font-size:13px;color:${BRAND.muted};text-align:center;margin-top:16px;">
  Or reply and tell us what would bring you back. We read every reply.
</p>`;

  const text = `Things have changed since you left.

Google has been indexing changes, and your rankings have moved.

Since you've been away:
- Rankings may have shifted
- New keywords could be emerging
- Competitors didn't stop optimizing

See what changed: ${billingUrl}

Reply to tell us what would bring you back.`;

  return {
    subject,
    html: wrapEmail(bodyHtml, { preheader, cockpitUrl }),
    text
  };
}


export default {
  buildWelcomeEmail,
  buildDay1Email,
  buildDay3Email,
  buildDay7Email,
  buildTrialExpiringEmail,
  buildPlanExpiredEmail,
  buildCreditLowEmail,
  buildMilestoneEmail,
  buildReEngagementEmail,
  BRAND,
};
