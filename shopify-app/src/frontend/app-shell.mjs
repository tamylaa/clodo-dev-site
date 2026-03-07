/**
 * Shopify embedded app frontend — server-rendered HTML + App Bridge v4.
 *
 * App Bridge auto-initializes when loaded inside Shopify admin iframe.
 * Session tokens obtained via shopify.idToken() for API authentication.
 * Polaris-inspired CSS (no React dependency — pure HTML/CSS/JS).
 */

import { APP_NAME, PAGINATION, UI } from '../config/constants.mjs';

/**
 * Safely embed a value into a <script> block.
 * Escapes </script> and <!-- to prevent HTML injection.
 */
function safeJsString(value) {
  return JSON.stringify(value)
    .replace(/<\//g, '<\\/')
    .replace(/<!--/g, '<\\!--');
}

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
      /* Dark theme palette */
      --bg-root:        #080614;
      --bg-surface:     #110d24;
      --bg-card:        #160f2e;
      --bg-card-alt:    #0f1827;
      --bg-input:       #0d0a1e;
      --bg-hover:       #1e1640;

      /* Brand accent */
      --green:          #00F5A0;
      --green-dark:     #00C97B;
      --green-dim:      rgba(0,245,160,0.12);
      --cyan:           #00B4FF;
      --cyan-dim:       rgba(0,180,255,0.12);
      --purple:         #7C3AED;
      --purple-dim:     rgba(124,58,237,0.15);
      --gold:           #FFD700;
      --pink:           #EC4899;

      /* Semantic */
      --p-color-bg:           var(--bg-root);
      --p-color-bg-surface:   var(--bg-card);
      --p-color-text:         #E8ECF0;
      --p-color-text-subdued: #5C7A94;
      --p-color-primary:      var(--green);
      --p-color-primary-dark: var(--green-dark);
      --p-color-success:      var(--green);
      --p-color-warning:      var(--gold);
      --p-color-critical:     var(--pink);
      --p-color-border:       rgba(255,255,255,0.07);
      --p-space-2:  0.5rem;
      --p-space-3:  0.75rem;
      --p-space-4:  1rem;
      --p-space-5:  1.25rem;
      --p-space-6:  1.5rem;
      --p-shadow-md: 0 4px 24px rgba(0,0,0,0.4);
      --p-radius:   0.75rem;
      --p-font:     -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    }

    body {
      font-family: var(--p-font);
      background: var(--bg-root);
      color: var(--p-color-text);
      line-height: 1.5;
    }

    /* Subtle grid overlay on body */
    body::before {
      content: '';
      position: fixed;
      inset: 0;
      pointer-events: none;
      background-image:
        linear-gradient(rgba(255,255,255,0.025) 1px, transparent 1px),
        linear-gradient(90deg, rgba(255,255,255,0.025) 1px, transparent 1px);
      background-size: 80px 80px;
      z-index: 0;
    }

    .app-container {
      max-width: 1080px;
      margin: 0 auto;
      padding: var(--p-space-4);
      position: relative;
      z-index: 1;
    }

    /* Navigation */
    .app-nav {
      display: flex;
      gap: 4px;
      margin-bottom: var(--p-space-5);
      background: var(--bg-surface);
      border: 1px solid var(--p-color-border);
      border-radius: var(--p-radius);
      padding: 6px;
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
    }
    .nav-btn {
      padding: 0.5rem 1rem;
      border: none;
      background: none;
      font-size: 0.8125rem;
      font-weight: 500;
      color: var(--p-color-text-subdued);
      cursor: pointer;
      border-radius: 0.5rem;
      transition: all 0.15s;
      white-space: nowrap;
    }
    .nav-btn:hover { background: var(--bg-hover); color: var(--p-color-text); }
    .nav-btn.active {
      background: var(--green-dim);
      color: var(--green);
      font-weight: 600;
    }

    /* Cards */
    .card {
      background: var(--bg-card);
      border: 1px solid var(--p-color-border);
      border-radius: var(--p-radius);
      padding: var(--p-space-5);
      margin-bottom: var(--p-space-4);
      box-shadow: var(--p-shadow-md);
      position: relative;
      overflow: hidden;
    }
    /* Green top accent bar on cards */
    .card::before {
      content: '';
      position: absolute;
      top: 0; left: 0; right: 0;
      height: 2px;
      background: linear-gradient(90deg, var(--purple), var(--green));
      opacity: 0.5;
    }
    .card-title {
      font-size: 0.6875rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.08em;
      color: var(--p-color-text-subdued);
      margin-bottom: var(--p-space-3);
    }

    /* KPI stat cards — compact row */
    .kpi-row {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
      gap: var(--p-space-3);
      margin-bottom: var(--p-space-4);
    }
    .kpi-card {
      background: var(--bg-card);
      border: 1px solid var(--p-color-border);
      border-radius: var(--p-radius);
      padding: var(--p-space-4) var(--p-space-4) var(--p-space-3);
      position: relative;
      overflow: hidden;
    }
    .kpi-card-accent {
      position: absolute;
      top: 0; left: 0; right: 0;
      height: 3px;
    }
    .kpi-label {
      font-size: 0.6875rem;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.07em;
      color: var(--p-color-text-subdued);
      margin-bottom: 0.375rem;
    }
    .kpi-value {
      font-size: 1.75rem;
      font-weight: 800;
      line-height: 1;
      color: #E8ECF0;
      letter-spacing: -0.02em;
    }
    .kpi-delta {
      display: inline-flex;
      align-items: center;
      gap: 3px;
      font-size: 0.75rem;
      font-weight: 600;
      margin-top: 0.375rem;
      padding: 2px 8px;
      border-radius: 10px;
    }
    .kpi-delta-up   { background: rgba(0,245,160,0.12); color: var(--green); }
    .kpi-delta-down { background: rgba(236,72,153,0.12); color: var(--pink); }
    .kpi-delta-neu  { background: rgba(255,255,255,0.06); color: var(--p-color-text-subdued); }

    /* Health score ring */
    .health-score {
      display: flex;
      align-items: center;
      gap: var(--p-space-5);
    }
    .score-circle {
      width: 72px; height: 72px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 1.5rem;
      font-weight: 800;
      flex-shrink: 0;
      position: relative;
      color: white;
    }
    .grade-A { background: radial-gradient(circle at 40% 40%, #00F5A0, #00a868); box-shadow: 0 0 20px rgba(0,245,160,0.3); }
    .grade-B { background: radial-gradient(circle at 40% 40%, #00d984, #007a4c); box-shadow: 0 0 20px rgba(0,200,120,0.2); }
    .grade-C { background: radial-gradient(circle at 40% 40%, #FFD700, #a88c00); box-shadow: 0 0 20px rgba(255,215,0,0.2); }
    .grade-D { background: radial-gradient(circle at 40% 40%, #FF8C00, #a35800); box-shadow: 0 0 16px rgba(255,140,0,0.2); }
    .grade-F { background: radial-gradient(circle at 40% 40%, #EC4899, #9d1260); box-shadow: 0 0 16px rgba(236,72,153,0.2); }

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
      font-size: 0.625rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      padding: 2px 8px;
      border-radius: 10px;
      white-space: nowrap;
      flex-shrink: 0;
    }
    .priority-high   { background: rgba(236,72,153,0.15); color: var(--pink); border: 1px solid rgba(236,72,153,0.3); }
    .priority-medium { background: rgba(255,215,0,0.12); color: var(--gold); border: 1px solid rgba(255,215,0,0.25); }
    .priority-low    { background: rgba(0,245,160,0.1); color: var(--green); border: 1px solid rgba(0,245,160,0.2); }

    /* Product table */
    .product-table {
      width: 100%; border-collapse: collapse; font-size: 0.875rem;
    }
    .product-table th {
      text-align: left; padding: var(--p-space-3);
      border-bottom: 1px solid var(--p-color-border);
      font-weight: 600; font-size: 0.6875rem;
      text-transform: uppercase; letter-spacing: 0.06em;
      color: var(--p-color-text-subdued);
    }
    .product-table td {
      padding: var(--p-space-3);
      border-bottom: 1px solid var(--p-color-border);
      color: var(--p-color-text);
    }
    .product-table tr:hover td { background: var(--bg-hover); }
    .score-bar {
      height: 5px; border-radius: 3px; background: rgba(255,255,255,0.07);
      overflow: hidden; width: 56px; display: inline-block; vertical-align: middle;
    }
    .score-fill { height: 100%; border-radius: 3px; }

    /* Settings form */
    .form-group { margin-bottom: var(--p-space-4); }
    .form-label {
      display: block; font-size: 0.875rem; font-weight: 500;
      margin-bottom: var(--p-space-2); color: var(--p-color-text);
    }
    .form-input, .form-select {
      width: 100%; padding: var(--p-space-2) var(--p-space-3);
      border: 1px solid var(--p-color-border);
      border-radius: 0.5rem;
      font-size: 0.875rem; font-family: var(--p-font);
      background: var(--bg-input); color: var(--p-color-text);
    }
    .form-input:focus, .form-select:focus {
      outline: none;
      border-color: rgba(0,245,160,0.4);
      box-shadow: 0 0 0 3px rgba(0,245,160,0.08);
    }
    .form-toggle {
      display: flex; align-items: center; gap: var(--p-space-3);
      cursor: pointer; color: var(--p-color-text);
    }

    /* Buttons */
    .btn {
      padding: 0.5rem 1.125rem;
      border: none; border-radius: 0.5rem;
      font-size: 0.875rem; font-weight: 600;
      cursor: pointer; transition: all 0.15s;
      font-family: var(--p-font);
    }
    .btn-primary {
      background: var(--green);
      color: #050E1F;
    }
    .btn-primary:hover { background: #00ddEE; transform: translateY(-1px); box-shadow: 0 4px 12px rgba(0,245,160,0.25); }
    .btn-outline {
      background: transparent;
      border: 1px solid var(--p-color-border);
      color: var(--p-color-text);
    }
    .btn-outline:hover { background: var(--bg-hover); border-color: rgba(255,255,255,0.15); }

    /* Loading */
    .loading-state { text-align: center; padding: 3rem; color: var(--p-color-text-subdued); }
    .spinner {
      width: 32px; height: 32px; margin: 0 auto var(--p-space-3);
      border: 2px solid var(--p-color-border);
      border-top-color: var(--green);
      border-radius: 50%;
      animation: spin 0.7s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }

    /* Empty state */
    .empty-state {
      text-align: center; padding: 2rem; color: var(--p-color-text-subdued);
    }
    .empty-state svg { margin-bottom: var(--p-space-3); }

    /* Grid */
    .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: var(--p-space-4); }
    @media (max-width: 680px) { .grid-2 { grid-template-columns: 1fr; } }

    /* Trend grid */
    .trend-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
      gap: var(--p-space-3);
    }

    /* Upgrade prompt */
    .upgrade-card {
      text-align: center;
      padding: 2.5rem;
      background: linear-gradient(135deg, var(--bg-surface) 0%, var(--purple-dim) 100%);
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
      background: rgba(0,180,255,0.08);
      border: 1px solid rgba(0,180,255,0.2);
      color: #A8D8F0;
    }
    .trial-banner-warning {
      background: rgba(255,215,0,0.08);
      border: 1px solid rgba(255,215,0,0.2);
      color: #D4B000;
    }
    .trial-banner-urgent {
      background: rgba(236,72,153,0.08);
      border: 1px solid rgba(236,72,153,0.2);
      color: #EC4899;
    }
    .trial-banner a { color: inherit; }
    .trial-banner .trial-text { flex: 1; }
    .trial-banner .trial-text strong { font-weight: 700; }
    .trial-banner .trial-cta { margin-left: var(--p-space-3); white-space: nowrap; }

    /* Review prompt banner */
    .review-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: var(--p-space-3) var(--p-space-4);
      border-radius: var(--p-radius);
      margin-bottom: var(--p-space-4);
      background: rgba(0,245,160,0.06);
      border: 1px solid rgba(0,245,160,0.15);
      font-size: 0.875rem;
    }
    .review-banner .review-text { flex: 1; color: rgba(0,245,160,0.85); }
    .review-banner .review-actions { display: flex; gap: var(--p-space-2); margin-left: var(--p-space-3); }
    .review-banner .btn-review {
      background: var(--green); color: #050E1F;
      border: none; padding: 0.375rem 0.875rem; border-radius: 6px;
      cursor: pointer; font-size: 0.8125rem; font-weight: 700;
    }
    .review-banner .btn-dismiss-review {
      background: transparent; color: var(--p-color-text-subdued);
      border: 1px solid var(--p-color-border); padding: 0.375rem 0.875rem;
      border-radius: 6px; cursor: pointer; font-size: 0.8125rem;
    }

    /* Guarantee badge */
    .guarantee-badge {
      display: inline-flex;
      align-items: center;
      gap: 0.375rem;
      padding: 0.2rem 0.625rem;
      background: rgba(0,245,160,0.08);
      border: 1px solid rgba(0,245,160,0.18);
      border-radius: 12px;
      font-size: 0.75rem;
      color: var(--green);
      font-weight: 500;
    }

    /* Pagination */
    .pagination {
      display: flex; justify-content: center;
      gap: var(--p-space-2); margin-top: var(--p-space-4);
    }

    /* AI Chat */
    .chat-container {
      display: flex; flex-direction: column; height: 520px;
    }
    .chat-messages {
      flex: 1; overflow-y: auto; padding: var(--p-space-3);
      border: 1px solid var(--p-color-border); border-radius: 0.5rem;
      margin-bottom: var(--p-space-3); background: var(--bg-input);
      scrollbar-width: thin;
      scrollbar-color: var(--purple) transparent;
    }
    .chat-msg { margin-bottom: var(--p-space-3); }
    .chat-msg.user { text-align: right; }
    .chat-msg .msg-bubble {
      display: inline-block; padding: 0.625rem var(--p-space-3);
      border-radius: 12px; max-width: 80%; text-align: left;
      font-size: 0.875rem; line-height: 1.55;
    }
    .chat-msg.user .msg-bubble {
      background: var(--purple);
      color: white;
    }
    .chat-msg.ai .msg-bubble {
      background: var(--bg-card-alt);
      border: 1px solid var(--p-color-border);
      color: var(--p-color-text);
    }
    .chat-input-row {
      display: flex; gap: var(--p-space-2);
    }
    .chat-input {
      flex: 1; padding: var(--p-space-2) var(--p-space-3);
      border: 1px solid var(--p-color-border); border-radius: 0.5rem;
      font-size: 0.875rem; font-family: var(--p-font);
      background: var(--bg-input); color: var(--p-color-text);
    }
    .chat-input:focus { outline: none; border-color: rgba(0,245,160,0.35); }

    /* Audit results */
    .audit-grid {
      display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
      gap: var(--p-space-3);
    }
    .audit-page-card {
      border: 1px solid var(--p-color-border); border-radius: var(--p-radius);
      padding: var(--p-space-3); background: var(--bg-card-alt);
    }
    .audit-page-card h4 {
      font-size: 0.8125rem; margin-bottom: var(--p-space-2);
      white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      color: var(--p-color-text);
    }
    .issue-tag {
      display: inline-block; font-size: 0.6875rem; padding: 2px 6px;
      border-radius: 4px; margin: 2px; font-weight: 500;
    }
    .issue-critical { background: rgba(236,72,153,0.12); color: var(--pink); border: 1px solid rgba(236,72,153,0.2); }
    .issue-warning  { background: rgba(255,215,0,0.1);  color: var(--gold); border: 1px solid rgba(255,215,0,0.2); }
    .issue-info     { background: rgba(0,245,160,0.08); color: var(--green); border: 1px solid rgba(0,245,160,0.15); }

    /* PageSpeed */
    .cwv-grid {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
      gap: var(--p-space-3); margin-top: var(--p-space-3);
    }
    .cwv-metric {
      text-align: center; padding: var(--p-space-3);
      border-radius: var(--p-radius); background: var(--bg-card-alt);
      border: 1px solid var(--p-color-border);
    }
    .cwv-value { font-size: 1.5rem; font-weight: 800; }
    .cwv-label { font-size: 0.6875rem; text-transform: uppercase; letter-spacing: 0.06em; color: var(--p-color-text-subdued); margin-top: 4px; }

    /* Rewrites */
    .rewrite-card {
      border: 1px solid var(--p-color-border); border-radius: var(--p-radius);
      padding: var(--p-space-4); margin-bottom: var(--p-space-3);
      background: var(--bg-card-alt);
    }
    .rewrite-diff { display: grid; grid-template-columns: 1fr 1fr; gap: var(--p-space-3); margin: var(--p-space-3) 0; }
    .diff-before, .diff-after {
      padding: var(--p-space-3); border-radius: 0.5rem; font-size: 0.8125rem;
    }
    .diff-before { background: rgba(236,72,153,0.08); border: 1px solid rgba(236,72,153,0.15); color: #f0a0c0; }
    .diff-after  { background: rgba(0,245,160,0.08); border: 1px solid rgba(0,245,160,0.15); color: var(--green); }
    .rewrite-actions { display: flex; gap: var(--p-space-2); }

    /* Schema */
    .schema-output {
      background: var(--bg-input); color: #a0c8a0; padding: var(--p-space-4);
      border-radius: var(--p-radius); border: 1px solid var(--p-color-border);
      font-family: 'Consolas', 'Monaco', monospace;
      font-size: 0.8125rem; overflow-x: auto; white-space: pre-wrap;
      max-height: 400px; overflow-y: auto;
    }

    /* Impact / Lifecycle */
    .impact-grid {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
      gap: var(--p-space-3); margin-bottom: var(--p-space-4);
    }
    .impact-metric {
      text-align: center; padding: var(--p-space-4);
      background: var(--bg-card-alt); border: 1px solid var(--p-color-border);
      border-radius: var(--p-radius);
    }
    .impact-metric .metric-value {
      font-size: 1.75rem; font-weight: 800; color: var(--green);
    }
    .impact-metric .metric-label {
      font-size: 0.6875rem; text-transform: uppercase; letter-spacing: 0.06em;
      color: var(--p-color-text-subdued); margin-top: 4px;
    }

    /* Recommendation cards */
    .rec-card {
      border: 1px solid var(--p-color-border); border-radius: var(--p-radius);
      padding: var(--p-space-3); margin-bottom: var(--p-space-2);
      display: flex; justify-content: space-between; align-items: center;
      background: var(--bg-card-alt);
    }
    .rec-card:hover { border-color: rgba(0,245,160,0.2); }
    .rec-card .rec-info { flex: 1; }
    .rec-card .rec-info strong { color: var(--p-color-text); }
    .rec-card .rec-actions { display: flex; gap: var(--p-space-2); }
    .status-badge {
      font-size: 0.625rem; font-weight: 700; text-transform: uppercase;
      letter-spacing: 0.05em; padding: 2px 8px;
      border-radius: 10px; display: inline-block; margin-left: var(--p-space-2);
    }
    .status-active      { background: rgba(0,180,255,0.12); color: var(--cyan); }
    .status-in-progress { background: rgba(255,215,0,0.12); color: var(--gold); }
    .status-completed   { background: rgba(0,245,160,0.1); color: var(--green); }
    .status-dismissed   { background: rgba(255,255,255,0.06); color: var(--p-color-text-subdued); }

    /* Improvement loop highlight box */
    .improvement-loop-banner {
      display: flex;
      align-items: flex-start;
      gap: var(--p-space-3);
      padding: var(--p-space-4);
      border-radius: var(--p-radius);
      background: linear-gradient(135deg, rgba(124,58,237,0.12) 0%, rgba(0,245,160,0.06) 100%);
      border: 1px solid rgba(124,58,237,0.25);
      margin-bottom: var(--p-space-4);
      font-size: 0.875rem;
    }
    .improvement-loop-banner .loop-icon { font-size: 1.5rem; flex-shrink: 0; }
    .improvement-loop-banner strong { color: var(--green); }

    /* Tab bar for sub-navigation */
    .tab-bar {
      display: flex; gap: var(--p-space-2); margin-bottom: var(--p-space-4);
      border-bottom: 1px solid var(--p-color-border); padding-bottom: var(--p-space-2);
    }
    .tab-btn {
      padding: var(--p-space-2) var(--p-space-3); border: none;
      background: none; cursor: pointer; font-size: 0.8125rem;
      color: var(--p-color-text-subdued); border-bottom: 2px solid transparent;
      font-family: var(--p-font);
    }
    .tab-btn.active { color: var(--green); border-bottom-color: var(--green); }

    /* Section header for pages */
    .page-header {
      margin-bottom: var(--p-space-5);
    }
    .page-header h2 {
      font-size: 1.375rem; font-weight: 800; color: var(--p-color-text);
      letter-spacing: -0.02em;
    }
    .page-header p {
      font-size: 0.875rem; color: var(--p-color-text-subdued); margin-top: 4px;
    }

    /* Verdict chips on improvement history */
    .verdict-positive { color: var(--green); font-weight: 600; }
    .verdict-negative { color: var(--pink); font-weight: 600; }
    .verdict-pending  { color: var(--p-color-text-subdued); }

    /* Scrollbars */
    * { scrollbar-width: thin; scrollbar-color: rgba(124,58,237,0.4) transparent; }
    ::-webkit-scrollbar { width: 5px; height: 5px; }
    ::-webkit-scrollbar-track { background: transparent; }
    ::-webkit-scrollbar-thumb { background: rgba(124,58,237,0.4); border-radius: 3px; }
  `;
}

/* ─── Client-side JavaScript ──────────────────────────────── */

function appScript(shop) {
  return `
    const SHOP = ${safeJsString(shop)};
    let currentPage = 'dashboard';
    let _appInitDone = false;

    /* ── Global error boundary ──────────────── */
    window.addEventListener('error', function(event) {
      console.error('[app] Uncaught error:', event.error);
      try {
        const main = document.getElementById('page-content');
        if (main && !_appInitDone) {
          main.innerHTML = '<div class="card" style="text-align:center;padding:2rem"><p style="color:var(--p-color-text-critical)">Something went wrong. Please reload the page.</p><button class="btn btn-primary" onclick="location.reload()">Reload</button></div>';
        }
      } catch { /* guard against DOM errors */ }
    });
    window.addEventListener('unhandledrejection', function(event) {
      console.error('[app] Unhandled promise rejection:', event.reason);
    });

    /* ── Startup timeout — detect stuck loading ── */
    var _startupTimer = setTimeout(function() {
      if (!_appInitDone) {
        console.error('[app] Startup timeout — dashboard did not load within 15s');
        var main = document.getElementById('page-content');
        if (main) {
          main.innerHTML =
            '<div class="card" style="text-align:center;padding:2rem">' +
            '<p style="color:var(--p-color-text-critical);font-weight:600;margin-bottom:0.75rem">Dashboard loading timed out</p>' +
            '<p style="color:var(--p-color-text-subdued);font-size:0.875rem;margin-bottom:1rem">' +
              'This usually means Shopify App Bridge could not initialize. ' +
              'Make sure you are opening this app from the Shopify admin.</p>' +
            '<button class="btn btn-primary" onclick="location.reload()">Reload</button>' +
            '</div>';
        }
      }
    }, 15000);

    /* ── App Bridge guard ────────────────────── */
    function getSessionToken() {
      if (typeof shopify === 'undefined' || !shopify || typeof shopify.idToken !== 'function') {
        return Promise.reject(new Error('Shopify App Bridge not available. Open this app from the Shopify admin.'));
      }
      // Race idToken against a 10s timeout so a hung App Bridge doesn't block forever
      return Promise.race([
        shopify.idToken(),
        new Promise(function(_, reject) {
          setTimeout(function() { reject(new Error('Session token request timed out. Please reload the page.')); }, 10000);
        })
      ]);
    }

    /* ── API helper ──────────────────────────── */
    async function api(path) {
      const token = await getSessionToken();
      const resp = await fetch('/shopify/api' + path, {
        headers: { 'Authorization': 'Bearer ' + token },
        signal: AbortSignal.timeout(30000)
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
      const token = await getSessionToken();
      const resp = await fetch('/shopify/api' + path, {
        method: 'POST',
        headers: {
          'Authorization': 'Bearer ' + token,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(60000)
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
      const planPrices = { starter: '$9/mo', growth: '$24/mo', pro: '$49/mo' };
      const planName = planNames[requiredPlan] || 'a higher plan';
      const planPrice = planPrices[requiredPlan] || '';
      return '<div class="card upgrade-card" style="text-align:center;padding:2.5rem">' +
        '<div style="font-size:2.5rem;margin-bottom:0.75rem">🔒</div>' +
        '<h3 style="margin-bottom:0.5rem;font-size:1.25rem;font-weight:800;color:var(--p-color-text)">' + escHtml(feature) + '</h3>' +
        '<p style="color:var(--p-color-text-subdued);margin-bottom:1.5rem;font-size:0.875rem">' +
          'Requires the <strong style="color:var(--p-color-text)">' + escHtml(planName) + '</strong> plan ' + (planPrice ? '(' + planPrice + ')' : '') + ' or higher.</p>' +
        '<button class="btn btn-primary" onclick="upgradePlan(\\'' + escHtml(requiredPlan) + '\\')" style="font-size:0.9375rem;padding:0.625rem 1.75rem">' +
          'Upgrade to ' + escHtml(planName) + ' →</button>' +
        '<div style="margin-top:1rem"><span class="guarantee-badge">🛡️ 9-day money-back guarantee</span></div>' +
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
        _appInitDone = true;
        clearTimeout(_startupTimer);
        document.getElementById('page-content').innerHTML = renderDashboard(data);
      } catch (err) {
        _appInitDone = true;
        clearTimeout(_startupTimer);
        console.error('[app] Dashboard load failed:', err);
        document.getElementById('page-content').innerHTML =
          '<div class="card" style="text-align:center;padding:2rem">' +
          '<p style="color:var(--p-color-text-critical);font-weight:600;margin-bottom:0.5rem">Unable to load dashboard</p>' +
          '<p style="color:var(--p-color-text-subdued);font-size:0.875rem;margin-bottom:1rem">' + escHtml(err.message) + '</p>' +
          '<button class="btn btn-primary" onclick="navigateTo(\\'dashboard\\')">Retry</button>' +
          '</div>';
      }
    }

    function renderDashboard(d) {
      const hs = d.healthScore || { score: 0, grade: 'F' };
      const staleNote = d.dataStale
        ? '<span style="font-size:0.75rem;color:var(--gold);margin-left:0.5rem">⟳ refreshing…</span>'
        : d.extraction && d.extraction.status === 'running'
        ? '<span style="font-size:0.75rem;color:var(--gold);margin-left:0.5rem">⟳ extracting…</span>'
        : '';

      let html = '';

      // Banners
      html += renderTrialBanner(d.billing);
      html += renderReviewBanner(d);

      // Page header
      html += '<div class="page-header">';
      html += '<h2>SEO Dashboard' + staleNote + '</h2>';
      const lastSync = d.lastSync ? '<span>Last synced ' + relativeTime(d.lastSync) + '</span>' : '';
      const gscBtn = d.gscConnected ? '' : '<button class="btn btn-outline" style="font-size:0.75rem;padding:4px 12px" onclick="navigateTo(\\'settings\\')">Connect GSC</button>';
      html += '<div style="display:flex;align-items:center;gap:var(--p-space-3);margin-top:4px;font-size:0.8125rem;color:var(--p-color-text-subdued)">' + lastSync + gscBtn + '</div>';
      html += '</div>';

      // ── KPI ROW ──────────────────────────────────────────────────
      html += '<div class="kpi-row">';

      // Health score KPI
      const scoreColor = hs.grade === 'A' ? 'var(--green)' : hs.grade === 'B' ? '#00d984' : hs.grade === 'C' ? 'var(--gold)' : hs.grade === 'D' ? '#FF8C00' : 'var(--pink)';
      html += '<div class="kpi-card">';
      html += '<div class="kpi-card-accent" style="background:' + scoreColor + '"></div>';
      html += '<div class="kpi-label">Health Score</div>';
      html += '<div class="kpi-value" style="color:' + scoreColor + '">' + hs.score + '</div>';
      html += '<div class="kpi-delta kpi-delta-neu">Grade ' + hs.grade + '</div>';
      html += '</div>';

      if (d.trends && d.trends.clicks !== null) {
        // Clicks KPI
        html += '<div class="kpi-card">';
        html += '<div class="kpi-card-accent" style="background:var(--green)"></div>';
        html += '<div class="kpi-label">Organic Clicks</div>';
        html += '<div class="kpi-value">' + fmtNum(d.trends.clicks) + '</div>';
        html += renderKpiDelta(d.trends.clicksDelta) + '</div>';

        // Impressions KPI
        html += '<div class="kpi-card">';
        html += '<div class="kpi-card-accent" style="background:var(--purple)"></div>';
        html += '<div class="kpi-label">Impressions</div>';
        html += '<div class="kpi-value">' + fmtNum(d.trends.impressions) + '</div>';
        html += renderKpiDelta(d.trends.impressionsDelta) + '</div>';

        // Avg Position KPI (lower = better)
        if (d.trends.position !== null) {
          html += '<div class="kpi-card">';
          html += '<div class="kpi-card-accent" style="background:var(--cyan)"></div>';
          html += '<div class="kpi-label">Avg Position</div>';
          html += '<div class="kpi-value">' + (d.trends.position ? d.trends.position.toFixed(1) : '—') + '</div>';
          html += renderKpiDelta(d.trends.positionDelta, true) + '</div>';
        }
      } else {
        html += '<div class="kpi-card" style="grid-column:span 3">';
        html += '<div class="kpi-card-accent" style="background:var(--green)"></div>';
        html += '<div style="color:var(--p-color-text-subdued);font-size:0.875rem">Connect Google Search Console to see organic clicks, impressions, and real keyword rankings.</div>';
        html += '<button class="btn btn-primary" style="margin-top:var(--p-space-3);font-size:0.8125rem" onclick="navigateTo(\\'settings\\')">Connect GSC →</button>';
        html += '</div>';
      }

      // Issues KPI
      const issueCount = (d.opportunities || []).filter(o => o.priority === 'high').length;
      html += '<div class="kpi-card">';
      html += '<div class="kpi-card-accent" style="background:var(--pink)"></div>';
      html += '<div class="kpi-label">Critical Issues</div>';
      html += '<div class="kpi-value" style="color:' + (issueCount > 0 ? 'var(--pink)' : 'var(--green)') + '">' + issueCount + '</div>';
      html += '<div class="kpi-delta ' + (issueCount > 0 ? 'kpi-delta-down' : 'kpi-delta-up') + '">' + (issueCount > 0 ? 'Need attention' : 'All clear') + '</div>';
      html += '</div>';

      html += '</div>'; // end .kpi-row

      // ── MAIN CONTENT ROW ────────────────────────────────────────
      const hasTrends = d.trends && d.trends.clicksHistory && d.trends.clicksHistory.length > 1;
      if (hasTrends) {
        html += '<div class="grid-2">';

        // Traffic mini-chart + top pages
        html += '<div class="card" style="grid-column:1/2">';
        html += '<div class="card-title">28-Day Traffic Trend</div>';
        html += renderSparkChart(d.trends.clicksHistory, d.trends.impressionsHistory);
        html += '</div>';

        // Top opportunities in right col summary
        html += '<div class="card" style="grid-column:2/3">';
        html += '<div class="card-title">Top Opportunities</div>';
        if (d.opportunities && d.opportunities.length > 0) {
          html += '<ul class="opp-list">';
          d.opportunities.slice(0, ${PAGINATION.DASHBOARD_TOP_OPPORTUNITIES}).forEach(o => {
            html += '<li class="opp-item">';
            html += '<span class="opp-badge priority-' + o.priority + '">' + o.priority + '</span>';
            html += '<div><div style="font-size:0.875rem;font-weight:600;color:var(--p-color-text)">' + escHtml(o.title) + '</div>';
            html += '<div style="font-size:0.8125rem;color:var(--p-color-text-subdued);margin-top:2px">' + escHtml(o.suggestion) + '</div></div>';
            html += '</li>';
          });
          html += '</ul>';
          html += '<button class="btn btn-outline" style="margin-top:var(--p-space-3);width:100%;font-size:0.8125rem" onclick="navigateTo(\\'audit\\')">Run Full Audit →</button>';
        } else {
          html += '<p class="empty-state">No opportunities yet. Run an audit to discover them.</p>';
          html += '<button class="btn btn-primary" style="margin-top:var(--p-space-2)" onclick="navigateTo(\\'audit\\')">Run SEO Audit →</button>';
        }
        html += '</div>';

        html += '</div>'; // end .grid-2
      } else {
        // No trend data — show single-column opportunities
        html += '<div class="card">';
        html += '<div class="card-title">Top Opportunities</div>';
        if (d.opportunities && d.opportunities.length > 0) {
          html += '<ul class="opp-list">';
          d.opportunities.slice(0, ${PAGINATION.DASHBOARD_TOP_OPPORTUNITIES}).forEach(o => {
            html += '<li class="opp-item">';
            html += '<span class="opp-badge priority-' + o.priority + '">' + o.priority + '</span>';
            html += '<div><div style="font-size:0.875rem;font-weight:600">' + escHtml(o.title) + '</div>';
            html += '<div style="font-size:0.8125rem;color:var(--p-color-text-subdued);margin-top:2px">' + escHtml(o.suggestion) + '</div></div>';
            html += '</li>';
          });
          html += '</ul>';
        } else {
          html += '<p class="empty-state">No opportunities detected yet. Data will appear after first extraction.</p>';
        }
        html += '</div>';
      }

      // ── IMPROVEMENT LOOP BANNER ─────────────────────────────────
      const completedImprovements = (d.aiRecommendations || []).filter(r => r.status === 'completed').length;
      if (completedImprovements > 0) {
        html += '<div class="improvement-loop-banner">';
        html += '<div class="loop-icon">📈</div>';
        html += '<div><strong>' + completedImprovements + ' improvement' + (completedImprovements > 1 ? 's' : '') + ' completed</strong> — ';
        html += 'AXEO measures whether your changes actually moved rankings. ';
        html += '<a href="#" onclick="navigateTo(\\'improvements\\');return false" style="color:var(--cyan)">View impact →</a></div>';
        html += '</div>';
      }

      // ── AI RECOMMENDATIONS ──────────────────────────────────────
      if (d.aiRecommendations && d.aiRecommendations.length > 0) {
        const activeRecs = d.aiRecommendations.filter(r => r.status === 'active' || !r.status);
        if (activeRecs.length > 0) {
          html += '<div class="card">';
          html += '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:var(--p-space-3)">';
          html += '<div class="card-title" style="margin-bottom:0">AI Recommendations</div>';
          html += '<button class="btn btn-outline" style="font-size:0.75rem;padding:4px 10px" onclick="navigateTo(\\'improvements\\')">View All →</button>';
          html += '</div>';
          activeRecs.slice(0, 5).forEach(rec => {
            const status = rec.status || 'active';
            const statusClass = 'status-' + status.replace(' ', '-');
            html += '<div class="rec-card">';
            html += '<div class="rec-info">';
            html += '<strong>' + escHtml(rec.title) + '</strong>';
            html += '<span class="status-badge ' + statusClass + '">' + status + '</span>';
            html += '<div style="font-size:0.8125rem;color:var(--p-color-text-subdued);margin-top:4px">';
            html += escHtml(rec.category || '') + (rec.category ? ' · ' : '') + escHtml(rec.priority || 'medium') + ' priority';
            html += '</div></div>';
            html += '<div class="rec-actions">';
            html += '<button class="btn btn-primary" style="font-size:0.75rem;padding:4px 10px" onclick="recAction(\\'' + escHtml(rec.id) + '\\', \\'start\\')">Start</button>';
            html += '<button class="btn btn-outline" style="font-size:0.75rem;padding:4px 10px" onclick="recAction(\\'' + escHtml(rec.id) + '\\', \\'dismiss\\')">Skip</button>';
            html += '</div></div>';
          });
          html += '</div>';
        }
      } else if (d.aiRecommendations === null) {
        html += renderUpgradePrompt('AI Recommendations', 'growth');
      }

      // ── QUICK ACTIONS ROW ───────────────────────────────────────
      html += '<div style="display:flex;gap:var(--p-space-2);flex-wrap:wrap;margin-bottom:var(--p-space-4)">';
      html += '<button class="btn btn-primary" onclick="navigateTo(\\'audit\\')">Run SEO Audit</button>';
      html += '<button class="btn btn-outline" onclick="navigateTo(\\'pagespeed\\')">Test PageSpeed</button>';
      html += '<button class="btn btn-outline" onclick="navigateTo(\\'ai-chat\\')">Ask AI</button>';
      html += '<button class="btn btn-outline" onclick="navigateTo(\\'rewrites\\')">AI Rewrites</button>';
      html += '<button class="btn btn-outline" onclick="navigateTo(\\'schema\\')">Schema Markup</button>';
      html += '</div>';

      return html;
    }

    // Render a tiny SVG sparkline chart for clicks + impressions history
    function renderSparkChart(clicksHistory, impressionsHistory) {
      if (!clicksHistory || clicksHistory.length < 2) return '';
      const W = 360, H = 100;
      const maxC = Math.max(...clicksHistory, 1);
      const maxI = Math.max(...impressionsHistory || [], 1);
      const n = clicksHistory.length;
      const px = (i) => Math.round((i / (n - 1)) * W);
      const pyC = (v) => Math.round(H - (v / maxC) * H * 0.9 - 5);
      const pyI = (v) => Math.round(H - (v / maxI) * H * 0.9 - 5);
      const cPts = clicksHistory.map((v, i) => px(i) + ',' + pyC(v)).join(' ');
      const iPts = (impressionsHistory || []).map((v, i) => px(i) + ',' + pyI(v)).join(' ');
      const fillC = 'M0,' + H + ' L' + clicksHistory.map((v, i) => px(i) + ',' + pyC(v)).join(' L') + ' L' + W + ',' + H + ' Z';
      const fillI = 'M0,' + H + ' L' + (impressionsHistory || []).map((v, i) => px(i) + ',' + pyI(v)).join(' L') + ' L' + W + ',' + H + ' Z';

      let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" fill="none" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:100px;display:block">';
      svg += '<defs>';
      svg += '<linearGradient id="gc" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="#00F5A0" stop-opacity="0.25"/><stop offset="100%" stop-color="#00F5A0" stop-opacity="0"/></linearGradient>';
      svg += '<linearGradient id="gi" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="#7C3AED" stop-opacity="0.2"/><stop offset="100%" stop-color="#7C3AED" stop-opacity="0"/></linearGradient>';
      svg += '</defs>';
      if (impressionsHistory && impressionsHistory.length > 1) {
        svg += '<path d="' + fillI + '" fill="url(#gi)"/>';
        svg += '<polyline points="' + iPts + '" stroke="#7C3AED" stroke-width="1.5" fill="none" stroke-linejoin="round"/>';
      }
      svg += '<path d="' + fillC + '" fill="url(#gc)"/>';
      svg += '<polyline points="' + cPts + '" stroke="#00F5A0" stroke-width="2" fill="none" stroke-linejoin="round"/>';
      svg += '</svg>';

      let legend = '<div style="display:flex;gap:var(--p-space-4);margin-top:var(--p-space-2);font-size:0.75rem">';
      legend += '<span style="display:flex;align-items:center;gap:6px"><span style="display:inline-block;width:12px;height:2px;background:var(--green);border-radius:1px"></span>Clicks</span>';
      if (impressionsHistory && impressionsHistory.length > 1) {
        legend += '<span style="display:flex;align-items:center;gap:6px"><span style="display:inline-block;width:12px;height:2px;background:var(--purple);border-radius:1px"></span>Impressions</span>';
      }
      legend += '</div>';
      return svg + legend;
    }

    // Format large numbers compactly
    function fmtNum(n) {
      if (n === null || n === undefined) return '—';
      if (n >= 1000000) return (n / 1000000).toFixed(1) + 'M';
      if (n >= 1000) return (n / 1000).toFixed(1) + 'K';
      return String(n);
    }

    // Relative time helper
    function relativeTime(iso) {
      if (!iso) return '';
      const diff = Date.now() - new Date(iso).getTime();
      const mins = Math.floor(diff / 60000);
      if (mins < 2) return 'just now';
      if (mins < 60) return mins + 'm ago';
      const hrs = Math.floor(mins / 60);
      if (hrs < 24) return hrs + 'h ago';
      return Math.floor(hrs / 24) + 'd ago';
    }

    // KPI delta badge
    function renderKpiDelta(delta, lowerBetter) {
      if (delta === null || delta === undefined) return '<div class="kpi-delta kpi-delta-neu">—</div>';
      const isPositive = lowerBetter ? delta < 0 : delta > 0;
      const cls = isPositive ? 'kpi-delta-up' : (delta === 0 ? 'kpi-delta-neu' : 'kpi-delta-down');
      const arrow = delta > 0 ? '↑' : delta < 0 ? '↓' : '';
      const pct = (Math.abs(delta) * 100).toFixed(1) + '%';
      return '<div class="kpi-delta ' + cls + '">' + arrow + ' ' + pct + '</div>';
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

      if (daysLeft >= 6) {
        // Day 1-4 of trial — welcome + explore (no credit card messaging)
        bannerClass = 'trial-banner-info';
        icon = '🎉';
        message = '<strong>' + daysLeft + ' days left</strong> in your free ' + escHtml(planName) + ' trial — no credit card needed! ' +
          'Try <a href="#" onclick="event.preventDefault();navigateTo(\\'ai-chat\\')" style="color:inherit;font-weight:600">AI Chat</a>, ' +
          '<a href="#" onclick="event.preventDefault();navigateTo(\\'rewrites\\')" style="color:inherit;font-weight:600">Content Rewrites</a>, or ' +
          '<a href="#" onclick="event.preventDefault();navigateTo(\\'audit\\')" style="color:inherit;font-weight:600">SEO Audit</a>.';
      } else if (daysLeft >= 3) {
        // Day 5-7 — subscribe nudge with guarantee
        bannerClass = 'trial-banner-warning';
        icon = '⏳';
        message = '<strong>' + daysLeft + ' days left</strong> in your trial. ' +
          'Subscribe to keep your SEO improvements. ' +
          '<span class="guarantee-badge">🛡️ 9-day money-back guarantee</span>';
      } else {
        // Day 8-9 — urgent, last chance
        bannerClass = 'trial-banner-urgent';
        icon = '🔔';
        message = '<strong>Trial ends ' + (daysLeft <= 1 ? 'tomorrow' : 'in ' + daysLeft + ' days') + '!</strong> Subscribe now to keep access to all features. ' +
          '<span class="guarantee-badge">🛡️ Risk-free — 9-day money-back guarantee</span>';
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
      const dismissed = localStorage.getItem('axeo-review-dismissed');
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
          '⭐ <strong>Enjoying AXEO?</strong> ' +
          'A review helps other merchants discover us on the Shopify App Store. It only takes a minute!' +
        '</div>' +
        '<div class="review-actions">' +
          '<button class="btn-review" onclick="openReviewPage()">Write a Review</button>' +
          '<button class="btn-dismiss-review" onclick="dismissReviewBanner()">Maybe Later</button>' +
        '</div></div>';
    }

    function openReviewPage() {
      // Open the Shopify App Store review page in a new tab
      window.open('https://apps.shopify.com/axeo#reviews', '_blank');
      // Track that they clicked (don\\'t show again for 30 days)
      localStorage.setItem('axeo-review-dismissed', Date.now().toString());
    }

    function dismissReviewBanner() {
      localStorage.setItem('axeo-review-dismissed', Date.now().toString());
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
      let html = '';
      html += '<div class="page-header"><h2>Products</h2><p>SEO score for every product in your catalog.</p></div>';

      if (!d.products || d.products.length === 0) {
        return html + '<div class="card empty-state">No product data yet. Trigger an extraction from Settings.</div>';
      }
      html += '<div class="card">';
      html += '<table class="product-table"><thead><tr>';
      html += '<th>Product</th><th>SEO Score</th><th>Title Len</th><th>Desc Len</th><th>Alt Text</th>';
      html += '</tr></thead><tbody>';

      d.products.forEach(p => {
        const color = p.score >= ${UI.SCORE_GOOD} ? 'var(--green)' : p.score >= ${UI.SCORE_OK} ? 'var(--gold)' : 'var(--pink)';
        html += '<tr>';
        html += '<td><strong style="color:var(--p-color-text)">' + escHtml(p.title) + '</strong></td>';
        html += '<td><span class="score-bar"><span class="score-fill" style="width:' + p.score + '%;background:' + color + '"></span></span> <span style="color:' + color + ';font-weight:600">' + p.score + '</span></td>';
        html += '<td>' + (p.seo.titleLength > 0 ? p.seo.titleLength + ' ch' : '<span style="color:var(--pink)">Missing</span>') + '</td>';
        html += '<td>' + (p.seo.descriptionLength > 0 ? p.seo.descriptionLength + ' ch' : '<span style="color:var(--pink)">Missing</span>') + '</td>';
        html += '<td>' + (p.seo.imageAltMissing > 0 ? '<span style="color:var(--gold)">' + p.seo.imageAltMissing + ' missing</span>' : '<span style="color:var(--green)">✓</span>') + '</td>';
        html += '</tr>';
      });
      html += '</tbody></table>';

      if (d.pagination.totalPages > 1) {
        html += '<div class="pagination">';
        for (let i = 1; i <= d.pagination.totalPages; i++) {
          const cls = i === d.pagination.page ? 'btn btn-primary' : 'btn btn-outline';
          html += '<button class="' + cls + '" style="font-size:0.8125rem;padding:4px 12px" onclick="loadProducts(' + i + ')">' + i + '</button>';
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
      let html = '';

      html += '<div class="page-header">';
      html += '<h2>Improvement Loop</h2>';
      html += '<p>Every SEO change you make is tracked. AXEO measures whether it actually moved your Google rankings.</p>';
      html += '</div>';

      // Impact summary row
      const imps = d.improvements || [];
      const total = imps.length;
      const positive = imps.filter(i => i.verdict === 'positive').length;
      const pending = imps.filter(i => !i.verdict || i.verdict === 'pending').length;
      const negative = imps.filter(i => i.verdict === 'negative').length;

      html += '<div class="impact-grid">';
      html += '<div class="impact-metric"><div class="metric-value" style="color:var(--p-color-text)">' + total + '</div><div class="metric-label">Total Changes</div></div>';
      html += '<div class="impact-metric"><div class="metric-value" style="color:var(--green)">' + positive + '</div><div class="metric-label">Improved Rankings</div></div>';
      html += '<div class="impact-metric"><div class="metric-value" style="color:var(--gold)">' + pending + '</div><div class="metric-label">Measuring</div></div>';
      html += '<div class="impact-metric"><div class="metric-value" style="color:var(--pink)">' + negative + '</div><div class="metric-label">Negative Results</div></div>';
      html += '</div>';

      if (total === 0) {
        html += '<div class="card">';
        html += '<div style="text-align:center;padding:2rem">';
        html += '<div style="font-size:2.5rem;margin-bottom:1rem">📈</div>';
        html += '<div style="font-size:1.125rem;font-weight:700;margin-bottom:0.5rem;color:var(--p-color-text)">Start Your Improvement Loop</div>';
        html += '<div style="font-size:0.875rem;color:var(--p-color-text-subdued);max-width:400px;margin:0 auto 1.5rem">Apply an AI recommendation and AXEO will track whether your rankings improved, held, or dropped over the following 14 days.</div>';
        html += '<button class="btn btn-primary" onclick="navigateTo(\\'ai-chat\\')">Get AI Recommendations →</button>';
        html += '</div></div>';
        return html;
      }

      html += '<div class="card">';
      html += '<div class="card-title">Change History</div>';

      imps.forEach(imp => {
        const verdict = imp.verdict || 'pending';
        const vcls = verdict === 'positive' ? 'verdict-positive' : verdict === 'negative' ? 'verdict-negative' : 'verdict-pending';
        const verdictIcon = verdict === 'positive' ? '↑' : verdict === 'negative' ? '↓' : '•';
        const verdictLabel = verdict === 'positive' ? 'Ranking Up' : verdict === 'negative' ? 'Ranking Down' : 'Measuring';
        const borderColor = verdict === 'positive' ? 'var(--green)' : verdict === 'negative' ? 'var(--pink)' : 'rgba(255,255,255,0.06)';

        html += '<div style="border-left:3px solid ' + borderColor + ';padding:var(--p-space-3) var(--p-space-3) var(--p-space-3) var(--p-space-4);margin-bottom:var(--p-space-3);background:var(--bg-card-alt);border-radius:0 0.5rem 0.5rem 0">';
        html += '<div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:var(--p-space-2)">';
        html += '<div>';
        html += '<div style="font-size:0.875rem;font-weight:600;color:var(--p-color-text)">' + escHtml(imp.url || imp.entityType || 'Store Change') + '</div>';
        if (imp.description) {
          html += '<div style="font-size:0.8125rem;color:var(--p-color-text-subdued);margin-top:3px">' + escHtml(imp.description) + '</div>';
        }
        if (imp.changedAt) {
          html += '<div style="font-size:0.75rem;color:var(--p-color-text-subdued);margin-top:4px">Applied ' + relativeTime(imp.changedAt) + '</div>';
        }
        html += '</div>';
        html += '<div style="display:flex;align-items:center;gap:var(--p-space-2);flex-shrink:0">';

        // Before/after position if available
        if (imp.positionBefore !== null && imp.positionBefore !== undefined && imp.positionAfter !== null && imp.positionAfter !== undefined) {
          html += '<span style="font-size:0.75rem;color:var(--p-color-text-subdued);background:var(--bg-input);padding:3px 8px;border-radius:6px">Pos ' + imp.positionBefore.toFixed(1) + ' → ' + imp.positionAfter.toFixed(1) + '</span>';
        }
        if (imp.clicksBefore !== null && imp.clicksBefore !== undefined && imp.clicksAfter !== null && imp.clicksAfter !== undefined) {
          const delta = imp.clicksAfter - imp.clicksBefore;
          const dStr = (delta > 0 ? '+' : '') + delta;
          const dColor = delta > 0 ? 'var(--green)' : delta < 0 ? 'var(--pink)' : 'var(--p-color-text-subdued)';
          html += '<span style="font-size:0.75rem;color:' + dColor + ';background:var(--bg-input);padding:3px 8px;border-radius:6px">Clicks ' + dStr + '</span>';
        }

        html += '<span class="' + vcls + '" style="font-size:0.875rem;font-weight:700">' + verdictIcon + ' ' + verdictLabel + '</span>';
        html += '</div></div></div>';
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
      let html = '';
      html += '<div class="page-header"><h2>SEO Audit</h2><p>Crawl your store to discover hidden issues — missing H1s, thin content, schema gaps, and more.</p></div>';
      html += '<div class="card">';
      html += '<div style="display:flex;align-items:center;gap:var(--p-space-3);flex-wrap:wrap">';
      html += '<button class="btn btn-primary" id="run-audit-btn" onclick="runAudit()">Run Full SEO Audit</button>';
      if (auditData && auditData.auditedAt) {
        html += '<span style="font-size:0.75rem;color:var(--p-color-text-subdued)">Last run ' + relativeTime(auditData.auditedAt) + '</span>';
      }
      html += '</div>';
      html += '<div id="audit-results">';
      if (auditData && auditData.success) {
        html += renderAuditResults(auditData);
      }
      html += '</div></div>';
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
      let html = '';
      html += '<div class="page-header"><h2>PageSpeed & Core Web Vitals</h2><p>Core Web Vitals directly impact Google rankings. Mobile matters most \u2014 it&#39;s how Google crawls your store.</p></div>';
      html += '<div class="card">';
      html += '<div style="display:flex;align-items:center;gap:var(--p-space-2);flex-wrap:wrap">';
      html += '<button class="btn btn-primary" onclick="runPageSpeedTest(&#39;mobile&#39;)">📱 Test Mobile</button>';
      html += '<button class="btn btn-outline" onclick="runPageSpeedTest(&#39;desktop&#39;)">🖥 Test Desktop</button>';
      if (cachedData && cachedData.testedAt) {
        html += '<span style="font-size:0.75rem;color:var(--p-color-text-subdued)">Last tested ' + relativeTime(cachedData.testedAt) + '</span>';
      }
      html += '</div>';
      html += '<div id="psi-results" style="margin-top:var(--p-space-4)">';
      if (cachedData && cachedData.success) {
        html += renderPageSpeedResults(cachedData, cachedData.strategy || 'mobile');
      }
      html += '</div></div>';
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
          var scoreColor = page.score >= 90 ? 'var(--green)' : page.score >= 50 ? 'var(--gold)' : 'var(--pink)';
          html += '<div class="card" style="margin-bottom:var(--p-space-3)">';
          html += '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:var(--p-space-3)">';
          html += '<strong style="font-size:0.8125rem;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1">' + escHtml(page.url) + '</strong>';
          html += '<div class="score-circle" style="width:50px;height:50px;font-size:1.25rem;background:' + scoreColor + ';flex-shrink:0;margin-left:var(--p-space-3)">' + (page.score || 0) + '</div>';
          html += '</div>';

          // Core Web Vitals
          if (page.cwv) {
            html += '<div class="cwv-grid">';
            if (page.cwv.lcp != null) {
              var lcpColor = page.cwv.lcp <= 2500 ? 'var(--green)' : page.cwv.lcp <= 4000 ? 'var(--gold)' : 'var(--pink)';
              html += '<div class="cwv-metric"><div class="cwv-value" style="color:' + lcpColor + '">' + (page.cwv.lcp / 1000).toFixed(1) + 's</div><div class="cwv-label">LCP</div></div>';
            }
            if (page.cwv.fid != null) {
              var fidColor = page.cwv.fid <= 100 ? 'var(--green)' : page.cwv.fid <= 300 ? 'var(--gold)' : 'var(--pink)';
              html += '<div class="cwv-metric"><div class="cwv-value" style="color:' + fidColor + '">' + page.cwv.fid + 'ms</div><div class="cwv-label">FID</div></div>';
            }
            if (page.cwv.cls != null) {
              var clsColor = page.cwv.cls <= 0.1 ? 'var(--green)' : page.cwv.cls <= 0.25 ? 'var(--gold)' : 'var(--pink)';
              html += '<div class="cwv-metric"><div class="cwv-value" style="color:' + clsColor + '">' + page.cwv.cls.toFixed(3) + '</div><div class="cwv-label">CLS</div></div>';
            }
            if (page.cwv.inp != null) {
              var inpColor = page.cwv.inp <= 200 ? 'var(--green)' : page.cwv.inp <= 500 ? 'var(--gold)' : 'var(--pink)';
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
      let html = '';
      html += '<div class="page-header"><h2>AI SEO Assistant</h2><p>Your AI knows your store&#39;s actual GSC data, product catalog, and audit results \u2014 not just generic SEO advice.</p></div>';
      html += '<div class="card">';
      html += '<p style="margin-bottom:var(--p-space-3);font-size:0.8125rem;color:var(--p-color-text-subdued)">Try: <em style="color:var(--cyan)">"Which of my products has the best ranking potential?"</em></p>';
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
      let html = '';
      html += '<div class="page-header"><h2>AI Content Rewrites</h2><p>AI-generated title and meta description improvements. Review each and apply with one click.</p></div>';
      html += '<div class="card">';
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
      let html = '';
      html += '<div class="page-header"><h2>Schema Markup Generator</h2><p>Generate AI-enhanced JSON-LD structured data to unlock rich snippets in Google search results.</p></div>';
      html += '<div class="card">';
      html += '<p style="margin-bottom:var(--p-space-3);font-size:0.8125rem;color:var(--p-color-text-subdued)">Rich schema markup helps search engines understand your products and can unlock rich snippets.</p>';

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

      html += '<div class="page-header">';
      html += '<h2>Settings</h2>';
      html += '<p>Manage your integrations and app preferences.</p>';
      html += '</div>';

      // GSC connection card — styled as integration card
      html += '<div class="card" style="margin-bottom:var(--p-space-4)">';
      if (s.gscConnected) {
        html += '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:var(--p-space-3)">';
        html += '<div style="display:flex;align-items:center;gap:var(--p-space-3)">';
        html += '<div style="width:44px;height:44px;background:rgba(0,245,160,0.1);border:1px solid rgba(0,245,160,0.2);border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:1.25rem">G</div>';
        html += '<div>';
        html += '<div style="font-weight:700;color:var(--p-color-text)">Google Search Console</div>';
        html += '<div style="font-size:0.8125rem;color:var(--green);margin-top:2px">✓ Connected · ' + escHtml(s.gscProperty || '') + '</div>';
        html += '</div></div>';
        html += '<button class="btn btn-outline" style="font-size:0.8125rem" onclick="connectGsc()">Reconnect</button>';
        html += '</div>';
      } else {
        html += '<div class="card-title">Google Search Console</div>';
        html += '<div style="display:flex;align-items:flex-start;gap:var(--p-space-4)">';
        html += '<div style="width:44px;height:44px;background:var(--bg-card-alt);border:1px solid var(--p-color-border);border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:1.25rem;flex-shrink:0">G</div>';
        html += '<div style="flex:1">';
        html += '<div style="font-weight:600;margin-bottom:4px">Connect Google Search Console</div>';
        html += '<div style="font-size:0.8125rem;color:var(--p-color-text-subdued);margin-bottom:var(--p-space-3)">Unlock organic traffic trends, keyword rankings, and the data behind every AI recommendation. Shopify Analytics can&#39;t show you this.</div>';
        html += '<button class="btn btn-primary" onclick="connectGsc()">Connect GSC →</button>';
        html += '</div></div>';
      }
      html += '</div>';

      // Current plan card
      if (billing) {
        const planNames = { starter: 'Starter', growth: 'Growth', pro: 'Pro' };
        const planPrices = { starter: '$9/mo', growth: '$24/mo', pro: '$49/mo' };
        const planLabel = planNames[billing.planId] || billing.planId;
        const planPrice = planPrices[billing.planId] || '';
        const planColor = billing.planId === 'pro' ? 'var(--gold)' : billing.planId === 'growth' ? 'var(--cyan)' : 'var(--green)';

        html += '<div class="card">';
        html += '<div class="card-title">Current Plan</div>';
        html += '<div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:var(--p-space-3)">';
        html += '<div>';
        html += '<div style="font-size:1.25rem;font-weight:800;color:' + planColor + '">' + planLabel + ' <span style="font-size:0.875rem;font-weight:500;color:var(--p-color-text-subdued)">' + planPrice + '</span></div>';
        if (billing.inTrial && billing.trialEndsAt) {
          const daysLeft = Math.max(0, Math.ceil((new Date(billing.trialEndsAt) - new Date()) / (1000 * 60 * 60 * 24)));
          html += '<div style="font-size:0.8125rem;color:var(--gold);margin-top:4px">Free trial: ' + daysLeft + ' days remaining</div>';
        } else if (billing.isActive) {
          html += '<div style="font-size:0.8125rem;color:var(--green);margin-top:4px">✓ Active subscription</div>';
        }
        html += '</div>';
        html += '<div style="display:flex;gap:var(--p-space-2);align-items:center">';
        html += '<span class="guarantee-badge">🛡️ 9-day refund guarantee</span>';
        if (billing.planId !== 'pro') {
          html += '<button class="btn btn-primary" style="font-size:0.8125rem" onclick="upgradePlan(\\'pro\\')">Upgrade to Pro</button>';
        }
        html += '</div></div></div>';
      }

      // App settings card
      html += '<div class="card"><div class="card-title">App Settings</div>';
      html += '<div class="form-group">';
      html += '<label class="form-label">Data Extraction Frequency</label>';
      html += '<select class="form-select" id="set-frequency">';
      html += '<option value="daily"' + (s.extractionFrequency === 'daily' ? ' selected' : '') + '>Daily (recommended)</option>';
      html += '<option value="weekly"' + (s.extractionFrequency === 'weekly' ? ' selected' : '') + '>Weekly</option>';
      html += '</select></div>';
      html += '<div class="form-group"><label class="form-toggle">';
      html += '<input type="checkbox" id="set-notifications"' + (s.notificationsEnabled ? ' checked' : '') + '>';
      html += ' &nbsp;In-app notifications</label></div>';
      html += '<div class="form-group"><label class="form-toggle">';
      html += '<input type="checkbox" id="set-auto"' + (s.autoAnalysis ? ' checked' : '') + '>';
      html += ' &nbsp;Auto-analyze on content changes</label></div>';
      html += '<div style="display:flex;gap:var(--p-space-3)">';
      html += '<button class="btn btn-primary" onclick="saveSettings()">Save Settings</button>';
      html += '<button class="btn btn-outline" onclick="triggerExtract()">Extract Now</button>';
      html += '</div></div>';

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
      const isPositive = invertColor ? changePercent < 0 : changePercent > 0;
      const color = isPositive ? 'var(--green)' : changePercent === 0 ? 'var(--p-color-text-subdued)' : 'var(--pink)';

      let sparkline = '';
      if (history && history.length >= 2) {
        sparkline = renderSparkline(history, isPositive ? '#00F5A0' : '#EC4899');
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
        '<polyline points="' + points + '" fill="none" stroke="' + strokeColor + '" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" opacity="0.9"/>' +
        '</svg>';
    }

    function escHtml(s) {
      if (!s) return '';
      return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }

    function formatTrend(val) {
      if (val == null) return 'N/A';
      const arrow = val > 0 ? '↑' : val < 0 ? '↓' : '→';
      const color = val > 0 ? 'var(--green)' : val < 0 ? 'var(--pink)' : 'inherit';
      return '<span style="color:' + color + '">' + arrow + ' ' + Math.abs(val).toFixed(1) + '%</span>';
    }

    /* ── Init ─────────────────────────────────── */
    navigateTo('dashboard');
  `;
}
