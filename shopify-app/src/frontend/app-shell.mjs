/**
 * Shopify embedded app frontend — server-rendered HTML + App Bridge v4.
 *
 * App Bridge auto-initializes when loaded inside Shopify admin iframe.
 * Session tokens obtained via shopify.idToken() for API authentication.
 * Polaris-inspired CSS (no React dependency — pure HTML/CSS/JS).
 */

import { APP_NAME, PAGINATION, UI } from '../config/constants.mjs';

/**
 * Render the full embedded app HTML shell.
 * @param {string} shop – e.g. "my-store.myshopify.com"
 * @param {{ SHOPIFY_API_KEY: string }} env
 */
export function renderAppShell(shop, env) {
  const apiKey = env.SHOPIFY_API_KEY;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="shopify-api-key" content="${apiKey}">
  <title>${APP_NAME}</title>
  <script src="https://cdn.shopify.com/shopifycloud/app-bridge.js"></script>
  <style>${appStyles()}</style>
</head>
<body>
  <div id="app" class="app-container">
    <nav class="app-nav">
      <button class="nav-btn active" data-page="dashboard">Dashboard</button>
      <button class="nav-btn" data-page="products">Products</button>
      <button class="nav-btn" data-page="audit">SEO Audit</button>
      <button class="nav-btn" data-page="pagespeed">PageSpeed</button>
      <button class="nav-btn" data-page="ai-chat">AI Chat</button>
      <button class="nav-btn" data-page="rewrites">Rewrites</button>
      <button class="nav-btn" data-page="schema">Schema</button>
      <button class="nav-btn" data-page="improvements">History</button>
      <button class="nav-btn" data-page="settings">Settings</button>
    </nav>
    <main id="page-content" class="page-content">
      <div class="loading-state">
        <div class="spinner"></div>
        <p>Loading analytics...</p>
      </div>
    </main>
  </div>
  <script>${appScript(shop)}</script>
</body>
</html>`;
}

/* ─── CSS ─────────────────────────────────────────────────── */

function appStyles() {
  return `
    * { box-sizing: border-box; margin: 0; padding: 0; }

    :root {
      --p-color-bg:           #f6f6f7;
      --p-color-bg-surface:   #ffffff;
      --p-color-text:         #202223;
      --p-color-text-subdued: #6d7175;
      --p-color-primary:      #008060;
      --p-color-primary-dark: #006e52;
      --p-color-success:      #008060;
      --p-color-warning:      #b98900;
      --p-color-critical:     #d72c0d;
      --p-color-border:       #e1e3e5;
      --p-space-2:  0.5rem;
      --p-space-3:  0.75rem;
      --p-space-4:  1rem;
      --p-space-5:  1.25rem;
      --p-space-6:  1.5rem;
      --p-shadow-md: 0 1px 3px rgba(0,0,0,0.08), 0 1px 2px rgba(0,0,0,0.06);
      --p-radius:   0.5rem;
      --p-font:     -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    }

    body {
      font-family: var(--p-font);
      background: var(--p-color-bg);
      color: var(--p-color-text);
      line-height: 1.5;
    }

    .app-container {
      max-width: 1000px;
      margin: 0 auto;
      padding: var(--p-space-4);
    }

    /* Navigation */
    .app-nav {
      display: flex;
      gap: var(--p-space-2);
      margin-bottom: var(--p-space-5);
      border-bottom: 1px solid var(--p-color-border);
      padding-bottom: var(--p-space-3);
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
    }
    .nav-btn {
      padding: var(--p-space-2) var(--p-space-4);
      border: none;
      background: none;
      font-size: 0.875rem;
      font-weight: 500;
      color: var(--p-color-text-subdued);
      cursor: pointer;
      border-radius: var(--p-radius);
      transition: all 0.15s;
      white-space: nowrap;
    }
    .nav-btn:hover { background: var(--p-color-bg); }
    .nav-btn.active {
      color: var(--p-color-primary);
      background: #f1f8f5;
    }

    /* Cards */
    .card {
      background: var(--p-color-bg-surface);
      border: 1px solid var(--p-color-border);
      border-radius: var(--p-radius);
      padding: var(--p-space-5);
      margin-bottom: var(--p-space-4);
      box-shadow: var(--p-shadow-md);
    }
    .card-title {
      font-size: 0.8125rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--p-color-text-subdued);
      margin-bottom: var(--p-space-3);
    }

    /* Health score */
    .health-score {
      display: flex;
      align-items: center;
      gap: var(--p-space-5);
    }
    .score-circle {
      width: 80px; height: 80px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 1.75rem;
      font-weight: 700;
      color: white;
    }
    .grade-A { background: var(--p-color-success); }
    .grade-B { background: #47a86c; }
    .grade-C { background: var(--p-color-warning); }
    .grade-D { background: #e67e22; }
    .grade-F { background: var(--p-color-critical); }

    /* Opportunities list */
    .opp-list { list-style: none; }
    .opp-item {
      padding: var(--p-space-3) 0;
      border-bottom: 1px solid var(--p-color-border);
      display: flex;
      align-items: flex-start;
      gap: var(--p-space-3);
    }
    .opp-item:last-child { border-bottom: none; }
    .opp-badge {
      font-size: 0.6875rem;
      font-weight: 600;
      padding: 2px 8px;
      border-radius: 10px;
      white-space: nowrap;
    }
    .priority-high { background: #fce4e4; color: var(--p-color-critical); }
    .priority-medium { background: #fef3cd; color: var(--p-color-warning); }
    .priority-low { background: #e8f5e9; color: var(--p-color-success); }

    /* Product table */
    .product-table {
      width: 100%; border-collapse: collapse; font-size: 0.875rem;
    }
    .product-table th {
      text-align: left; padding: var(--p-space-3);
      border-bottom: 2px solid var(--p-color-border);
      font-weight: 600; font-size: 0.8125rem;
      color: var(--p-color-text-subdued);
    }
    .product-table td {
      padding: var(--p-space-3);
      border-bottom: 1px solid var(--p-color-border);
    }
    .score-bar {
      height: 6px; border-radius: 3px; background: #e1e3e5;
      overflow: hidden; width: 60px; display: inline-block; vertical-align: middle;
    }
    .score-fill { height: 100%; border-radius: 3px; }

    /* Settings form */
    .form-group { margin-bottom: var(--p-space-4); }
    .form-label {
      display: block; font-size: 0.875rem; font-weight: 500;
      margin-bottom: var(--p-space-2);
    }
    .form-input, .form-select {
      width: 100%; padding: var(--p-space-2) var(--p-space-3);
      border: 1px solid var(--p-color-border); border-radius: var(--p-radius);
      font-size: 0.875rem; font-family: var(--p-font);
    }
    .form-toggle {
      display: flex; align-items: center; gap: var(--p-space-3);
      cursor: pointer;
    }

    /* Buttons */
    .btn {
      padding: var(--p-space-2) var(--p-space-4);
      border: none; border-radius: var(--p-radius);
      font-size: 0.875rem; font-weight: 500;
      cursor: pointer; transition: all 0.15s;
    }
    .btn-primary {
      background: var(--p-color-primary); color: white;
    }
    .btn-primary:hover { background: var(--p-color-primary-dark); }
    .btn-outline {
      background: transparent; border: 1px solid var(--p-color-border);
      color: var(--p-color-text);
    }

    /* Loading */
    .loading-state { text-align: center; padding: 3rem; color: var(--p-color-text-subdued); }
    .spinner {
      width: 32px; height: 32px; margin: 0 auto var(--p-space-3);
      border: 3px solid var(--p-color-border);
      border-top-color: var(--p-color-primary);
      border-radius: 50%;
      animation: spin 0.8s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }

    /* Empty state */
    .empty-state {
      text-align: center; padding: 2rem; color: var(--p-color-text-subdued);
    }
    .empty-state svg { margin-bottom: var(--p-space-3); }

    /* Grid */
    .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: var(--p-space-4); }
    @media (max-width: 640px) { .grid-2 { grid-template-columns: 1fr; } }

    /* Trend grid */
    .trend-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
      gap: var(--p-space-3);
    }

    /* Upgrade prompt */
    .upgrade-card {
      text-align: center;
      padding: 2.5rem;
      background: linear-gradient(135deg, #f6f6f7 0%, #f1f8f5 100%);
    }

    /* Trial banner */
    .trial-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: var(--p-space-3) var(--p-space-4);
      border-radius: var(--p-radius);
      margin-bottom: var(--p-space-4);
      font-size: 0.875rem;
      line-height: 1.4;
    }
    .trial-banner-info {
      background: linear-gradient(135deg, #eef6ff 0%, #f0f4ff 100%);
      border: 1px solid #c4d7f2;
      color: #1a3a5c;
    }
    .trial-banner-warning {
      background: linear-gradient(135deg, #fef8e8 0%, #fef3d3 100%);
      border: 1px solid #e8c96b;
      color: #6b5200;
    }
    .trial-banner-urgent {
      background: linear-gradient(135deg, #fef0f0 0%, #fde8e8 100%);
      border: 1px solid #f0a0a0;
      color: #8b1a1a;
    }
    .trial-banner .trial-text { flex: 1; }
    .trial-banner .trial-text strong { font-weight: 600; }
    .trial-banner .trial-cta {
      margin-left: var(--p-space-3);
      white-space: nowrap;
    }

    /* Review prompt banner */
    .review-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: var(--p-space-3) var(--p-space-4);
      border-radius: var(--p-radius);
      margin-bottom: var(--p-space-4);
      background: linear-gradient(135deg, #f1f8f5 0%, #e8f5e9 100%);
      border: 1px solid #a5d6a7;
      font-size: 0.875rem;
    }
    .review-banner .review-text { flex: 1; color: #1b5e20; }
    .review-banner .review-actions { display: flex; gap: var(--p-space-2); margin-left: var(--p-space-3); }
    .review-banner .btn-review {
      background: var(--p-color-primary); color: #fff;
      border: none; padding: 0.375rem 0.75rem; border-radius: 4px;
      cursor: pointer; font-size: 0.8125rem; font-weight: 500;
    }
    .review-banner .btn-dismiss-review {
      background: transparent; color: var(--p-color-text-subdued);
      border: 1px solid var(--p-color-border); padding: 0.375rem 0.75rem;
      border-radius: 4px; cursor: pointer; font-size: 0.8125rem;
    }

    /* Guarantee badge */
    .guarantee-badge {
      display: inline-flex;
      align-items: center;
      gap: 0.375rem;
      padding: 0.25rem 0.625rem;
      background: #f0faf5;
      border: 1px solid #c8e6c9;
      border-radius: 12px;
      font-size: 0.75rem;
      color: #2e7d32;
      font-weight: 500;
    }

    /* Pagination */
    .pagination {
      display: flex; justify-content: center;
      gap: var(--p-space-2); margin-top: var(--p-space-4);
    }

    /* AI Chat */
    .chat-container {
      display: flex; flex-direction: column; height: 500px;
    }
    .chat-messages {
      flex: 1; overflow-y: auto; padding: var(--p-space-3);
      border: 1px solid var(--p-color-border); border-radius: var(--p-radius);
      margin-bottom: var(--p-space-3); background: var(--p-color-bg);
    }
    .chat-msg { margin-bottom: var(--p-space-3); }
    .chat-msg.user { text-align: right; }
    .chat-msg .msg-bubble {
      display: inline-block; padding: var(--p-space-2) var(--p-space-3);
      border-radius: 12px; max-width: 80%; text-align: left;
      font-size: 0.875rem; line-height: 1.5;
    }
    .chat-msg.user .msg-bubble {
      background: var(--p-color-primary); color: white;
    }
    .chat-msg.ai .msg-bubble {
      background: var(--p-color-bg-surface); border: 1px solid var(--p-color-border);
    }
    .chat-input-row {
      display: flex; gap: var(--p-space-2);
    }
    .chat-input {
      flex: 1; padding: var(--p-space-2) var(--p-space-3);
      border: 1px solid var(--p-color-border); border-radius: var(--p-radius);
      font-size: 0.875rem; font-family: var(--p-font);
    }

    /* Audit results */
    .audit-grid {
      display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
      gap: var(--p-space-3);
    }
    .audit-page-card {
      border: 1px solid var(--p-color-border); border-radius: var(--p-radius);
      padding: var(--p-space-3); background: var(--p-color-bg-surface);
    }
    .audit-page-card h4 {
      font-size: 0.8125rem; margin-bottom: var(--p-space-2);
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .issue-tag {
      display: inline-block; font-size: 0.6875rem; padding: 2px 6px;
      border-radius: 4px; margin: 2px; font-weight: 500;
    }
    .issue-critical { background: #fce4e4; color: var(--p-color-critical); }
    .issue-warning { background: #fef3cd; color: var(--p-color-warning); }
    .issue-info { background: #e8f5e9; color: var(--p-color-success); }

    /* PageSpeed */
    .cwv-grid {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
      gap: var(--p-space-3); margin-top: var(--p-space-3);
    }
    .cwv-metric {
      text-align: center; padding: var(--p-space-3);
      border-radius: var(--p-radius); background: var(--p-color-bg);
    }
    .cwv-value { font-size: 1.5rem; font-weight: 700; }
    .cwv-label { font-size: 0.75rem; color: var(--p-color-text-subdued); margin-top: 4px; }

    /* Rewrites */
    .rewrite-card {
      border: 1px solid var(--p-color-border); border-radius: var(--p-radius);
      padding: var(--p-space-4); margin-bottom: var(--p-space-3);
    }
    .rewrite-diff { display: grid; grid-template-columns: 1fr 1fr; gap: var(--p-space-3); margin: var(--p-space-3) 0; }
    .diff-before, .diff-after {
      padding: var(--p-space-2); border-radius: var(--p-radius); font-size: 0.8125rem;
    }
    .diff-before { background: #fce4e4; }
    .diff-after { background: #e8f5e9; }
    .rewrite-actions { display: flex; gap: var(--p-space-2); }

    /* Schema */
    .schema-output {
      background: #1e1e1e; color: #d4d4d4; padding: var(--p-space-4);
      border-radius: var(--p-radius); font-family: 'Consolas', 'Monaco', monospace;
      font-size: 0.8125rem; overflow-x: auto; white-space: pre-wrap;
      max-height: 400px; overflow-y: auto;
    }

    /* Impact / Lifecycle */
    .impact-grid {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
      gap: var(--p-space-3); margin-bottom: var(--p-space-4);
    }
    .impact-metric {
      text-align: center; padding: var(--p-space-4);
      background: var(--p-color-bg-surface); border: 1px solid var(--p-color-border);
      border-radius: var(--p-radius);
    }
    .impact-metric .metric-value {
      font-size: 1.75rem; font-weight: 700; color: var(--p-color-primary);
    }
    .impact-metric .metric-label {
      font-size: 0.75rem; color: var(--p-color-text-subdued); margin-top: 4px;
    }

    /* Recommendation cards (lifecycle) */
    .rec-card {
      border: 1px solid var(--p-color-border); border-radius: var(--p-radius);
      padding: var(--p-space-3); margin-bottom: var(--p-space-2);
      display: flex; justify-content: space-between; align-items: center;
    }
    .rec-card .rec-info { flex: 1; }
    .rec-card .rec-actions { display: flex; gap: var(--p-space-2); }
    .status-badge {
      font-size: 0.6875rem; font-weight: 600; padding: 2px 8px;
      border-radius: 10px; display: inline-block; margin-left: var(--p-space-2);
    }
    .status-active { background: #e3f2fd; color: #1565c0; }
    .status-in-progress { background: #fff3e0; color: #e65100; }
    .status-completed { background: #e8f5e9; color: #2e7d32; }
    .status-dismissed { background: #f5f5f5; color: #757575; }

    /* Tab bar for sub-navigation */
    .tab-bar {
      display: flex; gap: var(--p-space-2); margin-bottom: var(--p-space-4);
      border-bottom: 1px solid var(--p-color-border); padding-bottom: var(--p-space-2);
    }
    .tab-btn {
      padding: var(--p-space-2) var(--p-space-3); border: none;
      background: none; cursor: pointer; font-size: 0.8125rem;
      color: var(--p-color-text-subdued); border-bottom: 2px solid transparent;
    }
    .tab-btn.active { color: var(--p-color-primary); border-bottom-color: var(--p-color-primary); }
  `;
}

/* ─── Client-side JavaScript ──────────────────────────────── */

function appScript(shop) {
  return `
    const SHOP = ${JSON.stringify(shop)};
    let currentPage = 'dashboard';

    /* ── API helper ──────────────────────────── */
    async function api(path) {
      const token = await shopify.idToken();
      const resp = await fetch('/shopify/api' + path, {
        headers: { 'Authorization': 'Bearer ' + token }
      });
      if (resp.status === 403) {
        const body = await resp.json().catch(() => ({}));
        throw Object.assign(new Error(body.error || 'Feature not available on your plan'), { upgradeRequired: true, requiredPlan: body.requiredPlan || 'growth' });
      }
      if (!resp.ok) {
        const errBody = await resp.json().catch(() => ({}));
        throw new Error(errBody.error || 'API error: ' + resp.status);
      }
      return resp.json();
    }

    async function apiPost(path, body) {
      const token = await shopify.idToken();
      const resp = await fetch('/shopify/api' + path, {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + token,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body)
      });
      if (resp.status === 403) {
        const data = await resp.json().catch(() => ({}));
        throw Object.assign(new Error(data.error || 'Feature not available on your plan'), { upgradeRequired: true, requiredPlan: data.requiredPlan || 'growth' });
      }
      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.error || 'API error: ' + resp.status);
      }
      return resp.json();
    }

    function renderUpgradePrompt(feature, requiredPlan) {
      const planNames = { starter: 'Starter', growth: 'Growth', pro: 'Pro' };
      const planName = planNames[requiredPlan] || 'a higher plan';
      return '<div class="card" style="text-align:center;padding:2.5rem">' +
        '<div style="font-size:2rem;margin-bottom:0.75rem">🔒</div>' +
        '<h3 style="margin-bottom:0.5rem">Upgrade Required</h3>' +
        '<p style="color:var(--p-color-text-subdued);margin-bottom:1rem">' +
          'This feature requires the <strong>' + escHtml(planName) + '</strong> plan or higher.</p>' +
        '<button class="btn btn-primary" onclick="upgradePlan(\\'' + escHtml(requiredPlan) + '\\')" style="font-size:1rem;padding:0.75rem 2rem">' +
          'Upgrade to ' + escHtml(planName) + '</button>' +
        '<div style="margin-top:0.75rem">' +
          '<span class="guarantee-badge">🛡️ 5-day money-back guarantee</span>' +
        '</div>' +
        '<div style="margin-top:0.5rem">' +
          '<a href="#" onclick="event.preventDefault();navigateTo(\\'settings\\')" style="color:var(--p-color-text-subdued);font-size:0.8125rem">View current plan</a>' +
        '</div></div>';
    }

    async function upgradePlan(planId) {
      try {
        const result = await apiPost('/billing/subscribe', { plan: planId });
        if (result.confirmationUrl) {
          window.top.location.href = result.confirmationUrl;
        }
      } catch (err) {
        shopify.toast.show('Failed to start upgrade: ' + err.message, { isError: true });
      }
    }

    /* ── Navigation ──────────────────────────── */
    document.querySelectorAll('.nav-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        navigateTo(btn.dataset.page);
      });
    });

    function navigateTo(page) {
      currentPage = page;
      const el = document.getElementById('page-content');
      el.innerHTML = '<div class="loading-state"><div class="spinner"></div><p>Loading...</p></div>';

      switch (page) {
        case 'dashboard':    loadDashboard(); break;
        case 'products':     loadProducts(); break;
        case 'audit':        loadAudit(); break;
        case 'pagespeed':    loadPageSpeed(); break;
        case 'ai-chat':      loadAiChat(); break;
        case 'rewrites':     loadRewrites(); break;
        case 'schema':       loadSchema(); break;
        case 'improvements': loadImprovements(); break;
        case 'settings':     loadSettings(); break;
      }
    }

    /* ── Dashboard page ──────────────────────── */
    async function loadDashboard() {
      try {
        const data = await api('/dashboard');
        document.getElementById('page-content').innerHTML = renderDashboard(data);
      } catch (err) {
        document.getElementById('page-content').innerHTML =
          '<div class="card"><p class="empty-state">Unable to load dashboard. ' + err.message + '</p></div>';
      }
    }

    function renderDashboard(d) {
      const hs = d.healthScore || { score: 0, grade: 'N/A' };
      const staleNote = d.dataStale ? '<p style="font-size:0.75rem;color:var(--p-color-warning)">Data is refreshing in the background...</p>'
        : d.extraction && d.extraction.status === 'running' ? '<p style="font-size:0.75rem;color:var(--p-color-warning)">Extraction in progress...</p>'
        : '';

      let html = '';

      // Trial lifecycle banner
      html += renderTrialBanner(d.billing);

      // Review prompt banner (shown after enough usage)
      html += renderReviewBanner(d);

      html += '<div class="grid-2">';

      // Health score card
      html += '<div class="card">';
      html += '<div class="card-title">SEO Health Score</div>';
      html += '<div class="health-score">';
      html += '<div class="score-circle grade-' + hs.grade + '">' + hs.score + '</div>';
      html += '<div><div style="font-size:1.5rem;font-weight:700">Grade ' + hs.grade + '</div>';
      html += staleNote + '</div></div>';
      // Value context — explains why this matters beyond Shopify Analytics
      const scoreCtx = hs.score >= 80
        ? 'Your store is well-optimized for Google. Keep monitoring to maintain your rankings.'
        : hs.score >= 50
        ? 'Google may be missing some of your products. Every point higher = more organic traffic Shopify Analytics can\\'t generate on its own.'
        : 'Your store has significant SEO gaps. Fixing these could unlock the 53% of traffic that comes from Google search.';
      html += '<div style="font-size:0.8125rem;color:var(--p-color-text-subdued);margin-top:0.5rem;line-height:1.4">' + scoreCtx + '</div>';
      html += '</div>';

      // Quick stats card
      html += '<div class="card">';
      html += '<div class="card-title">Trends</div>';
      if (d.trends && d.trends.clicks !== null) {
        html += '<div class="trend-grid">';
        html += renderTrendCard('Clicks', d.trends.clicks, d.trends.clicksHistory);
        html += renderTrendCard('Impressions', d.trends.impressions, d.trends.impressionsHistory);
        if (d.trends.position !== null) {
          html += renderTrendCard('Avg Position', d.trends.position, d.trends.positionHistory, true);
        }
        html += '</div>';
        if (d.trends.period) {
          html += '<div style="font-size:0.6875rem;color:var(--p-color-text-subdued);margin-top:var(--p-space-2)">Period: ' + escHtml(d.trends.period) + '</div>';
        }
      } else if (d.gscConnected) {
        html += '<p class="empty-state">GSC is connected. Trend data will appear after the next extraction.</p>';
      } else {
        html += '<p class="empty-state">Connect Google Search Console to see the traffic Shopify Analytics doesn\\'t show — clicks, impressions, and your actual Google keyword rankings.</p>';
        html += '<button class="btn btn-outline" style="margin-top:var(--p-space-2)" onclick="navigateTo(\\'settings\\')">Connect GSC</button>';
      }
      html += '</div></div>';

      // Opportunities
      html += '<div class="card">';
      html += '<div class="card-title">Top Opportunities</div>';
      if (d.opportunities && d.opportunities.length > 0) {
        html += '<ul class="opp-list">';
        d.opportunities.slice(0, ${PAGINATION.DASHBOARD_TOP_OPPORTUNITIES}).forEach(o => {
          html += '<li class="opp-item">';
          html += '<span class="opp-badge priority-' + o.priority + '">' + o.priority + '</span>';
          html += '<div><strong>' + escHtml(o.title) + '</strong>';
          html += '<div style="font-size:0.8125rem;color:var(--p-color-text-subdued)">' + escHtml(o.suggestion) + '</div></div>';
          html += '</li>';
        });
        html += '</ul>';
      } else {
        html += '<p class="empty-state">No opportunities detected yet. Data will appear after first extraction.</p>';
      }
      html += '</div>';

      // AI Recommendations with lifecycle actions (Growth+ only)
      if (d.aiRecommendations && d.aiRecommendations.length > 0) {
        html += '<div class="card">';
        html += '<div class="card-title">AI Recommendations</div>';
        d.aiRecommendations.slice(0, 8).forEach(rec => {
          const status = rec.status || 'active';
          const statusClass = 'status-' + status.replace(' ', '-');
          html += '<div class="rec-card">';
          html += '<div class="rec-info">';
          html += '<strong>' + escHtml(rec.title) + '</strong>';
          html += '<span class="status-badge ' + statusClass + '">' + status + '</span>';
          html += '<div style="font-size:0.8125rem;color:var(--p-color-text-subdued);margin-top:4px">';
          html += escHtml(rec.category || '') + ' • ' + escHtml(rec.priority || 'medium') + ' priority';
          html += '</div></div>';
          if (status === 'active' || !status) {
            html += '<div class="rec-actions">';
            html += '<button class="btn btn-primary" style="font-size:0.75rem;padding:4px 10px" onclick="recAction(\\'' + escHtml(rec.id) + '\\', \\'start\\')">Start</button>';
            html += '<button class="btn btn-outline" style="font-size:0.75rem;padding:4px 10px" onclick="recAction(\\'' + escHtml(rec.id) + '\\', \\'dismiss\\')">Dismiss</button>';
            html += '</div>';
          } else if (status === 'in-progress') {
            html += '<div class="rec-actions">';
            html += '<button class="btn btn-primary" style="font-size:0.75rem;padding:4px 10px" onclick="recAction(\\'' + escHtml(rec.id) + '\\', \\'complete\\')">Complete</button>';
            html += '</div>';
          }
          html += '</div>';
        });
        html += '</div>';
      } else if (d.aiRecommendations === null) {
        html += renderUpgradePrompt('AI Recommendations', 'growth');
      }

      // Quick action buttons
      html += '<div class="card" style="text-align:center">';
      html += '<div class="card-title">Quick Actions</div>';
      html += '<div style="display:flex;gap:var(--p-space-3);flex-wrap:wrap;justify-content:center">';
      html += '<button class="btn btn-primary" onclick="navigateTo(\\'audit\\')">Run SEO Audit</button>';
      html += '<button class="btn btn-outline" onclick="navigateTo(\\'pagespeed\\')">Test PageSpeed</button>';
      html += '<button class="btn btn-outline" onclick="navigateTo(\\'ai-chat\\')">Ask AI</button>';
      html += '<button class="btn btn-outline" onclick="navigateTo(\\'rewrites\\')">AI Rewrites</button>';
      html += '<button class="btn btn-outline" onclick="navigateTo(\\'schema\\')">Generate Schema</button>';
      html += '</div></div>';

      return html;
    }

    /* ── Trial lifecycle banner ──────────────── */
    function renderTrialBanner(billing) {
      if (!billing || !billing.inTrial || !billing.trialEndsAt) return '';

      const trialEnd = new Date(billing.trialEndsAt);
      const now = new Date();
      const daysLeft = Math.max(0, Math.ceil((trialEnd - now) / (1000 * 60 * 60 * 24)));
      const planName = { starter: 'Starter', growth: 'Growth', pro: 'Pro' }[billing.planId] || billing.planId;

      if (daysLeft <= 0) return '';

      let bannerClass, icon, message;

      if (daysLeft >= 4) {
        // Day 1-2 of trial — welcome + explore (no credit card messaging)
        bannerClass = 'trial-banner-info';
        icon = '🎉';
        message = '<strong>' + daysLeft + ' days left</strong> in your free ' + escHtml(planName) + ' trial — no credit card needed! ' +
          'Try <a href="#" onclick="event.preventDefault();navigateTo(\\'ai-chat\\')" style="color:inherit;font-weight:600">AI Chat</a>, ' +
          '<a href="#" onclick="event.preventDefault();navigateTo(\\'rewrites\\')" style="color:inherit;font-weight:600">Content Rewrites</a>, or ' +
          '<a href="#" onclick="event.preventDefault();navigateTo(\\'audit\\')" style="color:inherit;font-weight:600">SEO Audit</a>.';
      } else if (daysLeft >= 2) {
        // Day 3-4 — subscribe nudge with guarantee
        bannerClass = 'trial-banner-warning';
        icon = '⏳';
        message = '<strong>' + daysLeft + ' days left</strong> in your trial. ' +
          'Subscribe to keep your SEO improvements. ' +
          '<span class="guarantee-badge">🛡️ 5-day money-back guarantee</span>';
      } else {
        // Day 5 — urgent, last chance
        bannerClass = 'trial-banner-urgent';
        icon = '🔔';
        message = '<strong>Trial ends tomorrow!</strong> Subscribe now to keep access to all features. ' +
          '<span class="guarantee-badge">🛡️ Risk-free — 5-day money-back guarantee</span>';
      }

      return '<div class="trial-banner ' + bannerClass + '">' +
        '<div class="trial-text">' + icon + ' ' + message + '</div>' +
        '<div class="trial-cta">' +
          '<button class="btn btn-primary" style="font-size:0.8125rem;padding:0.375rem 0.875rem" ' +
            'onclick="navigateTo(\\'settings\\')">View Plans</button>' +
        '</div></div>';
    }

    /* ── Review prompt ───────────────────────── */
    function renderReviewBanner(dashboardData) {
      // Only show if: not in trial, subscription active, not already dismissed
      const billing = dashboardData.billing;
      if (!billing || billing.inTrial || billing.status !== 'active') return '';

      // Check local storage for dismissal
      const dismissed = localStorage.getItem('shopifi-seo-review-dismissed');
      if (dismissed) return '';

      // Check if merchant has used enough features (health score exists + has opportunities)
      const hs = dashboardData.healthScore;
      if (!hs || !hs.score || hs.score === 0) return '';

      // Only show after at least 2 days of active usage
      if (billing.activatedAt) {
        const activatedDate = new Date(billing.activatedAt);
        const daysSinceActivation = Math.ceil((new Date() - activatedDate) / (1000 * 60 * 60 * 24));
        if (daysSinceActivation < 2) return '';
      }

      return '<div class="review-banner">' +
        '<div class="review-text">' +
          '⭐ <strong>Enjoying SHOPIFI SEO?</strong> ' +
          'A review helps other merchants discover us on the Shopify App Store. It only takes a minute!' +
        '</div>' +
        '<div class="review-actions">' +
          '<button class="btn-review" onclick="openReviewPage()">Write a Review</button>' +
          '<button class="btn-dismiss-review" onclick="dismissReviewBanner()">Maybe Later</button>' +
        '</div></div>';
    }

    function openReviewPage() {
      // Open the Shopify App Store review page in a new tab
      window.open('https://apps.shopify.com/shopifi-seo#reviews', '_blank');
      // Track that they clicked (don\\'t show again for 30 days)
      localStorage.setItem('shopifi-seo-review-dismissed', Date.now().toString());
    }

    function dismissReviewBanner() {
      localStorage.setItem('shopifi-seo-review-dismissed', Date.now().toString());
      const banner = document.querySelector('.review-banner');
      if (banner) banner.remove();
    }

    /* ── Products page ───────────────────────── */
    async function loadProducts(page) {
      page = page || 1;
      try {
        const data = await api('/products?page=' + page + '&limit=' + ${PAGINATION.DEFAULT_LIMIT});
        document.getElementById('page-content').innerHTML = renderProducts(data);
      } catch (err) {
        document.getElementById('page-content').innerHTML =
          '<div class="card empty-state">Unable to load products. ' + err.message + '</div>';
      }
    }

    function renderProducts(d) {
      if (!d.products || d.products.length === 0) {
        return '<div class="card empty-state">No product data yet. Trigger an extraction from Settings.</div>';
      }
      let html = '<div class="card">';
      html += '<div class="card-title">Product SEO Scores</div>';
      html += '<table class="product-table"><thead><tr>';
      html += '<th>Product</th><th>SEO Score</th><th>Title</th><th>Description</th><th>Images</th>';
      html += '</tr></thead><tbody>';

      d.products.forEach(p => {
        const color = p.score >= ${UI.SCORE_GOOD} ? 'var(--p-color-success)' : p.score >= ${UI.SCORE_OK} ? 'var(--p-color-warning)' : 'var(--p-color-critical)';
        html += '<tr>';
        html += '<td><strong>' + escHtml(p.title) + '</strong></td>';
        html += '<td><span class="score-bar"><span class="score-fill" style="width:' + p.score + '%;background:' + color + '"></span></span> ' + p.score + '</td>';
        html += '<td>' + (p.seo.titleLength > 0 ? p.seo.titleLength + ' chars' : '<span style="color:var(--p-color-critical)">Missing</span>') + '</td>';
        html += '<td>' + (p.seo.descriptionLength > 0 ? p.seo.descriptionLength + ' chars' : '<span style="color:var(--p-color-critical)">Missing</span>') + '</td>';
        html += '<td>' + (p.seo.imageAltMissing > 0 ? '<span style="color:var(--p-color-warning)">' + p.seo.imageAltMissing + ' missing alt</span>' : '✓') + '</td>';
        html += '</tr>';
      });
      html += '</tbody></table>';

      // Pagination
      if (d.pagination.totalPages > 1) {
        html += '<div class="pagination">';
        for (let i = 1; i <= d.pagination.totalPages; i++) {
          const cls = i === d.pagination.page ? 'btn btn-primary' : 'btn btn-outline';
          html += '<button class="' + cls + '" onclick="loadProducts(' + i + ')">' + i + '</button>';
        }
        html += '</div>';
      }
      html += '</div>';
      return html;
    }

    /* ── Improvements page ───────────────────── */
    async function loadImprovements(page) {
      page = page || 1;
      try {
        const data = await api('/improvements?page=' + page);
        document.getElementById('page-content').innerHTML = renderImprovements(data);
      } catch (err) {
        if (err.upgradeRequired) {
          document.getElementById('page-content').innerHTML = renderUpgradePrompt('Improvement Records', err.requiredPlan);
        } else {
          document.getElementById('page-content').innerHTML =
            '<div class="card empty-state">Unable to load improvements. ' + err.message + '</div>';
        }
      }
    }

    function renderImprovements(d) {
      if (!d.improvements || d.improvements.length === 0) {
        return '<div class="card empty-state">No improvements recorded yet. Changes will appear as you optimize your store.</div>';
      }
      let html = '<div class="card"><div class="card-title">Improvement History</div>';
      d.improvements.forEach(imp => {
        const verdict = imp.verdict || 'pending';
        const vColor = verdict === 'positive' ? 'var(--p-color-success)'
          : verdict === 'negative' ? 'var(--p-color-critical)' : 'var(--p-color-text-subdued)';
        html += '<div class="opp-item" style="display:block;padding:var(--p-space-3) 0">';
        html += '<div style="display:flex;justify-content:space-between;align-items:center">';
        html += '<strong>' + escHtml(imp.url || imp.entityType || 'Change') + '</strong>';
        html += '<span style="color:' + vColor + ';font-weight:600">' + verdict + '</span>';
        html += '</div>';
        if (imp.description) html += '<div style="font-size:0.8125rem;color:var(--p-color-text-subdued)">' + escHtml(imp.description) + '</div>';
        html += '</div>';
      });
      html += '</div>';
      return html;
    }

    /* ── Recommendation lifecycle actions ──── */
    async function recAction(recId, action) {
      try {
        const body = {};
        if (action === 'dismiss') {
          body.reason = prompt('Why are you dismissing this?') || '';
        }
        if (action === 'complete') {
          body.note = prompt('Any notes on what you changed?') || '';
        }
        await apiPost('/recommendations/' + encodeURIComponent(recId) + '/' + action, body);
        shopify.toast.show('Recommendation ' + action + 'ed');
        loadDashboard();
      } catch (err) {
        if (err.upgradeRequired) {
          shopify.toast.show('Upgrade to Pro for recommendation tracking', { isError: true });
        } else {
          shopify.toast.show('Action failed: ' + err.message, { isError: true });
        }
      }
    }

    /* ── SEO Audit page ──────────────────────── */
    async function loadAudit() {
      try {
        // Load cached audit results from last run
        const data = await api('/content-audit');
        if (data && data.success && data.pages && data.pages.length > 0) {
          document.getElementById('page-content').innerHTML = renderAudit(data);
        } else {
          document.getElementById('page-content').innerHTML = renderAudit(null);
        }
      } catch (err) {
        if (err.upgradeRequired) {
          document.getElementById('page-content').innerHTML = renderUpgradePrompt('Content SEO Audit', err.requiredPlan);
        } else {
          document.getElementById('page-content').innerHTML = renderAudit(null);
        }
      }
    }

    function renderAudit(auditData) {
      let html = '<div class="card">';
      html += '<div class="card-title">Deep SEO Audit</div>';
      html += '<p style="margin-bottom:var(--p-space-3);color:var(--p-color-text-subdued)">';
      html += 'Crawl your store\\'s pages to discover hidden SEO issues: missing H1 tags, thin content, ';
      html += 'no schema markup, readability problems, missing alt text, and more.</p>';
      html += '<button class="btn btn-primary" id="run-audit-btn" onclick="runAudit()">Run Full SEO Audit</button>';
      if (auditData && auditData.auditedAt) {
        html += '<span style="margin-left:var(--p-space-3);font-size:0.75rem;color:var(--p-color-text-subdued)">Last run: ' + new Date(auditData.auditedAt).toLocaleString() + '</span>';
      }
      html += '<div id="audit-results">';
      if (auditData && auditData.success) {
        html += renderAuditResults(auditData);
      }
      html += '</div>';
      html += '</div>';
      return html;
    }

    async function runAudit() {
      const btn = document.getElementById('run-audit-btn');
      const results = document.getElementById('audit-results');
      btn.disabled = true;
      btn.textContent = 'Crawling pages...';
      results.innerHTML = '<div class="loading-state"><div class="spinner"></div><p>Analyzing your store pages... This may take 30-60 seconds.</p></div>';

      try {
        const data = await apiPost('/content-audit', {});
        results.innerHTML = renderAuditResults(data);
        btn.textContent = 'Run Again';
        btn.disabled = false;
        shopify.toast.show('Audit complete: ' + (data.pagesAnalyzed || 0) + ' pages analyzed');
      } catch (err) {
        if (err.upgradeRequired) {
          results.innerHTML = renderUpgradePrompt('Content SEO Audit', err.requiredPlan);
        } else {
          results.innerHTML = '<div class="card" style="color:var(--p-color-critical)">Audit failed: ' + escHtml(err.message) + '</div>';
        }
        btn.textContent = 'Retry Audit';
        btn.disabled = false;
      }
    }

    function renderAuditResults(data) {
      if (!data || !data.success) {
        return '<p class="empty-state">Audit returned no results.</p>';
      }
      let html = '<div style="margin-top:var(--p-space-4)">';

      // Summary stats
      html += '<div class="impact-grid">';
      html += '<div class="impact-metric"><div class="metric-value">' + (data.pagesAnalyzed || 0) + '</div><div class="metric-label">Pages Analyzed</div></div>';
      html += '<div class="impact-metric"><div class="metric-value">' + (data.totalIssues || 0) + '</div><div class="metric-label">Issues Found</div></div>';
      html += '<div class="impact-metric"><div class="metric-value">' + (data.totalSuggestions || 0) + '</div><div class="metric-label">Suggestions</div></div>';
      html += '</div>';

      // Per-page results
      if (data.pages && data.pages.length > 0) {
        html += '<div class="audit-grid">';
        data.pages.forEach(function(page) {
          html += '<div class="audit-page-card">';
          html += '<h4 title="' + escHtml(page.url || '') + '">' + escHtml(page.url || 'Unknown page') + '</h4>';

          // Issues
          var issues = page.issues || page.suggestions || [];
          if (issues.length > 0) {
            issues.forEach(function(issue) {
              var severity = (issue.severity || issue.priority || 'info').toLowerCase();
              var cls = severity === 'critical' || severity === 'high' ? 'issue-critical' : severity === 'warning' || severity === 'medium' ? 'issue-warning' : 'issue-info';
              html += '<span class="issue-tag ' + cls + '">' + escHtml(issue.message || issue.title || issue) + '</span> ';
            });
          } else {
            html += '<span class="issue-tag issue-info">No issues found</span>';
          }

          html += '</div>';
        });
        html += '</div>';
      }
      html += '</div>';
      return html;
    }

    /* ── PageSpeed page ──────────────────────── */
    async function loadPageSpeed() {
      try {
        // Load cached PageSpeed results from last run
        const data = await api('/pagespeed');
        if (data && data.success && data.pages && data.pages.length > 0) {
          document.getElementById('page-content').innerHTML = renderPageSpeedPage(data);
        } else {
          document.getElementById('page-content').innerHTML = renderPageSpeedPage(null);
        }
      } catch (err) {
        document.getElementById('page-content').innerHTML = renderPageSpeedPage(null);
      }
    }

    function renderPageSpeedPage(cachedData) {
      let html = '<div class="card">';
      html += '<div class="card-title">PageSpeed & Core Web Vitals</div>';
      html += '<p style="margin-bottom:var(--p-space-3);color:var(--p-color-text-subdued)">';
      html += 'Test your store\\'s page loading speed using Google PageSpeed Insights. ';
      html += 'Core Web Vitals directly impact your SEO rankings.</p>';
      html += '<div style="display:flex;gap:var(--p-space-2);margin-bottom:var(--p-space-3)">';
      html += '<button class="btn btn-primary" onclick="runPageSpeedTest(\\'mobile\\')">Test Mobile</button>';
      html += '<button class="btn btn-outline" onclick="runPageSpeedTest(\\'desktop\\')">Test Desktop</button>';
      html += '</div>';
      if (cachedData && cachedData.testedAt) {
        html += '<div style="font-size:0.75rem;color:var(--p-color-text-subdued);margin-bottom:var(--p-space-3)">Last tested: ' + new Date(cachedData.testedAt).toLocaleString() + '</div>';
      }
      html += '<div id="psi-results">';
      if (cachedData && cachedData.success) {
        html += renderPageSpeedResults(cachedData, cachedData.strategy || 'mobile');
      }
      html += '</div>';
      html += '</div>';
      return html;
    }

    async function runPageSpeedTest(strategy) {
      const results = document.getElementById('psi-results');
      results.innerHTML = '<div class="loading-state"><div class="spinner"></div><p>Running PageSpeed test (' + strategy + ')... This may take 30-60 seconds.</p></div>';

      try {
        const data = await apiPost('/pagespeed', { strategy: strategy });
        results.innerHTML = renderPageSpeedResults(data, strategy);
        shopify.toast.show('PageSpeed test complete');
      } catch (err) {
        results.innerHTML = '<div class="card" style="color:var(--p-color-critical)">PageSpeed test failed: ' + escHtml(err.message) + '</div>';
      }
    }

    function renderPageSpeedResults(data, strategy) {
      if (!data || !data.success) {
        return '<p class="empty-state">No PageSpeed data available.</p>';
      }
      let html = '<div style="margin-top:var(--p-space-3)">';
      html += '<h3 style="margin-bottom:var(--p-space-3)">' + (strategy === 'mobile' ? '📱' : '🖥️') + ' ' + strategy.charAt(0).toUpperCase() + strategy.slice(1) + ' Results</h3>';

      if (data.pages && data.pages.length > 0) {
        data.pages.forEach(function(page) {
          var scoreColor = page.score >= 90 ? 'var(--p-color-success)' : page.score >= 50 ? 'var(--p-color-warning)' : 'var(--p-color-critical)';
          html += '<div class="card" style="margin-bottom:var(--p-space-3)">';
          html += '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:var(--p-space-3)">';
          html += '<strong style="font-size:0.8125rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1">' + escHtml(page.url) + '</strong>';
          html += '<div class="score-circle" style="width:50px;height:50px;font-size:1.25rem;background:' + scoreColor + ';flex-shrink:0;margin-left:var(--p-space-3)">' + (page.score || 0) + '</div>';
          html += '</div>';

          // Core Web Vitals
          if (page.cwv) {
            html += '<div class="cwv-grid">';
            if (page.cwv.lcp != null) {
              var lcpColor = page.cwv.lcp <= 2500 ? 'var(--p-color-success)' : page.cwv.lcp <= 4000 ? 'var(--p-color-warning)' : 'var(--p-color-critical)';
              html += '<div class="cwv-metric"><div class="cwv-value" style="color:' + lcpColor + '">' + (page.cwv.lcp / 1000).toFixed(1) + 's</div><div class="cwv-label">LCP</div></div>';
            }
            if (page.cwv.fid != null) {
              var fidColor = page.cwv.fid <= 100 ? 'var(--p-color-success)' : page.cwv.fid <= 300 ? 'var(--p-color-warning)' : 'var(--p-color-critical)';
              html += '<div class="cwv-metric"><div class="cwv-value" style="color:' + fidColor + '">' + page.cwv.fid + 'ms</div><div class="cwv-label">FID</div></div>';
            }
            if (page.cwv.cls != null) {
              var clsColor = page.cwv.cls <= 0.1 ? 'var(--p-color-success)' : page.cwv.cls <= 0.25 ? 'var(--p-color-warning)' : 'var(--p-color-critical)';
              html += '<div class="cwv-metric"><div class="cwv-value" style="color:' + clsColor + '">' + page.cwv.cls.toFixed(3) + '</div><div class="cwv-label">CLS</div></div>';
            }
            if (page.cwv.inp != null) {
              var inpColor = page.cwv.inp <= 200 ? 'var(--p-color-success)' : page.cwv.inp <= 500 ? 'var(--p-color-warning)' : 'var(--p-color-critical)';
              html += '<div class="cwv-metric"><div class="cwv-value" style="color:' + inpColor + '">' + page.cwv.inp + 'ms</div><div class="cwv-label">INP</div></div>';
            }
            html += '</div>';
          }
          html += '</div>';
        });
      }
      html += '</div>';
      return html;
    }

    /* ── AI Chat page ──────────────────────────── */
    let chatHistory = [];

    async function loadAiChat() {
      try {
        // Pre-flight: check AI engine availability
        const aiStatus = await api('/ai/status');
        if (!aiStatus.available) {
          document.getElementById('page-content').innerHTML =
            '<div class="card"><div class="card-title">AI SEO Assistant</div>' +
            '<p class="empty-state">AI engine is temporarily unavailable. Please try again in a few minutes.</p>' +
            '<p style="text-align:center;font-size:0.8125rem;color:var(--p-color-text-subdued)">' + escHtml(aiStatus.message || '') + '</p></div>';
          return;
        }
        document.getElementById('page-content').innerHTML = renderAiChatPage();
      } catch (err) {
        if (err.upgradeRequired) {
          document.getElementById('page-content').innerHTML = renderUpgradePrompt('AI SEO Assistant', err.requiredPlan);
        } else {
          // Fallback: show chat anyway — error will appear on send
          document.getElementById('page-content').innerHTML = renderAiChatPage();
        }
      }
    }

    function renderAiChatPage() {
      let html = '<div class="card">';
      html += '<div class="card-title">AI SEO Assistant</div>';
      html += '<p style="margin-bottom:var(--p-space-3);color:var(--p-color-text-subdued)">';
      html += 'Ask questions about your store\\'s SEO. The AI has access to your product data, audit results, and recommendations.</p>';
      html += '<div class="chat-container">';
      html += '<div class="chat-messages" id="chat-messages">';
      html += '<div class="chat-msg ai"><div class="msg-bubble">Hi! I\\'m your AI SEO assistant. Ask me anything about your store\\'s SEO — for example:<br><br>';
      html += '• "Why is my SEO score low?"<br>';
      html += '• "Which products need the most attention?"<br>';
      html += '• "How can I improve my product descriptions?"<br>';
      html += '• "What are my biggest SEO opportunities?"</div></div>';
      html += '</div>';
      html += '<div class="chat-input-row">';
      html += '<input type="text" class="chat-input" id="chat-input" placeholder="Ask about your SEO..." onkeydown="if(event.key===\\'Enter\\')sendChatMessage()">';
      html += '<button class="btn btn-primary" onclick="sendChatMessage()">Send</button>';
      html += '</div></div></div>';
      return html;
    }

    async function sendChatMessage() {
      var input = document.getElementById('chat-input');
      var msg = input.value.trim();
      if (!msg) return;
      input.value = '';

      var msgsEl = document.getElementById('chat-messages');
      msgsEl.innerHTML += '<div class="chat-msg user"><div class="msg-bubble">' + escHtml(msg) + '</div></div>';
      msgsEl.innerHTML += '<div class="chat-msg ai" id="chat-typing"><div class="msg-bubble"><em>Thinking...</em></div></div>';
      msgsEl.scrollTop = msgsEl.scrollHeight;

      try {
        var result = await apiPost('/ai-chat', { message: msg, history: chatHistory.slice(-10) });
        chatHistory.push({ role: 'user', content: msg });
        var response = result.response || result.message || 'No response from AI.';
        chatHistory.push({ role: 'assistant', content: response });

        var typingEl = document.getElementById('chat-typing');
        if (typingEl) typingEl.remove();

        // Convert markdown-ish to HTML
        var formatted = escHtml(response).replace(/\\n/g, '<br>');
        msgsEl.innerHTML += '<div class="chat-msg ai"><div class="msg-bubble">' + formatted + '</div></div>';
        msgsEl.scrollTop = msgsEl.scrollHeight;
      } catch (err) {
        var typingEl2 = document.getElementById('chat-typing');
        if (typingEl2) typingEl2.remove();

        if (err.upgradeRequired) {
          msgsEl.innerHTML += '<div class="chat-msg ai"><div class="msg-bubble">🔒 AI Chat requires the Growth plan or higher. <a href="#" onclick="event.preventDefault();upgradePlan(\\'growth\\')">Upgrade now</a></div></div>';
        } else {
          msgsEl.innerHTML += '<div class="chat-msg ai"><div class="msg-bubble" style="color:var(--p-color-critical)">Error: ' + escHtml(err.message) + '</div></div>';
        }
        msgsEl.scrollTop = msgsEl.scrollHeight;
      }
    }

    /* ── Rewrites page ───────────────────────── */
    async function loadRewrites() {
      try {
        var data = await api('/content-rewrites');
        document.getElementById('page-content').innerHTML = renderRewritesPage(data);
      } catch (err) {
        if (err.upgradeRequired) {
          document.getElementById('page-content').innerHTML = renderUpgradePrompt('AI Content Rewrites', err.requiredPlan);
        } else {
          document.getElementById('page-content').innerHTML = '<div class="card empty-state">Unable to load rewrites. ' + err.message + '</div>';
        }
      }
    }

    function renderRewritesPage(data) {
      let html = '<div class="card">';
      html += '<div class="card-title">AI Content Rewrites</div>';
      html += '<p style="margin-bottom:var(--p-space-3);color:var(--p-color-text-subdued)">';
      html += 'AI-powered title and meta description improvements for your products. ';
      html += 'Review the before/after suggestions and approve or reject each one.</p>';
      html += '<button class="btn btn-primary" onclick="generateRewrites()">Generate New Rewrites</button>';
      html += '</div>';

      html += '<div id="rewrites-list">';
      if (data && data.rewrites && data.rewrites.length > 0) {
        html += renderRewritesList(data.rewrites);
      } else {
        html += '<div class="card empty-state">No rewrites generated yet. Click "Generate New Rewrites" to start. Runs a content audit first to generate AI-powered suggestions.</div>';
      }
      html += '</div>';
      return html;
    }

    function renderRewritesList(rewrites) {
      let html = '';
      rewrites.forEach(function(rw) {
        var statusBadge = '';
        if (rw.status === 'approved') statusBadge = '<span class="status-badge status-completed">Approved</span>';
        else if (rw.status === 'rejected') statusBadge = '<span class="status-badge status-dismissed">Rejected</span>';

        html += '<div class="rewrite-card">';
        html += '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:var(--p-space-2)">';
        html += '<strong style="font-size:0.8125rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + escHtml(rw.url || 'Product page') + '</strong>';
        html += statusBadge;
        html += '</div>';

        // Title rewrite
        if (rw.title || rw.originalTitle || rw.currentTitle) {
          html += '<div style="font-size:0.75rem;font-weight:600;margin-bottom:4px">Title</div>';
          html += '<div class="rewrite-diff">';
          html += '<div class="diff-before"><strong>Before:</strong><br>' + escHtml(rw.originalTitle || rw.currentTitle || '(none)') + '</div>';
          html += '<div class="diff-after"><strong>After:</strong><br>' + escHtml(rw.title || '(no change)') + '</div>';
          html += '</div>';
        }

        // Description rewrite
        if (rw.description || rw.originalDescription || rw.currentDescription) {
          html += '<div style="font-size:0.75rem;font-weight:600;margin-bottom:4px">Description</div>';
          html += '<div class="rewrite-diff">';
          html += '<div class="diff-before"><strong>Before:</strong><br>' + escHtml(rw.originalDescription || rw.currentDescription || '(none)') + '</div>';
          html += '<div class="diff-after"><strong>After:</strong><br>' + escHtml(rw.description || '(no change)') + '</div>';
          html += '</div>';
        }

        // Reasoning
        if (rw.reasoning) {
          html += '<div style="font-size:0.8125rem;color:var(--p-color-text-subdued);margin-bottom:var(--p-space-2)"><em>' + escHtml(rw.reasoning) + '</em></div>';
        }

        // Actions
        if (!rw.status || rw.status === 'pending') {
          html += '<div class="rewrite-actions">';
          html += '<button class="btn btn-primary" style="font-size:0.75rem" onclick="approveRewrite(\\'' + escHtml(rw.id) + '\\')">✓ Approve</button>';
          html += '<button class="btn btn-outline" style="font-size:0.75rem" onclick="rejectRewrite(\\'' + escHtml(rw.id) + '\\')">✗ Reject</button>';
          html += '</div>';
        }
        html += '</div>';
      });
      return html;
    }

    async function generateRewrites() {
      var list = document.getElementById('rewrites-list');
      list.innerHTML = '<div class="loading-state"><div class="spinner"></div><p>Generating AI rewrites... This may take 30-60 seconds.</p></div>';
      try {
        var data = await apiPost('/content-rewrites/generate', {});
        if (data.rewrites && data.rewrites.length > 0) {
          list.innerHTML = renderRewritesList(data.rewrites);
          shopify.toast.show(data.rewrites.length + ' rewrites generated');
        } else {
          list.innerHTML = '<div class="card empty-state">No rewrites could be generated. Try running a content audit first.</div>';
        }
      } catch (err) {
        if (err.upgradeRequired) {
          list.innerHTML = renderUpgradePrompt('AI Content Rewrites', err.requiredPlan);
        } else {
          list.innerHTML = '<div class="card" style="color:var(--p-color-critical)">Generation failed: ' + escHtml(err.message) + '</div>';
        }
      }
    }

    async function approveRewrite(rewriteId) {
      try {
        await apiPost('/content-rewrites/approve', { rewriteId: rewriteId });
        shopify.toast.show('Rewrite approved');
        loadRewrites();
      } catch (err) {
        shopify.toast.show('Failed: ' + err.message, { isError: true });
      }
    }

    async function rejectRewrite(rewriteId) {
      var feedback = prompt('Optional feedback on why you rejected this:') || '';
      try {
        await apiPost('/content-rewrites/reject', { rewriteId: rewriteId, feedback: feedback });
        shopify.toast.show('Rewrite rejected');
        loadRewrites();
      } catch (err) {
        shopify.toast.show('Failed: ' + err.message, { isError: true });
      }
    }

    /* ── Schema Generator page ──────────────── */
    async function loadSchema() {
      try {
        var data = await api('/products?page=1&limit=10');
        document.getElementById('page-content').innerHTML = renderSchemaPage(data);
      } catch (err) {
        document.getElementById('page-content').innerHTML = '<div class="card empty-state">Unable to load products for schema generation.</div>';
      }
    }

    function renderSchemaPage(data) {
      let html = '<div class="card">';
      html += '<div class="card-title">JSON-LD Schema Generator</div>';
      html += '<p style="margin-bottom:var(--p-space-3);color:var(--p-color-text-subdued)">';
      html += 'Generate AI-enhanced structured data (JSON-LD) for your products. ';
      html += 'Rich schema markup helps search engines understand your products and can unlock rich snippets.</p>';

      if (data && data.products && data.products.length > 0) {
        html += '<div style="margin-bottom:var(--p-space-3)">';
        html += '<label class="form-label">Select products for schema generation:</label>';
        data.products.forEach(function(p) {
          html += '<label class="form-toggle" style="margin-bottom:var(--p-space-2)">';
          html += '<input type="checkbox" class="schema-product-cb" value="' + escHtml(p.handle) + '" checked>';
          html += ' ' + escHtml(p.title) + '</label>';
        });
        html += '</div>';
        html += '<button class="btn btn-primary" onclick="generateSchema()">Generate Schema Markup</button>';
      } else {
        html += '<p class="empty-state">No products available. Run an extraction first.</p>';
      }

      html += '<div id="schema-output" style="margin-top:var(--p-space-4)"></div>';
      html += '</div>';
      return html;
    }

    async function generateSchema() {
      var checkboxes = document.querySelectorAll('.schema-product-cb:checked');
      var handles = [];
      checkboxes.forEach(function(cb) { handles.push(cb.value); });

      if (handles.length === 0) {
        shopify.toast.show('Select at least one product', { isError: true });
        return;
      }

      var output = document.getElementById('schema-output');
      output.innerHTML = '<div class="loading-state"><div class="spinner"></div><p>Generating schema markup with AI...</p></div>';

      try {
        var result = await apiPost('/schema-generate', { productHandles: handles });
        if (result.success && result.schemas) {
          var html = '';
          (Array.isArray(result.schemas) ? result.schemas : [result.schemas]).forEach(function(schema) {
            html += '<div style="margin-bottom:var(--p-space-3)">';
            if (schema.url) html += '<strong style="font-size:0.8125rem">' + escHtml(schema.url) + '</strong>';
            html += '<div class="schema-output">' + escHtml(JSON.stringify(schema.schema || schema, null, 2)) + '</div>';
            html += '<button class="btn btn-outline" style="margin-top:var(--p-space-2);font-size:0.75rem" onclick="copySchema(this)">Copy to Clipboard</button>';
            html += '</div>';
          });
          output.innerHTML = html;
          shopify.toast.show('Schema generated for ' + handles.length + ' product(s)');
        } else {
          output.innerHTML = '<div class="card" style="color:var(--p-color-critical)">Schema generation returned no results.</div>';
        }
      } catch (err) {
        if (err.upgradeRequired) {
          output.innerHTML = renderUpgradePrompt('Schema Generation', err.requiredPlan);
        } else {
          output.innerHTML = '<div class="card" style="color:var(--p-color-critical)">Schema generation failed: ' + escHtml(err.message) + '</div>';
        }
      }
    }

    function copySchema(btn) {
      var pre = btn.previousElementSibling;
      navigator.clipboard.writeText(pre.textContent).then(function() {
        shopify.toast.show('Copied to clipboard');
      });
    }

    /* ── Settings page ───────────────────────── */
    async function loadSettings() {
      try {
        const [settingsData, billingData] = await Promise.all([
          api('/settings'),
          api('/billing'),
        ]);
        document.getElementById('page-content').innerHTML = renderSettings(settingsData.settings, billingData.billing);
      } catch (err) {
        document.getElementById('page-content').innerHTML =
          '<div class="card empty-state">Unable to load settings. ' + err.message + '</div>';
      }
    }

    function renderSettings(s, billing) {
      let html = '';

      // Current plan card
      if (billing) {
        const planNames = { starter: 'Starter ($29/mo)', growth: 'Growth ($79/mo)', pro: 'Pro ($149/mo)' };
        const planLabel = planNames[billing.planId] || billing.planId;
        html += '<div class="card"><div class="card-title">Current Plan</div>';
        html += '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:var(--p-space-3)">';
        html += '<div>';
        html += '<div style="font-size:1.125rem;font-weight:600">' + escHtml(planLabel) + '</div>';
        if (billing.inTrial && billing.trialEndsAt) {
          const daysLeft = Math.max(0, Math.ceil((new Date(billing.trialEndsAt) - new Date()) / (1000 * 60 * 60 * 24)));
          html += '<div style="font-size:0.8125rem;color:var(--p-color-warning);margin-top:4px">Free trial: ' + daysLeft + ' days remaining · No credit card charged</div>';
        } else if (billing.isActive) {
          html += '<div style="font-size:0.8125rem;color:var(--p-color-success);margin-top:4px">✓ Active subscription</div>';
        }
        html += '</div>';
        html += '<div style="display:flex;gap:var(--p-space-2);align-items:center">';
        html += '<span class="guarantee-badge">🛡️ 5-day money-back guarantee</span>';
        if (billing.planId !== 'pro') {
          html += '<button class="btn btn-primary" style="font-size:0.8125rem" onclick="upgradePlan(\\'pro\\')">Upgrade</button>';
        }
        html += '</div></div></div>';
      }

      html += '<div class="card"><div class="card-title">App Settings</div>';

      html += '<div class="form-group">';
      html += '<label class="form-label">Extraction Frequency</label>';
      html += '<select class="form-select" id="set-frequency">';
      html += '<option value="daily"' + (s.extractionFrequency === 'daily' ? ' selected' : '') + '>Daily</option>';
      html += '<option value="weekly"' + (s.extractionFrequency === 'weekly' ? ' selected' : '') + '>Weekly</option>';
      html += '</select></div>';

      html += '<div class="form-group"><label class="form-toggle">';
      html += '<input type="checkbox" id="set-notifications"' + (s.notificationsEnabled ? ' checked' : '') + '>';
      html += ' Enable in-app notifications</label></div>';

      html += '<div class="form-group"><label class="form-toggle">';
      html += '<input type="checkbox" id="set-auto"' + (s.autoAnalysis ? ' checked' : '') + '>';
      html += ' Auto-analyze on content changes</label></div>';

      html += '<div style="display:flex;gap:var(--p-space-3)">';
      html += '<button class="btn btn-primary" onclick="saveSettings()">Save Settings</button>';
      html += '<button class="btn btn-outline" onclick="triggerExtract()">Run Extraction Now</button>';
      html += '</div></div>';

      // GSC connection
      html += '<div class="card"><div class="card-title">Google Search Console</div>';
      if (s.gscConnected) {
        html += '<p>Connected to: <strong>' + escHtml(s.gscProperty) + '</strong></p>';
      } else {
        html += '<p>Connect GSC to unlock traffic trends, keyword rankings, and advanced analytics.</p>';
        html += '<button class="btn btn-primary" onclick="connectGsc()">Connect Google Search Console</button>';
      }
      html += '</div>';

      return html;
    }

    async function saveSettings() {
      try {
        const body = {
          extractionFrequency: document.getElementById('set-frequency').value,
          notificationsEnabled: document.getElementById('set-notifications').checked,
          autoAnalysis: document.getElementById('set-auto').checked,
        };
        await apiPost('/settings', body);
        shopify.toast.show('Settings saved');
      } catch (err) {
        shopify.toast.show('Failed to save settings', { isError: true });
      }
    }

    async function triggerExtract() {
      try {
        const result = await apiPost('/extract', {});
        shopify.toast.show(result.message || 'Extraction started');
      } catch (err) {
        shopify.toast.show('Failed to start extraction', { isError: true });
      }
    }

    function connectGsc() {
      // Redirect to GSC OAuth flow
      window.open('/shopify/api/connect-gsc', '_blank');
    }

    // Listen for GSC connection success from popup
    window.addEventListener('message', function(event) {
      if (event.data && event.data.type === 'gsc-connected') {
        shopify.toast.show('Google Search Console connected!');
        if (currentPage === 'settings') loadSettings();
      }
    });

    /* ── Helpers ──────────────────────────────── */

    function renderTrendCard(label, changePercent, history, invertColor) {
      const arrow = changePercent > 0 ? '↑' : changePercent < 0 ? '↓' : '→';
      // For position, lower is better → invert color
      const isPositive = invertColor ? changePercent < 0 : changePercent > 0;
      const color = isPositive ? 'var(--p-color-success)' : changePercent === 0 ? 'var(--p-color-text-subdued)' : 'var(--p-color-critical)';

      let sparkline = '';
      if (history && history.length >= 2) {
        sparkline = renderSparkline(history, isPositive ? '#008060' : '#d72c0d');
      }

      return '<div style="padding:0.5rem 0">' +
        '<div style="font-size:0.75rem;color:var(--p-color-text-subdued);margin-bottom:0.25rem">' + escHtml(label) + '</div>' +
        '<div style="display:flex;align-items:center;gap:0.5rem">' +
          '<span style="font-size:1.25rem;font-weight:700;color:' + color + '">' + arrow + ' ' + Math.abs(changePercent).toFixed(1) + '%</span>' +
          sparkline +
        '</div></div>';
    }

    function renderSparkline(data, strokeColor) {
      if (!data || data.length < 2) return '';
      const w = 80, h = 28, padding = 2;
      const vals = data.map(d => typeof d === 'number' ? d : (d?.value || 0));
      const min = Math.min(...vals);
      const max = Math.max(...vals);
      const range = max - min || 1;

      const points = vals.map((v, i) => {
        const x = padding + (i / (vals.length - 1)) * (w - padding * 2);
        const y = padding + (1 - (v - min) / range) * (h - padding * 2);
        return x.toFixed(1) + ',' + y.toFixed(1);
      }).join(' ');

      return '<svg width="' + w + '" height="' + h + '" style="flex-shrink:0">' +
        '<polyline points="' + points + '" fill="none" stroke="' + strokeColor + '" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>' +
        '</svg>';
    }

    function escHtml(s) {
      if (!s) return '';
      return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }

    function formatTrend(val) {
      if (val == null) return 'N/A';
      const arrow = val > 0 ? '↑' : val < 0 ? '↓' : '→';
      const color = val > 0 ? 'var(--p-color-success)' : val < 0 ? 'var(--p-color-critical)' : 'inherit';
      return '<span style="color:' + color + '">' + arrow + ' ' + Math.abs(val).toFixed(1) + '%</span>';
    }

    /* ── Init ─────────────────────────────────── */
    navigateTo('dashboard');
  `;
}
