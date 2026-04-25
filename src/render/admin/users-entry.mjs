/**
 * Admin User Journey Dashboard — /admin/users
 *
 * Shows:
 *   1. All registered users with funnel stage, last activity, error count
 *   2. Recent journey events across all users (live feed)
 *   3. Funnel conversion metrics
 *   4. Platform API cost summary
 *   5. Individual user drill-down
 *
 * Extracted as a focused module per the routing architecture.
 */

import { isServiceBindingOrAdmin } from '../../workers/middleware.mjs';
import { getRecentJourneyEvents, getUserJourney } from '../../feedback/journey-tracker.mjs';
import { TTL_MS } from '../../config/ttl.mjs';
import { listAllTenants } from '@internal/cloudflare-wl-platform/tenancy';

// ── Route Handlers ────────────────────────────────────────────────────────

/**
 * GET /admin/users — Full dashboard HTML or JSON API
 * Query: ?format=json → JSON. ?user=email → individual drill-down
 */
export async function handleAdminUsers(c) {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const url = new URL(c.req.url);
  const format = url.searchParams.get('format');
  const drillUser = url.searchParams.get('user');
  const drillTenant = url.searchParams.get('tenant');
  const tenantIds = await listAllTenants(c.env).catch(() => []);

  // ── Individual user drill-down ──────────────────────────────────
  if (drillUser) {
    const scoped = await _loadTenantUserDrillDown(c.env, drillUser, drillTenant, tenantIds);
    const { journey, prospect, tenantSiteId } = scoped;
    if (format === 'json') {
      return c.json({ user: drillUser, tenantSiteId, prospect, journey });
    }
    return c.html(renderUserDrillDown(drillUser, prospect, journey, tenantSiteId));
  }

  // ── Full dashboard ──────────────────────────────────────────────
  const [tenantSnapshot, platformCosts] = await Promise.allSettled([
    _loadTenantUserSnapshot(c.env, tenantIds),
    _getPlatformCosts(c.env),
  ]);

  const snapshot =
    tenantSnapshot.status === 'fulfilled' ? tenantSnapshot.value : { prospects: [], events: [] };
  const prospects = snapshot.prospects;
  const events = snapshot.events;
  const costs = platformCosts.status === 'fulfilled' ? platformCosts.value : [];

  if (format === 'json') {
    return c.json({ tenantIds, prospects, recentEvents: events, platformCosts: costs });
  }

  return c.html(renderDashboard(prospects, events, costs, tenantIds));
}

// ── Internal Helpers ──────────────────────────────────────────────────────

async function _getPlatformCosts(env) {
  if (!env.DB) {
    return [];
  }
  try {
    const { getPlatformApiSummary } = await import('../../database/platform-api-tracker.mjs');
    return await getPlatformApiSummary(env.DB, 30);
  } catch {
    return [];
  }
}

async function _loadTenantUserSnapshot(env, tenantIds) {
  const prospects = [];
  const events = [];

  // SaaS mode data path: tenant-prefixed keys.
  for (const tenantId of tenantIds) {
    const prefix = `${tenantId}:`;
    const [prospectList, recentEvents] = await Promise.all([
      env.KV_ANALYTICS.get(`${prefix}prospects:all`, 'json').catch(() => []),
      env.KV_ANALYTICS.get(`${prefix}journey:all:recent`, 'json').catch(() => []),
    ]);

    if (Array.isArray(recentEvents)) {
      for (const evt of recentEvents) {
        events.push({ ...evt, tenantSiteId: tenantId });
      }
      if (recentEvents.length === 0) {
        events.push({
          email: 'system',
          event: 'tenant_registered',
          timestamp: new Date().toISOString(),
          ts: Date.now(),
          detail: 'No journey events recorded yet for this tenant.',
          tenantSiteId: tenantId,
        });
      }
    } else {
      events.push({
        email: 'system',
        event: 'tenant_registered',
        timestamp: new Date().toISOString(),
        ts: Date.now(),
        detail: 'Journey feed unavailable for this tenant.',
        tenantSiteId: tenantId,
      });
    }

    const emails = Array.isArray(prospectList) ? prospectList.slice(-50) : [];
    for (const email of emails) {
      try {
        const p = await env.KV_ANALYTICS.get(`${prefix}prospect:${email}`, 'json');
        if (p) {
          prospects.push({ ...p, email, tenantSiteId: tenantId });
        }
      } catch {
        // Non-fatal: skip unreadable tenant prospect records.
      }
    }
  }

  // Legacy fallback: keep old dedicated-mode keys visible when scoped keys are absent.
  if (prospects.length === 0 && events.length === 0) {
    const [prospectListRaw, recentEvents] = await Promise.all([
      env.KV_ANALYTICS.get('prospects:all', 'json').catch(() => []),
      getRecentJourneyEvents(env).catch(() => []),
    ]);
    const prospectEmails = Array.isArray(prospectListRaw) ? prospectListRaw : [];

    for (const email of prospectEmails.slice(-50)) {
      try {
        const p = await env.KV_ANALYTICS.get(`prospect:${email}`, 'json');
        if (p) {
          prospects.push({ ...p, email, tenantSiteId: 'legacy' });
        }
      } catch {
        // Non-fatal: skip unreadable legacy prospect records.
      }
    }

    if (Array.isArray(recentEvents)) {
      for (const evt of recentEvents) {
        events.push({ ...evt, tenantSiteId: 'legacy' });
      }
    }
  }

  prospects.sort((a, b) => new Date(b.lastConnectedAt) - new Date(a.lastConnectedAt));
  events.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  return { prospects, events };
}

async function _loadTenantUserDrillDown(env, email, requestedTenantId, tenantIds) {
  if (requestedTenantId) {
    const prefix = `${requestedTenantId}:`;
    const [journey, prospect] = await Promise.all([
      env.KV_ANALYTICS.get(`${prefix}journey:${email}`, 'json').catch(() => []),
      env.KV_ANALYTICS.get(`${prefix}prospect:${email}`, 'json').catch(() => null),
    ]);
    return {
      tenantSiteId: requestedTenantId,
      journey: Array.isArray(journey) ? journey : [],
      prospect,
    };
  }

  for (const tenantId of tenantIds) {
    const prefix = `${tenantId}:`;
    const [journey, prospect] = await Promise.all([
      env.KV_ANALYTICS.get(`${prefix}journey:${email}`, 'json').catch(() => []),
      env.KV_ANALYTICS.get(`${prefix}prospect:${email}`, 'json').catch(() => null),
    ]);
    if ((Array.isArray(journey) && journey.length > 0) || prospect) {
      return {
        tenantSiteId: tenantId,
        journey: Array.isArray(journey) ? journey : [],
        prospect,
      };
    }
  }

  const journey = await getUserJourney(env, email);
  const prospect = await env.KV_ANALYTICS.get(`prospect:${email}`, 'json');
  return { tenantSiteId: 'legacy', journey, prospect };
}

import { escapeHtml as _escapeHtml } from '../../utils/sanitize.mjs';

function _timeAgo(isoStr) {
  if (!isoStr) {
    return 'never';
  }
  const ms = Date.now() - new Date(isoStr).getTime();
  if (ms < TTL_MS.ONE_MINUTE) {
    return 'just now';
  }
  if (ms < TTL_MS.ONE_HOUR) {
    return Math.floor(ms / TTL_MS.ONE_MINUTE) + 'm ago';
  }
  if (ms < TTL_MS.ONE_DAY) {
    return Math.floor(ms / TTL_MS.ONE_HOUR) + 'h ago';
  }
  return Math.floor(ms / TTL_MS.ONE_DAY) + 'd ago';
}

function _eventBadge(event) {
  const colors = {
    oauth_started: '#8b5cf6',
    oauth_completed: '#10b981',
    session_created: '#10b981',
    cockpit_loaded: '#3b82f6',
    oauth_failed: '#ef4444',
    token_expired: '#ef4444',
    gsc_fetch_failed: '#ef4444',
    gsc_no_sites: '#f59e0b',
    gsc_timeout: '#f59e0b',
    cockpit_cache_hit: '#06b6d4',
    cockpit_cache_miss: '#f97316',
    auth_gate_viewed: '#6366f1',
    welcome_back_viewed: '#8b5cf6',
    loading_page_shown: '#06b6d4',
    quick_login: '#10b981',
    quick_login_failed: '#ef4444',
    session_destroyed: '#f97316',
    ai_result_viewed: '#f97316',
    settings_viewed: '#6366f1',
    billing_viewed: '#8b5cf6',
    enterprise_inquiry: '#10b981',
    disconnect: '#f97316',
    forget_me: '#f97316',
    // KV propagation lag observability
    kv_retry_success: '#10b981',
    kv_retry_failed: '#ef4444',
    // GSC connection sequence observability
    site_picker_shown: '#8b5cf6',
    gsc_data_ready: '#10b981',
    cockpit_error: '#ef4444',
  };
  const color = colors[event] || '#94a3b8';
  return `<span style="display:inline-block;padding:2px 8px;border-radius:4px;font-size:0.75rem;font-weight:600;background:${color}22;color:${color};border:1px solid ${color}44;">${_escapeHtml(event)}</span>`;
}

// ── Dashboard Renderers ──────────────────────────────────────────────────

function renderDashboard(prospects, events, costs, tenantIds) {
  const totalUsers = prospects.length;
  const firstTimeUsers = prospects.filter((p) => p.connectionCount === 1).length;
  const repeatUsers = totalUsers - firstTimeUsers;
  const totalCost = costs.reduce((s, c) => s + (c.total_cost || 0), 0);

  const userRows = prospects
    .map(
      (p) => `
    <tr>
      <td>${_escapeHtml(p.tenantSiteId || 'unknown')}</td>
      <td><a href="?user=${encodeURIComponent(p.email)}&tenant=${encodeURIComponent(p.tenantSiteId || '')}" style="color:#3b82f6;text-decoration:none;">${_escapeHtml(p.email)}</a></td>
      <td>${p.connectionCount || 1}</td>
      <td>${_timeAgo(p.firstConnectedAt)}</td>
      <td>${_timeAgo(p.lastConnectedAt)}</td>
      <td>${_escapeHtml(p.source || 'oauth')}</td>
    </tr>
  `
    )
    .join('');

  const eventRows = events
    .slice(-50)
    .reverse()
    .map(
      (e) => `
    <tr>
      <td style="white-space:nowrap;">${new Date(e.timestamp).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</td>
      <td>${_escapeHtml(e.tenantSiteId || 'unknown')}</td>
      <td>${_escapeHtml(e.email)}</td>
      <td>${_eventBadge(e.event)}</td>
      <td style="max-width:300px;overflow:hidden;text-overflow:ellipsis;">${_escapeHtml(e.detail || e.error || e.page || '')}</td>
    </tr>
  `
    )
    .join('');

  const costRows = costs
    .map(
      (c) => `
    <tr>
      <td>${_escapeHtml(c.api_type || '')}</td>
      <td>${_escapeHtml(c.provider || '')}</td>
      <td>${c.call_count || 0}</td>
      <td>$${(c.total_cost || 0).toFixed(4)}</td>
    </tr>
  `
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Admin — User Journey Dashboard</title>
  <style>
    :root { --bg:#0c0f17; --card:#151923; --border:#262d3d; --text:#e8ecf4; --muted:#94a3b8; --accent:#3b82f6; }
    * { margin:0; padding:0; box-sizing:border-box; }
    body { font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif; background:var(--bg); color:var(--text); padding:24px; -webkit-font-smoothing:antialiased; }
    h1 { font-size:1.5rem; margin-bottom:8px; }
    .subtitle { color:var(--muted); font-size:0.875rem; margin-bottom:32px; }
    .metrics { display:grid; grid-template-columns:repeat(auto-fit,minmax(180px,1fr)); gap:16px; margin-bottom:32px; }
    .metric { background:var(--card); border:1px solid var(--border); border-radius:12px; padding:20px; }
    .metric-value { font-size:2rem; font-weight:800; color:var(--accent); }
    .metric-label { font-size:0.8rem; color:var(--muted); margin-top:4px; text-transform:uppercase; letter-spacing:0.5px; }
    .section { background:var(--card); border:1px solid var(--border); border-radius:12px; padding:20px; margin-bottom:24px; }
    .section h2 { font-size:1.1rem; margin-bottom:16px; }
    table { width:100%; border-collapse:collapse; font-size:0.85rem; }
    th { text-align:left; padding:8px 12px; border-bottom:1px solid var(--border); color:var(--muted); font-weight:600; font-size:0.75rem; text-transform:uppercase; letter-spacing:0.5px; }
    td { padding:8px 12px; border-bottom:1px solid var(--border); }
    tr:hover { background:rgba(59,130,246,0.04); }
    .json-link { float:right; font-size:0.8rem; color:var(--accent); text-decoration:none; }
    .empty { color:var(--muted); font-style:italic; padding:20px; text-align:center; }
    .refresh-btn { display:inline-block; padding:6px 16px; background:var(--accent); color:#fff; border:none; border-radius:6px; font-size:0.8rem; cursor:pointer; text-decoration:none; margin-left:12px; }
  </style>
</head>
<body>
  <h1>User Journey Dashboard <a href="?format=json" class="json-link">JSON API</a> <a href="" class="refresh-btn" onclick="location.reload();return false;">Refresh</a></h1>
  <p class="subtitle">Track user sign-ups, logins, failure points, and engagement across the product funnel. Tenants: ${_escapeHtml((tenantIds || []).join(', ') || 'none')}</p>

  <div class="metrics">
    <div class="metric"><div class="metric-value">${totalUsers}</div><div class="metric-label">Total Users</div></div>
    <div class="metric"><div class="metric-value">${firstTimeUsers}</div><div class="metric-label">First-Time (1 connect)</div></div>
    <div class="metric"><div class="metric-value">${repeatUsers}</div><div class="metric-label">Repeat Users</div></div>
    <div class="metric"><div class="metric-value">$${totalCost.toFixed(2)}</div><div class="metric-label">Platform API Cost (30d)</div></div>
  </div>

  <div class="section">
    <h2>Users</h2>
    ${userRows ? `<table><thead><tr><th>Tenant</th><th>Email</th><th>Connections</th><th>First Seen</th><th>Last Active</th><th>Source</th></tr></thead><tbody>${userRows}</tbody></table>` : '<div class="empty">No users yet</div>'}
  </div>

  <div class="section">
    <h2>Recent Activity Feed</h2>
    ${eventRows ? `<table><thead><tr><th>Time</th><th>Tenant</th><th>User</th><th>Event</th><th>Detail</th></tr></thead><tbody>${eventRows}</tbody></table>` : '<div class="empty">No events recorded yet. Events will appear after users interact with /my.</div>'}
  </div>

  ${
    costs.length
      ? `
  <div class="section">
    <h2>Platform API Costs (30 days)</h2>
    <table><thead><tr><th>API Type</th><th>Provider</th><th>Calls</th><th>Cost</th></tr></thead><tbody>${costRows}</tbody></table>
  </div>`
      : ''
  }

</body>
</html>`;
}

function renderUserDrillDown(email, prospect, journey, tenantSiteId) {
  const eventRows = journey
    .slice()
    .reverse()
    .map(
      (e) => `
    <tr>
      <td style="white-space:nowrap;">${new Date(e.timestamp).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })}</td>
      <td>${_eventBadge(e.event)}</td>
      <td>${_escapeHtml(e.detail || e.error || e.page || '')}</td>
    </tr>
  `
    )
    .join('');

  const connCount = prospect?.connectionCount || 0;
  const firstSeen = prospect?.firstConnectedAt || null;
  const lastSeen = prospect?.lastConnectedAt || null;
  const firstSeenDisplay = firstSeen
    ? new Date(firstSeen).toLocaleString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      })
    : 'unknown';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>User — ${_escapeHtml(email)}</title>
  <style>
    :root { --bg:#0c0f17; --card:#151923; --border:#262d3d; --text:#e8ecf4; --muted:#94a3b8; --accent:#3b82f6; }
    * { margin:0; padding:0; box-sizing:border-box; }
    body { font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif; background:var(--bg); color:var(--text); padding:24px; }
    h1 { font-size:1.3rem; margin-bottom:4px; }
    .back { color:var(--accent); text-decoration:none; font-size:0.85rem; display:inline-block; margin-bottom:20px; }
    .meta { display:flex; gap:24px; margin-bottom:24px; color:var(--muted); font-size:0.85rem; }
    .meta span { display:flex; align-items:center; gap:6px; }
    .section { background:var(--card); border:1px solid var(--border); border-radius:12px; padding:20px; margin-bottom:24px; }
    .section h2 { font-size:1rem; margin-bottom:16px; }
    table { width:100%; border-collapse:collapse; font-size:0.85rem; }
    th { text-align:left; padding:8px 12px; border-bottom:1px solid var(--border); color:var(--muted); font-weight:600; font-size:0.75rem; text-transform:uppercase; }
    td { padding:8px 12px; border-bottom:1px solid var(--border); }
    .json-link { float:right; font-size:0.8rem; color:var(--accent); text-decoration:none; }
    .empty { color:var(--muted); font-style:italic; padding:20px; text-align:center; }
  </style>
</head>
<body>
  <a href="/admin/users" class="back">&larr; Back to all users</a>
  <h1>${_escapeHtml(email)} <a href="?user=${encodeURIComponent(email)}&format=json" class="json-link">JSON</a></h1>
  <div class="meta">
    <span><strong>Tenant:</strong> ${_escapeHtml(tenantSiteId || 'unknown')}</span>
    <span><strong>Connections:</strong> ${connCount}</span>
    <span><strong>First seen:</strong> <span title="${_escapeHtml(firstSeen || '')}">${_escapeHtml(firstSeenDisplay)}</span></span>
    <span><strong>Last active:</strong> ${_timeAgo(lastSeen)}</span>
  </div>

  <div class="section">
    <h2>Journey Timeline (${journey.length} events)</h2>
    ${eventRows ? `<table><thead><tr><th>Time</th><th>Event</th><th>Detail</th></tr></thead><tbody>${eventRows}</tbody></table>` : '<div class="empty">No journey events recorded for this user.</div>'}
  </div>
</body>
</html>`;
}
