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
      <button class="nav-btn" data-page="improvements">Improvements</button>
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

    /* Pagination */
    .pagination {
      display: flex; justify-content: center;
      gap: var(--p-space-2); margin-top: var(--p-space-4);
    }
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
        '<p style="color:var(--p-color-text-subdued);margin-bottom:1.25rem">' +
          'This feature requires the <strong>' + escHtml(planName) + '</strong> plan or higher.</p>' +
        '<button class="btn btn-primary" onclick="upgradePlan(\\'' + escHtml(requiredPlan) + '\\')" style="font-size:1rem;padding:0.75rem 2rem">' +
          'Upgrade to ' + escHtml(planName) + '</button>' +
        '<div style="margin-top:0.75rem">' +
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
      const staleNote = d.dataStale ? '<p style="font-size:0.75rem;color:var(--p-color-warning)">Data is refreshing in the background...</p>' : '';

      let html = '<div class="grid-2">';

      // Health score card
      html += '<div class="card">';
      html += '<div class="card-title">SEO Health Score</div>';
      html += '<div class="health-score">';
      html += '<div class="score-circle grade-' + hs.grade + '">' + hs.score + '</div>';
      html += '<div><div style="font-size:1.5rem;font-weight:700">Grade ' + hs.grade + '</div>';
      html += staleNote + '</div></div></div>';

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
      } else {
        html += '<p class="empty-state">Connect Google Search Console for traffic trends</p>';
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

      return html;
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

    /* ── Settings page ───────────────────────── */
    async function loadSettings() {
      try {
        const data = await api('/settings');
        document.getElementById('page-content').innerHTML = renderSettings(data.settings);
      } catch (err) {
        document.getElementById('page-content').innerHTML =
          '<div class="card empty-state">Unable to load settings. ' + err.message + '</div>';
      }
    }

    function renderSettings(s) {
      let html = '<div class="card"><div class="card-title">App Settings</div>';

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
