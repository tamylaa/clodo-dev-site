/**
 * Period Toggle Module — Client-side period switching for the Pulse tab
 *
 * Switches between 7d and 28d views by re-computing KPIs and diagnosis
 * from the already-embedded kpiTrend daily data. Atomic: all components
 * update simultaneously. Persists preference in localStorage.
 */

export function getPeriodToggleCode() {
  return `
  // ═════════════════════════════════════════════════════════════
  // PERIOD TOGGLE — Unified time window switching
  // ═════════════════════════════════════════════════════════════

  (function initPeriodToggle() {
    var saved = localStorage.getItem('cockpit-period');
    if (saved === '28d') {
      // Will be applied after DOM ready
      window.__pendingPeriod = '28d';
    }
  })();

  /**
   * Switch the Pulse tab to a different time period.
   * Re-computes all KPIs from the embedded daily data and updates DOM atomically.
   */
  // Cache the server-rendered 7d diagnosis so we can restore it when toggling back
  var __serverDiagnosis7d = D.diagnosis || null;

  // ── XRAY-010: Narrative richness constants ───────────────────────
  // Minimum character length a client-computed narrative string must
  // meet before it is allowed to overwrite SSR-rendered text.
  // Below this threshold the string is considered too thin and the
  // existing DOM content is preserved.
  var NARRATIVE_MIN_RICHNESS_LENGTH = 20;

  // Known generic/fallback phrases that indicate a thin client result.
  // These are never rich enough to replace a richer SSR value.
  var NARRATIVE_THIN_PATTERNS = [
    'No significant changes this period',
    'On track',
    'Performance is consistent',
  ];

  /**
   * Returns true when a candidate string meets the minimum richness
   * threshold to overwrite an existing DOM value.
   * @param {string} candidate
   * @returns {boolean}
   */
  function _meetsRichnessThreshold(candidate) {
    if (!candidate || typeof candidate !== 'string') { return false; }
    var t = candidate.trim();
    if (t.length < NARRATIVE_MIN_RICHNESS_LENGTH) { return false; }
    for (var i = 0; i < NARRATIVE_THIN_PATTERNS.length; i++) {
      if (t === NARRATIVE_THIN_PATTERNS[i]) { return false; }
    }
    return true;
  }

  /**
   * Returns true when the candidate is allowed to replace the existing
   * DOM content. Rules:
   *   1. Always allow when mode is '7d' and the server diagnosis is used
   *      (caller responsibility — this helper is for 28d / computed values).
   *   2. Allow when the existing DOM content is empty or shorter than min.
   *   3. Allow when the candidate meets the richness threshold.
   *   4. Block (return false) when the candidate is thin and existing is rich.
   * @param {string} candidate - incoming text from client diagnosis
   * @param {Element|null} el - existing DOM element
   * @returns {boolean}
   */
  function _allowNarrativePatch(candidate, el) {
    var existing = el ? (el.textContent || '').trim() : '';
    // No existing content → always safe to write
    if (!existing || existing.length < NARRATIVE_MIN_RICHNESS_LENGTH) { return true; }
    // Existing is rich; only overwrite if candidate is also rich
    return _meetsRichnessThreshold(candidate);
  }

  window.switchPeriod = function(mode) {
    if (mode !== '7d' && mode !== '28d') return;

    var kpiTrend = D.kpiTrend;
    var minRequired = mode === '28d' ? 16 : 8; // 60% coverage floor
    if (!kpiTrend || !kpiTrend.hasData || !kpiTrend.days || kpiTrend.days.length < minRequired) {
      var msg = mode === '28d'
        ? '28-day view needs 16+ days of history — not enough data yet.'
        : 'Not enough data for period switch';
      window.showToast && window.showToast(msg, 'warning');
      return;
    }

    localStorage.setItem('cockpit-period', mode);

    // Update toggle UI
    var btns = document.querySelectorAll('.period-btn');
    btns.forEach(function(btn) {
      btn.classList.toggle('active', btn.getAttribute('data-period') === mode);
    });

    // Compute new time context
    var ctx = _buildClientTimeContext(kpiTrend, mode);
    if (!ctx) {
      window.showToast && window.showToast('Insufficient data for ' + mode + ' view', 'warning');
      return;
    }

    // Compute period KPIs
    var pk = _computeClientPeriodKPIs(ctx);

    // For 7d: prefer the server-rendered diagnosis (it uses full scatter data)
    // For 28d: compute client-side since the server only computed 7d
    var diagnosis;
    if (mode === '7d' && __serverDiagnosis7d) {
      diagnosis = __serverDiagnosis7d;
    } else {
      diagnosis = _clientDiagnose(pk, D);
    }

    // Update DOM atomically
    _updatePulseDOM(pk, ctx, diagnosis, mode);

    // Annotate chart with period markers
    if (window.annotateTrendChart) window.annotateTrendChart(mode);
  };

  /**
   * Auto-disable period buttons when the underlying daily series does not
   * have enough coverage. Keeps the toggle visible (so users know the
   * feature exists) but prevents the confusing "nothing happens" click.
   */
  function _updatePeriodButtonAvailability() {
    try {
      var kpiTrend = D && D.kpiTrend;
      var days = (kpiTrend && kpiTrend.days && kpiTrend.days.length) || 0;
      var btn28 = document.querySelector('.period-btn[data-period="28d"]');
      if (btn28) {
        if (days < 16) {
          btn28.disabled = true;
          btn28.classList.add('period-btn-disabled');
          btn28.title = '28-day view needs 16+ days of history';
        } else {
          btn28.disabled = false;
          btn28.classList.remove('period-btn-disabled');
          btn28.title = '';
        }
      }
      var btn7 = document.querySelector('.period-btn[data-period="7d"]');
      if (btn7 && days < 5) {
        btn7.disabled = true;
        btn7.classList.add('period-btn-disabled');
        btn7.title = '7-day view needs ~5 days of history';
      }
    } catch (_) { /* best effort */ }
  }
  window.updatePeriodButtonAvailability = _updatePeriodButtonAvailability;

  /**
   * Initialize period toggle on DOM ready — apply saved preference
   */
  window.addEventListener('DOMContentLoaded', function() {
    _updatePeriodButtonAvailability();
    if (window.__pendingPeriod === '28d') {
      setTimeout(function() { window.switchPeriod('28d'); }, 100);
    }
  });

  // ── Client-side TimeContext builder ──────────────────────────

  function _buildClientTimeContext(kpiTrend, mode) {
    var periodDays = mode === '28d' ? 28 : 7;
    var minRequired = Math.ceil(periodDays * 0.6);
    var days = kpiTrend.days;

    var byDate = {};
    days.forEach(function(d) { byDate[d.date] = d; });

    var latestDate = new Date(days[days.length - 1].date + 'T00:00:00Z');
    var currentDays = [];
    var comparisonDays = [];

    for (var i = 0; i < periodDays; i++) {
      var curKey = _fmtD(new Date(latestDate.getTime() - i * 86400000));
      var cmpKey = _fmtD(new Date(latestDate.getTime() - (i + periodDays) * 86400000));
      if (byDate[curKey]) currentDays.push(byDate[curKey]);
      if (byDate[cmpKey]) comparisonDays.push(byDate[cmpKey]);
    }

    if (currentDays.length < minRequired) return null;

    currentDays.sort(function(a, b) { return a.date.localeCompare(b.date); });
    comparisonDays.sort(function(a, b) { return a.date.localeCompare(b.date); });

    var curStart = _fmtD(new Date(latestDate.getTime() - (periodDays - 1) * 86400000));
    var curEnd = days[days.length - 1].date;
    var cmpStart = _fmtD(new Date(latestDate.getTime() - (periodDays * 2 - 1) * 86400000));
    var cmpEnd = _fmtD(new Date(latestDate.getTime() - periodDays * 86400000));

    return {
      mode: mode,
      daysInPeriod: periodDays,
      currentPeriod: { start: curStart, end: curEnd },
      comparisonPeriod: { start: cmpStart, end: cmpEnd },
      label: _fmtLabel(curStart, curEnd, cmpStart, cmpEnd),
      currentDays: currentDays,
      comparisonDays: comparisonDays
    };
  }

  function _computeClientPeriodKPIs(ctx) {
    var cur = ctx.currentDays;
    var cmp = ctx.comparisonDays;

    function sum(arr, key) { return arr.reduce(function(s, d) { return s + (d[key] || 0); }, 0); }
    function avg(arr, key) {
      var vals = arr.filter(function(d) { return d[key] != null; });
      return vals.length > 0 ? vals.reduce(function(s, d) { return s + d[key]; }, 0) / vals.length : 0;
    }
    function pct(c, p) { return p === 0 ? (c > 0 ? 100 : null) : ((c - p) / p) * 100; }

    var curClicks = sum(cur, 'clicks');
    var curImp = sum(cur, 'impressions');
    var curCTR = curImp > 0 ? (curClicks / curImp) * 100 : 0;
    var curPos = avg(cur, 'position');

    var prevClicks = sum(cmp, 'clicks');
    var prevImp = sum(cmp, 'impressions');
    var prevCTR = prevImp > 0 ? (prevClicks / prevImp) * 100 : 0;
    var prevPos = avg(cmp, 'position');

    return {
      clicks: curClicks,
      impressions: curImp,
      ctr: curCTR,
      position: curPos,
      clicksDelta: pct(curClicks, prevClicks),
      impressionsDelta: pct(curImp, prevImp),
      ctrDelta: pct(curCTR, prevCTR),
      positionDelta: pct(curPos, prevPos),
      potential: curCTR < 5 && curImp > 0 ? Math.round(curImp * (0.05 - curCTR / 100)) : 0
    };
  }

  // ── Narrative richness guards (XRAY-010) ──────────────────────────
  // Prevent thin client-computed copy from overwriting richer SSR content.

  function _normText(v) {
    if (v == null) return '';
    return String(v).replace(/\\s+/g, ' ').trim();
  }

  function _wordCount(v) {
    var t = _normText(v);
    return t ? t.split(' ').length : 0;
  }

  function _isGenericNarrativeText(v) {
    var t = _normText(v).toLowerCase();
    if (!t) return true;
    return (
      t === 'on track' ||
      t === 'no significant changes this period' ||
      t === 'performance is stable' ||
      t.indexOf('no significant changes') >= 0
    );
  }

  function _shouldKeepSSRHeadline(existingHeadline, candidateHeadline) {
    var existing = _normText(existingHeadline);
    var candidate = _normText(candidateHeadline);
    if (!candidate) return true;
    if (!existing) return false;

    var existingWords = _wordCount(existing);
    var candidateWords = _wordCount(candidate);
    if (candidateWords < 5 && existingWords >= 6) return true;
    if (_isGenericNarrativeText(candidate) && !_isGenericNarrativeText(existing)) return true;

    return false;
  }

  function _shouldKeepSSRSubline(existingSubline, candidateSubline) {
    var existing = _normText(existingSubline);
    var candidate = _normText(candidateSubline);
    if (!candidate) return true;
    if (!existing) return false;

    var existingWords = _wordCount(existing);
    var candidateWords = _wordCount(candidate);
    if (candidateWords < 10 && existingWords >= 12) return true;
    if (_isGenericNarrativeText(candidate) && !_isGenericNarrativeText(existing)) return true;

    return false;
  }

  // ── Lightweight client-side diagnosis ───────────────────────
  // Simplified version of the server-side engine for instant period switching

  function _clientDiagnose(pk, data) {
    var impD = pk.impressionsDelta != null ? pk.impressionsDelta / 100 : 0;
    var clkD = pk.clicksDelta != null ? pk.clicksDelta / 100 : 0;
    var posD = pk.positionDelta != null ? pk.positionDelta / 100 : 0;
    var unindexed = (data.indexingResults && data.indexingResults.summary) ? data.indexingResults.summary.notIndexed || 0 : 0;

    // Derive page-1 zero-click count from scatter data (same logic as server)
    var scatter = data.scatter || {};
    var points = scatter.points || [];
    var page1Keywords = points.filter(function(p) { return p.y <= 10 && p.x >= 1; }).length;
    var page1ZeroClick = points.filter(function(p) { return p.y <= 10 && p.x >= 1 && (p.clicks || 0) === 0; }).length;
    // Also check pre-computed count from server
    if (page1Keywords === 0 && data.page1ZeroClickCount) {
      page1Keywords = data.page1ZeroClickCount;
      page1ZeroClick = data.page1ZeroClickCount;
    }

    // Template 3: Page 1 CTR Collapse (high priority — matches server Template 3)
    if (page1Keywords >= 10 && page1ZeroClick / page1Keywords > 0.6) {
      var zeroPct = Math.round((page1ZeroClick / page1Keywords) * 100);
      return {
        templateId: 'page1-ctr-collapse',
        severity: 'needs_attention',
        headlineText: 'Critical: ' + zeroPct + '% of your page-1 keywords get zero clicks',
        diagnosisText: 'You have ' + page1Keywords + ' keywords ranking on page 1, but ' + zeroPct + '% of them earn zero clicks. Your snippets don\\'t match what searchers expect. This is fixable in under 30 minutes — rewrite your top titles and meta descriptions to match search intent, and you\\'ll reclaim these clicks immediately.',
        confidence: 'high',
        estimatedFixTime: '30 minutes',
        primaryActionId: null,
        causeLabel: 'snippet gap'
      };
    }

    // Template 1: Index coverage drop
    if (unindexed > 0 && impD < -0.15) {
      return {
        templateId: 'index-coverage-drop',
        severity: 'needs_attention',
        headlineText: 'Alert: ' + unindexed + ' page' + (unindexed !== 1 ? 's' : '') + ' disappeared from Google',
        diagnosisText: unindexed + ' page' + (unindexed !== 1 ? 's' : '') + ' dropped out of Google\\'s index — this is the direct cause of your ' + Math.abs(Math.round(impD * 100)) + '% impression drop. Check your robots.txt, sitemap, and 404 errors immediately.',
        confidence: 'high',
        estimatedFixTime: '15 minutes',
        primaryActionId: null,
        causeLabel: 'indexing'
      };
    }
    // Template 9: Broad decline
    if (impD < -0.20 && posD > 0.10 && clkD < -0.10) {
      return {
        templateId: 'broad-decline',
        severity: 'needs_attention',
        headlineText: 'Broad decline: visibility, rankings, and clicks all down',
        diagnosisText: 'Everything is declining simultaneously — this pattern indicates a major algorithm update or critical technical issue affecting your entire site. Review recent changes, check Core Web Vitals, and audit your site\\'s technical health.',
        confidence: 'low',
        estimatedFixTime: null,
        primaryActionId: null,
        causeLabel: 'algorithm shift'
      };
    }
    // Template 2: Coverage narrowing
    if (posD < -0.10 && impD < -0.10) {
      return {
        templateId: 'coverage-narrowing',
        severity: 'watch_this',
        headlineText: 'Your reach is narrowing — coverage down ' + Math.abs(Math.round(impD * 100)) + '%',
        diagnosisText: 'You\\'re ranking better on fewer keywords — that\\'s not a win. Your visibility is shrinking. This usually means content was removed, consolidated, or your index status changed. Find out why immediately, or this trend will compound.',
        confidence: 'medium',
        estimatedFixTime: null,
        primaryActionId: null,
        causeLabel: 'coverage narrowing'
      };
    }
    // Template 8: Impression growth without click growth
    if (impD > 0.15 && clkD < 0.05) {
      return {
        templateId: 'impression-click-gap',
        severity: 'watch_this',
        headlineText: 'You\\'re visible but not compelling — visibility up ' + Math.round(impD * 100) + '%, clicks flat',
        diagnosisText: 'More people are seeing your site in search results — impressions grew ' + Math.round(impD * 100) + '% — but clicks haven\\'t followed. You\\'re winning visibility but your snippets aren\\'t compelling enough to earn the click. This is fixable: rewrite your top-5 meta descriptions to match what searchers expect.',
        confidence: 'high',
        estimatedFixTime: '20 minutes',
        primaryActionId: null,
        causeLabel: 'snippet gap'
      };
    }
    // Template 5: New traction
    if (impD > 0.10) {
      return {
        templateId: 'new-traction',
        severity: 'on_track',
        headlineText: '✓ Visibility growing — momentum building (' + Math.round(impD * 100) + '% up)',
        diagnosisText: 'Your impressions are growing — great! Now convert this visibility into clicks by improving your snippets. Make sure your titles and meta descriptions match search intent.',
        confidence: 'medium',
        estimatedFixTime: null,
        primaryActionId: null,
        causeLabel: 'new traction'
      };
    }
    // Template 7: Stable with potential
    if (Math.abs(impD) < 0.05 && pk.potential > 100) {
      return {
        templateId: 'stable-untapped',
        severity: 'on_track',
        headlineText: 'Stable week with untapped potential — near-miss opportunity',
        diagnosisText: 'Performance is stable. Your biggest lever is near-miss keywords just outside the top 3 — moving these up would add an estimated ' + pk.potential + ' additional visitors.',
        confidence: 'medium',
        estimatedFixTime: null,
        primaryActionId: null,
        causeLabel: 'near-miss opportunity'
      };
    }
    // Template 10: Fallback
    return {
      templateId: 'no-significant-change',
      severity: 'on_track',
      headlineText: 'No significant changes this period',
      diagnosisText: 'Your performance is consistent with recent trends. Focus on the priority task below to make steady progress.',
      confidence: null,
      estimatedFixTime: null,
      primaryActionId: null,
      causeLabel: null
    };
  }

  // ── DOM updater — atomic Pulse refresh ──────────────────────

  function _updatePulseDOM(pk, ctx, diagnosis, mode) {
    // Update PulseLede
    var ledeHL = document.querySelector('.lede-headline');
    var ledeDX = document.querySelector('.lede-diagnosis');
    var ledePeriod = document.querySelector('.lede-period');
    var ledeNums = document.querySelector('.lede-numbers');
    var ledeSection = document.querySelector('.pulse-lede');

    if (ledeHL) ledeHL.textContent = diagnosis.headlineText;
    if (ledeDX) ledeDX.textContent = diagnosis.diagnosisText;
    if (ledePeriod) ledePeriod.textContent = ctx.label;
    if (ledeNums) {
      var potText = pk.potential > 0 ? ' \\u00b7 ' + pk.potential.toLocaleString() + ' untapped' : '';
      ledeNums.textContent = pk.impressions.toLocaleString() + ' saw you \\u00b7 ' + pk.clicks.toLocaleString() + ' chose you' + potText;
    }
    if (ledeSection) ledeSection.setAttribute('data-severity', diagnosis.severity);

    // Keep Narrative Stack top summary synchronized with period toggles.
    var nsSection = document.querySelector('.narrative-stack');
    var nsHeadline = document.querySelector('.ns-headline');
    var nsSubline = document.querySelector('.ns-subline');
    var nsSeverity = document.querySelector('.ns-severity');
    if (nsSection) nsSection.setAttribute('data-severity', diagnosis.severity || 'on_track');
    if (nsHeadline) {
      var nextHeadline = diagnosis.headlineText || 'On track';
      var keepHeadline = _shouldKeepSSRHeadline(nsHeadline.textContent, nextHeadline);
      if (!keepHeadline) {
        nsHeadline.textContent = nextHeadline;
      }
    }
    if (nsSubline) {
      var fixTime = diagnosis.estimatedFixTime || '20 minutes';
      var nextSubline = '';
      if (diagnosis.templateId === 'impression-click-gap') {
        nextSubline =
          'This ' + ctx.label + ', ' + pk.clicks.toLocaleString() +
          ' people chose your site out of ' + pk.impressions.toLocaleString() +
          ' search appearances - a ' + (pk.ctr ? Number(pk.ctr).toFixed(1) : '0.0') +
          '% click-through rate. The main factor is snippet gap - and it is fixable in about ' + fixTime + '.';
      } else {
        nextSubline = diagnosis.diagnosisText || '';
      }

      var keepSubline = _shouldKeepSSRSubline(nsSubline.textContent, nextSubline);
      if (!keepSubline) {
        nsSubline.textContent = nextSubline;
      }
    }
    if (nsSeverity) {
      nsSeverity.className = 'ns-severity ns-severity-' + (diagnosis.severity || 'on_track');
      nsSeverity.textContent = diagnosis.severity === 'needs_attention'
        ? 'Action needed'
        : diagnosis.severity === 'watch_this'
          ? 'Watch this'
          : 'On track';
      nsSeverity.setAttribute('aria-label', nsSeverity.textContent);
    }

    // Update badge
    var badge = document.querySelector('.lede-badge');
    if (badge) {
      badge.className = 'lede-badge lede-badge-' + diagnosis.severity.replace(/_/g, '-');
      var label = badge.querySelector('.badge-label');
      var summary = badge.querySelector('.badge-summary');
      if (label) {
        label.textContent = diagnosis.severity === 'needs_attention' ? 'Action Needed'
          : diagnosis.severity === 'watch_this' ? 'Watch This' : 'On Track';
      }
      if (summary) {
        var txt = diagnosis.diagnosisText || '';
        var dashIdx = txt.indexOf(' \\u2014 ');
        var periodIdx = txt.indexOf('. ');
        var cut = txt.length;
        if (dashIdx > 0 && dashIdx < cut) cut = dashIdx;
        if (periodIdx > 0 && periodIdx < cut) cut = periodIdx;
        summary.textContent = txt.substring(0, Math.min(cut, 80));
      }
    }

    // Update KPI cards
    var strip = document.getElementById('pulse-kpi-strip');
    if (strip) {
      var cards = strip.querySelectorAll('.kpi-card');
      var kpiMap = [
        { val: pk.clicks, delta: pk.clicksDelta, fmt: 'int' },
        { val: pk.impressions, delta: pk.impressionsDelta, fmt: 'locale' },
        { val: pk.ctr, delta: pk.ctrDelta, fmt: 'ctr' },
        { val: pk.position, delta: pk.positionDelta, fmt: 'pos' }
      ];
      for (var i = 0; i < Math.min(cards.length, kpiMap.length); i++) {
        var card = cards[i];
        var kpi = kpiMap[i];
        var valEl = card.querySelector('.kpi-value');
        var labelEl = card.querySelector('.kpi-label');
        if (valEl) {
          var linkEl = valEl.querySelector('.kpi-explore-link');
          var linkHTML = linkEl ? linkEl.outerHTML : '';
          if (kpi.fmt === 'locale') valEl.innerHTML = (kpi.val || 0).toLocaleString() + ' ' + linkHTML;
          else if (kpi.fmt === 'ctr') valEl.innerHTML = _fmtCTR(kpi.val) + ' ' + linkHTML;
          else if (kpi.fmt === 'pos') valEl.innerHTML = (kpi.val ? kpi.val.toFixed(1) : '\\u2014') + ' ' + linkHTML;
          else valEl.innerHTML = (kpi.val || 0) + ' ' + linkHTML;
        }
        if (labelEl && kpi.delta != null) {
          var deltaEl = labelEl.querySelector('.kpi-delta');
          if (deltaEl) {
            var isLowerBetter = i === 3; // position
            var cls = isLowerBetter ? (kpi.delta < 0 ? 'positive' : kpi.delta > 0 ? 'negative' : '') : (kpi.delta > 0 ? 'positive' : kpi.delta < 0 ? 'negative' : '');
            deltaEl.className = 'kpi-delta ' + cls;
            deltaEl.textContent = (kpi.delta > 0 ? '+' : '') + kpi.delta.toFixed(1) + '%';
          }
        }
      }
    }
  }

  function _fmtCTR(v) {
    if (!v || v === 0) return '0%';
    if (v < 0.1) return '< 0.1%';
    if (v < 1) return v.toFixed(2) + '%';
    return v.toFixed(1) + '%';
  }

  function _fmtD(d) { return d.toISOString().split('T')[0]; }

  function _fmtLabel(cs, ce, ms, me) {
    var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    function f(s) {
      var d = new Date(s + 'T00:00:00Z');
      return months[d.getUTCMonth()] + ' ' + d.getUTCDate();
    }
    return f(cs) + '\\u2013' + new Date(ce + 'T00:00:00Z').getUTCDate() + ' vs ' + f(ms) + '\\u2013' + new Date(me + 'T00:00:00Z').getUTCDate();
  }

  // ── Chart period annotation ─────────────────────────────────
  // Adds visual markers to the mini trend chart to highlight current/comparison periods

  window.annotateTrendChart = function(mode) {
    var chartEl = document.getElementById('mini-trend-chart');
    if (!chartEl) return;
    var svg = chartEl.querySelector('svg');
    if (!svg) return;

    // Remove any existing annotations
    var existing = svg.querySelectorAll('.period-annotation');
    existing.forEach(function(el) { el.remove(); });

    // Use the chart's actually-displayed days (respects setChartRange slicing)
    // Falls back to full kpiTrend if __chartCoords isn't populated yet
    var chartCoords = window.__chartCoords || [];
    var totalDays = chartCoords.length;
    if (totalDays < 2) {
      var kpiTrend = D.kpiTrend;
      if (!kpiTrend || !kpiTrend.days || kpiTrend.days.length < 2) return;
      totalDays = kpiTrend.days.length;
    }

    var periodDays = mode === '28d' ? 28 : 7;

    // Match the chart's padding: w=400, padL=30, padR=40 → plotW=330
    var padL = 30, padR = 40;
    var svgWidth = svg.viewBox.baseVal ? svg.viewBox.baseVal.width : 400;
    var svgHeight = svg.viewBox.baseVal ? svg.viewBox.baseVal.height : 100;
    var plotW = svgWidth - padL - padR;

    if (plotW <= 0 || totalDays <= 1) return;

    var dayWidth = plotW / (totalDays - 1);

    // Current period: last N days of the displayed slice
    var curStart = Math.max(0, totalDays - periodDays);
    var curEnd = totalDays - 1;
    var cmpStart = Math.max(0, totalDays - periodDays * 2);
    var cmpEnd = Math.max(0, totalDays - periodDays - 1);

    var ns = 'http://www.w3.org/2000/svg';

    // Comparison period shading (dashed outline)
    if (cmpStart >= 0 && cmpEnd > cmpStart) {
      var cmpRect = document.createElementNS(ns, 'rect');
      cmpRect.setAttribute('class', 'period-annotation');
      cmpRect.setAttribute('x', (padL + cmpStart * dayWidth).toFixed(1));
      cmpRect.setAttribute('y', '0');
      cmpRect.setAttribute('width', ((cmpEnd - cmpStart) * dayWidth).toFixed(1));
      cmpRect.setAttribute('height', svgHeight);
      cmpRect.setAttribute('fill', 'rgba(128,128,128,0.06)');
      cmpRect.setAttribute('stroke', 'rgba(128,128,128,0.2)');
      cmpRect.setAttribute('stroke-dasharray', '4,3');
      cmpRect.setAttribute('stroke-width', '1');
      svg.insertBefore(cmpRect, svg.firstChild);
    }

    // Current period shading (solid highlight)
    var curRect = document.createElementNS(ns, 'rect');
    curRect.setAttribute('class', 'period-annotation');
    curRect.setAttribute('x', (padL + curStart * dayWidth).toFixed(1));
    curRect.setAttribute('y', '0');
    curRect.setAttribute('width', ((curEnd - curStart) * dayWidth).toFixed(1));
    curRect.setAttribute('height', svgHeight);
    curRect.setAttribute('fill', 'rgba(59,130,246,0.08)');
    curRect.setAttribute('stroke', 'rgba(59,130,246,0.25)');
    curRect.setAttribute('stroke-width', '1');
    svg.insertBefore(curRect, svg.firstChild);
  };

  // Auto-annotate chart when progressive loading reveals it
  var _origRenderMiniChart = window.renderMiniTrendChart;
  window.renderMiniTrendChart = function() {
    if (_origRenderMiniChart) _origRenderMiniChart();
    var mode = localStorage.getItem('cockpit-period') || '7d';
    setTimeout(function() { window.annotateTrendChart(mode); }, 100);
  };
`;
}
