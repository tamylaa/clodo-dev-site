/**
 * First-Visit Loading Page — Onboarding interstitial with optional config collection.
 *
 * Instead of blocking the HTTP response for 5-15 seconds while 9 GSC queries run,
 * we return an immediate HTML page that:
 *   1. Shows a welcome with the site domain & user connection summary
 *   2. Progress animation while data is fetched in background
 *   3. Optional "Configure integrations" panel (API keys, Cloudflare, etc.)
 *   4. Polls /api/my/cockpit-data every 3 seconds
 *   5. Redirects to /my once data is ready
 *
 * This eliminates the blank-screen wait on first connect and turns dead time
 * into an opportunity for optional configuration.
 */

import { APP_BRAND_DEFAULTS as PLATFORM_DEFAULTS } from '../../config/app-brand.mjs';

/**
 * Escape HTML entities for safe interpolation.
 */
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Serve the loading interstitial while data fetches in the background.
 *
 * @param {string} workerUrl  — Origin URL (e.g. https://visibility.clodo.dev)
 * @param {string} siteDomain — Display name of the site (e.g. "clodo.dev")
 * @param {string} siteUrl    — Full GSC site URL (e.g. "sc-domain:clodo.dev")
 * @param {object} [opts]     — Optional extras
 * @param {string} [opts.userEmail] — Logged-in user email (for display)
 * @param {Readonly<Brand>} [opts.brand] — Resolved brand object (falls back to PLATFORM_DEFAULTS)
 * @returns {Response}
 */
export function serveLoadingPage(workerUrl, siteDomain, siteUrl, opts = {}) {
  const brand = opts.brand || PLATFORM_DEFAULTS;
  const userEmail = opts.userEmail ? escapeHtml(opts.userEmail) : '';
  const safeDomain = escapeHtml(siteDomain);
  const encodedSiteUrl = encodeURIComponent(siteUrl || '');
  const dashboardHref = `${workerUrl}/my${encodedSiteUrl ? `?site=${encodedSiteUrl}` : ''}`;
  const reconnectReturnUrl = encodedSiteUrl ? `/my?site=${encodedSiteUrl}` : '/my';
  const reconnectHref = `${workerUrl}/api/oauth/google/initiate?provider=gsc&returnUrl=${encodeURIComponent(reconnectReturnUrl)}`;
  const loadingErrorMessages = {
    timeout: {
      title: 'Setup is taking longer than expected',
      detail:
        'Open your dashboard to keep going, or reconnect Google to restart the first sync cleanly.',
    },
    auth: {
      title: 'Your Google connection needs attention',
      detail:
        'Reconnect your Google account, then return here. If the dashboard already loads, use Refresh there to continue the first sync.',
    },
    server: {
      title: 'We hit a temporary setup issue',
      detail:
        'Open your dashboard to continue, then retry refresh in a moment. If this keeps happening, reconnect Google to restart the sync.',
    },
    fallback: {
      title: 'Setup needs one more step',
      detail:
        'Open your dashboard to keep going. If search data is still missing there, reconnect Google and retry refresh.',
    },
  };
  const loadingErrorMessagesJSON = JSON.stringify(loadingErrorMessages).replace(/</g, '\\u003c');

  const html = `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Setting up your cockpit — ${safeDomain}</title>
  <style>
    :root {
      --bg-body:#0c0f17; --bg-card:#151923; --bg-card-hover:#1a2030;
      --border:#262d3d; --border-accent:rgba(59,130,246,0.2);
      --text-primary:#e8ecf4; --text-secondary:#94a3b8; --text-tertiary:#64748b;
      --accent:#3b82f6; --accent-hover:#2563eb; --success:#10b981; --warn:#f59e0b;
      --font:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;
      --radius:12px;
    }
    * { margin:0; padding:0; box-sizing:border-box; }
    body { font-family:var(--font); background:var(--bg-body); color:var(--text-primary);
           min-height:100vh; display:flex; align-items:center; justify-content:center;
           -webkit-font-smoothing:antialiased; }
    .outer { width:100%; max-width:640px; padding:24px; animation:fadeIn 0.4s ease; }
    @keyframes fadeIn { from { opacity:0; transform:translateY(12px); } to { opacity:1; transform:translateY(0); } }
    @keyframes pulse { 0%,100%{opacity:1} 50%{opacity:0.5} }
    @keyframes spin { to { transform:rotate(360deg); } }

    /* ── Header ─────────────────────────────── */
    .header { text-align:center; margin-bottom:28px; }
    .logo { font-size:2.2rem; color:var(--accent); margin-bottom:12px; animation:pulse 2s ease-in-out infinite; }
    h1 { font-size:1.4rem; font-weight:700; margin-bottom:6px; }
    .subtitle { color:var(--text-secondary); font-size:0.85rem; }

    /* ── Site card ───────────────────────────── */
    .site-card { background:var(--bg-card); border:1px solid var(--border); border-radius:var(--radius);
                 padding:20px; margin-bottom:20px; display:flex; align-items:center; gap:16px; }
    .site-icon { width:44px; height:44px; border-radius:10px; background:rgba(59,130,246,0.12);
                 display:flex; align-items:center; justify-content:center; font-size:1.3rem; flex-shrink:0; }
    .site-info { flex:1; min-width:0; }
    .site-domain { font-weight:600; font-size:1.05rem; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .site-detail { font-size:0.78rem; color:var(--text-tertiary); margin-top:3px; display:flex; gap:12px; flex-wrap:wrap; }
    .badge { display:inline-flex; align-items:center; gap:4px; padding:2px 8px; border-radius:99px;
             font-size:0.7rem; font-weight:500; }
    .badge-gsc { background:rgba(16,185,129,0.12); color:var(--success); }
    .badge-user { background:rgba(59,130,246,0.12); color:var(--accent); }

    /* ── Progress ───────────────────────────── */
    .progress-section { margin-bottom:20px; }
    .progress-track { width:100%; height:4px; background:var(--border); border-radius:2px; overflow:hidden; margin-bottom:16px; }
    .progress-bar { height:100%; background:linear-gradient(90deg, var(--accent), var(--success)); border-radius:2px;
                    width:0%; transition:width 0.6s ease; }
    .steps { display:grid; gap:6px; }
    .step { display:flex; align-items:center; gap:10px; padding:8px 12px; border-radius:8px;
            font-size:0.82rem; color:var(--text-tertiary); transition:all 0.3s; }
    .step.active { color:var(--text-primary); background:rgba(59,130,246,0.06); }
    .step.done { color:var(--success); }
    .step-icon { width:18px; text-align:center; flex-shrink:0; font-size:0.85rem; }
    .step.active .step-icon { animation:pulse 1.5s ease-in-out infinite; }
    .step-label { flex:1; }
    .step-time { font-size:0.7rem; color:var(--text-tertiary); }

    /* ── Config panel (optional) ────────────── */
    .config-panel { background:var(--bg-card); border:1px solid var(--border); border-radius:var(--radius);
                    margin-bottom:20px; overflow:hidden; }
    .config-header { padding:14px 18px; cursor:pointer; display:flex; align-items:center;
                     justify-content:space-between; user-select:none; }
    .config-header:hover { background:var(--bg-card-hover); }
    .config-title { font-size:0.85rem; font-weight:600; display:flex; align-items:center; gap:8px; }
    .config-subtitle { font-size:0.72rem; color:var(--text-tertiary); }
    .config-chevron { color:var(--text-tertiary); transition:transform 0.2s; font-size:0.8rem; }
    .config-panel.open .config-chevron { transform:rotate(180deg); }
    .config-body { max-height:0; overflow:hidden; transition:max-height 0.35s ease; }
    .config-panel.open .config-body { max-height:600px; }
    .config-inner { padding:0 18px 18px; }
    .field-group { margin-bottom:14px; }
    .field-label { display:block; font-size:0.75rem; color:var(--text-secondary); margin-bottom:5px;
                   font-weight:500; }
    .field-hint { font-size:0.68rem; color:var(--text-tertiary); margin-top:3px; }
    .field-row { display:grid; grid-template-columns:1fr 1fr; gap:10px; }
    input[type="text"], input[type="password"] {
      width:100%; padding:8px 12px; background:var(--bg-body); border:1px solid var(--border);
      border-radius:8px; color:var(--text-primary); font-size:0.82rem; font-family:var(--font);
      outline:none; transition:border-color 0.2s;
    }
    input:focus { border-color:var(--accent); }
    input::placeholder { color:var(--text-tertiary); }
    .save-row { display:flex; justify-content:flex-end; gap:10px; margin-top:4px; }
    .btn-save { padding:7px 18px; background:var(--accent); color:#fff; border:none; border-radius:8px;
                font-size:0.8rem; font-weight:600; cursor:pointer; transition:background 0.2s; }
    .btn-save:hover { background:var(--accent-hover); }
    .btn-save:disabled { opacity:0.5; cursor:not-allowed; }
    .save-status { font-size:0.75rem; color:var(--success); align-self:center; display:none; }

    /* ── Tips ────────────────────────────────── */
    .tips { background:var(--bg-card); border:1px solid var(--border); border-radius:var(--radius);
            padding:16px 18px; margin-bottom:20px; }
    .tips-title { font-size:0.8rem; font-weight:600; margin-bottom:10px; color:var(--text-secondary); }
    .tip { font-size:0.78rem; color:var(--text-tertiary); padding:5px 0; display:flex; gap:8px; line-height:1.5; }
    .tip-icon { flex-shrink:0; }

    /* ── Footer note ────────────────────────── */
    .note { text-align:center; font-size:0.75rem; color:var(--text-tertiary); line-height:1.6; }
    .note strong { color:var(--text-secondary); }

    /* ── Error ───────────────────────────────── */
    .error-msg { display:none; margin-top:16px; padding:14px 16px; background:rgba(239,68,68,0.08);
                 border:1px solid rgba(239,68,68,0.15); border-radius:var(--radius);
                 color:#fecaca; font-size:0.82rem; text-align:left; }
    .error-title { font-size:0.9rem; font-weight:700; color:#fee2e2; margin-bottom:6px; }
    .error-body { color:#fca5a5; line-height:1.5; }
    .error-actions { display:flex; flex-wrap:wrap; gap:10px; margin-top:14px; }
    .error-action { display:inline-flex; align-items:center; justify-content:center; padding:9px 14px;
                    border-radius:8px; border:1px solid rgba(148,163,184,0.22); color:var(--text-primary);
                    text-decoration:none; font-size:0.78rem; font-weight:600; background:rgba(15,23,42,0.45); }
    .error-action-primary { background:var(--accent); color:#fff; border-color:transparent; }
    .error-hint { margin-top:10px; color:var(--text-secondary); font-size:0.75rem; }
    .status-note { text-align:center; font-size:0.75rem; color:var(--text-tertiary); line-height:1.5; margin-top:12px; }

    @media (max-width:480px) {
      .field-row { grid-template-columns:1fr; }
      .site-card { flex-direction:column; text-align:center; }
      .site-detail { justify-content:center; }
      .error-actions { flex-direction:column; }
      .error-action { width:100%; }
    }
  </style>
</head>
<body>
  <div class="outer">

    <!-- Header -->
    <div class="header">
      <div class="logo">\u25C9</div>
      <h1>Setting up your cockpit</h1>
      <p class="subtitle">Pulling 90 days of search data — most first visits finish in under a minute, and large properties can take a bit longer</p>
    </div>

    <!-- Site card -->
    <div class="site-card">
      <div class="site-icon">\uD83C\uDF10</div>
      <div class="site-info">
        <div class="site-domain">${safeDomain}</div>
        <div class="site-detail">
          <span class="badge badge-gsc">\u2713 Google Search Console</span>
          ${userEmail ? `<span class="badge badge-user">\uD83D\uDC64 ${userEmail}</span>` : ''}
        </div>
      </div>
    </div>

    <!-- Progress -->
    <div class="progress-section">
      <div class="progress-track"><div class="progress-bar" id="progress"></div></div>
      <div class="steps">
        <div class="step active" id="step-1">
          <span class="step-icon">\u25CB</span>
          <span class="step-label">Connecting to Google Search Console</span>
          <span class="step-time" id="step-1-time"></span>
        </div>
        <div class="step" id="step-2">
          <span class="step-icon">\u25CB</span>
          <span class="step-label">Fetching search analytics (queries, pages, devices)</span>
          <span class="step-time" id="step-2-time"></span>
        </div>
        <div class="step" id="step-3">
          <span class="step-icon">\u25CB</span>
          <span class="step-label">Analyzing trends & ranking patterns</span>
          <span class="step-time" id="step-3-time"></span>
        </div>
        <div class="step" id="step-4">
          <span class="step-icon">\u25CB</span>
          <span class="step-label">Generating your first insights</span>
          <span class="step-time" id="step-4-time"></span>
        </div>
      </div>
    </div>

    <!-- Optional config panel (collapsible) -->
    <div class="config-panel" id="config-panel">
      <div class="config-header" onclick="toggleConfig()">
        <div>
          <div class="config-title">\u2699\uFE0F Configure integrations <span class="config-subtitle">(optional)</span></div>
        </div>
        <span class="config-chevron">\u25BC</span>
      </div>
      <div class="config-body">
        <div class="config-inner">
          <p style="font-size:0.78rem;color:var(--text-tertiary);margin-bottom:14px;line-height:1.5;">
            Add API keys to unlock extra data sources. You can always do this later from <strong>Settings</strong>.
          </p>

          <div class="field-group">
            <label class="field-label">Cloudflare Analytics</label>
            <div class="field-row">
              <div>
                <input type="password" id="cf-token" placeholder="API token" autocomplete="off" />
                <div class="field-hint">Global API Token or scoped token</div>
              </div>
              <div>
                <input type="text" id="cf-zone" placeholder="Zone ID" autocomplete="off" />
                <div class="field-hint">Found in your domain overview</div>
              </div>
            </div>
          </div>

          <div class="field-group">
            <label class="field-label">AI Analysis (Claude or OpenAI)</label>
            <input type="password" id="ai-key" placeholder="sk-... or your Claude API key" autocomplete="off" />
            <div class="field-hint">Enables deeper AI-powered SEO recommendations</div>
          </div>

          <div class="field-group">
            <label class="field-label">Bing Webmaster Tools</label>
            <input type="password" id="bing-key" placeholder="Bing API key" autocomplete="off" />
            <div class="field-hint">Adds Bing search data alongside Google</div>
          </div>

          <div class="save-row">
            <span class="save-status" id="save-status">\u2713 Saved</span>
            <button class="btn-save" id="save-btn" onclick="saveConfig()" disabled>Save</button>
          </div>
        </div>
      </div>
    </div>

    <!-- Tips while waiting -->
    <div class="tips">
      <div class="tips-title">While you wait\u2026</div>
      <div class="tip"><span class="tip-icon">\uD83D\uDCC8</span> Your cockpit will show impressions, clicks, CTR, and position data from Google Search Console</div>
      <div class="tip"><span class="tip-icon">\uD83D\uDD0D</span> We analyze 90 days of data to surface ranking trends and quick-win opportunities</div>
       <div class="tip"><span class="tip-icon">🕒</span> Google Search Console normally reports with a 2–3 day delay, so brand-new changes may take a couple of days to appear</div>
      <div class="tip"><span class="tip-icon">\u26A1</span> After the first load, your cockpit loads instantly from cache (refreshes every 4 hours)</div>
    </div>

    <!-- Footer -->
    <div class="note">
      <strong>Future visits load instantly.</strong> Data is cached and refreshed automatically.
    </div>
    <div class="status-note" id="status-note">We’ll keep checking every few seconds and bring you straight into the cockpit when it’s ready.</div>

    <div class="error-msg" id="error">
      <div class="error-title" id="error-title">${loadingErrorMessages.timeout.title}</div>
      <div class="error-body" id="error-body">${loadingErrorMessages.timeout.detail}</div>
      <div class="error-actions">
        <a class="error-action error-action-primary" href="${reconnectHref}">Reconnect Google</a>
        <a class="error-action" href="${dashboardHref}">Open dashboard</a>
      </div>
      <div class="error-hint">You will not lose your setup progress.</div>
    </div>
  </div>

  <script>
    (function() {
      var progress = document.getElementById('progress');
      var steps = [
        document.getElementById('step-1'),
        document.getElementById('step-2'),
        document.getElementById('step-3'),
        document.getElementById('step-4')
      ];
      var startTime = Date.now();
      var currentStep = 0;
      var pollCount = 0;
      var maxPolls = 20;
      var loadingErrorMessages = ${loadingErrorMessagesJSON};

      function showLoadingError(kind) {
        var errorState = loadingErrorMessages[kind] || loadingErrorMessages.fallback;
        var errorEl = document.getElementById('error');
        document.getElementById('error-title').textContent = errorState.title;
        document.getElementById('error-body').textContent = errorState.detail;
        document.getElementById('status-note').textContent = 'You can safely continue from the dashboard while background sync finishes.';
        progress.style.width = '96%';
        errorEl.style.display = 'block';
      }

      function advanceStep(n) {
        for (var i = 0; i < steps.length; i++) {
          var cls = 'step';
          if (i < n) cls += ' done';
          else if (i === n) cls += ' active';
          steps[i].className = cls;
          steps[i].querySelector('.step-icon').textContent = i < n ? '\\u2713' : '\\u25CB';
          if (i < n) {
            var elapsed = ((Date.now() - startTime) / 1000).toFixed(1);
            var timeEl = document.getElementById('step-' + (i+1) + '-time');
            if (timeEl && !timeEl.textContent) timeEl.textContent = elapsed + 's';
          }
        }
        currentStep = n;
        var pct = Math.min(((n + 0.5) / steps.length) * 100, 98);
        progress.style.width = pct + '%';
      }

      setTimeout(function() { advanceStep(1); }, 2500);
      setTimeout(function() { advanceStep(2); }, 6000);

      // ── Config panel ────────────
      var inputs = document.querySelectorAll('#config-panel input');
      for (var k = 0; k < inputs.length; k++) {
        inputs[k].addEventListener('input', function() {
          document.getElementById('save-btn').disabled = false;
          document.getElementById('save-status').style.display = 'none';
        });
      }

      // ── Poll for data readiness ─
      var siteParam = ${JSON.stringify(encodeURIComponent(siteUrl))};
      function checkData() {
        pollCount++;
        if (pollCount > maxPolls) {
          showLoadingError('timeout');
          return;
        }
        fetch('${workerUrl}/api/my/cockpit-data?site=' + siteParam, { credentials: 'same-origin' })
          .then(function(r) {
            var status = r.status;
            return r
              .json()
              .catch(function() {
                return null;
              })
              .then(function(payload) {
                var consolidated = payload && payload.consolidatedData ? payload.consolidatedData : {};
                var gsc = consolidated && consolidated.gsc ? consolidated.gsc : {};
                var hasRenderableSeries =
                  (Array.isArray(gsc.dailyTotals) && gsc.dailyTotals.length > 0) ||
                  (Array.isArray(gsc.queryDateSeries) && gsc.queryDateSeries.length > 0) ||
                  (Array.isArray(consolidated.dailyTrends) && consolidated.dailyTrends.length > 0);
                var summarySnapshot = consolidated && (consolidated.summary || consolidated.gscSummary)
                  ? (consolidated.summary || consolidated.gscSummary)
                  : null;
                var hasSummarySnapshot =
                  summarySnapshot &&
                  typeof summarySnapshot === 'object' &&
                  Object.keys(summarySnapshot).length > 0;
                var isCockpitRenderable = hasRenderableSeries || hasSummarySnapshot;

                if (r.ok && isCockpitRenderable) {
                  advanceStep(3);
                  setTimeout(function() {
                    progress.style.width = '100%';
                    for (var j = 0; j < steps.length; j++) {
                      steps[j].className = 'step done';
                      steps[j].querySelector('.step-icon').textContent = '\\u2713';
                    }
                    setTimeout(function() {
                      window.location.href = '${workerUrl}/my' + (siteParam ? '?site=' + siteParam : '');
                    }, 400);
                  }, 600);
                  return;
                }

                if (r.ok && !isCockpitRenderable) {
                  if (payload && payload.meta && payload.meta.gscMeta && payload.meta.gscMeta.allDimensionsFailed) {
                    document.getElementById('status-note').textContent =
                      'Google data fetch is temporarily unstable. We will keep retrying automatically.';
                  }
                  if (currentStep < 2) advanceStep(Math.min(currentStep + 1, 2));
                  setTimeout(checkData, 3000);
                  return;
                }

                if (status === 202 || status === 404) {
                  if (currentStep < 2) advanceStep(Math.min(currentStep + 1, 2));
                  setTimeout(checkData, 3000);
                } else if (status === 401 || status === 403) {
                  showLoadingError('auth');
                } else if (status >= 500) {
                  showLoadingError('server');
                } else {
                  showLoadingError('fallback');
                }
              });
          })
          .catch(function() {
            setTimeout(checkData, 3000);
          });
      }

      setTimeout(checkData, 3000);
    })();

    // ── Global functions ──────────
    function toggleConfig() {
      document.getElementById('config-panel').classList.toggle('open');
    }

    function saveConfig() {
      var btn = document.getElementById('save-btn');
      var status = document.getElementById('save-status');
      btn.disabled = true;
      btn.textContent = 'Saving\u2026';

      var body = {};
      var cf = document.getElementById('cf-token').value.trim();
      var zone = document.getElementById('cf-zone').value.trim();
      var ai = document.getElementById('ai-key').value.trim();
      var bing = document.getElementById('bing-key').value.trim();
      if (cf) body.cloudflareToken = cf;
      if (zone) body.cloudflareZoneId = zone;
      if (ai) body.aiApiKey = ai;
      if (bing) body.bingApiKey = bing;

      if (Object.keys(body).length === 0) {
        btn.textContent = 'Save';
        return;
      }

      fetch('${workerUrl}/my/settings', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      })
      .then(function(r) {
        if (r.ok) {
          status.style.display = 'inline';
          btn.textContent = 'Save';
        } else {
          btn.textContent = 'Error \u2014 retry';
          btn.disabled = false;
        }
      })
      .catch(function() {
        btn.textContent = 'Error \u2014 retry';
        btn.disabled = false;
      });
    }
  </script>
</body>
</html>`;

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html',
      'Cache-Control': 'no-cache, no-store',
    },
  });
}
