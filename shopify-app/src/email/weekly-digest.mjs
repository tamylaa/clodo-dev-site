/**
 * Weekly SEO Digest Email
 *
 * Generates a personalized weekly email for each Shopify merchant summarizing:
 * - SEO health score change (up/down/stable)
 * - Top keyword position changes (from GSC data)
 * - Extraction highlights (new issues found, issues fixed)
 * - One AI-recommended action with a deep-link to act on it
 *
 * Sent Monday mornings via the scheduled cron handler.
 * Uses the same email infrastructure as lifecycle-emails.mjs.
 */

import { shopKey } from '../auth/oauth.mjs';
import { getSession } from '../auth/session.mjs';
import { KV_TTL } from '../config/constants.mjs';

/**
 * Build the weekly digest email for a shop.
 *
 * @param {string} shop - e.g. "my-store.myshopify.com"
 * @param {object} env - Worker environment bindings
 * @returns {{ subject: string, html: string, text: string, recipientShop: string } | null}
 */
export async function buildWeeklyDigest(shop, env) {
  // Load current analytics data
  const [analyticsRaw, prevDigestRaw, settingsRaw, gscRaw, changeLogRaw] = await Promise.all([
    env.KV_SHOP_DATA.get(shopKey(shop, 'analytics-data')),
    env.KV_SHOP_DATA.get(shopKey(shop, 'last-weekly-digest')),
    env.KV_SHOP_DATA.get(shopKey(shop, 'settings')),
    env.KV_SHOP_DATA.get(shopKey(shop, 'gsc-tokens')),
    env.KV_SHOP_DATA.get(shopKey(shop, 'change-log')),
  ]);

  const analytics = analyticsRaw ? JSON.parse(analyticsRaw) : null;
  if (!analytics) return null; // No data yet — skip

  const settings = settingsRaw ? JSON.parse(settingsRaw) : {};
  if (settings.weeklyDigestOptOut) return null; // Merchant opted out

  const prevDigest = prevDigestRaw ? JSON.parse(prevDigestRaw) : null;
  const gscConnected = !!gscRaw;
  const changeLog = changeLogRaw ? JSON.parse(changeLogRaw) : [];

  // Calculate score delta
  const currentScore = analytics.healthScore?.score ?? 0;
  const previousScore = prevDigest?.score ?? currentScore;
  const scoreDelta = currentScore - previousScore;
  const scoreDirection = scoreDelta > 0 ? 'up' : scoreDelta < 0 ? 'down' : 'stable';

  // Changes this week
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const recentChanges = changeLog.filter(c =>
    new Date(c.receivedAt).getTime() > weekAgo
  );

  // Top opportunities for the recommended action
  const opportunities = analytics.opportunities || [];
  const topAction = opportunities[0] || null;

  // GSC trends (if available)
  const trends = analytics.trends || null;

  // Build email content
  const appUrl = env.APP_URL || 'https://shopify-seo.clodo.dev';
  const shopName = shop.replace('.myshopify.com', '');

  const subject = scoreDelta > 0
    ? `📈 ${shopName}: SEO score up ${scoreDelta} points this week`
    : scoreDelta < 0
      ? `📉 ${shopName}: SEO score dropped ${Math.abs(scoreDelta)} points — here's what to fix`
      : `📊 ${shopName}: Your weekly SEO digest`;

  const html = wrapDigestEmail(`
    <h1 style="font-size:24px;margin:0 0 8px">Your Weekly SEO Digest</h1>
    <p style="color:#6d7175;margin:0 0 24px">Week of ${new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}</p>

    <!-- Score Card -->
    <div style="background:#f6f6f7;border-radius:12px;padding:24px;margin-bottom:24px;text-align:center">
      <div style="font-size:48px;font-weight:800;color:${scoreColor(currentScore)}">${currentScore}</div>
      <div style="font-size:14px;color:#6d7175;margin-top:4px">SEO Health Score</div>
      ${scoreDelta !== 0 ? `
        <div style="margin-top:8px;font-size:16px;font-weight:600;color:${scoreDelta > 0 ? '#008060' : '#d72c0d'}">
          ${scoreDelta > 0 ? '▲' : '▼'} ${Math.abs(scoreDelta)} points from last week
        </div>
      ` : '<div style="margin-top:8px;font-size:14px;color:#6d7175">No change from last week</div>'}
    </div>

    <!-- This Week's Activity -->
    ${recentChanges.length > 0 ? `
      <h2 style="font-size:18px;margin:0 0 12px">This Week's Activity</h2>
      <div style="background:#f6f6f7;border-radius:8px;padding:16px;margin-bottom:24px">
        <p style="margin:0;font-size:14px"><strong>${recentChanges.length}</strong> content change${recentChanges.length === 1 ? '' : 's'} detected</p>
        ${recentChanges.slice(0, 3).map(c =>
    `<p style="margin:4px 0 0;font-size:13px;color:#6d7175">• ${c.type}: ${c.title || c.handle || 'Unknown'}</p>`
  ).join('')}
        ${recentChanges.length > 3 ? `<p style="margin:4px 0 0;font-size:13px;color:#6d7175">...and ${recentChanges.length - 3} more</p>` : ''}
      </div>
    ` : ''}

    <!-- GSC Trends -->
    ${trends && trends.clicks !== null ? `
      <h2 style="font-size:18px;margin:0 0 12px">Search Performance</h2>
      <div style="display:flex;gap:12px;margin-bottom:24px">
        ${trendCard('Clicks', trends.clicks, trends.clicksHistory)}
        ${trendCard('Impressions', trends.impressions, trends.impressionsHistory)}
        ${trends.position !== null ? trendCard('Avg Position', trends.position, trends.positionHistory, true) : ''}
      </div>
    ` : !gscConnected ? `
      <div style="background:#fef3c7;border-radius:8px;padding:16px;margin-bottom:24px">
        <p style="margin:0;font-size:14px"><strong>💡 Tip:</strong> Connect Google Search Console to see your keyword rankings, clicks, and impressions in next week's digest.</p>
        <a href="${appUrl}/shopify/app?page=settings" style="display:inline-block;margin-top:8px;color:#008060;font-weight:600;text-decoration:none">Connect GSC →</a>
      </div>
    ` : ''}

    <!-- Recommended Action -->
    ${topAction ? `
      <h2 style="font-size:18px;margin:0 0 12px">🎯 Recommended Action This Week</h2>
      <div style="border:2px solid #008060;border-radius:12px;padding:20px;margin-bottom:24px">
        <div style="display:inline-block;background:${topAction.priority === 'high' ? '#fde8e8' : '#fef3c7'};color:${topAction.priority === 'high' ? '#d72c0d' : '#92400e'};padding:2px 8px;border-radius:4px;font-size:12px;font-weight:600;text-transform:uppercase;margin-bottom:8px">${topAction.priority} priority</div>
        <h3 style="margin:0 0 8px;font-size:16px">${escHtml(topAction.title || topAction.type)}</h3>
        <p style="margin:0 0 16px;font-size:14px;color:#6d7175">${escHtml(topAction.suggestion || '')}</p>
        <a href="${appUrl}/shopify/app?page=products" style="display:inline-block;background:#008060;color:#fff;padding:10px 20px;border-radius:8px;text-decoration:none;font-weight:600;font-size:14px">Fix This Now →</a>
      </div>
    ` : `
      <div style="background:#e6f5f0;border-radius:8px;padding:16px;margin-bottom:24px">
        <p style="margin:0;font-size:14px;color:#006e52"><strong>✅ Looking good!</strong> No high-priority issues found this week. Keep up the great work.</p>
      </div>
    `}

    <!-- Quick Links -->
    <div style="text-align:center;padding:16px 0;border-top:1px solid #e1e3e5;margin-top:24px">
      <a href="${appUrl}/shopify/app" style="color:#008060;text-decoration:none;font-weight:600;font-size:14px">Open Dashboard</a>
      <span style="color:#e1e3e5;margin:0 12px">|</span>
      <a href="${appUrl}/shopify/app?page=audit" style="color:#008060;text-decoration:none;font-weight:600;font-size:14px">Run Audit</a>
      <span style="color:#e1e3e5;margin:0 12px">|</span>
      <a href="${appUrl}/shopify/app?page=ai-chat" style="color:#008060;text-decoration:none;font-weight:600;font-size:14px">Ask AI</a>
    </div>
  `, env);

  const text = `Weekly SEO Digest for ${shopName}\n\n` +
    `SEO Health Score: ${currentScore} (${scoreDirection === 'up' ? `+${scoreDelta}` : scoreDirection === 'down' ? `${scoreDelta}` : 'no change'})\n` +
    `Changes this week: ${recentChanges.length}\n` +
    (topAction ? `\nRecommended action: ${topAction.title || topAction.type}\n${topAction.suggestion || ''}\n` : '') +
    `\nOpen your dashboard: ${appUrl}/shopify/app`;

  // Store this digest for next week's comparison
  await env.KV_SHOP_DATA.put(
    shopKey(shop, 'last-weekly-digest'),
    JSON.stringify({
      score: currentScore,
      sentAt: new Date().toISOString(),
      opportunities: opportunities.length,
    }),
    { expirationTtl: KV_TTL.PERSISTENT }
  );

  return { subject, html, text, recipientShop: shop };
}

/**
 * Send weekly digests for all active shops.
 * Called by the cron handler on Monday mornings.
 *
 * @param {object} env - Worker environment bindings
 * @returns {{ sent: number, skipped: number, errors: number }}
 */
export async function sendAllWeeklyDigests(env) {
  const sessionList = await env.KV_SESSIONS.list({ prefix: 'shop-session:' });
  const shops = sessionList.keys
    .map(k => k.name.replace('shop-session:', ''))
    .filter(Boolean);

  let sent = 0, skipped = 0, errors = 0;

  for (const shop of shops) {
    try {
      const digest = await buildWeeklyDigest(shop, env);
      if (!digest) {
        skipped++;
        continue;
      }

      // Send via the analytics engine's notification system (if available)
      if (env.ANALYTICS_ENGINE) {
        try {
          await env.ANALYTICS_ENGINE.fetch(
            new Request('https://internal/api/notifications/send', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(env.INTERNAL_SECRET ? { 'X-Internal-Secret': env.INTERNAL_SECRET } : {}),
              },
              body: JSON.stringify({
                type: 'weekly-digest',
                shop: digest.recipientShop,
                subject: digest.subject,
                html: digest.html,
                text: digest.text,
              }),
            })
          );
          sent++;
        } catch (sendErr) {
          console.error(`[weekly-digest] Send failed for ${shop}:`, sendErr.message);
          errors++;
        }
      } else {
        // Store digest for in-app display if no email service available
        await env.KV_SHOP_DATA.put(
          shopKey(shop, 'pending-digest'),
          JSON.stringify(digest),
          { expirationTtl: KV_TTL.CHANGE_LOG }
        );
        sent++;
      }
    } catch (err) {
      console.error(`[weekly-digest] Error building digest for ${shop}:`, err.message);
      errors++;
    }
  }

  console.log(`[weekly-digest] Done: ${sent} sent, ${skipped} skipped, ${errors} errors`);
  return { sent, skipped, errors };
}

/* ─── Email Helpers ───────────────────────────────────────── */

function wrapDigestEmail(content, env = {}) {
  const appName = env.BRAND_NAME || env.APP_NAME || 'SEO Visibility';
  const appUrl = env.APP_URL || 'https://shopify-seo.clodo.dev';
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#202223;background:#f6f6f7}
a{color:#008060}</style></head>
<body><div style="max-width:600px;margin:0 auto;padding:24px">
<div style="background:#fff;border-radius:16px;padding:32px;box-shadow:0 1px 3px rgba(0,0,0,0.08)">
${content}
</div>
<div style="text-align:center;padding:16px;font-size:12px;color:#6d7175">
  <p>Sent by ${appName} &middot; <a href="${appUrl}/shopify/app?page=settings" style="color:#6d7175">Unsubscribe from weekly digests</a></p>
</div>
</div></body></html>`;
}

function trendCard(label, value, history, invertColor = false) {
  if (value === null || value === undefined) return '';
  const isPositive = invertColor ? value < 0 : value > 0;
  const color = value === 0 ? '#6d7175' : isPositive ? '#008060' : '#d72c0d';
  const arrow = value > 0 ? '▲' : value < 0 ? '▼' : '—';
  return `<div style="flex:1;background:#f6f6f7;border-radius:8px;padding:12px;text-align:center">
    <div style="font-size:12px;color:#6d7175">${label}</div>
    <div style="font-size:20px;font-weight:700;color:${color};margin-top:4px">${arrow} ${Math.abs(Math.round(value))}%</div>
  </div>`;
}

function scoreColor(score) {
  if (score >= 80) return '#008060';
  if (score >= 60) return '#b98900';
  return '#d72c0d';
}

function escHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
