/**
 * User Pages — misc user-facing HTML pages
 *
 * - serveSitePickerPage: multi-site picker when user has several GSC properties
 * - handleEnterpriseInquiry: POST /my/enterprise
 */

import { escapeHtml } from '../../utils/sanitize.mjs';
import { APP_BRAND_DEFAULTS as PLATFORM_DEFAULTS } from '../../config/app-brand.mjs';
import { TTL } from '../../config/ttl.mjs';
import { createLogger } from '../../platform/logger.mjs';
import { SERVICE_NAMES } from '../../config/service-names.mjs';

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
  const siteCount = sites.length;

  const siteRows = sites
    .map((s) => {
      const domain = s.siteUrl.replace(/^(sc-domain:|https?:\/\/)/, '').replace(/\/$/, '');
      const icon = s.siteUrl.startsWith('sc-domain:') ? '🌐' : '🔗';
      const isSelected = selectedSiteUrl && s.siteUrl === selectedSiteUrl;
      const href = `${workerUrl}/my?site=${encodeURIComponent(s.siteUrl)}`;
      const siteId = btoa(s.siteUrl).replace(/[^a-zA-Z0-9]/g, '');
      return `<a href="${href}" class="pf-row${isSelected ? ' pf-row--current' : ''}" data-site-id="${siteId}">
        <div class="pf-cell pf-cell--site">
          <span class="pf-icon">${icon}</span>
          <div>
            <div class="pf-domain">${escapeHtml(domain)}${isSelected ? ' <span class="pf-pill">Current</span>' : ''}</div>
            <div class="pf-perm">${escapeHtml(s.permissionLevel)}</div>
          </div>
        </div>
        <div class="pf-cell pf-cell--health" id="health-${siteId}"><span class="pf-loading"></span></div>
        <div class="pf-cell pf-cell--issues" id="issues-${siteId}"><span class="pf-loading"></span></div>
        <div class="pf-cell pf-cell--fixed" id="fixed-${siteId}"><span class="pf-loading"></span></div>
        <div class="pf-cell pf-cell--trend" id="trend-${siteId}"><span class="pf-loading"></span></div>
      </a>`;
    })
    .join('');

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Portfolio — ${escapeHtml(brand.productName)}</title>
  <style>
    *{margin:0;padding:0;box-sizing:border-box}
    body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#0f172a;color:#e2e8f0;min-height:100vh;padding:2rem 1rem}
    .pf-wrap{max-width:820px;margin:0 auto}
    .pf-header{display:flex;align-items:center;justify-content:space-between;margin-bottom:1.5rem;flex-wrap:wrap;gap:0.75rem}
    .pf-header h1{font-size:1.3rem;color:#f8fafc}
    .pf-header .pf-count{color:#94a3b8;font-size:0.9rem;font-weight:400;margin-left:0.5rem}
    .pf-add{display:inline-flex;align-items:center;gap:0.4rem;padding:0.5rem 1rem;background:#3b82f6;color:#fff;border:none;border-radius:8px;font-size:0.85rem;font-weight:600;cursor:pointer;text-decoration:none;transition:background 0.2s}
    .pf-add:hover{background:#2563eb}

    .pf-table-head{display:grid;grid-template-columns:1fr 70px 70px 70px 56px;gap:0.5rem;padding:0 1rem 0.5rem;color:#64748b;font-size:0.75rem;font-weight:600;text-transform:uppercase;letter-spacing:0.04em}
    .pf-row{display:grid;grid-template-columns:1fr 70px 70px 70px 56px;gap:0.5rem;align-items:center;padding:0.85rem 1rem;background:#1e293b;border-radius:10px;margin-bottom:0.5rem;text-decoration:none;color:#e2e8f0;border:1px solid transparent;transition:all 0.2s}
    .pf-row:hover{background:#334155;border-color:#3b82f6;transform:translateX(3px)}
    .pf-row--current{border-color:#22c55e;box-shadow:0 0 0 1px rgba(34,197,94,0.3) inset}

    .pf-cell{font-size:0.9rem;text-align:center}
    .pf-cell--site{display:flex;align-items:center;gap:0.75rem;text-align:left}
    .pf-icon{font-size:1.3rem;flex-shrink:0}
    .pf-domain{font-weight:600;font-size:0.95rem}
    .pf-perm{font-size:0.75rem;color:#94a3b8;text-transform:capitalize}
    .pf-pill{display:inline-block;margin-left:0.4rem;padding:0.1rem 0.4rem;border-radius:999px;font-size:0.65rem;background:rgba(34,197,94,0.2);color:#86efac;vertical-align:middle}

    .pf-health{display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;border-radius:50%;font-weight:700;font-size:0.82rem}
    .pf-health--good{background:rgba(34,197,94,0.15);color:#4ade80}
    .pf-health--warn{background:rgba(234,179,8,0.15);color:#facc15}
    .pf-health--bad{background:rgba(239,68,68,0.15);color:#f87171}
    .pf-issues-num{font-weight:600}
    .pf-trend-arrow{font-size:1.1rem}

    .pf-loading{display:inline-block;width:18px;height:18px;border:2px solid #334155;border-top-color:#64748b;border-radius:50%;animation:spin 0.8s linear infinite}
    @keyframes spin{to{transform:rotate(360deg)}}

    .pf-footer{margin-top:1.5rem;padding:1rem;background:#1e293b;border-radius:10px;text-align:center}
    .pf-footer-text{color:#94a3b8;font-size:0.85rem}
    .pf-footer-text strong{color:#e2e8f0}

    @media(max-width:600px){
      .pf-table-head,.pf-row{grid-template-columns:1fr 56px 56px}
      .pf-cell--fixed,.pf-cell--trend,.pf-col--fixed,.pf-col--trend{display:none}
    }
  </style>
</head>
<body>
  <div class="pf-wrap">
    <div class="pf-header">
      <h1>📊 Portfolio<span class="pf-count">${siteCount} site${siteCount !== 1 ? 's' : ''}</span></h1>
      <a href="${workerUrl}/my/connect" class="pf-add">+ Add Site</a>
    </div>
    <div class="pf-table-head">
      <div>Site</div>
      <div style="text-align:center">Health</div>
      <div style="text-align:center">Issues</div>
      <div class="pf-col--fixed" style="text-align:center">Fixed</div>
      <div class="pf-col--trend" style="text-align:center">Trend</div>
    </div>
    ${siteRows}
    <div class="pf-footer">
      <div class="pf-footer-text">Select a site to open its dashboard. <strong>Batch actions coming soon.</strong></div>
    </div>
  </div>
  <script>
    (function(){
      var sites = ${JSON.stringify(sites.map((s) => ({ url: s.siteUrl, id: btoa(s.siteUrl).replace(/[^a-zA-Z0-9]/g, '') })))};
      var base = ${JSON.stringify(workerUrl)};
      sites.forEach(function(s){
        fetch(base + '/api/v1/site-summary?site=' + encodeURIComponent(s.url), { credentials: 'include' })
          .then(function(r){ return r.ok ? r.json() : null; })
          .then(function(d){
            if(!d) { setDash(s.id); return; }
            var h = d.healthScore;
            var hEl = document.getElementById('health-' + s.id);
            if(hEl && h != null){
              var cls = h >= 70 ? 'good' : h >= 40 ? 'warn' : 'bad';
              hEl.innerHTML = '<span class="pf-health pf-health--' + cls + '">' + Math.round(h) + '</span>';
            } else if(hEl){ hEl.innerHTML = '—'; }
            var iEl = document.getElementById('issues-' + s.id);
            if(iEl) iEl.innerHTML = d.issueCount != null ? '<span class="pf-issues-num">' + d.issueCount + '</span>' : '—';
            var fEl = document.getElementById('fixed-' + s.id);
            if(fEl) fEl.innerHTML = d.fixedCount != null ? d.fixedCount : '—';
            var tEl = document.getElementById('trend-' + s.id);
            if(tEl && d.trend) tEl.innerHTML = '<span class="pf-trend-arrow">' + ({up:'↑',flat:'→',down:'↓'}[d.trend]||'—') + '</span>';
            else if(tEl) tEl.innerHTML = '—';
          })
          .catch(function(){ setDash(s.id); });
      });
      function setDash(id){
        ['health','issues','fixed','trend'].forEach(function(k){
          var el = document.getElementById(k + '-' + id);
          if(el) el.innerHTML = '—';
        });
      }
    })();
  </script>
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
    } catch {} /* silent: KV read failure — proceed with empty array */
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
