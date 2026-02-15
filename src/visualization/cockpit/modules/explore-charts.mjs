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

    // KPI Trend Chart
    var trend = D.kpiTrend;
    if (trend && trend.hasData && trend.days && trend.days.length >= 2) {
      var kpiContainer = document.getElementById('kpi-trend-chart');
      if (kpiContainer) {
        var days = trend.days;
        var w = 600, h = 140, pad = 30;
        var maxClicks = Math.max.apply(null, days.map(function(d) { return d.clicks; })) || 1;
        var maxImpDiv = Math.max.apply(null, days.map(function(d) { return d.impressions / 10; })) || 1;
        var maxY = Math.max(maxClicks, maxImpDiv);

        var kpiSvg = '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;height:auto">';
        // Grid lines
        for (var g = 0; g <= 3; g++) {
          var gy = pad + ((h - pad * 2) * (1 - g / 3));
          kpiSvg += '<line x1="' + pad + '" y1="' + gy.toFixed(1) + '" x2="' + (w - 10) + '" y2="' + gy.toFixed(1) + '" stroke="var(--border)" stroke-dasharray="3"/>';
          kpiSvg += '<text x="' + (pad - 4) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="end" fill="var(--text-tertiary)" font-size="9">' + Math.round(maxY * g / 3) + '</text>';
        }

        // Click line
        var clickPoints = days.map(function(d, i) {
          var x = pad + (i / (days.length - 1)) * (w - pad - 10);
          var y = pad + (h - pad * 2) * (1 - d.clicks / maxY);
          return x.toFixed(1) + ',' + y.toFixed(1);
        }).join(' ');
        kpiSvg += '<polyline points="' + clickPoints + '" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';

        // Impressions/10 line
        var impPoints = days.map(function(d, i) {
          var x = pad + (i / (days.length - 1)) * (w - pad - 10);
          var y = pad + (h - pad * 2) * (1 - (d.impressions / 10) / maxY);
          return x.toFixed(1) + ',' + y.toFixed(1);
        }).join(' ');
        kpiSvg += '<polyline points="' + impPoints + '" fill="none" stroke="var(--sev-medium)" stroke-width="1.5" stroke-dasharray="4" stroke-linecap="round" stroke-linejoin="round" opacity="0.7"/>';

        // Date labels (first, middle, last)
        var dateIdxs = [0, Math.floor(days.length / 2), days.length - 1];
        dateIdxs.forEach(function(idx) {
          var x = pad + (idx / (days.length - 1)) * (w - pad - 10);
          var label = days[idx].date.replace(/^\d{4}-/, '');
          kpiSvg += '<text x="' + x.toFixed(1) + '" y="' + (h - 4) + '" text-anchor="middle" fill="var(--text-tertiary)" font-size="9">' + label + '</text>';
        });

        // Action event markers on KPI trend
        var events = D.actionEvents || [];
        events.forEach(function(evt) {
          for (var ei = 0; ei < days.length; ei++) {
            if (days[ei].date === evt.date) {
              var ex = pad + (ei / (days.length - 1)) * (w - pad - 10);
              kpiSvg += '<line x1="' + ex.toFixed(1) + '" y1="' + pad + '" x2="' + ex.toFixed(1) + '" y2="' + (h - pad) + '" stroke="var(--accent)" stroke-width="1" stroke-dasharray="2" opacity="0.5"/>';
              kpiSvg += '<circle cx="' + ex.toFixed(1) + '" cy="' + (pad - 5) + '" r="4" fill="var(--accent)"><title>' + escH(evt.title) + '</title></circle>';
              break;
            }
          }
        });

        kpiSvg += '</svg>';
        kpiContainer.innerHTML = kpiSvg;
      }
    }

    // Explore trend chart (reuses kpiTrend data)
    if (trend && trend.hasData && trend.days && trend.days.length >= 3) {
      var exploreTrendContainer = document.getElementById('explore-trend-chart');
      if (exploreTrendContainer) {
        var days = trend.days;
        var w = 600, h = 180, pad = 30;
        var maxClicks = Math.max.apply(null, days.map(function(d) { return d.clicks; })) || 1;
        var maxImpDiv = Math.max.apply(null, days.map(function(d) { return d.impressions / 10; })) || 1;
        var maxY = Math.max(maxClicks, maxImpDiv);

        var exploreSvg = '<svg viewBox="0 0 ' + w + ' ' + h + '" style="width:100%;height:auto" role="img" aria-label="Traffic trend chart for Explore tab">';

        // Area fill gradient
        exploreSvg += '<defs><linearGradient id="etg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--accent)" stop-opacity="0.12"/><stop offset="100%" stop-color="var(--accent)" stop-opacity="0"/></linearGradient></defs>';

        // Grid lines
        for (var g = 0; g <= 4; g++) {
          var gy = pad + ((h - pad * 2) * (1 - g / 4));
          exploreSvg += '<line x1="' + pad + '" y1="' + gy.toFixed(1) + '" x2="' + (w - 10) + '" y2="' + gy.toFixed(1) + '" stroke="var(--border)" stroke-dasharray="3"/>';
          exploreSvg += '<text x="' + (pad - 4) + '" y="' + (gy + 4).toFixed(1) + '" text-anchor="end" fill="var(--text-tertiary)" font-size="9">' + Math.round(maxY * g / 4) + '</text>';
        }

        // Click area + line
        var clickPts = [];
        var clickCoords = [];
        days.forEach(function(d, i) {
          var x = pad + (i / (days.length - 1)) * (w - pad - 10);
          var y = pad + (h - pad * 2) * (1 - d.clicks / maxY);
          clickPts.push(x.toFixed(1) + ',' + y.toFixed(1));
          clickCoords.push({ x: x, y: y, date: d.date, clicks: d.clicks, impressions: d.impressions });
        });
        exploreSvg += '<polygon points="' + pad + ',' + (h - pad) + ' ' + clickPts.join(' ') + ' ' + (pad + (w - pad - 10) * ((days.length - 1) / (days.length - 1))) + ',' + (h - pad) + '" fill="url(#etg)"/>';
        exploreSvg += '<polyline points="' + clickPts.join(' ') + '" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>';

        // Impressions/10 line
        var impPoints = days.map(function(d, i) {
          var x = pad + (i / (days.length - 1)) * (w - pad - 10);
          var y = pad + (h - pad * 2) * (1 - (d.impressions / 10) / maxY);
          return x.toFixed(1) + ',' + y.toFixed(1);
        }).join(' ');
        exploreSvg += '<polyline points="' + impPoints + '" fill="none" stroke="var(--sev-medium)" stroke-width="1.5" stroke-dasharray="4" stroke-linecap="round" stroke-linejoin="round" opacity="0.7"/>';

        // Date labels
        var dateIdxs = [0, Math.floor(days.length / 4), Math.floor(days.length / 2), Math.floor(days.length * 3 / 4), days.length - 1];
        dateIdxs.forEach(function(idx) {
          if (idx >= days.length) return;
          var x = pad + (idx / (days.length - 1)) * (w - pad - 10);
          var label = days[idx].date.replace(/^\d{4}-/, '');
          exploreSvg += '<text x="' + x.toFixed(1) + '" y="' + (h - 4) + '" text-anchor="middle" fill="var(--text-tertiary)" font-size="9">' + label + '</text>';
        });

        // Hover dots
        clickCoords.forEach(function(pt) {
          var dateLabel = pt.date.replace(/^\d{4}-/, '');
          exploreSvg += '<circle cx="' + pt.x.toFixed(1) + '" cy="' + pt.y.toFixed(1) + '" r="6" fill="transparent" class="trend-hover-dot">';
          exploreSvg += '<title>' + dateLabel + ': ' + pt.clicks + ' clicks, ' + pt.impressions + ' impressions</title>';
          exploreSvg += '</circle>';
        });

        // Action event markers
        var events = D.actionEvents || [];
        events.forEach(function(evt) {
          for (var ei = 0; ei < days.length; ei++) {
            if (days[ei].date === evt.date) {
              var ex = pad + (ei / (days.length - 1)) * (w - pad - 10);
              exploreSvg += '<line x1="' + ex.toFixed(1) + '" y1="' + pad + '" x2="' + ex.toFixed(1) + '" y2="' + (h - pad) + '" stroke="var(--accent)" stroke-width="1" stroke-dasharray="2" opacity="0.5"/>';
              exploreSvg += '<circle cx="' + ex.toFixed(1) + '" cy="' + (pad - 5) + '" r="4" fill="var(--accent)"><title>' + escH(evt.title) + '</title></circle>';
              break;
            }
          }
        });

        exploreSvg += '</svg>';
        exploreTrendContainer.innerHTML = exploreSvg;
      }
    }
  }

  // Expose renderExploreCharts globally
  window.renderExploreCharts = renderExploreCharts;
  }
`;
}
