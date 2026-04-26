/**
 * Growth Tab Client Module
 *
 * Handles:
 *   - Lazy-loading the growth plan on first tab activation
 *   - "Generate Plan" button (calls /api/my/growth-plan/generate)
 *   - Client-side rendering of the plan into #gr-content
 *   - Signal table toggle (show/hide)
 */

export function getGrowthCode() {
  return `
  // ══════════════════════════════════════════════════════════════
  // GROWTH TAB — 14-day plan, three paths
  // ══════════════════════════════════════════════════════════════

  (function() {
    var _grLoaded = false;

    // ── Formatting helpers ─────────────────────────────────────
    function _grFmt(n) {
      if (n == null || n === 0) return '—';
      if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
      if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
      return String(Math.round(n));
    }

    function _grPct(n) {
      if (n == null) return '—';
      var s = n >= 0 ? '+' : '';
      return s + parseFloat(n.toFixed(1)) + '%';
    }

    function _grEsc(s) {
      return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
    }

    // ── Signal table toggle ─────────────────────────────────────
    window.grToggleSignals = function(tableId) {
      var el = document.getElementById(tableId);
      var btn = el ? el.previousElementSibling : null;
      if (!el) return;
      var hidden = el.hasAttribute('hidden');
      if (hidden) {
        el.removeAttribute('hidden');
        if (btn) { btn.textContent = btn.textContent.replace('▾','▴'); btn.setAttribute('aria-expanded','true'); }
      } else {
        el.setAttribute('hidden','');
        if (btn) { btn.textContent = btn.textContent.replace('▴','▾'); btn.setAttribute('aria-expanded','false'); }
      }
    };

    // ── Render helpers ─────────────────────────────────────────
    function _renderBaseline(baseline, current) {
      var growthDir = (baseline.growthPct || 0) >= 0 ? 'up' : 'down';
      var growthClass = growthDir === 'up' ? 'gr-trend-up' : 'gr-trend-down';
      return '<div class="gr-baseline-card">' +
        '<div class="gr-baseline-header">' +
          '<h3 class="gr-baseline-title">14-Day Site Projection</h3>' +
          '<span class="gr-baseline-note">Status-quo trajectory — no action assumed</span>' +
        '</div>' +
        '<div class="gr-baseline-stats">' +
          '<div class="gr-baseline-stat">' +
            '<span class="gr-stat-value">' + _grFmt(baseline.impressions) + '</span>' +
            '<span class="gr-stat-label">projected impressions</span>' +
          '</div>' +
          '<div class="gr-baseline-stat">' +
            '<span class="gr-stat-value">' + _grFmt(baseline.clicks) + '</span>' +
            '<span class="gr-stat-label">projected clicks</span>' +
          '</div>' +
          '<div class="gr-baseline-stat">' +
            '<span class="gr-stat-value ' + growthClass + '">' + _grPct(baseline.growthPct) + '</span>' +
            '<span class="gr-stat-label">2-week growth</span>' +
          '</div>' +
          '<div class="gr-baseline-stat">' +
            '<span class="gr-stat-value">' + _grFmt(current.dailyImpressions) + '</span>' +
            '<span class="gr-stat-label">impressions / day (now)</span>' +
          '</div>' +
        '</div>' +
      '</div>';
    }

    function _renderSignalTable(path) {
      var signals = path.topSignals || [];
      if (!signals.length) return '';
      var rows = '';
      if (path.id === 'quick-wins') {
        rows = signals.map(function(s) {
          return '<tr>' +
            '<td class="gr-query-cell">' + _grEsc(s.query) + '</td>' +
            '<td>' + (s.position || '—') + '</td>' +
            '<td class="gr-ctr-actual">' + (s.actualCTR || 0) + '%</td>' +
            '<td class="gr-ctr-expected">' + (s.expectedCTR || 0) + '%</td>' +
            '<td class="gr-uplift-cell">+' + (s.estimatedClickUplift || 0) + '</td>' +
            '</tr>';
        }).join('');
        return '<table class="gr-signal-table">' +
          '<thead><tr><th>Query</th><th>Pos</th><th>Actual CTR</th><th>Expected CTR</th><th>Est. +clicks/14d</th></tr></thead>' +
          '<tbody>' + rows + '</tbody></table>';
      }
      if (path.id === 'rank-climbers') {
        rows = signals.map(function(s) {
          return '<tr>' +
            '<td class="gr-query-cell">' + _grEsc(s.query) + '</td>' +
            '<td>' + (s.currentPosition || '—') + '</td>' +
            '<td class="gr-target-pos">pos ' + (s.targetPosition || '—') + '</td>' +
            '<td>' + _grFmt(s.impressions) + '</td>' +
            '<td class="gr-uplift-cell">+' + (s.estimatedClickUplift || 0) + '</td>' +
            '</tr>';
        }).join('');
        return '<table class="gr-signal-table">' +
          '<thead><tr><th>Query</th><th>Now</th><th>Target</th><th>Impressions</th><th>Est. +clicks/14d</th></tr></thead>' +
          '<tbody>' + rows + '</tbody></table>';
      }
      if (path.id === 'reach-expander') {
        rows = signals.map(function(s) {
          return '<tr>' +
            '<td class="gr-query-cell">' + _grEsc(s.query) + '</td>' +
            '<td>' + (s.position || '—') + '</td>' +
            '<td>' + _grFmt(s.impressions) + '</td>' +
            '<td class="gr-action-type">' + (s.type === 'refresh' ? 'Refresh page' : 'New page') + '</td>' +
            '</tr>';
        }).join('');
        return '<table class="gr-signal-table">' +
          '<thead><tr><th>Query</th><th>Position</th><th>Impressions/28d</th><th>Action</th></tr></thead>' +
          '<tbody>' + rows + '</tbody></table>';
      }
      return '';
    }

    function _effortClass(e) { return { low: 'gr-effort-low', medium: 'gr-effort-medium', high: 'gr-effort-high' }[e] || 'gr-effort-medium'; }
    function _effortLabel(e) { return { low: 'Low effort', medium: 'Medium effort', high: 'High effort' }[e] || (e || ''); }
    function _confClass(c)   { return { high: 'gr-conf-high', medium: 'gr-conf-medium', low: 'gr-conf-low' }[c] || 'gr-conf-low'; }
    function _confLabel(c)   { return { high: 'High confidence', medium: 'Medium confidence', low: 'Low confidence' }[c] || (c || ''); }
    var _pathIcons = { 'quick-wins': '⚡', 'rank-climbers': '↑', 'reach-expander': '◎' };
    var _pathLetters = ['A', 'B', 'C'];

    function _renderPath(path, index) {
      var letter = _pathLetters[index] || String(index + 1);
      var icon = _pathIcons[path.id] || '◈';
      var tableId = 'gr-signals-' + _grEsc(path.id);
      var sigTable = _renderSignalTable(path);
      var toggleBtn = sigTable
        ? '<button class="gr-toggle-signals btn-ghost-sm" data-action="grToggleSignals" data-table-id="' + tableId + '" aria-expanded="false" aria-controls="' + tableId + '">Show signal data ▾</button>' +
          '<div class="gr-signal-table-wrap" id="' + tableId + '" hidden>' + sigTable + '</div>'
        : '';

      return '<div class="gr-path-card" id="gr-path-' + _grEsc(path.id) + '">' +
        '<div class="gr-path-header">' +
          '<div class="gr-path-badge">Path ' + letter + '</div>' +
          '<span class="gr-path-icon">' + icon + '</span>' +
          '<div class="gr-path-meta">' +
            '<h3 class="gr-path-label">' + _grEsc(path.label) + '</h3>' +
            '<p class="gr-path-headline">' + _grEsc(path.headline) + '</p>' +
          '</div>' +
          '<div class="gr-path-tags">' +
            '<span class="gr-effort-badge ' + _effortClass(path.effort) + '">' + _effortLabel(path.effort) + '</span>' +
            '<span class="gr-time-badge">⏱ ' + _grEsc(path.timeToImpact) + '</span>' +
          '</div>' +
        '</div>' +
        '<p class="gr-path-description">' + _grEsc(path.description) + '</p>' +
        '<div class="gr-path-uplift-row">' +
          '<div class="gr-uplift-stat">' +
            '<span class="gr-uplift-value">+' + _grFmt(path.projectedUplift && path.projectedUplift.impressions) + '</span>' +
            '<span class="gr-uplift-label">impressions / 14d</span>' +
          '</div>' +
          '<div class="gr-uplift-stat">' +
            '<span class="gr-uplift-value gr-clicks-value">+' + _grFmt(path.projectedUplift && path.projectedUplift.clicks) + '</span>' +
            '<span class="gr-uplift-label">clicks / 14d</span>' +
          '</div>' +
          '<div class="gr-signal-summary">' +
            '<span class="gr-conf-dot ' + _confClass(path.confidence) + '" title="' + _confLabel(path.confidence) + '"></span>' +
            '<span class="gr-conf-label">' + _confLabel(path.confidence) + '</span>' +
            '<span class="gr-signal-count">' + (path.signalCount || 0) + ' signal' + (path.signalCount !== 1 ? 's' : '') + '</span>' +
          '</div>' +
        '</div>' +
        toggleBtn +
      '</div>';
    }

    function _renderCombined(combined) {
      return '<div class="gr-combined-card">' +
        '<div class="gr-combined-header">' +
          '<h3>Combined Best Case — All Three Paths</h3>' +
          '<span class="gr-combined-note">' + _grEsc(combined.note || '') + '</span>' +
        '</div>' +
        '<div class="gr-combined-stats">' +
          '<div class="gr-baseline-stat">' +
            '<span class="gr-stat-value gr-combined-value">+' + _grFmt(combined.impressions) + '</span>' +
            '<span class="gr-stat-label">max impressions / 14d</span>' +
          '</div>' +
          '<div class="gr-baseline-stat">' +
            '<span class="gr-stat-value gr-combined-value gr-clicks-value">+' + _grFmt(combined.clicks) + '</span>' +
            '<span class="gr-stat-label">max clicks / 14d</span>' +
          '</div>' +
        '</div>' +
      '</div>';
    }

    function _renderWarning(dq) {
      if (!dq || !dq.warning) return '';
      return '<div class="gr-data-warning"><span>⚠</span> ' + _grEsc(dq.warning) + '</div>';
    }

    function _renderPlan(plan) {
      if (!plan) return '<div class="gr-empty-state"><div class="gr-empty-icon">◈</div><h3>No growth plan yet</h3><p>Click "Generate Plan" to build your 14-day plan from live data.</p></div>';
      var html = '';
      html += _renderWarning(plan.dataQuality);
      html += _renderBaseline(plan.baseline14Day || {}, plan.current || {});
      html += '<div class="gr-paths-section">';
      html += '<h3 class="gr-paths-title">Your Three Paths</h3>';
      html += '<p class="gr-paths-subtitle">Each path is independent — pursue any one or all three for maximum impact.</p>';
      (plan.paths || []).forEach(function(path, i) { html += _renderPath(path, i); });
      html += '</div>';
      if (plan.combinedBestCase) html += _renderCombined(plan.combinedBestCase);
      return html;
    }

    function _setLastGenerated(plan) {
      var el = document.getElementById('gr-last-generated');
      if (!el || !plan) return;
      var d = plan.generatedAt ? new Date(plan.generatedAt) : null;
      el.textContent = d ? 'Generated ' + d.toLocaleDateString() : '';
    }

    function _showLoading(on) {
      var loading = document.getElementById('gr-loading');
      var content = document.getElementById('gr-content');
      if (loading) loading.style.display = on ? '' : 'none';
      if (content) content.style.display = on ? 'none' : '';
    }

    function _renderIntoDOM(plan) {
      var content = document.getElementById('gr-content');
      if (content) content.innerHTML = _renderPlan(plan);
      _setLastGenerated(plan);
      _showLoading(false);
    }

    // ── Load existing plan ─────────────────────────────────────
    function _loadGrowthPlan() {
      if (_grLoaded) return;
      _grLoaded = true;
      _showLoading(true);
      fetch('/api/my/growth-plan', { credentials: 'same-origin' })
        .then(function(r) { return r.ok ? r.json() : null; })
        .then(function(res) {
          var plan = res && res.data && res.data.plan ? res.data.plan : null;
          _renderIntoDOM(plan);
        })
        .catch(function() { _renderIntoDOM(null); });
    }

    // ── Generate (force-refresh) ────────────────────────────────
    window.grGeneratePlan = function() {
      var btn = document.getElementById('gr-generate-btn');
      if (btn) { btn.disabled = true; btn.textContent = '↺ Generating…'; }
      _showLoading(true);
      _grLoaded = false;
      fetch('/api/my/growth-plan/generate', { method: 'POST', credentials: 'same-origin' })
        .then(function(r) { return r.ok ? r.json() : null; })
        .then(function(res) {
          _grLoaded = true;
          var plan = res && res.data ? res.data : null;
          _renderIntoDOM(plan);
        })
        .catch(function() { _renderIntoDOM(null); })
        .finally(function() {
          if (btn) { btn.disabled = false; btn.textContent = '↺ Generate Plan'; }
        });
    };

    // ── Hook into switchView for lazy-load on first Growth visit ─
    var _origSwitchView = window.switchView;
    window.switchView = function(view) {
      if (typeof _origSwitchView === 'function') _origSwitchView.apply(this, arguments);
      if (view === 'growth' && !_grLoaded) _loadGrowthPlan();
    };
  })();
  `;
}
