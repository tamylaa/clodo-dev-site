/**
 * User Settings Routes
 *
 * GET  /my/settings — Settings/configuration page
 * POST /my/settings — Save user configuration
 */

import { getSessionUser, userSiteId } from './session.mjs';
import { serveAuthGatePage } from './auth-gate-page.mjs';
import { logJourneyEvent, JOURNEY_EVENTS } from './journey-tracker.mjs';
import { escapeHtml } from '../utils/sanitize.mjs';
import { z } from 'zod';
import { TTL } from '../config/ttl.mjs';
import { resolveBrand, PLATFORM_DEFAULTS } from '../config/brand.mjs';
import { buildNavLinks } from '../config/page-nav.mjs';
import { createLogger } from '../platform/logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'user-settings' });

// ── Settings request validation ──────────────────────────────────────────
const SaveSettingsBody = z
  .object({
    bingApiKey: z.string().optional(),
    cloudflareToken: z.string().optional(),
    cloudflareZoneId: z.string().optional(),
    aiApiKey: z.string().optional(),
    pageSpeedApiKey: z.string().optional(),
    emailNotifications: z.boolean().optional(),
    autoRefresh: z.boolean().optional(),
    theme: z.enum(['light', 'dark']).optional(),
    preferredPeriod: z.enum(['7d', '28d', '90d']).optional(),
    timezone: z.string().max(50).optional(),
    reportHour: z.number().int().min(0).max(23).optional(),
    emailPrefs: z
      .object({
        lifecycle: z.boolean().optional(),
        productUpdates: z.boolean().optional(),
        seoTips: z.boolean().optional(),
        creditAlerts: z.boolean().optional(),
      })
      .optional(),
    branding: z
      .object({
        productName: z.string().max(50).optional(),
        logoUrl: z.string().url().max(500).optional(),
        primaryColor: z
          .string()
          .regex(/^#[0-9a-fA-F]{6}$/)
          .optional(),
        accentBgColor: z
          .string()
          .regex(/^#[0-9a-fA-F]{6}$/)
          .optional(),
        supportEmail: z.string().email().max(100).optional(),
      })
      .optional(),
  })
  .passthrough();

// ─── GET /my/settings ────────────────────────────────────────────────────────

export async function handleUserSettings(request, env, tenant) {
  try {
    const sessionUser = await getSessionUser(request, env);
    if (!sessionUser) {
      return serveAuthGatePage(request);
    }

    const userTenant = tenant.withSiteId(userSiteId(sessionUser.email));
    const { OAuthIntegration } = await import('../oauth/oauth-integration.mjs');
    const oauth = new OAuthIntegration(env, userTenant);

    let accessToken;
    try {
      accessToken = await oauth.getAccessToken('gsc');
    } catch {
      accessToken = null;
    }

    // Allow access when user has a session — GSC token is optional.
    // Users who connected via Cloudflare/GA4 API keys can still manage settings.
    const userEmail = sessionUser.email;

    const url = new URL(request.url);
    const siteUrl = url.searchParams.get('site') || '';
    const siteDomain =
      siteUrl.replace(/^(sc-domain:|https?:\/\/)/, '').replace(/\/$/, '') || 'your site';
    const workerUrl = url.origin;

    let userSettings = {};
    try {
      const raw = await env.KV_ANALYTICS.get(`user-settings:${tenant.siteId}:${userEmail}`, 'json');
      if (raw) {
        userSettings = raw;
      }
    } catch { } /* silent: KV read failure — proceed with default settings */

    const brand = resolveBrand(env, tenant);

    logJourneyEvent(env, userEmail, JOURNEY_EVENTS.SETTINGS_VIEWED, { page: '/my/settings' }).catch(
      () => { }
    ); /* silent: telemetry */

    const html = buildSettingsPage(workerUrl, siteUrl, siteDomain, userEmail, userSettings, brand);
    return new Response(html, {
      headers: { 'Content-Type': 'text/html', 'Cache-Control': 'private, no-cache' },
    });
  } catch (error) {
    logger.error('[UserSettings] Error:', error);
    return serveAuthGatePage(request, { errorMessage: `Settings error: ${error.message}` });
  }
}

// ─── POST /my/settings ───────────────────────────────────────────────────────

export async function handleSaveUserSettings(request, env, tenant, ctx) {
  try {
    const sessionUser = await getSessionUser(request, env);
    if (!sessionUser) {
      return new Response(JSON.stringify({ error: 'Not authenticated' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    const userEmail = sessionUser.email;
    let rawBody;
    try {
      rawBody = await request.json();
    } catch {
      return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    const bodyResult = SaveSettingsBody.safeParse(rawBody);
    if (!bodyResult.success) {
      return new Response(
        JSON.stringify({
          error: 'Invalid settings',
          details: bodyResult.error.flatten().fieldErrors,
        }),
        {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }
    const body = bodyResult.data;

    // Read previous settings to detect newly connected platforms
    let previousSettings = {};
    try {
      const raw = await env.KV_ANALYTICS.get(`user-settings:${tenant.siteId}:${userEmail}`, 'json');
      if (raw) {
        previousSettings = raw;
      }
    } catch { } /* silent: KV read failure — proceed with empty previous settings */

    await env.KV_ANALYTICS.put(
      `user-settings:${tenant.siteId}:${userEmail}`,
      JSON.stringify({
        ...body,
        updatedAt: new Date().toISOString(),
      }),
      { expirationTtl: TTL.OAUTH_TOKEN }
    );

    if (body.emailPrefs) {
      await env.KV_ANALYTICS.put(
        `email-prefs:${userEmail}`,
        JSON.stringify({
          lifecycle: body.emailPrefs.lifecycle !== false,
          productUpdates: body.emailPrefs.productUpdates !== false,
          seoTips: body.emailPrefs.seoTips !== false,
          creditAlerts: body.emailPrefs.creditAlerts !== false,
          allEmails:
            body.emailPrefs.lifecycle !== false || body.emailPrefs.productUpdates !== false,
          updatedAt: new Date().toISOString(),
        }),
        { expirationTtl: TTL.OAUTH_TOKEN }
      );
    }

    if (body.timezone || body.reportHour !== undefined) {
      const scheduleOverride = {
        timezone: body.timezone || 'UTC',
        dailyCron: `0 ${body.reportHour ?? 9} * * *`,
        updatedBy: userEmail,
        updatedAt: new Date().toISOString(),
      };
      await env.KV_ANALYTICS.put(
        `schedule-override:${tenant.siteId}`,
        JSON.stringify(scheduleOverride),
        { expirationTtl: TTL.OAUTH_TOKEN }
      );
      logger.info(
        `[UserSettings] Schedule override saved: ${scheduleOverride.timezone} @ hour ${body.reportHour ?? 9}`
      );
    }

    // ── Instant-connect: trigger background extraction for newly configured platforms ──
    // If the user just added Cloudflare/Bing/etc. credentials, pull data immediately
    // so the cockpit shows it on next page load instead of waiting for the hourly cron.
    if (ctx?.waitUntil) {
      ctx.waitUntil(_triggerInstantExtraction(env, tenant, userEmail, body, previousSettings));
    }

    return new Response(JSON.stringify({ success: true }), {
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (error) {
    logger.error('[UserSettings] Save error:', error);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}

// ─── Instant-Connect Background Extraction ───────────────────────────────────

/**
 * Detect newly added platform credentials and trigger extraction immediately.
 * Runs in `ctx.waitUntil()` so the save response returns instantly.
 */
async function _triggerInstantExtraction(env, tenant, userEmail, newSettings, previousSettings) {
  try {
    // Credential keys we monitor for changes
    const CREDENTIAL_KEYS = [
      { key: 'cloudflareToken', platform: 'cloudflare' },
      { key: 'cloudflareZoneId', platform: 'cloudflare' },
      { key: 'bingApiKey', platform: 'bing' },
      { key: 'ga4PropertyId', platform: 'firebase' },
      { key: 'vercelToken', platform: 'vercel' },
      { key: 'vercelProjectId', platform: 'vercel' },
      { key: 'netlifyToken', platform: 'netlify' },
      { key: 'netlifySiteId', platform: 'netlify' },
      { key: 'shopifyDomain', platform: 'shopify' },
      { key: 'shopifyAccessToken', platform: 'shopify' },
    ];

    const changedPlatforms = new Set();
    for (const { key, platform } of CREDENTIAL_KEYS) {
      const oldVal = previousSettings?.[key];
      const newVal = newSettings?.[key];
      // Trigger if credential is newly provided or changed (not just removed)
      if (newVal && newVal !== oldVal) {
        changedPlatforms.add(platform);
      }
    }

    if (changedPlatforms.size === 0) {
      return; // No new credentials — nothing to do
    }

    logger.info(
      `[InstantConnect] Newly configured platforms: ${[...changedPlatforms].join(', ')} for ${userEmail}`
    );

    // Dynamically import the platform registry to avoid loading it on every save
    const { createPlatformRegistry } = await import('../platforms/registry.mjs');
    const registry = createPlatformRegistry();

    const results = await registry.extractConnected(env, newSettings, {
      platforms: [...changedPlatforms],
    });

    // Store extraction results in KV so the cockpit can pick them up
    const kvKey = `instant:${tenant}:${userEmail}`;
    const extractionResult = {
      timestamp: new Date().toISOString(),
      platforms: {},
    };

    for (const [platform, result] of results.entries()) {
      if (result.success) {
        extractionResult.platforms[platform] = {
          success: true,
          recordCount: Object.keys(result.data || {}).length,
        };
        // Also store the actual data in the standard cache key so consolidator picks it up
        const dataKey = `cache:${tenant}:${platform}`;
        await env.KV_ANALYTICS.put(
          dataKey,
          JSON.stringify({
            data: result.data,
            extractedAt: new Date().toISOString(),
            source: 'instant-connect',
          }),
          { expirationTtl: TTL.USER_SETTINGS }
        ); // 24h TTL
      } else {
        extractionResult.platforms[platform] = {
          success: false,
          error: result.error || 'Unknown error',
        };
      }
    }

    await env.KV_ANALYTICS.put(kvKey, JSON.stringify(extractionResult), {
      expirationTtl: TTL.RATE_LIMIT_WINDOW, // 1h — just for debugging/audit
    });

    logger.info(`[InstantConnect] Extraction complete:`, JSON.stringify(extractionResult));
  } catch (err) {
    // Never let background extraction crash — log and move on
    logger.error('[InstantConnect] Background extraction failed:', err);
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function _buildTimezoneOptions(selected) {
  const zones = [
    'UTC',
    'America/New_York',
    'America/Chicago',
    'America/Denver',
    'America/Los_Angeles',
    'America/Toronto',
    'America/Vancouver',
    'America/Sao_Paulo',
    'America/Mexico_City',
    'Europe/London',
    'Europe/Paris',
    'Europe/Berlin',
    'Europe/Moscow',
    'Europe/Istanbul',
    'Asia/Kolkata',
    'Asia/Dubai',
    'Asia/Singapore',
    'Asia/Tokyo',
    'Asia/Shanghai',
    'Asia/Seoul',
    'Asia/Jakarta',
    'Asia/Bangkok',
    'Asia/Karachi',
    'Asia/Dhaka',
    'Australia/Sydney',
    'Australia/Melbourne',
    'Pacific/Auckland',
    'Africa/Lagos',
    'Africa/Cairo',
    'Africa/Johannesburg',
  ];
  return zones
    .map((tz) => {
      const sel = tz === selected ? ' selected' : '';
      const label = tz.replace(/_/g, ' ').replace('/', ' / ');
      return `<option value="${tz}"${sel}>${label}</option>`;
    })
    .join('');
}

// ─── Settings Page Template ──────────────────────────────────────────────────

function buildSettingsPage(
  workerUrl,
  siteUrl,
  siteDomain,
  userEmail,
  settings,
  brand = PLATFORM_DEFAULTS
) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Settings — ${escapeHtml(siteDomain)} — ${escapeHtml(brand.productName)}</title>
  <script>try{if(localStorage.getItem('cockpit-theme')!=='dark'){document.documentElement.setAttribute('data-theme','light');}}catch(e){}</script>
  <style>
    :root { --bg: #0c0f17; --bg-card: #151923; --bg-hover: #1c2233; --border: #262d3d; --text: #e8ecf4; --text-muted: #94a3b8; --accent: #3b82f6; --success: #10b981; --warning: #f59e0b; --danger: #ef4444; }
    [data-theme="light"] { --bg: #f8f9fb; --bg-card: #ffffff; --bg-hover: #f1f5f9; --border: #e2e8f0; --text: #1e293b; --text-muted: #64748b; }
    * { margin:0; padding:0; box-sizing:border-box; }
    body { font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif; background:var(--bg); color:var(--text); min-height:100vh; }
    .topbar { background:var(--bg-card); border-bottom:1px solid var(--border); padding:0.75rem 1.5rem; display:flex; align-items:center; justify-content:space-between; position:sticky; top:0; z-index:100; }
    .topbar-left { display:flex; align-items:center; gap:0.75rem; }
    .topbar-left a { color:var(--text-muted); text-decoration:none; font-size:0.9rem; display:flex; align-items:center; gap:0.4rem; transition:color 0.2s; }
    .topbar-left a:hover { color:var(--text); }
    .topbar-title { font-size:1.1rem; font-weight:700; color:var(--text); }
    .topbar-user { font-size:0.85rem; color:var(--text-muted); }
    .container { max-width:800px; margin:0 auto; padding:2rem 1.5rem; }
    h2 { font-size:1.25rem; margin-bottom:1.5rem; color:var(--text); display:flex; align-items:center; gap:0.5rem; }
    .section { background:var(--bg-card); border:1px solid var(--border); border-radius:12px; padding:1.5rem; margin-bottom:1.5rem; }
    .section-header { display:flex; align-items:center; justify-content:space-between; margin-bottom:1rem; }
    .section-title { font-size:1rem; font-weight:600; display:flex; align-items:center; gap:0.5rem; }
    .badge { display:inline-flex; align-items:center; padding:0.2rem 0.6rem; border-radius:99px; font-size:0.7rem; font-weight:600; }
    .badge.on { background:#064e3b; color:#6ee7b7; }
    .badge.off { background:#451a03; color:#fbbf24; }
    .source-desc { font-size:0.85rem; color:var(--text-muted); margin-bottom:1rem; line-height:1.5; }
    .source-impact { font-size:0.8rem; padding:0.75rem; background:rgba(59,130,246,0.1); border:1px solid rgba(59,130,246,0.2); border-radius:8px; margin-bottom:1rem; }
    .source-impact strong { color:var(--accent); }
    .field-group { margin-bottom:1rem; }
    .field-group label { display:block; font-size:0.85rem; font-weight:500; margin-bottom:0.4rem; color:var(--text); }
    .field-group input, .field-group select { width:100%; padding:0.6rem 0.75rem; background:var(--bg); border:1px solid var(--border); border-radius:8px; color:var(--text); font-size:0.9rem; outline:none; transition:border 0.2s; }
    .field-group input:focus, .field-group select:focus { border-color:var(--accent); }
    .field-group .hint { font-size:0.75rem; color:var(--text-muted); margin-top:0.3rem; }
    .actions { display:flex; gap:0.75rem; margin-top:1rem; }
    .btn { padding:0.6rem 1.25rem; border-radius:8px; font-size:0.85rem; font-weight:600; cursor:pointer; transition:all 0.2s; border:none; display:inline-flex; align-items:center; gap:0.4rem; }
    .btn-primary { background:var(--accent); color:#fff; }
    .btn-primary:hover { background:#2563eb; }
    .btn-outline { background:transparent; color:var(--text-muted); border:1px solid var(--border); }
    .btn-outline:hover { border-color:var(--text-muted); color:var(--text); }
    .btn-danger { background:transparent; color:var(--danger); border:1px solid rgba(239,68,68,0.3); }
    .btn-danger:hover { background:rgba(239,68,68,0.1); }
    .toast { position:fixed; bottom:2rem; right:2rem; background:var(--success); color:#fff; padding:0.75rem 1.25rem; border-radius:10px; font-size:0.9rem; font-weight:500; opacity:0; transform:translateY(10px); transition:all 0.3s; z-index:999; pointer-events:none; }
    .toast.show { opacity:1; transform:translateY(0); }
    .overview-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(200px,1fr)); gap:1rem; margin-bottom:1.5rem; }
    .overview-card { background:var(--bg); border:1px solid var(--border); border-radius:10px; padding:1rem; text-align:center; }
    .overview-card .icon { font-size:1.5rem; margin-bottom:0.35rem; }
    .overview-card .label { font-size:0.8rem; color:var(--text-muted); margin-bottom:0.2rem; }
    .overview-card .status { font-size:0.85rem; font-weight:600; }
    .overview-card .status.on { color:var(--success); }
    .overview-card .status.off { color:var(--warning); }
    .data-note { font-size:0.8rem; color:var(--text-muted); padding:1rem; background:var(--bg); border-radius:8px; line-height:1.6; border-left:3px solid var(--accent); }
    @media(max-width:640px) { .container { padding:1rem; } .overview-grid { grid-template-columns:1fr 1fr; } }
  </style>
</head>
<body>
  <div class="topbar">
    <div class="topbar-left">
      <a href="${workerUrl}/my${siteUrl ? '?site=' + encodeURIComponent(siteUrl) : ''}">← Back to Cockpit</a>
      <span style="color:#334155">|</span>
      <span class="topbar-title">⚙️ Settings</span>
    </div>
    <div style="display:flex;align-items:center;gap:0.8rem;">
      ${buildNavLinks({ workerUrl, activePath: '/my/settings', authenticated: true, items: ['shares', 'billing', 'refer'] }).join('\n      ')}
      <span class="topbar-user">👤 ${escapeHtml(userEmail)}</span>
    </div>
  </div>

  <div class="container">
    <h2>📊 Data Source Configuration</h2>
    <p style="color:var(--text-muted); margin-bottom:1.5rem; font-size:0.9rem;">
      The more data sources you connect, the richer your Cockpit insights become.
      Each source unlocks specific sections of the dashboard.
    </p>

    <!-- Overview Grid -->
    <div class="overview-grid">
      <div class="overview-card">
        <div class="icon">🔍</div>
        <div class="label">Search Console</div>
        <div class="status on">✓ Connected</div>
      </div>
      <div class="overview-card">
        <div class="icon">☁️</div>
        <div class="label">Cloudflare</div>
        <div class="status off">Not configured</div>
      </div>
      <div class="overview-card">
        <div class="icon">🤖</div>
        <div class="label">AI Engine</div>
        <div class="status off">Not configured</div>
      </div>
      <div class="overview-card">
        <div class="icon">⚡</div>
        <div class="label">PageSpeed</div>
        <div class="status off">Not configured</div>
      </div>
      <div class="overview-card">
        <div class="icon">🔎</div>
        <div class="label">Bing Webmaster</div>
        <div class="status off">Not configured</div>
      </div>
      <div class="overview-card">
        <div class="icon">📝</div>
        <div class="label">Content Audit</div>
        <div class="status off">Not configured</div>
      </div>
    </div>

    <!-- GSC Section (Connected) -->
    <div class="section">
      <div class="section-header">
        <span class="section-title">🔍 Google Search Console</span>
        <span class="badge on">✓ Connected</span>
      </div>
      <div class="source-desc">
        Your primary data source. Provides keyword rankings, impressions, clicks, CTR, and position data for your site.
      </div>
      <div style="display:flex; gap:1rem; flex-wrap:wrap;">
        <div style="flex:1; min-width:150px;">
          <div style="font-size:0.8rem; color:var(--text-muted);">Site</div>
          <div style="font-size:0.95rem; font-weight:500;">${escapeHtml(siteDomain)}</div>
        </div>
        <div style="flex:1; min-width:150px;">
          <div style="font-size:0.8rem; color:var(--text-muted);">Account</div>
          <div style="font-size:0.95rem; font-weight:500;">${escapeHtml(userEmail)}</div>
        </div>
      </div>
      <div class="source-impact" style="margin-top:1rem;">
        <strong>Unlocks:</strong> Pulse KPIs, keyword trends, position tracking, top queries, top pages, device breakdown, geo breakdown, daily trend charts.
      </div>
      <div class="actions">
        <a href="${workerUrl}/my${siteUrl ? '?site=' + encodeURIComponent(siteUrl) : ''}" class="btn btn-outline">View Cockpit</a>
        <button class="btn btn-danger" onclick="if(confirm('Disconnect your Google account?')) { fetch('${workerUrl}/api/oauth/google/disconnect',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({provider:'gsc'})}).then(()=>window.location.href='${workerUrl}/my') }">Disconnect</button>
      </div>
    </div>

    <!-- Cloudflare Section -->
    <div class="section">
      <div class="section-header">
        <span class="section-title">☁️ Cloudflare Analytics</span>
        <span class="badge off">Not configured</span>
      </div>
      <div class="source-desc">
        Adds direct visitor counts, page views, cache metrics, and country-level traffic data that GSC doesn't provide.
      </div>
      <div class="source-impact">
        <strong>Unlocks:</strong> Direct Visitors KPI, page view counts, cache hit rate, Cloudflare-sourced geo breakdown, richer daily trends.
      </div>
      <div class="field-group">
        <label>Cloudflare API Token</label>
        <input type="password" id="cf-token" placeholder="Your Cloudflare API token" value="${escapeHtml(settings.cloudflareToken || '')}" />
        <div class="hint">Create a token with <em>Analytics Read</em> permission at <a href="https://dash.cloudflare.com/profile/api-tokens" target="_blank" style="color:var(--accent)">dash.cloudflare.com</a></div>
      </div>
      <div class="field-group">
        <label>Zone ID</label>
        <input type="text" id="cf-zone" placeholder="Your Cloudflare Zone ID" value="${escapeHtml(settings.cloudflareZoneId || '')}" />
        <div class="hint">Found on your domain's Overview page in Cloudflare Dashboard</div>
      </div>
    </div>

    <!-- AI Engine Section -->
    <div class="section">
      <div class="section-header">
        <span class="section-title">🤖 AI Engine</span>
        <span class="badge off">Not configured</span>
      </div>
      <div class="source-desc">
        Enables AI-powered features: conversational chat about your data, content rewrite suggestions, SEO forecasts, and schema markup generation.
      </div>
      <div class="source-impact">
        <strong>Unlocks:</strong> AI tab (chat, rewrites, forecasts), AI-generated recommendations in Action tab, predictive insights in Pulse.
      </div>
      <div class="data-note">
        The AI Engine is a separate service. Contact the administrator to get access, or provide your own OpenAI-compatible API key below.
      </div>
      <div class="field-group" style="margin-top:1rem;">
        <label>AI API Key (OpenAI-compatible)</label>
        <input type="password" id="ai-key" placeholder="sk-..." value="${escapeHtml(settings.aiApiKey || '')}" />
        <div class="hint">Optional. If blank, the system's built-in AI engine will be used (when available).</div>
      </div>
    </div>

    <!-- PageSpeed Section -->
    <div class="section">
      <div class="section-header">
        <span class="section-title">⚡ PageSpeed Insights</span>
        <span class="badge off">Not configured</span>
      </div>
      <div class="source-desc">
        Runs Google's PageSpeed Insights on your pages to measure Core Web Vitals (LCP, FID, CLS) and provide speed optimization suggestions.
      </div>
      <div class="source-impact">
        <strong>Unlocks:</strong> Health Score (CWV component), Speed Score KPI, PageSpeed history trends, Core Web Vitals card in Explore.
      </div>
      <div class="field-group">
        <label>PageSpeed API Key</label>
        <input type="text" id="psi-key" placeholder="AIzaSy..." value="${escapeHtml(settings.pageSpeedApiKey || '')}" />
        <div class="hint">Get a free key from <a href="https://developers.google.com/speed/docs/insights/v5/get-started" target="_blank" style="color:var(--accent)">Google Developers Console</a></div>
      </div>
    </div>

    <!-- Bing Section -->
    <div class="section">
      <div class="section-header">
        <span class="section-title">🔎 Bing Webmaster Tools</span>
        <span class="badge off">Not configured</span>
      </div>
      <div class="source-desc">
        Adds Bing search data which is merged with Google's to give a complete picture of your organic search visibility.
      </div>
      <div class="source-impact">
        <strong>Unlocks:</strong> Bing keyword data merged into queries, broader search visibility picture, Bing-specific ranking insights.
      </div>
      <div class="field-group">
        <label>Bing API Key</label>
        <input type="password" id="bing-key" placeholder="Your Bing Webmaster API key" value="${escapeHtml(settings.bingApiKey || '')}" />
        <div class="hint">Get your key from <a href="https://www.bing.com/webmasters" target="_blank" style="color:var(--accent)">Bing Webmaster Tools</a> → API Access</div>
      </div>
    </div>

    <!-- Firebase / GA4 Section -->
    <div class="section">
      <div class="section-header">
        <span class="section-title">🔥 Firebase / GA4</span>
        <span class="badge ${settings.ga4PropertyId ? 'on' : 'off'}">${settings.ga4PropertyId ? 'Connected' : 'Not configured'}</span>
      </div>
      <div class="source-desc">
        Captures user behaviour analytics — sessions, pageviews, bounce rate, events, conversions, and traffic sources including AI-agent referrals that GSC misses.
      </div>
      <div class="source-impact">
        <strong>Unlocks:</strong> Session &amp; engagement KPIs, traffic source breakdown (organic / AI / social / direct), event tracking, conversion data.
      </div>
      <div class="field-group">
        <label>GA4 Property ID</label>
        <input type="text" id="ga4-property" placeholder="properties/123456789" value="${escapeHtml(settings.ga4PropertyId || '')}" />
        <div class="hint">Found in GA4 → Admin → Property Details. Format: <code>properties/123456789</code></div>
      </div>
      <div class="data-note">
        <span class="warning-icon">ℹ</span> Uses the same Google OAuth token as GSC — no extra authentication needed.
      </div>
    </div>

    <!-- Vercel Analytics Section -->
    <div class="section">
      <div class="section-header">
        <span class="section-title">▲ Vercel Analytics</span>
        <span class="badge ${settings.vercelToken && settings.vercelProjectId ? 'on' : 'off'}">${settings.vercelToken && settings.vercelProjectId ? 'Connected' : 'Not configured'}</span>
      </div>
      <div class="source-desc">
        Edge analytics from Vercel — server-side visitor counts, Web Vitals, and referrer data captured before JavaScript loads. Detects bot and AI-agent visits GSC never sees.
      </div>
      <div class="source-impact">
        <strong>Unlocks:</strong> Edge visitor counts, Web Vitals (LCP, CLS), AI-agent traffic detection, top referrers, country breakdown.
      </div>
      <div class="field-group">
        <label>Vercel API Token</label>
        <input type="password" id="vercel-token" placeholder="Your Vercel API token" value="${escapeHtml(settings.vercelToken || '')}" />
        <div class="hint">Create at <a href="https://vercel.com/account/tokens" target="_blank" style="color:var(--accent)">vercel.com → Settings → Tokens</a></div>
      </div>
      <div class="field-group">
        <label>Project ID</label>
        <input type="text" id="vercel-project" placeholder="prj_..." value="${escapeHtml(settings.vercelProjectId || '')}" />
        <div class="hint">Found in your Vercel project settings page</div>
      </div>
      <div class="field-group">
        <label>Team ID (optional)</label>
        <input type="text" id="vercel-team" placeholder="team_..." value="${escapeHtml(settings.vercelTeamId || '')}" />
        <div class="hint">Only needed for team-owned projects</div>
      </div>
    </div>

    <!-- Netlify Analytics Section -->
    <div class="section">
      <div class="section-header">
        <span class="section-title">◆ Netlify Analytics</span>
        <span class="badge ${settings.netlifyToken && settings.netlifySiteId ? 'on' : 'off'}">${settings.netlifyToken && settings.netlifySiteId ? 'Connected' : 'Not configured'}</span>
      </div>
      <div class="source-desc">
        Pure server-side analytics — counts every HTTP request at the CDN edge including bots, AI scrapers, RSS readers, and API consumers that never execute JavaScript.
      </div>
      <div class="source-impact">
        <strong>Unlocks:</strong> Server-side pageviews &amp; visitors, bandwidth usage, 404 detection, status code breakdown, AI-agent traffic.
      </div>
      <div class="field-group">
        <label>Personal Access Token</label>
        <input type="password" id="netlify-token" placeholder="Your Netlify access token" value="${escapeHtml(settings.netlifyToken || '')}" />
        <div class="hint">Create at <a href="https://app.netlify.com/user/applications#personal-access-tokens" target="_blank" style="color:var(--accent)">app.netlify.com → User Settings → Applications</a></div>
      </div>
      <div class="field-group">
        <label>Site ID</label>
        <input type="text" id="netlify-site" placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" value="${escapeHtml(settings.netlifySiteId || '')}" />
        <div class="hint">Found in Site Settings → General → Site ID</div>
      </div>
    </div>

    <!-- Shopify Section -->
    <div class="section">
      <div class="section-header">
        <span class="section-title">🛒 Shopify</span>
        <span class="badge ${settings.shopifyDomain && settings.shopifyAccessToken ? 'on' : 'off'}">${settings.shopifyDomain && settings.shopifyAccessToken ? 'Connected' : 'Not configured'}</span>
      </div>
      <div class="source-desc">
        Connects to your Shopify store’s Admin API to pull product catalog data, page content, collections, and blog posts for SEO analysis.
      </div>
      <div class="source-impact">
        <strong>Unlocks:</strong> Product catalog SEO audit, collection/page content analysis, thin content detection, schema markup generation for products.
      </div>
      <div class="field-group">
        <label>Store Domain</label>
        <input type="text" id="shopify-domain" placeholder="your-store.myshopify.com" value="${escapeHtml(settings.shopifyDomain || '')}" />
        <div class="hint">Your Shopify store domain (e.g. <code>my-store.myshopify.com</code>)</div>
      </div>
      <div class="field-group">
        <label>Admin API Access Token</label>
        <input type="password" id="shopify-token" placeholder="shpat_xxxxx" value="${escapeHtml(settings.shopifyAccessToken || '')}" />
        <div class="hint">Create a custom app in Shopify Admin → Settings → Apps → Develop apps. Needs <code>read_products</code>, <code>read_content</code>, <code>read_themes</code> scopes.</div>
      </div>
      <div class="data-note">
        <span class="warning-icon">!</span> Only store read-only tokens. We never modify your Shopify store data.
      </div>
    </div>

    <!-- Schedule & Timezone Section -->
    <div class="section">
      <div class="section-header">
        <span class="section-title">🕐 Report Schedule</span>
        <span class="badge ${settings.timezone ? 'on' : 'off'}">${settings.timezone ? escapeHtml(settings.timezone) : 'UTC (default)'}</span>
      </div>
      <div class="source-desc">
        Choose when you receive your daily analytics report. The system runs your pipeline at the selected hour in your timezone.
      </div>
      <div class="field-group">
        <label>Timezone</label>
        <select id="sched-tz">
          ${_buildTimezoneOptions(settings.timezone || 'UTC')}
        </select>
        <div class="hint">Your daily report runs at the hour below, in this timezone.</div>
      </div>
      <div class="field-group">
        <label>Report Hour (0–23)</label>
        <select id="sched-hour">
          ${Array.from({ length: 24 }, (_, h) => {
    const selected = h === (settings.reportHour ?? 9) ? 'selected' : '';
    const label =
      h === 0
        ? '12 AM (midnight)'
        : h < 12
          ? h + ' AM'
          : h === 12
            ? '12 PM (noon)'
            : h - 12 + ' PM';
    return '<option value="' + h + '" ' + selected + '>' + label + '</option>';
  }).join('')}
        </select>
        <div class="hint">Default: 9 AM. Your daily SEO report will be generated and emailed at this hour.</div>
      </div>
    </div>

    <!-- Email Preferences Section -->
    <div class="section" id="email-prefs">
      <div class="section-header">
        <span class="section-title">📧 Email Preferences</span>
        <span class="badge on">Manage</span>
      </div>
      <div class="source-desc">
        Choose which emails you'd like to receive. We respect your inbox.
      </div>
      <div style="display:flex; flex-direction:column; gap:0.75rem;">
        <label style="display:flex; align-items:center; gap:0.75rem; padding:0.75rem; background:var(--bg); border:1px solid var(--border); border-radius:8px; cursor:pointer; transition:border-color 0.2s;" onmouseover="this.style.borderColor='var(--accent)'" onmouseout="this.style.borderColor='var(--border)'">
          <input type="checkbox" id="pref-lifecycle" ${settings.emailPrefs?.lifecycle !== false ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--accent);cursor:pointer;" />
          <div>
            <div style="font-weight:600;font-size:0.9rem;color:var(--text);">🚀 Onboarding & Lifecycle</div>
            <div style="font-size:0.8rem;color:var(--text-muted);">Welcome email, quick-start tips, weekly recaps, trial reminders</div>
          </div>
        </label>
        <label style="display:flex; align-items:center; gap:0.75rem; padding:0.75rem; background:var(--bg); border:1px solid var(--border); border-radius:8px; cursor:pointer; transition:border-color 0.2s;" onmouseover="this.style.borderColor='var(--accent)'" onmouseout="this.style.borderColor='var(--border)'">
          <input type="checkbox" id="pref-product" ${settings.emailPrefs?.productUpdates !== false ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--accent);cursor:pointer;" />
          <div>
            <div style="font-weight:600;font-size:0.9rem;color:var(--text);">📦 Product Updates</div>
            <div style="font-size:0.8rem;color:var(--text-muted);">New features, improvements, and changelog highlights</div>
          </div>
        </label>
        <label style="display:flex; align-items:center; gap:0.75rem; padding:0.75rem; background:var(--bg); border:1px solid var(--border); border-radius:8px; cursor:pointer; transition:border-color 0.2s;" onmouseover="this.style.borderColor='var(--accent)'" onmouseout="this.style.borderColor='var(--border)'">
          <input type="checkbox" id="pref-seo" ${settings.emailPrefs?.seoTips !== false ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--accent);cursor:pointer;" />
          <div>
            <div style="font-weight:600;font-size:0.9rem;color:var(--text);">💡 SEO Tips & Insights</div>
            <div style="font-size:0.8rem;color:var(--text-muted);">Actionable SEO advice tailored to your site data</div>
          </div>
        </label>
        <label style="display:flex; align-items:center; gap:0.75rem; padding:0.75rem; background:var(--bg); border:1px solid var(--border); border-radius:8px; cursor:pointer; transition:border-color 0.2s;" onmouseover="this.style.borderColor='var(--accent)'" onmouseout="this.style.borderColor='var(--border)'">
          <input type="checkbox" id="pref-credits" ${settings.emailPrefs?.creditAlerts !== false ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--accent);cursor:pointer;" />
          <div>
            <div style="font-weight:600;font-size:0.9rem;color:var(--text);">Credit & Billing Alerts</div>
            <div style="font-size:0.8rem;color:var(--text-muted);">Low credit warnings, trial expiry notices, payment confirmations</div>
          </div>
        </label>
      </div>
    </div>

    <!-- White-Label Branding Section -->
    <div class="section" id="branding-section">
      <div class="section-header">
        <span class="section-title">🎨 White-Label Branding</span>
        <span class="badge ${settings.branding?.productName || settings.branding?.logoUrl || settings.branding?.primaryColor ? 'on' : 'off'}">${settings.branding?.productName || settings.branding?.logoUrl || settings.branding?.primaryColor ? 'Custom' : 'Default'}</span>
      </div>
      <div class="source-desc">
        Customize the look and feel of your cockpit instance. Changes apply to all pages and emails.
      </div>
      <div class="field-group">
        <label>Product Name</label>
        <input type="text" id="brand-name" placeholder="${escapeHtml(brand.productName)}" value="${escapeHtml(settings.branding?.productName || '')}" maxlength="50" />
        <div class="hint">Replaces "Visibility Engine" throughout the UI. Leave blank for default.</div>
      </div>
      <div class="field-group">
        <label>Logo URL</label>
        <input type="url" id="brand-logo" placeholder="https://example.com/logo.png" value="${escapeHtml(settings.branding?.logoUrl || '')}" />
        <div class="hint">Square image (min 64\u00D764px). Leave blank to use the default glyph (\u25C9).</div>
      </div>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem;">
        <div class="field-group">
          <label>Primary Color</label>
          <div style="display:flex; gap:0.5rem; align-items:center;">
            <input type="color" id="brand-primary-color" value="${escapeHtml(settings.branding?.primaryColor || brand.primaryColor)}" style="width:40px;height:36px;padding:2px;border-radius:6px;cursor:pointer;" />
            <input type="text" id="brand-primary-hex" value="${escapeHtml(settings.branding?.primaryColor || '')}" placeholder="${escapeHtml(brand.primaryColor)}" style="flex:1;" oninput="syncColorPicker(this.value, 'brand-primary-color')" />
          </div>
          <div class="hint">Buttons, links, and accent elements</div>
        </div>
        <div class="field-group">
          <label>Accent Background</label>
          <div style="display:flex; gap:0.5rem; align-items:center;">
            <input type="color" id="brand-accent-bg-color" value="${escapeHtml(settings.branding?.accentBgColor || brand.accentBgColor)}" style="width:40px;height:36px;padding:2px;border-radius:6px;cursor:pointer;" />
            <input type="text" id="brand-accent-bg-hex" value="${escapeHtml(settings.branding?.accentBgColor || '')}" placeholder="${escapeHtml(brand.accentBgColor)}" style="flex:1;" oninput="syncColorPicker(this.value, 'brand-accent-bg-color')" />
          </div>
          <div class="hint">Light highlight background</div>
        </div>
      </div>
      <div class="field-group">
        <label>Support Email</label>
        <input type="email" id="brand-support-email" placeholder="${escapeHtml(brand.supportEmail)}" value="${escapeHtml(settings.branding?.supportEmail || '')}" />
        <div class="hint">Shown in footer and email templates. Leave blank for default.</div>
      </div>
      <div style="margin-top:0.5rem;">
        <button class="btn btn-outline btn-danger" style="font-size:0.8rem;" onclick="resetBranding()">🔄 Reset to Defaults</button>
      </div>
      <!-- Live Preview -->
      <div style="margin-top:1rem; padding:1rem; background:var(--bg); border:1px solid var(--border); border-radius:8px;">
        <div style="font-size:0.8rem; color:var(--text-muted); margin-bottom:0.75rem;">Live Preview</div>
        <div id="brand-preview" style="display:flex; align-items:center; gap:0.75rem; padding:0.75rem; background:var(--bg-card); border-radius:8px;">
          <span id="preview-logo" style="font-size:1.5rem;">${settings.branding?.logoUrl ? '<img src="' + escapeHtml(settings.branding.logoUrl) + '" style="width:32px;height:32px;border-radius:4px;" />' : '\u25C9'}</span>
          <span id="preview-name" style="font-weight:700; font-size:1.1rem;">${escapeHtml(settings.branding?.productName || brand.productName)}</span>
          <span style="margin-left:auto;">
            <button id="preview-btn" style="padding:0.4rem 1rem; border-radius:6px; border:none; color:#fff; font-weight:600; font-size:0.8rem; cursor:default; background:${escapeHtml(settings.branding?.primaryColor || brand.primaryColor)};">Sample Button</button>
          </span>
        </div>
      </div>
    </div>

    <!-- Community & Support Section -->
    <div class="section">
      <div class="section-header">
        <span class="section-title">🤝 Community & Support</span>
      </div>
      <div class="source-desc">
        Get help, share feedback, and stay connected.
      </div>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.75rem;">
        <a href="${brand.socialUrl}" target="_blank" style="display:flex;align-items:center;gap:0.6rem;padding:0.85rem;background:var(--bg);border:1px solid var(--border);border-radius:8px;text-decoration:none;color:var(--text);transition:all 0.2s;" onmouseover="this.style.borderColor='var(--accent)'" onmouseout="this.style.borderColor='var(--border)'">
          <span style="font-size:1.2rem;">𝕏</span>
          <div>
            <div style="font-weight:600;font-size:0.85rem;">Follow ${escapeHtml(brand.socialHandle)}</div>
            <div style="font-size:0.75rem;color:var(--text-muted);">SEO tips & product updates</div>
          </div>
        </a>
        <a href="${brand.docsUrl}" target="_blank" style="display:flex;align-items:center;gap:0.6rem;padding:0.85rem;background:var(--bg);border:1px solid var(--border);border-radius:8px;text-decoration:none;color:var(--text);transition:all 0.2s;" onmouseover="this.style.borderColor='var(--accent)'" onmouseout="this.style.borderColor='var(--border)'">
          <span style="font-size:1.2rem;">📚</span>
          <div>
            <div style="font-weight:600;font-size:0.85rem;">Documentation</div>
            <div style="font-size:0.75rem;color:var(--text-muted);">Guides & API reference</div>
          </div>
        </a>
        <a href="mailto:${brand.supportEmail}" style="display:flex;align-items:center;gap:0.6rem;padding:0.85rem;background:var(--bg);border:1px solid var(--border);border-radius:8px;text-decoration:none;color:var(--text);transition:all 0.2s;" onmouseover="this.style.borderColor='var(--accent)'" onmouseout="this.style.borderColor='var(--border)'">
          <span style="font-size:1.2rem;">📧</span>
          <div>
            <div style="font-weight:600;font-size:0.85rem;">Email Support</div>
            <div style="font-size:0.75rem;color:var(--text-muted);">${escapeHtml(brand.supportEmail)}</div>
          </div>
        </a>
        <a href="mailto:${brand.feedbackEmail}?subject=${encodeURIComponent(brand.productName + ' Feedback')}" style="display:flex;align-items:center;gap:0.6rem;padding:0.85rem;background:var(--bg);border:1px solid var(--border);border-radius:8px;text-decoration:none;color:var(--text);transition:all 0.2s;" onmouseover="this.style.borderColor='var(--accent)'" onmouseout="this.style.borderColor='var(--border)'">
          <span style="font-size:1.2rem;">💬</span>
          <div>
            <div style="font-weight:600;font-size:0.85rem;">Send Feedback</div>
            <div style="font-size:0.75rem;color:var(--text-muted);">We read every message</div>
          </div>
        </a>
      </div>
    </div>

    <!-- Save Actions -->
    <div style="display:flex; justify-content:space-between; align-items:center; margin-top:0.5rem;">
      <a href="${workerUrl}/my${siteUrl ? '?site=' + encodeURIComponent(siteUrl) : ''}" class="btn btn-outline">← Back to Cockpit</a>
      <button class="btn btn-primary" id="save-btn" onclick="saveSettings()">💾 Save Settings</button>
    </div>
  </div>

  <div class="toast" id="toast">Settings saved!</div>

  <script>
    async function saveSettings() {
      const btn = document.getElementById('save-btn');
      btn.disabled = true; btn.textContent = 'Saving...';
      try {
        const settings = {
          cloudflareToken: document.getElementById('cf-token').value.trim(),
          cloudflareZoneId: document.getElementById('cf-zone').value.trim(),
          aiApiKey: document.getElementById('ai-key').value.trim(),
          pageSpeedApiKey: document.getElementById('psi-key').value.trim(),
          bingApiKey: document.getElementById('bing-key').value.trim(),
          ga4PropertyId: document.getElementById('ga4-property').value.trim(),
          vercelToken: document.getElementById('vercel-token').value.trim(),
          vercelProjectId: document.getElementById('vercel-project').value.trim(),
          vercelTeamId: document.getElementById('vercel-team').value.trim(),
          netlifyToken: document.getElementById('netlify-token').value.trim(),
          netlifySiteId: document.getElementById('netlify-site').value.trim(),
          shopifyDomain: document.getElementById('shopify-domain').value.trim(),
          shopifyAccessToken: document.getElementById('shopify-token').value.trim(),
          timezone: document.getElementById('sched-tz').value,
          reportHour: parseInt(document.getElementById('sched-hour').value, 10),
          emailPrefs: {
            lifecycle: document.getElementById('pref-lifecycle').checked,
            productUpdates: document.getElementById('pref-product').checked,
            seoTips: document.getElementById('pref-seo').checked,
            creditAlerts: document.getElementById('pref-credits').checked,
          },
          branding: {
            productName: document.getElementById('brand-name').value.trim() || undefined,
            logoUrl: document.getElementById('brand-logo').value.trim() || undefined,
            primaryColor: document.getElementById('brand-primary-hex').value.trim() || undefined,
            accentBgColor: document.getElementById('brand-accent-bg-hex').value.trim() || undefined,
            supportEmail: document.getElementById('brand-support-email').value.trim() || undefined,
          }
        };
        // Strip undefined branding fields
        if (settings.branding) {
          Object.keys(settings.branding).forEach(k => { if (settings.branding[k] === undefined) delete settings.branding[k]; });
          if (Object.keys(settings.branding).length === 0) delete settings.branding;
        }
        const resp = await fetch('${workerUrl}/my/settings', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(settings)
        });
        if (!resp.ok) throw new Error('Save failed');
        const toast = document.getElementById('toast');
        toast.classList.add('show');
        setTimeout(() => toast.classList.remove('show'), 3000);
      } catch (e) {
        alert('Failed to save: ' + e.message);
      } finally {
        btn.disabled = false; btn.textContent = '💾 Save Settings';
      }
    }

    function syncColorPicker(hex, pickerId) {
      if (/^#[0-9a-fA-F]{6}$$/.test(hex)) {
        document.getElementById(pickerId).value = hex;
      }
      updateBrandPreview();
    }

    // Color picker → text input sync
    document.getElementById('brand-primary-color')?.addEventListener('input', function() {
      document.getElementById('brand-primary-hex').value = this.value;
      updateBrandPreview();
    });
    document.getElementById('brand-accent-bg-color')?.addEventListener('input', function() {
      document.getElementById('brand-accent-bg-hex').value = this.value;
    });

    // Live preview updates
    ['brand-name','brand-logo','brand-primary-hex','brand-support-email'].forEach(function(id) {
      var el = document.getElementById(id);
      if (el) el.addEventListener('input', updateBrandPreview);
    });

    function updateBrandPreview() {
      var name = document.getElementById('brand-name').value.trim() || '${escapeHtml(brand.productName)}';
      var logo = document.getElementById('brand-logo').value.trim();
      var color = document.getElementById('brand-primary-hex').value.trim() || '${escapeHtml(brand.primaryColor)}';
      document.getElementById('preview-name').textContent = name;
      document.getElementById('preview-logo').innerHTML = logo ? '<img src="' + logo + '" style="width:32px;height:32px;border-radius:4px;" />' : '\u25C9';
      document.getElementById('preview-btn').style.background = color;
    }

    function resetBranding() {
      if (!confirm('Reset all branding to platform defaults?')) return;
      document.getElementById('brand-name').value = '';
      document.getElementById('brand-logo').value = '';
      document.getElementById('brand-primary-hex').value = '';
      document.getElementById('brand-primary-color').value = '${escapeHtml(brand.primaryColor)}';
      document.getElementById('brand-accent-bg-hex').value = '';
      document.getElementById('brand-accent-bg-color').value = '${escapeHtml(brand.accentBgColor)}';
      document.getElementById('brand-support-email').value = '';
      updateBrandPreview();
    }
  </script>
</body>
</html>`;
}
