/**
 * Freshness Poll Module — Lightweight auto-refresh notification
 *
 * Polls /dashboard/freshness every 5 minutes.  When the server reports
 * data newer than what the page was rendered with, a non-intrusive banner
 * slides in: "New data available — click to refresh".  No automatic reload.
 *
 * Why not auto-reload?
 *  - The user might be mid-scroll reading an insight
 *  - SSR page is ~70 KB — a reload is jarring
 *  - Respects user attention; they refresh when ready
 */

export function getFreshnessPollCode() {
  return `
  // ── Freshness Poll ─────────────────────────────────────────────
  (function() {
    var POLL_INTERVAL = 5 * 60 * 1000;   // 5 minutes
    var pageTimestamp = (D.meta && D.meta.timestamp) ? new Date(D.meta.timestamp).getTime() : 0;
    if (!pageTimestamp) return;            // no metadata — skip polling

    var dismissed = false;

    function checkFreshness() {
      if (dismissed) return;
      fetch('/dashboard/freshness', { method: 'GET', credentials: 'same-origin' })
        .then(function(r) { return r.ok ? r.json() : null; })
        .then(function(data) {
          if (!data || !data.timestamp) return;
          var serverTs = new Date(data.timestamp).getTime();
          if (serverTs > pageTimestamp + 60000) {   // at least 1 min newer
            showFreshnessBanner();
          }
        })
        .catch(function() { /* silently ignore network blips */ });
    }

    function showFreshnessBanner() {
      if (document.getElementById('freshness-banner')) return;
      var banner = document.createElement('div');
      banner.id = 'freshness-banner';
      banner.className = 'freshness-banner';
      banner.innerHTML =
        '<span class="freshness-banner-text">\u2728 New data available</span>' +
         '<button class="freshness-banner-btn" data-action="refreshPage">Refresh</button>' +
         '<button class="freshness-banner-dismiss" data-action="dismissFreshnessBanner" aria-label="Dismiss">\u00d7</button>';
      banner.style.cssText = 'position:fixed;bottom:var(--space-lg,16px);left:50%;transform:translateX(-50%);' +
        'display:flex;align-items:center;gap:var(--space-sm,8px);padding:var(--space-sm,8px) var(--space-md,16px);' +
        'background:var(--bg-card,#1e1e2e);border:1px solid var(--accent,#6366f1);border-radius:var(--radius-md,8px);' +
        'box-shadow:0 4px 16px rgba(0,0,0,0.3);z-index:9999;font-size:0.88rem;color:var(--fg,#e2e8f0);' +
        'animation:slideUp .3s ease;';
      document.body.appendChild(banner);
    }

      window.refreshPage = function() {
        location.reload();
      };

    window.dismissFreshnessBanner = function() {
      dismissed = true;
      var el = document.getElementById('freshness-banner');
      if (el) el.remove();
    };

    // Start polling after a short delay so the initial page load isn't impacted
    setTimeout(function() {
      checkFreshness();
      setInterval(checkFreshness, POLL_INTERVAL);
    }, 30000);   // first check at 30 s after load
  })();
`;
}
