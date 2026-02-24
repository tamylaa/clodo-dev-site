/**
 * Error Dashboard — Admin error viewer & management
 *
 * Provides HTML dashboard and JSON API for viewing errors
 * logged by the error-monitor module. Extracted from the main
 * router to keep index-notification.mjs routing-only.
 */

import { getRecentErrors, clearOldErrorLogs } from '../monitoring/error-monitor.mjs';
import { verifyAdminToken } from './middleware.mjs';

// ── Route Handlers ────────────────────────────────────────────────────────

/**
 * GET /admin/errors — HTML dashboard or JSON API
 * Query params: ?format=json  → JSON response
 *               ?limit=50     → number of errors (default 50)
 */
export async function handleGetErrors(c) {
  const token = c.req.raw.headers.get('Authorization');
  if (!token || !verifyAdminToken(token, c.env)) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const url = new URL(c.req.url);
  const format = url.searchParams.get('format');
  const limit = parseInt(url.searchParams.get('limit') || '50', 10);
  const errors = await getRecentErrors(c.env, limit);

  if (format === 'json') {
    return c.json({ errors, count: errors.length });
  }

  return c.html(renderErrorDashboard(errors));
}

/**
 * POST /admin/errors/clear — Purge old error logs
 * Query params: ?days=7 — delete logs older than N days (default 7)
 */
export async function handleClearErrors(c) {
  const token = c.req.raw.headers.get('Authorization');
  if (!token || !verifyAdminToken(token, c.env)) {
    return c.json({ error: 'Unauthorized' }, 401);
  }

  const daysOld = parseInt(new URL(c.req.url).searchParams.get('days') || '7', 10);
  const deleted = await clearOldErrorLogs(c.env, daysOld);
  return c.json({ deleted, message: `Cleared ${deleted} error logs older than ${daysOld} days` });
}

// ── HTML Renderer ─────────────────────────────────────────────────────────

function renderErrorDashboard(errors) {
  const esc = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const severityColor = { critical: '#e74c3c', high: '#e67e22', medium: '#f39c12', low: '#95a5a6' };

  const rows = errors.map((e) => `
    <tr class="severity-${esc(e.severity)}">
      <td><span class="badge" style="background:${severityColor[e.severity] || '#999'}">${esc(e.severity)}</span></td>
      <td class="ts">${esc(e.timestamp)}</td>
      <td>${esc(e.context)}</td>
      <td class="msg">${esc(e.message)}</td>
      <td class="mono">${esc(e.requestId)}</td>
      <td>${esc(e.userId)}</td>
    </tr>`).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Error Dashboard — Visibility Analytics</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#0f172a;color:#e2e8f0;padding:24px}
h1{font-size:24px;margin-bottom:4px;color:#f8fafc}
.subtitle{color:#94a3b8;margin-bottom:24px;font-size:14px}
.toolbar{display:flex;gap:12px;margin-bottom:20px;align-items:center}
.toolbar a,.toolbar button{background:#1e293b;color:#94a3b8;border:1px solid #334155;padding:8px 16px;border-radius:6px;text-decoration:none;font-size:13px;cursor:pointer;transition:all .15s}
.toolbar a:hover,.toolbar button:hover{background:#334155;color:#f8fafc}
.toolbar .danger{border-color:#7f1d1d;color:#fca5a5}
.toolbar .danger:hover{background:#7f1d1d}
.count{color:#64748b;font-size:13px;margin-left:auto}
table{width:100%;border-collapse:collapse;font-size:13px}
th{text-align:left;padding:10px 12px;background:#1e293b;color:#94a3b8;font-weight:600;border-bottom:2px solid #334155;position:sticky;top:0}
td{padding:10px 12px;border-bottom:1px solid #1e293b;vertical-align:top;max-width:400px;word-break:break-word}
tr:hover{background:#1e293b}
.badge{display:inline-block;padding:2px 8px;border-radius:4px;font-size:11px;font-weight:700;text-transform:uppercase;color:#fff}
.mono{font-family:'SF Mono',Monaco,Consolas,monospace;font-size:11px;color:#64748b}
.ts{white-space:nowrap;color:#64748b;font-size:12px}
.msg{color:#fbbf24}
.empty{text-align:center;padding:60px;color:#475569;font-size:16px}
.severity-critical td{border-left:3px solid #e74c3c}
.severity-high td{border-left:3px solid #e67e22}
</style>
</head>
<body>
<h1>Error Dashboard</h1>
<p class="subtitle">Visibility Analytics — Production Errors</p>
<div class="toolbar">
  <a href="/admin/errors?format=json">JSON API</a>
  <a href="/admin/errors?limit=100">Last 100</a>
  <button class="danger" onclick="if(confirm('Clear errors older than 7 days?'))fetch('/admin/errors/clear',{method:'POST',headers:{'Authorization':document.querySelector('[data-token]')?.dataset.token||prompt('Admin token:')}}).then(r=>r.json()).then(d=>{alert(d.message);location.reload()})">Clear Old</button>
  <span class="count">${errors.length} error${errors.length === 1 ? '' : 's'}</span>
</div>
${errors.length === 0 ? '<div class="empty">No errors recorded. System healthy.</div>' : `
<table>
<thead><tr><th>Severity</th><th>Time</th><th>Context</th><th>Message</th><th>Request ID</th><th>User</th></tr></thead>
<tbody>${rows}</tbody>
</table>`}
</body>
</html>`;
}
