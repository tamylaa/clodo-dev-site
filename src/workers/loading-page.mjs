/**
 * First-Visit Loading Page — Shows while GSC data is fetched in background.
 *
 * Instead of blocking the HTTP response for 5-15 seconds while 9 GSC queries run,
 * we return an immediate HTML page that:
 *   1. Shows a progress animation with "Setting up your cockpit…"
 *   2. Polls /api/my/cockpit-data every 3 seconds
 *   3. Redirects to /my once data is ready (cache populated)
 *
 * This eliminates the blank-screen wait on first connect.
 */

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
 * @returns {Response}
 */
export function serveLoadingPage(workerUrl, siteDomain, siteUrl) {
  const html = `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Setting up your cockpit\u2026</title>
  <style>
    :root {
      --bg-body:#0c0f17; --bg-card:#151923; --border:#262d3d;
      --text-primary:#e8ecf4; --text-secondary:#94a3b8; --text-tertiary:#64748b;
      --accent:#3b82f6; --success:#10b981;
      --font:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;
    }
    * { margin:0; padding:0; box-sizing:border-box; }
    body { font-family:var(--font); background:var(--bg-body); color:var(--text-primary);
           min-height:100vh; display:flex; align-items:center; justify-content:center;
           -webkit-font-smoothing:antialiased; }
    .container { text-align:center; max-width:480px; padding:0 24px;
                 animation:fadeIn 0.4s ease; }
    @keyframes fadeIn { from { opacity:0; transform:translateY(12px); } to { opacity:1; transform:translateY(0); } }
    .logo { font-size:2.5rem; color:var(--accent); margin-bottom:24px;
            animation:pulse 2s ease-in-out infinite; }
    @keyframes pulse { 0%,100%{opacity:1} 50%{opacity:0.5} }
    h1 { font-size:1.5rem; font-weight:700; margin-bottom:8px; }
    .site { color:var(--accent); font-size:0.9rem; margin-bottom:32px; }
    .progress-track { width:100%; height:4px; background:var(--border); border-radius:2px;
                      overflow:hidden; margin-bottom:32px; }
    .progress-bar { height:100%; background:var(--accent); border-radius:2px; width:0%;
                    transition:width 0.5s ease; }
    .steps { text-align:left; max-width:320px; margin:0 auto; }
    .step { display:flex; align-items:center; gap:12px; padding:10px 0;
            color:var(--text-tertiary); font-size:0.875rem; transition:color 0.3s; }
    .step.active { color:var(--text-primary); }
    .step.done { color:var(--success); }
    .step-icon { width:20px; text-align:center; flex-shrink:0; }
    .step.active .step-icon { animation:pulse 1.5s ease-in-out infinite; }
    .note { margin-top:32px; font-size:0.8rem; color:var(--text-tertiary); line-height:1.6; }
    .note strong { color:var(--text-secondary); }
    .error-msg { display:none; margin-top:24px; padding:16px; background:rgba(239,68,68,0.08);
                 border:1px solid rgba(239,68,68,0.15); border-radius:10px;
                 color:#ef4444; font-size:0.875rem; }
    .error-msg a { color:var(--accent); text-decoration:none; }
  </style>
</head>
<body>
  <div class="container">
    <div class="logo">\u25C9</div>
    <h1>Setting up your cockpit</h1>
    <p class="site">${escapeHtml(siteDomain)}</p>
    <div class="progress-track"><div class="progress-bar" id="progress"></div></div>
    <div class="steps">
      <div class="step active" id="step-1"><span class="step-icon">\u25CB</span> Connecting to Google Search Console</div>
      <div class="step" id="step-2"><span class="step-icon">\u25CB</span> Fetching your search data</div>
      <div class="step" id="step-3"><span class="step-icon">\u25CB</span> Analyzing patterns & trends</div>
      <div class="step" id="step-4"><span class="step-icon">\u25CB</span> Generating your first insights</div>
    </div>
    <div class="note">
      <strong>First time takes 10\u201315 seconds.</strong> We're pulling 90 days of data from Google
      and running it through our analysis pipeline. Future visits load instantly from cache.
    </div>
    <div class="error-msg" id="error">
      Taking longer than expected. <a href="${workerUrl}/my?refresh=1">Try loading anyway</a>
      or <a href="${workerUrl}/my">go back</a>.
    </div>
  </div>

  <script>
    var progress = document.getElementById('progress');
    var steps = [
      document.getElementById('step-1'),
      document.getElementById('step-2'),
      document.getElementById('step-3'),
      document.getElementById('step-4')
    ];
    var currentStep = 0;
    var pollCount = 0;
    var maxPolls = 20; // 60 seconds max

    function advanceStep(n) {
      for (var i = 0; i < steps.length; i++) {
        steps[i].className = 'step' + (i < n ? ' done' : i === n ? ' active' : '');
        steps[i].querySelector('.step-icon').textContent = i < n ? '\u2713' : '\u25CB';
      }
      progress.style.width = Math.min(((n + 1) / steps.length) * 100, 100) + '%';
    }

    // Simulate step progression while waiting
    setTimeout(function() { advanceStep(1); }, 2000);
    setTimeout(function() { advanceStep(2); }, 5000);

    // Poll for data readiness
    var siteParam = '${encodeURIComponent(siteUrl)}';
    function checkData() {
      pollCount++;
      if (pollCount > maxPolls) {
        document.getElementById('error').style.display = 'block';
        return;
      }
      fetch('${workerUrl}/api/my/cockpit-data?site=' + siteParam, { credentials: 'same-origin' })
        .then(function(r) {
          if (r.ok) {
            advanceStep(3);
            setTimeout(function() {
              progress.style.width = '100%';
              window.location.href = '${workerUrl}/my' + (siteParam ? '?site=' + siteParam + '&_loading=1' : '?_loading=1');
            }, 500);
          } else if (r.status === 202 || r.status === 404) {
            // 202 = still processing, 404 = not ready yet
            setTimeout(checkData, 3000);
          } else {
            // Auth error or other problem — redirect to cockpit (it will handle errors)
            window.location.href = '${workerUrl}/my';
          }
        })
        .catch(function() {
          setTimeout(checkData, 3000);
        });
    }

    // Start polling after 3 seconds (give GSC fetch time to begin)
    setTimeout(checkData, 3000);
  </script>
</body>
</html>`;

  return new Response(html, {
    headers: {
      'Content-Type': 'text/html',
      'Cache-Control': 'no-cache, no-store'
    }
  });
}
