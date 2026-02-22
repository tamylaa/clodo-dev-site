/**
 * Explore Charts Module
 * Contains all chart rendering and visualization code
 */

export function getExploreChartsCode() {
  return `
  // ══════════════════════════════════════════════════════════════  
  // EXPLORE CHARTS
  // ══════════════════════════════════════════════════════════════

  // ── Country code mapping ──────────────────────────────────────
  var COUNTRY_NAMES = {
    usa:'United States',gbr:'United Kingdom',can:'Canada',aus:'Australia',deu:'Germany',
    fra:'France',jpn:'Japan',bra:'Brazil',ind:'India',nld:'Netherlands',ita:'Italy',
    esp:'Spain',mex:'Mexico',kor:'South Korea',idn:'Indonesia',tur:'Turkey',phl:'Philippines',
    tha:'Thailand',vnm:'Vietnam',pol:'Poland',arg:'Argentina',col:'Colombia',zaf:'South Africa',
    chn:'China',twn:'Taiwan',hkg:'Hong Kong',sgp:'Singapore',mys:'Malaysia',swe:'Sweden',
    nor:'Norway',dnk:'Denmark',fin:'Finland',bel:'Belgium',aut:'Austria',che:'Switzerland',
    irl:'Ireland',prt:'Portugal',cze:'Czechia',rou:'Romania',hun:'Hungary',grc:'Greece',
    isr:'Israel',are:'United Arab Emirates',sau:'Saudi Arabia',egy:'Egypt',nga:'Nigeria',
    ken:'Kenya',pak:'Pakistan',bgd:'Bangladesh',lka:'Sri Lanka',nzl:'New Zealand',
    chl:'Chile',per:'Peru',ukr:'Ukraine',rus:'Russia',bgr:'Bulgaria',hrv:'Croatia',
    srb:'Serbia',svk:'Slovakia',svn:'Slovenia',ltu:'Lithuania',lva:'Latvia',est:'Estonia'
  };

  function countryName(code) {
    if (!code) return 'Unknown';
    var lower = code.toLowerCase();
    return COUNTRY_NAMES[lower] || code.toUpperCase();
  }

  window.forceRerenderExploreCharts = function() {
    window.__exploreLoaded = false;
    window.__lastExploreDataHash = null;
    renderExploreCharts();
    window.__exploreLoaded = true;
  };

  window.filterExplore = function(severity, btn) {
    document.querySelectorAll('.explore-filter-bar .filter-btn[data-type="severity"]').forEach(function(b) { b.classList.remove('active'); });
    btn.classList.add('active');
    applyExploreFilters();
  };

  var activeStatusFilter = 'all';

  window.filterExploreStatus = function(status, btn) {
    document.querySelectorAll('.explore-filter-bar .filter-btn[data-type="status"]').forEach(function(b) { b.classList.remove('active'); });
    if (activeStatusFilter === status) {
      activeStatusFilter = 'all';
    } else {
      activeStatusFilter = status;
      btn.classList.add('active');
    }
    applyExploreFilters();
  };

  window.searchExplore = function(text) {
    var q = (text || '').toLowerCase();
    document.querySelectorAll('.explore-row').forEach(function(row) {
      var title = (row.querySelector('.er-title')?.textContent || '').toLowerCase();
      if (!q || title.indexOf(q) >= 0) {
        row.dataset.searchHidden = '';
      } else {
        row.dataset.searchHidden = 'true';
      }
    });
    applyExploreFilters();
  };

  function applyExploreFilters() {
    var sevFilter = 'all';
    var activeSevBtn = document.querySelector('.explore-filter-bar .filter-btn[data-type="severity"].active');
    if (activeSevBtn) sevFilter = activeSevBtn.dataset.filter;

    document.querySelectorAll('.explore-row').forEach(function(row) {
      var sevOk = sevFilter === 'all' || row.dataset.severity === sevFilter;
      var statOk = activeStatusFilter === 'all' || row.dataset.status === activeStatusFilter;
      var searchOk = row.dataset.searchHidden !== 'true';
      row.style.display = (sevOk && statOk && searchOk) ? '' : 'none';
    });
  }

  function renderExploreCharts() {
    // Hide skeletons and show content containers for explore charts
    var exploreTrendSkeleton = document.getElementById('explore-traffic-trend-skeleton');
    var exploreTrendContent = document.getElementById('explore-traffic-trend-content');
    if (exploreTrendSkeleton && exploreTrendContent) {
      exploreTrendSkeleton.style.display = 'none';
      exploreTrendContent.style.display = 'block';
    }

    var komSkeleton = document.getElementById('keyword-opportunity-skeleton');
    var komContent = document.getElementById('keyword-opportunity-content');
    if (komSkeleton && komContent) {
      komSkeleton.style.display = 'none';
      komContent.style.display = 'block';
    }

    // Sparklines (optional - for keyword ranking section if implemented)
    var sparklines = D.sparklines || {};
    var sparkKws = sparklines.sparklines || sparklines.keywords || [];
    var sparkContainer = document.getElementById('explore-sparklines');
    if (sparkContainer) {
      if (sparkKws.length === 0) {
        sparkContainer.innerHTML = '<p class="empty-state">No keyword trend data yet.</p>';
      } else {
        var html = '<div class="sparkline-grid">';
        sparkKws.forEach(function(kw) {
          var dir = kw.direction || 'stable';
          var dirClass = dir === 'improving' ? 'spark-up' : dir === 'declining' ? 'spark-down' : 'spark-stable';
          var dirIcon = dir === 'improving' ? '↑' : dir === 'declining' ? '↓' : '→';
          var positions = kw.positions || kw.values || [];
          var current = positions.length > 0 ? positions[positions.length - 1] : null;
          // Mini SVG sparkline
          var miniSvg = '';
          if (positions.length >= 2) {
            var minV = Math.min.apply(null, positions);
            var maxV = Math.max.apply(null, positions);
            var range = maxV - minV || 1;
            var sw = 80, sh = 24;
            var pts = positions.map(function(v, i) {
              return (i / (positions.length - 1) * sw).toFixed(1) + ',' + (sh - (v - minV) / range * sh).toFixed(1);
            }).join(' ');
            var lineColor = dir === 'improving' ? 'var(--success)' : dir === 'declining' ? 'var(--sev-critical)' : 'var(--text-tertiary)';
            miniSvg = '<svg viewBox="0 0 ' + sw + ' ' + sh + '" class="spark-svg"><polyline points="' + pts + '" fill="none" stroke="' + lineColor + '" stroke-width="1.5"/>';
            
            // Action markers
            var kwName = (kw.query || kw.keyword || '').toLowerCase();
            var events = D.actionEvents || [];
            var dates = kw.dates || [];
            events.forEach(function(evt) {
              if (!evt.keywords) return;
              var match = evt.keywords.some(function(k) { return k.toLowerCase() === kwName; });
              if (!match) return;
              var evtIdx = -1;
              if (dates.length > 0) {
                for (var di = 0; di < dates.length; di++) {
                  if (dates[di] >= evt.date) { evtIdx = di; break; }
                }
                if (evtIdx < 0) evtIdx = dates.length - 1;
              } else {
                evtIdx = Math.floor(positions.length * 0.7);
              }
              if (evtIdx >= 0 && evtIdx < positions.length) {
                var mx = (evtIdx / (positions.length - 1) * sw);
                var my = (sh - (positions[evtIdx] - minV) / range * sh);
                miniSvg += '<circle cx="' + mx.toFixed(1) + '" cy="' + my.toFixed(1) + '" r="3" fill="var(--accent)" stroke="#fff" stroke-width="1"><title>Action: ' + escH(evt.title) + '</title></circle>';
              }
            });
            miniSvg += '</svg>';
          }
          html += '<div class="spark-card ' + dirClass + '">';
          html += '<div class="spark-kw">' + escH(kw.query || kw.keyword || '') + '</div>';
          html += '<div class="spark-middle">' + miniSvg + '</div>';
          html += '<div class="spark-pos">' + (current !== null ? current.toFixed(1) : '—') + ' <span class="spark-dir">' + dirIcon + '</span></div>';
          html += '</div>';
        });
        html += '</div>';
        sparkContainer.innerHTML = html;
      }
    }

    // Enhanced Keyword Opportunity Map (SVG)
    var scatter = D.scatter || {};
    var points = scatter.points || [];
    var container = document.getElementById('keyword-opportunity-chart');
    if (!container) return;
    
    if (points.length === 0) {
      container.innerHTML = '<p class="empty-state">No keyword data yet. Run an analysis first.</p>';
    } else {
      var w = 800, h = 500, pad = 60;
      var maxImp = Math.max.apply(null, points.map(function(p) { return p.x; })) || 100;
      var maxPos = Math.max.apply(null, points.map(function(p) { return p.y; })) || 50;
      
      // Calculate biggest opportunities (bottom-right: high impressions, low position)
      var biggestOpps = points.filter(function(p) { return p.x > maxImp * 0.5 && p.y > 10; });
      var narrativeText = '';
      if (biggestOpps.length > 0) {
        narrativeText = '<div class="kom-narrative">📌 Your biggest opportunity is in the bottom-right: <strong>' + biggestOpps.length + ' keywords</strong> with high visibility but below page 1. These will drive the most impact.</div>';
      }
      
      var svg = '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;height:500px">';
      
      // Quadrant lines
      var midX = pad + (w - pad * 2) / 2;
      var midY = pad + (h - pad * 2) / 2;
      svg += '<line x1="' + midX + '" y1="' + pad + '" x2="' + midX + '" y2="' + (h - pad) + '" stroke="var(--border)" stroke-width="1" stroke-dasharray="4"/>';
      svg += '<line x1="' + pad + '" y1="' + midY + '" x2="' + (w - pad) + '" y2="' + midY + '" stroke="var(--border)" stroke-width="1" stroke-dasharray="4"/>';
      
      // Axes
      svg += '<line x1="' + pad + '" y1="' + (h - pad) + '" x2="' + (w - pad) + '" y2="' + (h - pad) + '" stroke="var(--text-secondary)" stroke-width="1"/>';
      svg += '<line x1="' + pad + '" y1="' + pad + '" x2="' + pad + '" y2="' + (h - pad) + '" stroke="var(--text-secondary)" stroke-width="1"/>';
      
      // Axis labels
      svg += '<text x="' + (w / 2) + '" y="' + (h - 15) + '" text-anchor="middle" fill="var(--text-secondary)" font-size="12">Impressions →</text>';
      svg += '<text x="15" y="' + (h / 2) + '" text-anchor="middle" fill="var(--text-secondary)" font-size="12" transform="rotate(-90 15 ' + (h / 2) + ')">Position ↓</text>';
      
      // Grid lines
      for (var i = 1; i < 4; i++) {
        var gx = pad + (i * (w - pad * 2) / 4);
        var gy = pad + (i * (h - pad * 2) / 4);
        svg += '<line x1="' + gx + '" y1="' + pad + '" x2="' + gx + '" y2="' + (h - pad) + '" stroke="var(--border)" stroke-width="0.5" opacity="0.3"/>';
        svg += '<line x1="' + pad + '" y1="' + gy + '" x2="' + (w - pad) + '" y2="' + gy + '" stroke="var(--border)" stroke-width="0.5" opacity="0.3"/>';
      }
      
      // Quadrant labels
      var q1_x = pad + (w - pad * 2) * 0.75, q1_y = pad + (h - pad * 2) * 0.15; // top-right
      var q2_x = pad + (w - pad * 2) * 0.25, q2_y = pad + (h - pad * 2) * 0.15; // top-left
      var q3_x = pad + (w - pad * 2) * 0.25, q3_y = pad + (h - pad * 2) * 0.85; // bottom-left
      var q4_x = pad + (w - pad * 2) * 0.75, q4_y = pad + (h - pad * 2) * 0.85; // bottom-right
      
      svg += '<text x="' + q4_x + '" y="' + q4_y + '" text-anchor="middle" fill="var(--accent)" font-size="11" font-weight="bold" opacity="0.8">Biggest opportunities</text>';
      svg += '<text x="' + q4_x + '" y="' + (q4_y + 14) + '" text-anchor="middle" fill="var(--accent)" font-size="10" opacity="0.6">High visibility, not ranking</text>';
      
      svg += '<text x="' + q1_x + '" y="' + q1_y + '" text-anchor="middle" fill="var(--success)" font-size="11" font-weight="bold" opacity="0.8">Your winners</text>';
      svg += '<text x="' + q1_x + '" y="' + (q1_y + 14) + '" text-anchor="middle" fill="var(--success)" font-size="10" opacity="0.6">Protect these</text>';
      
      svg += '<text x="' + q2_x + '" y="' + q2_y + '" text-anchor="middle" fill="var(--text-tertiary)" font-size="11" font-weight="bold" opacity="0.8">Long-tail wins</text>';
      svg += '<text x="' + q2_x + '" y="' + (q2_y + 14) + '" text-anchor="middle" fill="var(--text-tertiary)" font-size="10" opacity="0.6">Niche but valuable</text>';
      
      svg += '<text x="' + q3_x + '" y="' + q3_y + '" text-anchor="middle" fill="var(--text-tertiary)" font-size="11" font-weight="bold" opacity="0.8">Low priority</text>';
      svg += '<text x="' + q3_x + '" y="' + (q3_y + 14) + '" text-anchor="middle" fill="var(--text-tertiary)" font-size="10" opacity="0.6">Not worth optimizing</text>';
      
      
      // Points with interactivity
      points.forEach(function(p, index) {
        var x = pad + ((p.x / maxImp) * (w - pad * 2));
        var y = h - pad - ((p.y / maxPos) * (h - pad * 2));
        var col = p.y <= 3 ? 'var(--success)' : p.y <= 10 ? 'var(--sev-medium)' : p.y <= 20 ? 'var(--sev-high)' : 'var(--sev-critical)';
        var r = Math.max(6, Math.min(16, 6 + (p.x / maxImp) * 10));
        
        // Clickable circle with data attributes
        svg += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="' + r.toFixed(1) + '" fill="' + col + '" opacity="0.8" class="kom-point" data-index="' + index + '" data-keyword="' + escH(p.keyword || '') + '" data-position="' + (p.y || 0).toFixed(1) + '" data-impressions="' + (p.x || 0) + '" data-clicks="' + (p.clicks || 0) + '" data-ctr="' + ((p.ctr || 0) * 100).toFixed(1) + '" style="cursor:pointer"><title>' + escH(p.keyword || '') + ' — Pos: ' + (p.y || 0).toFixed(1) + ', Imp: ' + (p.x || 0) + '</title></circle>';
      });
      
      // Callout annotations for top opportunities (bottom-right quadrant)
      // Target: high impressions + low ranking (not on page 1)
      var topOpportunities = points
        .filter(function(p) { return p.x > maxImp * 0.5 && p.y > 10; })
        .sort(function(a, b) { return (b.x) - (a.x); })
        .slice(0, 3);
      
      topOpportunities.forEach(function(p, i) {
        var x = pad + ((p.x / maxImp) * (w - pad * 2));
        var y = h - pad - ((p.y / maxPos) * (h - pad * 2));
        var offsetX = i === 0 ? 30 : i === 1 ? -30 : 0;
        var offsetY = i === 0 ? -20 : i === 1 ? -20 : -40;
        
        // Callout line
        svg += '<line x1="' + x + '" y1="' + y + '" x2="' + (x + offsetX) + '" y2="' + (y + offsetY) + '" stroke="var(--accent)" stroke-width="2" marker-end="url(#arrowhead)"/>';
        
        // Callout text
        svg += '<text x="' + (x + offsetX + 5) + '" y="' + (y + offsetY - 5) + '" fill="var(--accent)" font-size="11" font-weight="bold">Start here</text>';
      });
      
      // Arrow marker for callouts
      svg += '<defs><marker id="arrowhead" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto"><polygon points="0 0, 10 3.5, 0 7" fill="var(--accent)"/></marker></defs>';
      
      svg += '</svg>';
      container.innerHTML = narrativeText + svg;
      
      // Add click handlers for interactivity
      var svgElement = container.querySelector('svg');
      if (svgElement) {
        var circles = svgElement.querySelectorAll('circle[data-keyword]');
        circles.forEach(function(circle) {
        circle.addEventListener('click', function() {
          var keyword = this.getAttribute('data-keyword');
          var position = this.getAttribute('data-position');
          var impressions = this.getAttribute('data-impressions');
          var clicks = this.getAttribute('data-clicks');
          var ctr = this.getAttribute('data-ctr');
          
          // Create modal
          var modal = document.createElement('div');
          modal.className = 'kom-modal-overlay';
          modal.innerHTML = '<div class="kom-modal">' +
            '<div class="kom-modal-header">' +
              '<h3>' + escH(keyword) + '</h3>' +
              '<button class="kom-modal-close">&times;</button>' +
            '</div>' +
            '<div class="kom-modal-body">' +
              '<div class="kom-modal-stat">' +
                '<span class="kom-modal-label">Current Position:</span>' +
                '<span class="kom-modal-value">' + position + '</span>' +
              '</div>' +
              '<div class="kom-modal-stat">' +
                '<span class="kom-modal-label">Impressions:</span>' +
                '<span class="kom-modal-value">' + parseInt(impressions).toLocaleString() + '</span>' +
              '</div>' +
              '<div class="kom-modal-stat">' +
                '<span class="kom-modal-label">Clicks:</span>' +
                '<span class="kom-modal-value">' + clicks + '</span>' +
              '</div>' +
              '<div class="kom-modal-stat">' +
                '<span class="kom-modal-label">CTR:</span>' +
                '<span class="kom-modal-value">' + ctr + '%</span>' +
              '</div>' +
            '</div>' +
            '<div class="kom-modal-footer">' +
              '<button class="kom-modal-action" onclick="switchView("action", "task-1")">→ Fix this keyword</button>' +
            '</div>' +
          '</div>';
          
          document.body.appendChild(modal);
          
          // Close modal handlers
          modal.querySelector('.kom-modal-close').addEventListener('click', function() {
            document.body.removeChild(modal);
          });
          modal.addEventListener('click', function(e) {
            if (e.target === modal) {
              document.body.removeChild(modal);
            }
          });
        });
      });
    }

    // Geo table
    var geo = D.geo || {};
    var geoRows = geo.rows || [];
    var geoContainer = document.getElementById('explore-geo');
    if (geoRows.length === 0) {
      geoContainer.innerHTML = '<p class="empty-state">No geographic data available.</p>';
    } else {
      var table = '<table class="geo-table"><thead><tr><th>Country</th><th>Clicks</th><th>Impressions</th><th>CTR</th><th>Position</th></tr></thead><tbody>';
      geoRows.slice(0, 15).forEach(function(c) {
        table += '<tr><td>' + escH(countryName(c.country)) + '</td><td>' + (c.clicks || 0) + '</td><td>' + (c.impressions || 0).toLocaleString() + '</td><td>' + ((c.avgCTR || 0) * 100).toFixed(1) + '%</td><td>' + (c.avgPosition || 0).toFixed(1) + '</td></tr>';
      });
      table += '</tbody></table>';
      geoContainer.innerHTML = table;
    }

    // KPI Trend Chart (dual-axis: Clicks left, Impressions right)
    var trend = D.kpiTrend;
    if (trend && trend.hasData && trend.days && trend.days.length >= 2) {
      var kpiContainer = document.getElementById('kpi-trend-chart');
      if (kpiContainer) {
        var days = trend.days;
        var w = 600, h = 140, padL = 40, padR = 50, padT = 12, padB = 20;
        var plotW = w - padL - padR;
        var plotH = h - padT - padB;
        var maxClicks = Math.max.apply(null, days.map(function(d) { return d.clicks; })) || 1;
        var maxImpressions = Math.max.apply(null, days.map(function(d) { return d.impressions; })) || 1;
        var clicksCeiling = _niceCeiling(maxClicks);
        var impressionsCeiling = _niceCeiling(maxImpressions);

        var kpiSvg = '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;height:auto" role="img" aria-label="KPI trend — clicks (left axis) and impressions (right axis)">';
        // Grid lines with dual-axis ticks
        for (var g = 0; g <= 3; g++) {
          var gy = padT + plotH * (1 - g / 3);
          kpiSvg += '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (w - padR) + '" y2="' + gy.toFixed(1) + '" stroke="var(--border)" stroke-dasharray="3"/>';
          kpiSvg += '<text x="' + (padL - 4) + '" y="' + (gy + 3).toFixed(1) + '" text-anchor="end" fill="var(--accent)" font-size="8">' + Math.round(clicksCeiling * g / 3) + '</text>';
          kpiSvg += '<text x="' + (w - padR + 4) + '" y="' + (gy + 3).toFixed(1) + '" text-anchor="start" fill="var(--sev-medium)" font-size="8">' + _formatAxisLabel(Math.round(impressionsCeiling * g / 3)) + '</text>';
        }
        // Axis labels
        kpiSvg += '<text x="4" y="' + (padT + plotH / 2) + '" fill="var(--accent)" font-size="8" text-anchor="start" transform="rotate(-90, 10, ' + (padT + plotH / 2) + ')">Clicks</text>';
        kpiSvg += '<text x="' + (w - 4) + '" y="' + (padT + plotH / 2) + '" fill="var(--sev-medium)" font-size="8" text-anchor="end" transform="rotate(90, ' + (w - 10) + ', ' + (padT + plotH / 2) + ')">Impressions</text>';

        // Click line (left axis)
        var clickPoints = days.map(function(d, i) {
          var x = padL + (i / (days.length - 1)) * plotW;
          var y = padT + plotH * (1 - d.clicks / clicksCeiling);
          return x.toFixed(1) + ',' + y.toFixed(1);
        }).join(' ');
        kpiSvg += '<polyline points="' + clickPoints + '" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';

        // Impressions line (right axis)
        var impPoints = days.map(function(d, i) {
          var x = padL + (i / (days.length - 1)) * plotW;
          var y = padT + plotH * (1 - d.impressions / impressionsCeiling);
          return x.toFixed(1) + ',' + y.toFixed(1);
        }).join(' ');
        kpiSvg += '<polyline points="' + impPoints + '" fill="none" stroke="var(--sev-medium)" stroke-width="1.5" stroke-dasharray="4" stroke-linecap="round" stroke-linejoin="round" opacity="0.7"/>';

        // Date labels (first, middle, last)
        var dateIdxs = [0, Math.floor(days.length / 2), days.length - 1];
        dateIdxs.forEach(function(idx) {
          var x = padL + (idx / (days.length - 1)) * plotW;
          var label = days[idx].date.replace(/^\d{4}-/, '');
          kpiSvg += '<text x="' + x.toFixed(1) + '" y="' + (h - 2) + '" text-anchor="middle" fill="var(--text-tertiary)" font-size="9">' + label + '</text>';
        });

        // Action event markers on KPI trend
        var events = D.actionEvents || [];
        events.forEach(function(evt) {
          for (var ei = 0; ei < days.length; ei++) {
            if (days[ei].date === evt.date) {
              var ex = padL + (ei / (days.length - 1)) * plotW;
              kpiSvg += '<line x1="' + ex.toFixed(1) + '" y1="' + padT + '" x2="' + ex.toFixed(1) + '" y2="' + (padT + plotH) + '" stroke="var(--accent)" stroke-width="1" stroke-dasharray="2" opacity="0.5"/>';
              kpiSvg += '<circle cx="' + ex.toFixed(1) + '" cy="' + (padT - 5) + '" r="4" fill="var(--accent)"><title>' + escH(evt.title) + '</title></circle>';
              break;
            }
          }
        });

        kpiSvg += '</svg>';
        kpiContainer.innerHTML = kpiSvg;
      }
    }

    // Explore trend chart (dual-axis: Clicks left, Impressions right)
    if (trend && trend.hasData && trend.days && trend.days.length >= 3) {
      var exploreTrendContainer = document.getElementById('explore-trend-chart');
      if (exploreTrendContainer) {
        var days = trend.days;
        var w = 600, h = 180, padL = 40, padR = 50, padT = 12, padB = 20;
        var plotW = w - padL - padR;
        var plotH = h - padT - padB;
        var maxClicks = Math.max.apply(null, days.map(function(d) { return d.clicks; })) || 1;
        var maxImpressions = Math.max.apply(null, days.map(function(d) { return d.impressions; })) || 1;
        var clicksCeiling = _niceCeiling(maxClicks);
        var impressionsCeiling = _niceCeiling(maxImpressions);

        var exploreSvg = '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;height:auto" role="img" aria-label="Traffic trend — clicks (left axis) and impressions (right axis)">';

        // Area fill gradient
        exploreSvg += '<defs><linearGradient id="etg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--accent)" stop-opacity="0.12"/><stop offset="100%" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>';

        // Grid lines with dual-axis ticks
        for (var g = 0; g <= 4; g++) {
          var gy = padT + plotH * (1 - g / 4);
          exploreSvg += '<line x1="' + padL + '" y1="' + gy.toFixed(1) + '" x2="' + (w - padR) + '" y2="' + gy.toFixed(1) + '" stroke="var(--border)" stroke-dasharray="3"/>';
          exploreSvg += '<text x="' + (padL - 4) + '" y="' + (gy + 3).toFixed(1) + '" text-anchor="end" fill="var(--accent)" font-size="8">' + Math.round(clicksCeiling * g / 4) + '</text>';
          exploreSvg += '<text x="' + (w - padR + 4) + '" y="' + (gy + 3).toFixed(1) + '" text-anchor="start" fill="var(--sev-medium)" font-size="8">' + _formatAxisLabel(Math.round(impressionsCeiling * g / 4)) + '</text>';
        }
        // Axis labels
        exploreSvg += '<text x="4" y="' + (padT + plotH / 2) + '" fill="var(--accent)" font-size="8" text-anchor="start" transform="rotate(-90, 10, ' + (padT + plotH / 2) + ')">Clicks</text>';
        exploreSvg += '<text x="' + (w - 4) + '" y="' + (padT + plotH / 2) + '" fill="var(--sev-medium)" font-size="8" text-anchor="end" transform="rotate(90, ' + (w - 10) + ', ' + (padT + plotH / 2) + ')">Impressions</text>';

        // Click area + line (left axis)
        var clickPts = [];
        var clickCoords = [];
        days.forEach(function(d, i) {
          var x = padL + (i / (days.length - 1)) * plotW;
          var y = padT + plotH * (1 - d.clicks / clicksCeiling);
          clickPts.push(x.toFixed(1) + ',' + y.toFixed(1));
          clickCoords.push({ x: x, y: y, date: d.date, clicks: d.clicks, impressions: d.impressions });
        });
        exploreSvg += '<polygon points="' + padL + ',' + (padT + plotH) + ' ' + clickPts.join(' ') + ' ' + (padL + plotW) + ',' + (padT + plotH) + '" fill="url(#etg)"/>';
        exploreSvg += '<polyline points="' + clickPts.join(' ') + '" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';

        // Impressions line (right axis)
        var impPoints = days.map(function(d, i) {
          var x = padL + (i / (days.length - 1)) * plotW;
          var y = padT + plotH * (1 - d.impressions / impressionsCeiling);
          return x.toFixed(1) + ',' + y.toFixed(1);
        }).join(' ');
        exploreSvg += '<polyline points="' + impPoints + '" fill="none" stroke="var(--sev-medium)" stroke-width="1.5" stroke-dasharray="4" stroke-linecap="round" stroke-linejoin="round" opacity="0.7"/>';

        // Date labels
        var dateIdxs = [0, Math.floor(days.length / 4), Math.floor(days.length / 2), Math.floor(days.length * 3 / 4), days.length - 1];
        dateIdxs.forEach(function(idx) {
          if (idx >= days.length) return;
          var x = padL + (idx / (days.length - 1)) * plotW;
          var label = days[idx].date.replace(/^\d{4}-/, '');
          exploreSvg += '<text x="' + x.toFixed(1) + '" y="' + (h - 2) + '" text-anchor="middle" fill="var(--text-tertiary)" font-size="9">' + label + '</text>';
        });

        // Hover dots with dual-axis tooltip
        clickCoords.forEach(function(pt) {
          var dateLabel = pt.date.replace(/^\d{4}-/, '');
          var dow = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][new Date(pt.date + 'T00:00:00').getDay()];
          exploreSvg += '<circle cx="' + pt.x.toFixed(1) + '" cy="' + pt.y.toFixed(1) + '" r="6" fill="transparent" class="trend-hover-dot">';
          exploreSvg += '<title>' + dow + ' ' + dateLabel + ': ' + pt.clicks + ' clicks · ' + pt.impressions + ' impressions</title>';
          exploreSvg += '</circle>';
        });

        // Action event markers
        var events = D.actionEvents || [];
        events.forEach(function(evt) {
          for (var ei = 0; ei < days.length; ei++) {
            if (days[ei].date === evt.date) {
              var ex = padL + (ei / (days.length - 1)) * plotW;
              exploreSvg += '<line x1="' + ex.toFixed(1) + '" y1="' + padT + '" x2="' + ex.toFixed(1) + '" y2="' + (padT + plotH) + '" stroke="var(--accent)" stroke-width="1" stroke-dasharray="2" opacity="0.5"/>';
              exploreSvg += '<circle cx="' + ex.toFixed(1) + '" cy="' + (padT - 5) + '" r="4" fill="var(--accent)"><title>' + escH(evt.title) + '</title></circle>';
              break;
            }
          }
        });

        exploreSvg += '</svg>';
        exploreTrendContainer.innerHTML = exploreSvg;
      }
    }
  }

  // ══════════════════════════════════════════════════════════════
  // MINI TREND CHART (Pulse Layer 1) + TIME RANGE SELECTOR
  // ══════════════════════════════════════════════════════════════

  function _niceCeiling(val) {
    if (val <= 5) return Math.max(5, Math.ceil(val));
    if (val <= 10) return 10;
    if (val <= 50) return Math.ceil(val / 10) * 10;
    if (val <= 100) return Math.ceil(val / 20) * 20;
    if (val <= 500) return Math.ceil(val / 50) * 50;
    if (val <= 1000) return Math.ceil(val / 100) * 100;
    if (val <= 5000) return Math.ceil(val / 500) * 500;
    return Math.ceil(val / 1000) * 1000;
  }
  function _formatAxisLabel(val) {
    if (val >= 1000) return (val / 1000) + 'K';
    return String(val);
  }

  function _renderMiniTrendSlice(days, viewMode) {
    var container = document.getElementById('mini-trend-chart');
    if (!container || !days || days.length < 2) return;

    var isChangeView = viewMode === 'change';
    var w = 400, h = 100, padL = 30, padR = 40, padT = 6, padB = 18;
    var plotW = w - padL - padR;
    var plotH = h - padT - padB;

    // Transform data for Change % view
    var plotDays = days;
    if (isChangeView) {
      var baseClicks = days[0].clicks || 1;
      var baseImpressions = days[0].impressions || 1;
      plotDays = days.map(function(d) {
        return {
          date: d.date,
          clicks: ((d.clicks / baseClicks) - 1) * 100,
          impressions: ((d.impressions / baseImpressions) - 1) * 100,
          rawClicks: d.clicks,
          rawImpressions: d.impressions
        };
      });
    }

    var clickVals = plotDays.map(function(d) { return d.clicks; });
    var impVals = plotDays.map(function(d) { return d.impressions; });

    var maxClicks, maxImpressions, minClicks, minImpressions, clicksCeiling, impressionsCeiling, clicksFloor, impressionsFloor;
    if (isChangeView) {
      maxClicks = Math.max.apply(null, clickVals);
      minClicks = Math.min.apply(null, clickVals);
      maxImpressions = Math.max.apply(null, impVals);
      minImpressions = Math.min.apply(null, impVals);
      var absMaxC = Math.max(Math.abs(maxClicks), Math.abs(minClicks), 10);
      var absMaxI = Math.max(Math.abs(maxImpressions), Math.abs(minImpressions), 10);
      clicksCeiling = _niceCeiling(absMaxC);
      impressionsCeiling = _niceCeiling(absMaxI);
      clicksFloor = -clicksCeiling;
      impressionsFloor = -impressionsCeiling;
    } else {
      maxClicks = Math.max.apply(null, clickVals) || 1;
      maxImpressions = Math.max.apply(null, impVals) || 1;
      clicksCeiling = _niceCeiling(maxClicks);
      impressionsCeiling = _niceCeiling(maxImpressions);
      clicksFloor = 0;
      impressionsFloor = 0;
    }

    var clickRange = clicksCeiling - clicksFloor;
    var impRange = impressionsCeiling - impressionsFloor;

    var svg = '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;height:auto;cursor:crosshair" role="img" aria-label="Traffic trend — clicks (left axis) and impressions (right axis)" id="mini-trend-svg">';
    svg += '<defs><linearGradient id="mtg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--accent)" stop-opacity="0.15"/><stop offset="100%" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>';

    // Left Y-axis
    var leftLabel = isChangeView ? 'Clicks %' : 'Clicks';
    var rightLabel = isChangeView ? 'Imp %' : 'Impressions';
    svg += '<text x="2" y="' + (padT + plotH / 2) + '" fill="var(--accent)" font-size="7" text-anchor="start" transform="rotate(-90, 8, ' + (padT + plotH / 2) + ')">' + leftLabel + '</text>';
    svg += '<text x="' + (padL - 2) + '" y="' + (padT + 4) + '" fill="var(--text-tertiary)" font-size="6" text-anchor="end">' + (isChangeView ? '+' + clicksCeiling + '%' : clicksCeiling) + '</text>';
    svg += '<text x="' + (padL - 2) + '" y="' + (padT + plotH) + '" fill="var(--text-tertiary)" font-size="6" text-anchor="end">' + (isChangeView ? clicksFloor + '%' : '0') + '</text>';

    // Right Y-axis
    svg += '<text x="' + (w - 2) + '" y="' + (padT + plotH / 2) + '" fill="var(--sev-medium)" font-size="7" text-anchor="end" transform="rotate(90, ' + (w - 8) + ', ' + (padT + plotH / 2) + ')">' + rightLabel + '</text>';
    svg += '<text x="' + (w - padR + 2) + '" y="' + (padT + 4) + '" fill="var(--text-tertiary)" font-size="6" text-anchor="start">' + (isChangeView ? '+' + impressionsCeiling + '%' : _formatAxisLabel(impressionsCeiling)) + '</text>';
    svg += '<text x="' + (w - padR + 2) + '" y="' + (padT + plotH) + '" fill="var(--text-tertiary)" font-size="6" text-anchor="start">' + (isChangeView ? impressionsFloor + '%' : '0') + '</text>';

    // Zero line for Change % view
    if (isChangeView) {
      var zeroY = padT + plotH * (1 - (0 - clicksFloor) / clickRange);
      svg += '<line x1="' + padL + '" y1="' + zeroY.toFixed(1) + '" x2="' + (w - padR) + '" y2="' + zeroY.toFixed(1) + '" stroke="var(--text-tertiary)" stroke-width="0.5" stroke-dasharray="2" opacity="0.5"/>';
    }

    // Clicks area + line
    var clickPts = [];
    var clickCoords = [];
    plotDays.forEach(function(d, i) {
      var x = padL + (i / (days.length - 1)) * plotW;
      var y = padT + plotH * (1 - (d.clicks - clicksFloor) / clickRange);
      clickPts.push(x.toFixed(1) + ',' + y.toFixed(1));
      clickCoords.push({
        x: x, y: y, date: d.date,
        clicks: isChangeView ? d.rawClicks : d.clicks,
        impressions: isChangeView ? d.rawImpressions : d.impressions,
        clicksPct: isChangeView ? d.clicks : null,
        impressionsPct: isChangeView ? d.impressions : null
      });
    });

    if (!isChangeView) {
      svg += '<polygon points="' + padL + ',' + (padT + plotH) + ' ' + clickPts.join(' ') + ' ' + (padL + plotW) + ',' + (padT + plotH) + '" fill="url(#mtg)"/>';
    }
    svg += '<polyline points="' + clickPts.join(' ') + '" fill="none" stroke="var(--accent)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>';

    // Impressions line
    var impPts = plotDays.map(function(d, i) {
      var x = padL + (i / (days.length - 1)) * plotW;
      var y = padT + plotH * (1 - (d.impressions - impressionsFloor) / impRange);
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');
    svg += '<polyline points="' + impPts + '" fill="none" stroke="var(--sev-medium)" stroke-width="1.2" stroke-dasharray="4,2" opacity="0.7"/>';

    // Diagnostic annotations (from actionEvents + detected events)
    var events = D.actionEvents || [];
    var annotations = _buildAnnotations(days, events);
    annotations.forEach(function(ann) {
      for (var ai = 0; ai < days.length; ai++) {
        if (days[ai].date === ann.date) {
          var ax = padL + (ai / (days.length - 1)) * plotW;
          var annColor = ann.type === 'action' ? 'var(--accent)' : ann.type === 'rank-shift' ? 'var(--sev-medium)' : 'var(--sev-critical)';
          svg += '<line x1="' + ax.toFixed(1) + '" y1="' + padT + '" x2="' + ax.toFixed(1) + '" y2="' + (padT + plotH) + '" stroke="' + annColor + '" stroke-width="0.8" stroke-dasharray="2" opacity="0.6"/>';
          svg += '<text x="' + ax.toFixed(1) + '" y="' + (padT - 1) + '" fill="' + annColor + '" font-size="5" text-anchor="middle">' + escH(ann.shortLabel) + '</text>';
          break;
        }
      }
    });

    // Interactive hover zones (invisible rects for each day, trigger styled tooltip)
    clickCoords.forEach(function(pt, idx) {
      var barW = plotW / days.length;
      var rx = pt.x - barW / 2;
      svg += '<rect x="' + rx.toFixed(1) + '" y="' + padT + '" width="' + barW.toFixed(1) + '" height="' + plotH + '" fill="transparent" class="chart-hover-zone" data-idx="' + idx + '" />';
    });

    // Date labels
    var firstDate = days[0].date.replace(/^\d{4}-/, '');
    var lastDate = days[days.length - 1].date.replace(/^\d{4}-/, '');
    svg += '<text x="' + padL + '" y="' + (h - 2) + '" fill="var(--text-tertiary)" font-size="7" text-anchor="start">' + firstDate + '</text>';
    svg += '<text x="' + (w - padR) + '" y="' + (h - 2) + '" fill="var(--text-tertiary)" font-size="7" text-anchor="end">' + lastDate + '</text>';

    // Legend
    svg += '<text x="' + (w / 2 - 25) + '" y="' + (h - 2) + '" fill="var(--accent)" font-size="7" text-anchor="end">● ' + leftLabel + '</text>';
    svg += '<text x="' + (w / 2 + 25) + '" y="' + (h - 2) + '" fill="var(--sev-medium)" font-size="7" text-anchor="start">┄ ' + rightLabel + '</text>';

    svg += '</svg>';
    container.innerHTML = svg;

    // Store coords for tooltip handler
    window.__chartCoords = clickCoords;
    window.__chartAnnotations = annotations;
    window.__chartIsChangeView = isChangeView;
    _attachTooltipHandlers();
  }

  /** Build diagnostic annotations from events + inferred signals */
  function _buildAnnotations(days, actionEvents) {
    var annotations = [];
    // User action events
    (actionEvents || []).forEach(function(evt) {
      annotations.push({ date: evt.date, type: 'action', shortLabel: 'Action', detail: evt.title || 'Action taken' });
    });
    // Detect rank shifts: >30% change in clicks day-over-day
    for (var di = 1; di < days.length; di++) {
      var prev = days[di - 1];
      var cur = days[di];
      if (prev.impressions > 10 && cur.impressions > 10) {
        var impChange = Math.abs(cur.impressions - prev.impressions) / prev.impressions;
        if (impChange > 0.5) {
          annotations.push({
            date: cur.date, type: 'rank-shift', shortLabel: 'Shift',
            detail: 'Impressions ' + (cur.impressions > prev.impressions ? 'surged' : 'dropped') + ' ' + Math.round(impChange * 100) + '%'
          });
        }
      }
      if (prev.clicks >= 3 && cur.clicks === 0) {
        annotations.push({ date: cur.date, type: 'traffic-drop', shortLabel: 'Drop', detail: 'Clicks dropped to zero (was ' + prev.clicks + ')' });
      }
    }
    // Deduplicate by date (keep first per date)
    var seen = {};
    return annotations.filter(function(a) {
      if (seen[a.date]) return false;
      seen[a.date] = true;
      return true;
    });
  }

  /** Attach mouseover/mouseout handlers for styled tooltip */
  function _attachTooltipHandlers() {
    var tooltip = document.getElementById('chart-tooltip');
    var svgEl = document.getElementById('mini-trend-svg');
    if (!tooltip || !svgEl) return;

    svgEl.addEventListener('mousemove', function(e) {
      var zones = svgEl.querySelectorAll('.chart-hover-zone');
      var rect = svgEl.getBoundingClientRect();
      var scaleX = 400 / rect.width;
      var localX = (e.clientX - rect.left) * scaleX;

      // Find closest day index
      var coords = window.__chartCoords || [];
      if (!coords.length) return;
      var closest = 0;
      var minDist = Infinity;
      for (var ci = 0; ci < coords.length; ci++) {
        var dist = Math.abs(coords[ci].x - localX);
        if (dist < minDist) { minDist = dist; closest = ci; }
      }
      var pt = coords[closest];
      if (!pt) return;

      var dow = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'][new Date(pt.date + 'T00:00:00').getDay()];
      var dateLabel = pt.date.replace(/^\d{4}-/, '');
      var isChange = window.__chartIsChangeView;

      var html = '<strong>' + dow + ' ' + dateLabel + '</strong>';
      if (isChange && pt.clicksPct != null) {
        html += '<br><span style="color:var(--accent)">Clicks: ' + pt.clicks + ' (' + (pt.clicksPct >= 0 ? '+' : '') + pt.clicksPct.toFixed(1) + '% from baseline)</span>';
        html += '<br><span style="color:var(--sev-medium)">Impressions: ' + pt.impressions.toLocaleString() + ' (' + (pt.impressionsPct >= 0 ? '+' : '') + pt.impressionsPct.toFixed(1) + '% from baseline)</span>';
      } else {
        html += '<br><span style="color:var(--accent)">' + pt.clicks + ' clicks (left axis)</span>';
        html += '<br><span style="color:var(--sev-medium)">' + pt.impressions.toLocaleString() + ' impressions (right axis)</span>';
      }

      // Check for annotations on this date
      var anns = window.__chartAnnotations || [];
      for (var ai = 0; ai < anns.length; ai++) {
        if (anns[ai].date === pt.date) {
          html += '<br><span style="color:var(--sev-medium);font-style:italic">📌 ' + escH(anns[ai].detail) + '</span>';
        }
      }

      tooltip.innerHTML = html;
      tooltip.style.display = 'block';

      // Position tooltip near cursor
      var container = document.getElementById('mini-trend-container');
      if (container) {
        var contRect = container.getBoundingClientRect();
        var left = e.clientX - contRect.left + 12;
        var top = e.clientY - contRect.top - 10;
        if (left + 200 > contRect.width) left = left - 220;
        tooltip.style.left = left + 'px';
        tooltip.style.top = top + 'px';
      }
    });

    svgEl.addEventListener('mouseleave', function() {
      if (tooltip) tooltip.style.display = 'none';
    });
  }

  // ── Chart view mode state ──────────────────────────────────────
  var __chartViewMode = 'values';
  var __chartRangeDays = null;

  window.renderMiniTrendChart = function() {
    var trend = D.kpiTrend;
    if (!trend || !trend.hasData || !trend.days || trend.days.length < 3) {
      // Show helpful empty state instead of blank container
      var chartEl = document.getElementById('mini-trend-chart');
      if (chartEl) {
        chartEl.innerHTML = '<div style="display:flex;align-items:center;justify-content:center;height:200px;color:#94a3b8;font-size:0.95rem;text-align:center;padding:2rem;"><div><div style="font-size:2rem;margin-bottom:0.5rem;">📊</div><div>Not enough traffic data yet.<br><span style="font-size:0.85rem;opacity:0.7;">Trends will appear once 3+ days of search data are collected.</span></div></div></div>';
      }
      return;
    }
    __chartRangeDays = trend.days.length;
    _renderMiniTrendSlice(trend.days, __chartViewMode);
  };

  window.setChartRange = function(rangeDays) {
    var trend = D.kpiTrend;
    if (!trend || !trend.hasData || !trend.days) return;

    var allDays = trend.days;
    var days = rangeDays >= allDays.length ? allDays : allDays.slice(allDays.length - rangeDays);
    __chartRangeDays = rangeDays;

    // Update active button
    document.querySelectorAll('.chart-range-selector .range-btn').forEach(function(btn) {
      var btnRange = parseInt(btn.getAttribute('data-range'), 10);
      btn.classList.toggle('active', btnRange === rangeDays);
    });

    // Update day count label
    var dayLabel = document.getElementById('chart-day-count');
    if (dayLabel) dayLabel.textContent = days.length + ' days';

    _renderMiniTrendSlice(days, __chartViewMode);
  };

  window.setChartView = function(mode) {
    __chartViewMode = mode;
    // Update active button
    document.querySelectorAll('.chart-view-toggle .view-btn').forEach(function(btn) {
      btn.classList.toggle('active', btn.getAttribute('data-view') === mode);
    });
    // Re-render with current range
    var trend = D.kpiTrend;
    if (!trend || !trend.hasData || !trend.days) return;
    var allDays = trend.days;
    var days = __chartRangeDays && __chartRangeDays < allDays.length
      ? allDays.slice(allDays.length - __chartRangeDays)
      : allDays;
    _renderMiniTrendSlice(days, mode);
  };

  // Expose renderExploreCharts globally
  window.renderExploreCharts = renderExploreCharts;
  }
`;
}
