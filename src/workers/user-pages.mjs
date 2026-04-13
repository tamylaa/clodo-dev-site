/**
 * User Pages — misc user-facing HTML pages
 *
 * - serveSitePickerPage: multi-site picker when user has several GSC properties
 * - handleEnterpriseInquiry: POST /my/enterprise
 */

import { escapeHtml } from '../utils/sanitize.mjs';
import { APP_BRAND_DEFAULTS as PLATFORM_DEFAULTS } from '../config/app-brand.mjs';
import { TTL } from '../config/ttl.mjs';
import { createLogger } from '../platform/logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'user-pages' });

// ─── Site Picker ─────────────────────────────────────────────────────────────

export function serveSitePickerPage(
  request,
  env,
  sites,
  brand = PLATFORM_DEFAULTS,
  selectedSiteUrl = ''
) {
  const workerUrl = new URL(request.url).origin;
  const siteCards = sites
    .map((s) => {
      const domain = s.siteUrl.replace(/^(sc-domain:|https?:\/\/)/, '').replace(/\/$/, '');
      const icon = s.siteUrl.startsWith('sc-domain:') ? '🌐' : '🔗';
      const isSelected = selectedSiteUrl && s.siteUrl === selectedSiteUrl;
      return `<a href="${workerUrl}/my?site=${encodeURIComponent(s.siteUrl)}" class="site-card${isSelected ? ' site-card-selected' : ''}">
      <span class="site-icon">${icon}</span>
      <div>
        <div class="site-domain">${escapeHtml(domain)}${isSelected ? ' <span class="site-active-pill">Current</span>' : ''}</div>
        <div class="site-type">${escapeHtml(s.permissionLevel)}</div>
      </div>
    </a>`;
    })
    .join('');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Select Site — ${escapeHtml(brand.productName)}</title>
  <style>
    * { margin:0; padding:0; box-sizing:border-box; }
    body { font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif; background:#0f172a; color:#e2e8f0; min-height:100vh; display:flex; align-items:center; justify-content:center; }
    .card { background:#1e293b; border-radius:16px; padding:2.5rem; max-width:500px; width:90%; box-shadow:0 25px 50px rgba(0,0,0,0.5); }
    h1 { font-size:1.3rem; margin-bottom:0.5rem; color:#f8fafc; text-align:center; }
    p { color:#94a3b8; margin-bottom:1.5rem; text-align:center; font-size:0.95rem; }
    .site-card { display:flex; align-items:center; gap:1rem; padding:1rem 1.25rem; background:#334155; border-radius:10px; margin-bottom:0.75rem; text-decoration:none; color:#e2e8f0; transition:all 0.2s; border:1px solid transparent; }
    .site-card:hover { background:#475569; border-color:#3b82f6; transform:translateX(4px); }
    .site-card-selected { border-color:#22c55e; box-shadow:0 0 0 1px rgba(34,197,94,0.35) inset; }
    .site-icon { font-size:1.5rem; }
    .site-domain { font-weight:600; font-size:1rem; }
    .site-active-pill { display:inline-block; margin-left:0.5rem; padding:0.1rem 0.45rem; border-radius:999px; font-size:0.68rem; background:rgba(34,197,94,0.2); color:#86efac; vertical-align:middle; }
    .site-type { font-size:0.8rem; color:#94a3b8; margin-top:2px; text-transform:capitalize; }
  </style>
</head>
<body>
  <div class="card">
    <h1>📊 Select a Site</h1>
    <p>Choose which property to analyze:</p>
    ${siteCards}
  </div>
</body>
</html>`;
  return new Response(html, {
    headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-cache' },
  });
}

// ─── Enterprise Inquiry ──────────────────────────────────────────────────────

export async function handleEnterpriseInquiry(request, env, tenant) {
  try {
    let body;
    try {
      body = await request.json();
    } catch {
      return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    const { name, email, phone, company, countryCode } = body;

    if (!name || !email || !phone) {
      return new Response(JSON.stringify({ error: 'Missing required fields' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Store inquiry in KV
    const inquiryId = Date.now().toString(36) + Math.random().toString(36).substring(2, 6);
    const inquiry = {
      id: inquiryId,
      name,
      email,
      phone: `${countryCode || ''} ${phone}`,
      company: company || '',
      submittedAt: new Date().toISOString(),
      status: 'new',
    };

    // Append to inquiry list
    let inquiries = [];
    try {
      const existing = await env.KV_ANALYTICS.get('enterprise-inquiries', 'json');
      if (Array.isArray(existing)) {
        inquiries = existing;
      }
    } catch { } /* silent: KV read failure — proceed with empty array */
    inquiries.unshift(inquiry);

    await env.KV_ANALYTICS.put('enterprise-inquiries', JSON.stringify(inquiries.slice(0, 500)));

    // Also store individually for easy lookup
    await env.KV_ANALYTICS.put(`enterprise-inquiry:${inquiryId}`, JSON.stringify(inquiry), {
      expirationTtl: TTL.OAUTH_TOKEN,
    });

    logger.info('enterprise_inquiry_received', { inquiryId });

    return new Response(JSON.stringify({ success: true, id: inquiryId }), {
      headers: { 'Content-Type': 'application/json' },
    });
  } catch (error) {
    logger.error('enterprise_inquiry_failed', { message: error?.message || 'inquiry failed' });
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
