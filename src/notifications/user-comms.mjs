/**
 * User Communications Orchestrator
 *
 * Manages lifecycle email delivery: welcome, drip sequence, trial warnings,
 * credit alerts, milestone celebrations, and re-engagement.
 *
 * Uses email-sender.js as transport and lifecycle-emails.mjs for templates.
 * All state tracked in KV to avoid duplicate sends.
 */

import { sendEmailNotification } from '@internal/cloudflare-wl-platform/email';
import {
  buildWelcomeEmail,
  buildDay1Email,
  buildDay3Email,
  buildDay7Email,
  buildTrialExpiringEmail,
  buildPlanExpiredEmail,
  buildCreditLowEmail,
  buildMilestoneEmail,
  buildReEngagementEmail,
} from './lifecycle-emails.mjs';
import { resolveBrand } from '@internal/cloudflare-wl-platform/brand';
import { APP_BRAND_DEFAULTS as PLATFORM_DEFAULTS } from '../config/app-brand.mjs';
import { buildEmailTemplateContext, resolveCommunications } from '../config/communications.mjs';
import { TTL, TTL_MS } from '../config/ttl.mjs';
import { hashEmail } from '../shared/pii-safe.mjs';

// ─── Configuration ───────────────────────────────────────────────────

const LIFECYCLE_STAGES = [
  { id: 'welcome', dayOffset: 0, builder: 'welcome' },
  { id: 'day1_insights', dayOffset: 1, builder: 'day1' },
  { id: 'day3_tips', dayOffset: 3, builder: 'day3' },
  { id: 'day7_recap', dayOffset: 7, builder: 'day7' },
];

const EMAIL_TYPES = {
  welcome: 'welcome',
  day1: 'day1_insights',
  day3: 'day3_tips',
  day7: 'day7_recap',
  trial_expiring: 'trial_expiring',
  plan_expired: 'plan_expired',
  credit_low: 'credit_low',
  milestone: 'milestone',
  re_engagement: 're_engagement',
};

// ─── Helpers ─────────────────────────────────────────────────────────

/** Mask email for safe inclusion in log output (GDPR: no plaintext PII in logs). */
function _maskEmail(email) {
  if (!email || !email.includes('@')) return '[email]';
  const [local, domain] = email.split('@');
  return `${local.slice(0, 2)}***@${domain}`;
}

/** Build the email config from env vars, with tenant brand fallback */
function getEmailConfig(env, tenant = null, communications = null) {
  const provider = env.EMAIL_PROVIDER || 'sendgrid';
  const apiKey = env.EMAIL_API_KEY || env.SENDGRID_API_KEY || env.BREVO_API_KEY || '';
  if (!apiKey) {
    return null;
  }

  const brand = resolveBrand(env, tenant);
  const resolvedCommunications =
    communications ||
    resolveCommunications(tenant?.config?.communications || {}, tenant?.config?.branding || brand);
  return {
    provider,
    apiKey,
    domain: env.EMAIL_DOMAIN || '',
    fromAddress: env.EMAIL_FROM || env.NOTIFICATION_FROM || brand.emailFromAddr,
    fromName:
      env.EMAIL_FROM_NAME || resolvedCommunications.email.senderDisplayName || brand.emailFromName,
    replyTo: resolvedCommunications.email.replyToAddress || brand.supportEmail || '',
  };
}

/** Get the cockpit URL for a given worker origin */
function getCockpitUrl(env, tenant = null) {
  const brand = resolveBrand(env, tenant);
  return env.WORKER_URL || env.PUBLIC_URL || brand.siteUrl;
}

function getCommunicationsConfig(env, tenant = null) {
  const brand = resolveBrand(env, tenant);
  return resolveCommunications(
    tenant?.config?.communications || {},
    tenant?.config?.branding || brand
  );
}

function escapeEmailHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderEmailTemplateFromContext(template = {}, context = {}) {
  let html = String(template.html || '');
  let text = String(template.text || '');

  if (context?.copy?.headline) {
    html = html.replace(
      /(<h1\b[^>]*>)([\s\S]*?)(<\/h1>)/i,
      `$1${escapeEmailHtml(context.copy.headline)}$3`
    );
    text = `${context.copy.headline}\n\n${text}`;
  }
  if (context?.copy?.introText) {
    html = html.replace(
      /(<p\b[^>]*>)([\s\S]*?)(<\/p>)/i,
      `$1${escapeEmailHtml(context.copy.introText)}$3`
    );
    text = `${context.copy.introText}\n\n${text}`;
  }

  if (
    context?.footer?.suppressPlatformFooter ||
    context?.footer?.footerText ||
    context?.footer?.legalFooterText
  ) {
    const footerLines = [context?.footer?.footerText, context?.footer?.legalFooterText]
      .filter(Boolean)
      .map((line) => `<div>${escapeEmailHtml(line)}</div>`)
      .join('');
    const customFooterHtml = `<tr><td style="padding:20px 0;text-align:center;font-size:12px;color:#64748b;line-height:1.8;">${footerLines || '<div>Reply to this message to reach your support team directly.</div>'}</td></tr>`;
    html = html.replace(
      /<tr><td style="padding:24px 0;text-align:center;font-size:12px;color:#64748b;line-height:1\.8;">[\s\S]*?<\/td><\/tr>/i,
      customFooterHtml
    );
    if (context?.footer?.footerText || context?.footer?.legalFooterText) {
      text = `${text}\n\n${[context.footer.footerText, context.footer.legalFooterText].filter(Boolean).join('\n')}`;
    }
  }
  if (context?.copy?.footerNote) {
    const footerHtml = `<div style="margin-top:18px;font-size:12px;color:#94a3b8;line-height:1.6;">${escapeEmailHtml(context.copy.footerNote)}</div>`;
    html = html.replace('</td></tr>\n\n</table>', `${footerHtml}</td></tr>\n\n</table>`);
    text = `${text}\n\n${context.copy.footerNote}`;
  }

  return {
    ...template,
    subject: context?.subject || template.subject,
    html,
    text,
  };
}

function applyCommunicationTemplate(template = {}, emailType, communications) {
  const context = buildEmailTemplateContext({
    emailType,
    template,
    communications,
  });
  return renderEmailTemplateFromContext(template, context);
}

/** Check if user has opted out of a specific email type */
async function isEmailOptedOut(env, email, emailType) {
  try {
    const hashedKey = `email-prefs:${await hashEmail(email)}`;
    let prefs = await env.KV_ANALYTICS.get(hashedKey, 'json');
    // Backward compat: check legacy plaintext key
    if (!prefs) {
      prefs = await env.KV_ANALYTICS.get(`email-prefs:${email}`, 'json');
    }
    if (!prefs) {
      return false;
    }
    // Global opt-out
    if (prefs.allEmails === false) {
      return true;
    }
    // Per-type opt-out
    if (prefs[emailType] === false) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/** Mark an email as sent to prevent duplicates */
async function markEmailSent(env, email, emailType) {
  const hashed = await hashEmail(email);
  const key = `email-sent:${hashed}:${emailType}`;
  await env.KV_ANALYTICS.put(
    key,
    JSON.stringify({
      sentAt: new Date().toISOString(),
      type: emailType,
    }),
    { expirationTtl: TTL.PAGESPEED_HISTORY }
  ); // 90 day TTL
}

/** Check if this email was already sent */
async function wasEmailSent(env, email, emailType) {
  try {
    const hashed = await hashEmail(email);
    const val = await env.KV_ANALYTICS.get(`email-sent:${hashed}:${emailType}`);
    if (val) return true;
    // Backward compat: check legacy plaintext key
    const legacy = await env.KV_ANALYTICS.get(`email-sent:${email}:${emailType}`);
    return Boolean(legacy);
  } catch {
    return false;
  }
}

/** Get prospect record */
async function getProspect(env, email) {
  try {
    return await env.KV_ANALYTICS.get(`prospect:${email}`, 'json');
  } catch {
    return null;
  }
}

// ═══════════════════════════════════════════════════════════════════
// PUBLIC API
// ═══════════════════════════════════════════════════════════════════

/**
 * Send welcome email immediately after first GSC connection + trial activation.
 * Called from oauth-handler.mjs.
 */
export async function sendWelcomeEmail(
  env,
  email,
  { credits = 20, trialActivated = true, tenant = null } = {}
) {
  const communications = getCommunicationsConfig(env, tenant);
  const config = getEmailConfig(env, tenant, communications);
  if (!config) {
    console.log('[UserComms] No email provider configured — skipping welcome email');
    return { sent: false, reason: 'no_email_provider' };
  }

  // Don't resend
  if (await wasEmailSent(env, email, EMAIL_TYPES.welcome)) {
    console.log(`[UserComms] Welcome email already sent to ${_maskEmail(email)}`);
    return { sent: false, reason: 'already_sent' };
  }

  // Check opt-out
  if (await isEmailOptedOut(env, email, 'lifecycle')) {
    return { sent: false, reason: 'opted_out' };
  }

  const baseUrl = getCockpitUrl(env, tenant);
  const template = applyCommunicationTemplate(
    buildWelcomeEmail({
      email,
      cockpitUrl: `${baseUrl}/my`,
      billingUrl: `${baseUrl}/my/billing`,
      settingsUrl: `${baseUrl}/my/settings`,
      trialActivated,
      credits,
      brand: resolveBrand(env, tenant),
    }),
    EMAIL_TYPES.welcome,
    communications
  );

  try {
    await sendEmailNotification(
      { ...config, subject: template.subject },
      email,
      template.html,
      template.text,
      env,
      tenant
    );
    await markEmailSent(env, email, EMAIL_TYPES.welcome);
    console.log(`[UserComms] ✓ Welcome email sent to ${_maskEmail(email)}`);
    return { sent: true };
  } catch (err) {
    console.error(`[UserComms] Welcome email failed for ${_maskEmail(email)}:`, err.message);
    return { sent: false, reason: err.message };
  }
}

/**
 * Process lifecycle emails for ALL prospects.
 * Called from the scheduled (cron) handler.
 * Checks each prospect's journey stage and sends appropriate emails.
 */
export async function processLifecycleEmails(env, tenant = null) {
  const communications = getCommunicationsConfig(env, tenant);
  const config = getEmailConfig(env, tenant, communications);
  if (!config) {
    console.log('[UserComms] No email provider — skipping lifecycle processing');
    return { processed: 0 };
  }

  let prospectList = [];
  try {
    const raw = await env.KV_ANALYTICS.get('prospects:all', 'json');
    if (Array.isArray(raw)) {
      prospectList = raw;
    }
  } catch {} /* silent: KV read failure — proceed with empty prospect list */

  if (prospectList.length === 0) {
    console.log('[UserComms] No prospects to process');
    return { processed: 0 };
  }

  const baseUrl = getCockpitUrl(env, tenant);
  let processed = 0;
  let sent = 0;
  const errors = [];

  for (const email of prospectList) {
    try {
      processed++;
      const prospect = await getProspect(env, email);
      if (!prospect) {
        continue;
      }

      // Check global opt-out
      if (await isEmailOptedOut(env, email, 'lifecycle')) {
        continue;
      }

      const daysSinceJoin = Math.floor(
        (Date.now() - new Date(prospect.firstConnectedAt).getTime()) / TTL_MS.ONE_DAY
      );

      // ── Drip sequence based on days since join ────────────────────
      for (const stage of LIFECYCLE_STAGES) {
        if (stage.id === 'welcome') {
          continue;
        } // Welcome is sent immediately, not via cron
        if (daysSinceJoin < stage.dayOffset) {
          continue;
        }
        if (await wasEmailSent(env, email, stage.id)) {
          continue;
        }

        const result = await _sendDripEmail(
          env,
          config,
          email,
          stage,
          baseUrl,
          communications,
          tenant
        );
        if (result.sent) {
          sent++;
        }
        break; // Send at most one drip email per prospect per cron run
      }

      // ── Trial expiring alerts ─────────────────────────────────────
      await _checkTrialExpiring(env, config, email, baseUrl, communications, tenant);

      // ── Plan expired notification ─────────────────────────────────
      await _checkPlanExpired(env, config, email, baseUrl, communications, tenant);

      // ── Credit low alert ──────────────────────────────────────────
      await _checkCreditLow(env, config, email, baseUrl, communications, tenant);

      // ── Re-engagement (7 days after expiry) ───────────────────────
      await _checkReEngagement(env, config, email, baseUrl, communications, tenant);
    } catch (err) {
      errors.push({ email, error: err.message });
      console.error(`[UserComms] Error processing ${_maskEmail(email)}:`, err.message);
    }
  }

  console.log(
    `[UserComms] Lifecycle processing complete: ${processed} prospects, ${sent} emails sent, ${errors.length} errors`
  );
  return { processed, sent, errors: errors.length };
}

/**
 * Save user email preferences.
 * Called from the settings page POST handler.
 */
export async function saveEmailPreferences(env, email, prefs) {
  const key = `email-prefs:${email}`;
  const existing = (await env.KV_ANALYTICS.get(key, 'json').catch(() => ({}))) || {};
  const merged = {
    ...existing,
    ...prefs,
    updatedAt: new Date().toISOString(),
  };
  await env.KV_ANALYTICS.put(key, JSON.stringify(merged), {
    expirationTtl: TTL.COUPON_USAGE,
  });
  return merged;
}

/**
 * Get user email preferences.
 */
export async function getEmailPreferences(env, email) {
  try {
    return (
      (await env.KV_ANALYTICS.get(`email-prefs:${email}`, 'json')) || {
        lifecycle: true,
        productUpdates: true,
        seoTips: true,
        creditAlerts: true,
      }
    );
  } catch {
    return { lifecycle: true, productUpdates: true, seoTips: true, creditAlerts: true };
  }
}

// ═══════════════════════════════════════════════════════════════════
// INTERNAL — Drip email senders
// ═══════════════════════════════════════════════════════════════════

async function _sendDripEmail(
  env,
  config,
  email,
  stage,
  baseUrl,
  communications = null,
  tenant = null
) {
  const cockpitUrl = `${baseUrl}/my`;
  const billingUrl = `${baseUrl}/my/billing`;
  const settingsUrl = `${baseUrl}/my/settings`;

  let template;

  switch (stage.builder) {
    case 'day1': {
      // Fetch latest analytics for the email
      let topKeywords = [];
      let totalImpressions = 0;
      try {
        const consolidated = await env.KV_ANALYTICS.get('latest-consolidated', 'json');
        const gsc = consolidated?.gsc || consolidated?.gscData || {};
        topKeywords = (gsc.queries || []).slice(0, 5);
        totalImpressions = gsc.totalImpressions || gsc.summary?.impressions || 0;
      } catch {} /* silent: analytics data unavailable — use empty defaults */
      template = buildDay1Email({ email, cockpitUrl, topKeywords, totalImpressions });
      break;
    }

    case 'day3': {
      let creditsUsed = 0;
      let creditsRemaining = 20;
      try {
        const creds = await env.KV_ANALYTICS.get(`credits:${email}`, 'json');
        if (creds) {
          creditsUsed = creds.totalUsed || 0;
          creditsRemaining = creds.balance || 0;
        }
      } catch {} /* silent: credit data unavailable — use defaults */
      template = buildDay3Email({ email, cockpitUrl, settingsUrl, creditsUsed, creditsRemaining });
      break;
    }

    case 'day7': {
      let trialDaysLeft = 7;
      let creditsRemaining = 0;
      try {
        const sub = await env.KV_ANALYTICS.get(`subscription:${email}`, 'json');
        if (sub?.expiresAt) {
          trialDaysLeft = Math.max(
            0,
            Math.ceil((new Date(sub.expiresAt).getTime() - Date.now()) / TTL_MS.ONE_DAY)
          );
        }
        const creds = await env.KV_ANALYTICS.get(`credits:${email}`, 'json');
        creditsRemaining = creds?.balance || 0;
      } catch {} /* silent: subscription/credit data unavailable — use defaults */
      template = buildDay7Email({
        email,
        cockpitUrl,
        billingUrl,
        trialDaysLeft,
        creditsRemaining,
        impressionsDelta: 0,
        clicksDelta: 0,
      });
      break;
    }

    default:
      return { sent: false, reason: 'unknown_stage' };
  }

  template = applyCommunicationTemplate(template, stage.id, communications);

  try {
    await sendEmailNotification(
      { ...config, subject: template.subject },
      email,
      template.html,
      template.text,
      env,
      tenant
    );
    await markEmailSent(env, email, stage.id);
    console.log(`[UserComms] ✓ ${stage.id} email sent to ${_maskEmail(email)}`);
    return { sent: true };
  } catch (err) {
    console.error(`[UserComms] ${stage.id} email failed for ${_maskEmail(email)}:`, err.message);
    return { sent: false, reason: err.message };
  }
}

async function _checkTrialExpiring(
  env,
  config,
  email,
  baseUrl,
  communications = null,
  tenant = null
) {
  try {
    const sub = await env.KV_ANALYTICS.get(`subscription:${email}`, 'json');
    if (!sub || sub.plan !== 'trial' || sub.status !== 'active') {
      return;
    }

    const daysLeft = Math.ceil((new Date(sub.expiresAt).getTime() - Date.now()) / TTL_MS.ONE_DAY);

    // Send at 3 days and 1 day
    for (const threshold of [3, 1]) {
      if (daysLeft > threshold) {
        continue;
      }
      const emailType = `trial_expiring_${threshold}d`;
      if (await wasEmailSent(env, email, emailType)) {
        continue;
      }
      if (await isEmailOptedOut(env, email, 'lifecycle')) {
        continue;
      }

      const creds = await env.KV_ANALYTICS.get(`credits:${email}`, 'json');
      const template = buildTrialExpiringEmail({
        email,
        cockpitUrl: `${baseUrl}/my`,
        billingUrl: `${baseUrl}/my/billing`,
        daysLeft,
        creditsRemaining: creds?.balance || 0,
        keywordsTracked: 0,
      });

      const resolvedTemplate = applyCommunicationTemplate(
        template,
        EMAIL_TYPES.trial_expiring,
        communications
      );
      await sendEmailNotification(
        { ...config, subject: resolvedTemplate.subject },
        email,
        resolvedTemplate.html,
        resolvedTemplate.text,
        env,
        tenant
      );
      await markEmailSent(env, email, emailType);
      console.log(
        `[UserComms] ✓ Trial expiring (${threshold}d) email sent to ${_maskEmail(email)}`
      );
      break;
    }
  } catch (err) {
    console.error(`[UserComms] Trial expiring check failed for ${_maskEmail(email)}:`, err.message);
  }
}

async function _checkPlanExpired(
  env,
  config,
  email,
  baseUrl,
  communications = null,
  tenant = null
) {
  try {
    const sub = await env.KV_ANALYTICS.get(`subscription:${email}`, 'json');
    if (!sub || !sub.expiresAt) {
      return;
    }

    const expired = new Date(sub.expiresAt) <= new Date();
    if (!expired) {
      return;
    }
    if (await wasEmailSent(env, email, EMAIL_TYPES.plan_expired)) {
      return;
    }
    if (await isEmailOptedOut(env, email, 'lifecycle')) {
      return;
    }

    const template = buildPlanExpiredEmail({
      email,
      cockpitUrl: `${baseUrl}/my`,
      billingUrl: `${baseUrl}/my/billing`,
      planName: sub.plan || 'trial',
    });

    const resolvedTemplate = applyCommunicationTemplate(
      template,
      EMAIL_TYPES.plan_expired,
      communications
    );
    await sendEmailNotification(
      { ...config, subject: resolvedTemplate.subject },
      email,
      resolvedTemplate.html,
      resolvedTemplate.text,
      env,
      tenant
    );
    await markEmailSent(env, email, EMAIL_TYPES.plan_expired);
    console.log(`[UserComms] ✓ Plan expired email sent to ${_maskEmail(email)}`);
  } catch (err) {
    console.error(`[UserComms] Plan expired check failed for ${_maskEmail(email)}:`, err.message);
  }
}

async function _checkCreditLow(env, config, email, baseUrl, communications = null, tenant = null) {
  try {
    const creds = await env.KV_ANALYTICS.get(`credits:${email}`, 'json');
    if (!creds || creds.balance > 5 || creds.balance <= 0) {
      return;
    }
    if (await isEmailOptedOut(env, email, 'creditAlerts')) {
      return;
    }

    // Only send once per low-credit episode (reset when they top up)
    const lastAlert = await env.KV_ANALYTICS.get(`email-sent:${email}:credit_low`, 'json');
    if (lastAlert) {
      const hoursSince = (Date.now() - new Date(lastAlert.sentAt).getTime()) / TTL_MS.ONE_HOUR;
      if (hoursSince < 72) {
        return;
      } // Don't nag more than once per 3 days
    }

    const template = buildCreditLowEmail({
      email,
      cockpitUrl: `${baseUrl}/my`,
      billingUrl: `${baseUrl}/my/billing`,
      creditsRemaining: creds.balance,
    });

    const resolvedTemplate = applyCommunicationTemplate(
      template,
      EMAIL_TYPES.credit_low,
      communications
    );
    await sendEmailNotification(
      { ...config, subject: resolvedTemplate.subject },
      email,
      resolvedTemplate.html,
      resolvedTemplate.text,
      env,
      tenant
    );
    await markEmailSent(env, email, EMAIL_TYPES.credit_low);
    console.log(`[UserComms] ✓ Credit low email sent to ${_maskEmail(email)}`);
  } catch (err) {
    console.error(`[UserComms] Credit low check failed for ${_maskEmail(email)}:`, err.message);
  }
}

async function _checkReEngagement(
  env,
  config,
  email,
  baseUrl,
  communications = null,
  tenant = null
) {
  try {
    const sub = await env.KV_ANALYTICS.get(`subscription:${email}`, 'json');
    if (!sub || !sub.expiresAt) {
      return;
    }

    const expired = new Date(sub.expiresAt) <= new Date();
    if (!expired) {
      return;
    }

    const daysSinceExpiry = Math.floor(
      (Date.now() - new Date(sub.expiresAt).getTime()) / TTL_MS.ONE_DAY
    );
    if (daysSinceExpiry < 7 || daysSinceExpiry > 30) {
      return;
    } // 7-30 day window

    if (await wasEmailSent(env, email, EMAIL_TYPES.re_engagement)) {
      return;
    }
    if (await isEmailOptedOut(env, email, 'lifecycle')) {
      return;
    }

    const template = buildReEngagementEmail({
      email,
      cockpitUrl: `${baseUrl}/my`,
      billingUrl: `${baseUrl}/my/billing`,
    });

    const resolvedTemplate = applyCommunicationTemplate(
      template,
      EMAIL_TYPES.re_engagement,
      communications
    );
    await sendEmailNotification(
      { ...config, subject: resolvedTemplate.subject },
      email,
      resolvedTemplate.html,
      resolvedTemplate.text,
      env,
      tenant
    );
    await markEmailSent(env, email, EMAIL_TYPES.re_engagement);
    console.log(`[UserComms] ✓ Re-engagement email sent to ${_maskEmail(email)}`);
  } catch (err) {
    console.error(`[UserComms] Re-engagement check failed for ${_maskEmail(email)}:`, err.message);
  }
}

export default {
  sendWelcomeEmail,
  processLifecycleEmails,
  saveEmailPreferences,
  getEmailPreferences,
  EMAIL_TYPES,
};
