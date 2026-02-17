/**
 * PageSpeed Cockpit Module — On-demand testing, trend display, custom URL tests
 */

export function getPageSpeedCode() {
  return `
  // ══════════════════════════════════════════════════════════════
  // PAGESPEED — On-demand testing & trends
  // ══════════════════════════════════════════════════════════════

  window.retestPageSpeed = function(strategy) {
    var btn = document.getElementById('cwv-retest-btn');
    var grid = document.getElementById('cwv-results-grid');
    strategy = strategy || document.querySelector('.cwv-strat-btn.active')?.textContent?.includes('Desktop') ? 'desktop' : 'mobile';

    if (btn) { btn.disabled = true; btn.textContent = '⏳ Testing…'; }
    if (grid) { grid.style.opacity = '0.5'; }

    showToast('Running PageSpeed test (' + strategy + ')… this takes ~60s');

    fetch('/dashboard/pagespeed-test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ strategy: strategy })
    })
    .then(function(r) { return r.json(); })
    .then(function(data) {
      if (!data.success) throw new Error(data.error || 'Test failed');
      showToast('✓ ' + data.pagesAudited + ' pages tested — avg score ' + Math.round(data.avgScore) + '/100. Reloading…');
      setTimeout(function() { location.reload(); }, 1500);
    })
    .catch(function(err) {
      showToast('⚠️ PageSpeed test failed: ' + err.message);
      if (btn) { btn.disabled = false; btn.textContent = '⟳ Retest'; }
      if (grid) { grid.style.opacity = '1'; }
    });
  };

  window.testCustomUrl = function(e) {
    if (e) e.preventDefault();
    var input = document.getElementById('cwv-url-input');
    var url = (input?.value || '').trim();
    if (!url) { showToast('Enter a URL to test'); return; }
    if (!url.startsWith('http')) url = 'https://' + url;

    var strategy = document.querySelector('.cwv-strat-btn.active')?.textContent?.includes('Desktop') ? 'desktop' : 'mobile';

    showToast('Testing ' + url + ' (' + strategy + ')…');

    fetch('/dashboard/pagespeed-test', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ urls: [url], strategy: strategy })
    })
    .then(function(r) { return r.json(); })
    .then(function(data) {
      if (!data.success) throw new Error(data.error || 'Test failed');
      if (data.pages && data.pages[0]) {
        var p = data.pages[0];
        var score = Math.round(p.score);
        var color = score >= 90 ? '#22c55e' : score >= 50 ? '#f59e0b' : '#ef4444';
        var cwv = p.cwv || {};
        var metricsHtml = '';
        if (cwv.lcp?.value != null) metricsHtml += '<span class="cwv-metric cwv-' + (cwv.lcp.rating || 'unknown') + '">LCP ' + (cwv.lcp.value / 1000).toFixed(2) + 's</span>';
        if (cwv.inp?.value != null) metricsHtml += '<span class="cwv-metric cwv-' + (cwv.inp.rating || 'unknown') + '">INP ' + Math.round(cwv.inp.value) + 'ms</span>';
        if (cwv.cls?.value != null) metricsHtml += '<span class="cwv-metric cwv-' + (cwv.cls.rating || 'unknown') + '">CLS ' + cwv.cls.value.toFixed(3) + '</span>';

        var path = url;
        try { path = new URL(url).pathname; } catch(ex) {}

        var card = '<div class="cwv-page-card cwv-custom-result" style="border-color:' + color + '">'
          + '<div class="cwv-page-header"><span class="cwv-page-path">' + path + ' <span class="cwv-custom-badge">custom</span></span>'
          + '<span class="cwv-page-score" style="color:' + color + '">' + score + '/100</span></div>'
          + '<div class="cwv-metrics">' + metricsHtml + '</div></div>';

        var grid = document.getElementById('cwv-results-grid');
        if (grid) grid.insertAdjacentHTML('afterbegin', card);
        showToast('✓ ' + path + ' → ' + score + '/100');
      } else {
        showToast('Test completed but no scores returned');
      }
      if (input) input.value = '';
    })
    .catch(function(err) {
      showToast('⚠️ Test failed: ' + err.message);
    });
  };

  window.loadPageSpeedTrends = function() {
    var area = document.getElementById('cwv-trend-area');
    var btn = document.getElementById('cwv-trend-btn');
    if (!area) return;

    // Toggle: if already visible, hide and return
    if (area.style.display !== 'none') {
      area.style.display = 'none';
      if (btn) btn.textContent = '📈 Trends';
      return;
    }

    area.style.display = 'block';
    area.innerHTML = '<div style="text-align:center;padding:var(--space-md);color:var(--text-tertiary)">Loading trends…</div>';
    if (btn) { btn.disabled = true; btn.textContent = '⏳ Loading…'; }

    fetch('/dashboard/pagespeed-history')
    .then(function(r) { return r.json(); })
    .then(function(data) {
      if (btn) { btn.disabled = false; btn.textContent = '📈 Trends'; }
      if (!data.success || !data.history || data.history.length === 0) {
        area.innerHTML = '<div class="cwv-trend-empty">No trend data yet — scores will accumulate after each test run.</div>';
        return;
      }
      renderTrendChart(area, data.history);
    })
    .catch(function(err) {
      if (btn) { btn.disabled = false; btn.textContent = '📈 Trends'; }
      area.innerHTML = '<div class="cwv-trend-empty">Failed to load trends: ' + err.message + '</div>';
    });
  };

  function renderTrendChart(container, history) {
    // history = [{auditedAt, strategy, avgScore, pages: [{url, score, lcp, inp, cls, fcp}]}, ...]
    if (history.length < 2) {
      container.innerHTML = '<div class="cwv-trend-empty">Need at least 2 test runs to show trends. Current: ' + history.length + ' run(s).</div>';
      return;
    }

    // Build avg score line + per-page lines
    var dates = history.map(function(h) {
      var d = new Date(h.auditedAt);
      return (d.getMonth()+1) + '/' + d.getDate();
    });
    var avgScores = history.map(function(h) { return h.avgScore || 0; });

    // Gather all unique URLs across history
    var urlSet = {};
    history.forEach(function(h) { (h.pages || []).forEach(function(p) { urlSet[p.url] = true; }); });
    var urls = Object.keys(urlSet);

    // Build per-URL score series
    var urlSeries = urls.map(function(url) {
      return {
        url: url,
        path: (function() { try { return new URL(url).pathname; } catch(e) { return url; } })(),
        scores: history.map(function(h) {
          var page = (h.pages || []).find(function(p) { return p.url === url; });
          return page ? page.score : null;
        })
      };
    });

    // SVG sparkline for avg score
    var w = 400, h = 80, pad = 5;
    var minS = Math.min.apply(null, avgScores.filter(function(s) { return s > 0; })) - 5;
    var maxS = Math.max.apply(null, avgScores) + 5;
    if (minS < 0) minS = 0;
    if (maxS > 100) maxS = 100;
    var range = maxS - minS || 1;

    var points = avgScores.map(function(s, i) {
      var x = pad + (i / (avgScores.length - 1)) * (w - 2 * pad);
      var y = pad + (1 - (s - minS) / range) * (h - 2 * pad);
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');

    var latest = avgScores[avgScores.length - 1];
    var prev = avgScores[avgScores.length - 2];
    var delta = latest - prev;
    var deltaStr = delta > 0 ? '+' + delta : '' + delta;
    var deltaColor = delta >= 0 ? 'var(--success)' : 'var(--sev-critical)';

    var html = '<div class="cwv-trend-header">'
      + '<h3 class="subsection-heading">📈 Performance Trends</h3>'
      + '<span class="cwv-trend-summary">Latest avg: <strong>' + Math.round(latest) + '</strong>/100'
      + ' <span style="color:' + deltaColor + '">(' + deltaStr + ')</span>'
      + ' over ' + history.length + ' tests</span>'
      + '</div>';

    // SVG chart
    var lineColor = latest >= 90 ? '#22c55e' : latest >= 50 ? '#f59e0b' : '#ef4444';
    html += '<div class="cwv-trend-chart">'
      + '<svg viewBox="0 0 ' + w + ' ' + h + '" class="cwv-sparkline-svg">'
      + '<polyline points="' + points + '" fill="none" stroke="' + lineColor + '" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';

    // Dots
    avgScores.forEach(function(s, i) {
      var x = pad + (i / (avgScores.length - 1)) * (w - 2 * pad);
      var y = pad + (1 - (s - minS) / range) * (h - 2 * pad);
      html += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="3" fill="' + lineColor + '"/>';
    });
    html += '</svg>';

    // X-axis labels
    html += '<div class="cwv-trend-dates">';
    dates.forEach(function(d, i) {
      if (i === 0 || i === dates.length - 1 || dates.length <= 5 || i % Math.ceil(dates.length / 5) === 0) {
        var pct = (i / (dates.length - 1)) * 100;
        html += '<span style="left:' + pct + '%">' + d + '</span>';
      }
    });
    html += '</div></div>';

    // Per-page table
    if (urlSeries.length > 0) {
      html += '<div class="cwv-trend-pages"><table class="cwv-trend-table"><thead><tr><th>Page</th>';
      dates.forEach(function(d) { html += '<th>' + d + '</th>'; });
      html += '</tr></thead><tbody>';
      urlSeries.forEach(function(us) {
        html += '<tr><td class="cwv-trend-page-path" title="' + us.url + '">' + us.path + '</td>';
        us.scores.forEach(function(s) {
          if (s == null) { html += '<td class="cwv-trend-na">—</td>'; return; }
          var c = s >= 90 ? 'var(--success)' : s >= 50 ? 'var(--sev-medium)' : 'var(--sev-critical)';
          html += '<td style="color:' + c + ';font-weight:600">' + Math.round(s) + '</td>';
        });
        html += '</tr>';
      });
      html += '</tbody></table></div>';
    }

    container.innerHTML = html;
  }
`;
}
