/**
 * Explore View Component — Data laboratory with card-based discovery
 * Card-based exploration of keywords, intent, devices, competitors, etc.
 * 
 * Section order:
 *   1. Stats bar (4 numbers, compact horizontal row)
 *   2. Traffic Trend chart (clicks + impressions, above the fold)
 *   3. Week-on-Week comparison (detailed data table)
 *   4. Health Score diagnostic panel (collapsed by default)
 *   5. Keyword Ranking Trends (expanded, merged with keyword intelligence)
 *   6. Search Intent Distribution (only if data exists)
 *   7. Device Breakdown
 *   8. Keyword Opportunity Map
 *   9. Geographic Reach
 *  10. Core Web Vitals (only if data exists)
 *  11. Domain Authority panel
 */

import { esc } from '../utils/escaping.mjs';
import { formatCTR, formatTrendArrow, formatTrendWord, formatTrendColor } from '../utils/formatters.mjs';
import {
  buildIntentDistributionCard,
  buildDeviceBreakdownCard,
  buildIndexingCard,
  buildCompetitorCard,
  buildMismatchCard,
  buildVitalsCard,
  buildAuthorityCard,
} from './card-library.mjs';

export function buildExploreView(d) {
  const { keywordTrends, intentAnalysis, siteStats, pageData, indexingResults, serpAnalysis, geoOpportunities, pageSpeed, health, kpiTrend, wowDeltas, sparklineData, consolidatedData } = d;

  const statsBar = buildStatsBar(siteStats, d.geoData);
  const trafficTrend = buildTrafficTrendSection(kpiTrend, siteStats);
  const wowTable = buildWowTable(wowDeltas);
  const healthDiag = buildHealthDiagnostic(health);
  const keywordSection = buildKeywordSection(sparklineData, siteStats, consolidatedData, intentAnalysis);
  const intentDistribution = buildIntentDistributionCard(intentAnalysis);
  const deviceBreakdown = buildDeviceBreakdownCard(siteStats, pageData);
  const indexing = buildIndexingCard(indexingResults);
  const competitors = buildCompetitorCard(serpAnalysis);
  const mismatched = buildMismatchCard(d.intentAnalysis?.intentMismatches || []);
  const vitals = buildVitalsCard(d.pageSpeed, { hasRunAnalytics: !!consolidatedData && Object.keys(consolidatedData).length > 0 });
  const siteDomain = d.meta?.siteDomain || 'your domain';
  const authority = buildAuthorityCard(d.backlinks, siteDomain, consolidatedData?.gsc?.queries || [], d.backlinkTrends);

  return `<!-- ═══════════════════════════════════════════════════════════════
     EXPLORE VIEW — Data Laboratory
     Card-based discovery: each section has a hook summary
     that expands to reveal full analysis + "so what" action link
     ═══════════════════════════════════════════════════════════════ -->
<main class="view view-explore" id="view-explore" role="tabpanel" aria-labelledby="tab-explore" aria-hidden="true">

  <section class="explore-header">
    <h2>Understand Your Audience</h2>
    <p class="section-desc">Every chart here is a window into how real people search, what they expect, and where you're meeting — or missing — their needs.</p>
  </section>

  <!-- 1. Stats Bar — compact horizontal row -->
  ${statsBar}

  <!-- 2. Traffic Trend Chart — above the fold -->
  <div id="explore-traffic-trend-skeleton" class="skeleton-chart">
    <div class="skeleton-chart-header">
      <div class="skeleton-text"></div>
    </div>
    <div class="skeleton-chart-body">
      <div class="skeleton-chart-placeholder">
        <div class="skeleton"></div>
      </div>
    </div>
  </div>
  <div id="explore-traffic-trend-content" style="display: none;">
    ${trafficTrend}
  </div>

  <!-- 3. Keyword Opportunity Map — THE BIG INSIGHT -->
  <div id="keyword-opportunity-skeleton" class="skeleton-chart">
    <div class="skeleton-chart-header">
      <div class="skeleton-text"></div>
    </div>
    <div class="skeleton-chart-body">
      <div class="skeleton-chart-placeholder">
        <div class="skeleton"></div>
      </div>
    </div>
  </div>
  <div id="keyword-opportunity-content" style="display: none;">
    ${buildKeywordOpportunityMap(d)}
  </div>

  <!-- 4. Week-on-Week Comparison — detailed table -->
  ${wowTable}

  <!-- 5. Keyword Ranking Trends with Sparklines (open by default — most visual) -->
  <div class="explore-cards">
    <details class="explore-card" open>
      <summary class="ec-summary">
        <span class="ec-icon">📊</span>
        <div class="ec-info">
          <span class="ec-title">Keyword Trends (Last 28 Days)</span>
          <span class="ec-hook">Visual trends for each keyword</span>
        </div>
        <span class="ec-chevron">▾</span>
      </summary>
      <div class="ec-body">
        <div id="explore-sparklines" class="sparklines-container"></div>
      </div>
    </details>

    <!-- 6. Full Keyword Ranking Table (collapse by default) -->
    ${keywordSection}

    <!-- 7. Health Score Diagnostic Panel (collapsed by default) -->
    ${healthDiag}

    <!-- 8. Search Intent Distribution (only if data exists) -->
    ${intentDistribution}

    <!-- 9. Device Breakdown -->
    ${deviceBreakdown}

    <!-- 10. Indexing & Crawl Status -->
    ${indexing}

    <!-- 11. Competitor Leaderboard -->
    ${competitors}

    <!-- 12. Geographic Reach -->
    <details class="explore-card">
      <summary class="ec-summary">
        <span class="ec-icon">🌍</span>
        <div class="ec-info">
          <span class="ec-title">Geographic Reach</span>
          <span class="ec-hook">${(d.geoData?.rows || []).length} countries${(geoOpportunities || []).length > 0 ? ' · ' + geoOpportunities.length + ' markets with untapped potential' : ''}</span>
        </div>
        <span class="ec-chevron">▸</span>
      </summary>
      <div class="ec-body">
        <div class="geo-table-container" id="explore-geo"></div>
        ${(geoOpportunities || []).length > 0 ? `<div class="geo-opportunities"><h3 class="subsection-heading" style="margin-top:var(--space-lg)">🌍 Geographic Opportunities</h3><p class="section-desc">Countries where your CTR is significantly below average.</p><div class="geo-opp-list">${geoOpportunities.map(g => '<div class="geo-opp-card"><div class="geo-opp-header"><strong>' + esc(g.country) + '</strong><span class="geo-opp-gap" style="color:var(--sev-high)">' + g.gapPercent + '% below avg CTR</span></div><div class="geo-opp-stats"><span>' + g.impressions.toLocaleString() + ' impressions</span><span>' + g.clicks + ' clicks</span><span>' + (g.ctr * 100).toFixed(1) + '% CTR (avg: ' + (g.avgCTR * 100).toFixed(1) + '%)</span></div><p class="geo-opp-rec">' + esc(g.recommendation) + '</p></div>').join('')}</div></div>` : ''}
        <div class="ec-so-what">
          <span class="ec-sw-icon">💡</span>
          <span>People in these countries are interested in what you offer but your search result isn't resonating in their context. Consider localized titles, cultural references, or language-specific landing pages.</span>
        </div>
      </div>
    </details>

    <!-- 13. Intent Mismatches -->
    ${mismatched}

    <!-- 14. Core Web Vitals & Page Speed (only if data exists) -->
    ${vitals}

    <!-- 15. Domain Authority & Backlinks -->
    ${authority}

  </div><!-- end explore-cards -->

</main>`;
}

// ═══════════════════════════════════════════════════════════════════
// NEW SECTIONS — Migrated from Pulse tab
// ═══════════════════════════════════════════════════════════════════

function buildStatsBar(siteStats, geoData) {
  const pages = siteStats.totalPages || 0;
  const keywords = siteStats.totalQueries || 0;
  const countries = (geoData?.rows || []).length;
  const visitors = siteStats.cfVisitors || 0;

  return `
  <section class="explore-stats-bar">
    <div class="stats-bar-item">
      <span class="stats-bar-value">${pages}</span>
      <span class="stats-bar-label">Pages</span>
    </div>
    <div class="stats-bar-item">
      <span class="stats-bar-value">${keywords.toLocaleString()}</span>
      <span class="stats-bar-label">Keywords</span>
    </div>
    <div class="stats-bar-item">
      <span class="stats-bar-value">${countries}</span>
      <span class="stats-bar-label">Countries</span>
    </div>
    <div class="stats-bar-item">
      <span class="stats-bar-value">${visitors > 0 ? visitors.toLocaleString() : '—'}</span>
      <span class="stats-bar-label">Visitors</span>
    </div>
  </section>`;
}

function buildTrafficTrendSection(kpiTrend, siteStats) {
  if (!kpiTrend?.hasData || !kpiTrend.days?.length || kpiTrend.days.length < 3) {
    return '';
  }
  const trendArrow = formatTrendArrow(siteStats.trafficTrend);
  const trendWord = formatTrendWord(siteStats.trafficTrend);
  return `
  <section class="explore-traffic-trend">
    <div class="explore-trend-header">
      <h3 class="explore-trend-title">📈 Traffic Trend</h3>
      <span class="explore-trend-period">${kpiTrend.days.length} days · ${trendArrow} ${trendWord}</span>
    </div>
    <div class="explore-trend-chart" id="explore-trend-chart"></div>
    <div class="explore-trend-legend">
      <span class="mtl-item"><span class="mtl-dot" style="background:var(--accent)"></span> Clicks</span>
      <span class="mtl-item"><span class="mtl-dot" style="background:var(--sev-medium)"></span> Impressions ÷10</span>
    </div>
  </section>`;
}

function buildWowTable(wowDeltas) {
  if (!wowDeltas) return '';

  const metrics = [
    { label: 'Impressions', data: wowDeltas.impressions, format: v => v?.toLocaleString() || '—' },
    { label: 'Clicks', data: wowDeltas.clicks, format: v => v?.toLocaleString() || '—' },
    { label: 'CTR', data: wowDeltas.ctr, format: v => v != null ? v.toFixed(2) + '%' : '—' },
    { label: 'Position', data: wowDeltas.position, format: v => v != null ? v.toFixed(1) : '—', lowerBetter: true },
  ];

  const dq = wowDeltas.dataQuality;
  const lagNote = dq?.dataLagDays > 3
    ? `<p class="wow-lag-warning" style="color:var(--sev-high);font-size:0.8rem;margin-top:0.5rem;">⚠ Data is ${dq.dataLagDays} days behind (latest: ${dq.latestDataDate}). The cron job may have missed a cycle.</p>`
    : '';

  return `
  <section class="explore-wow-table">
    <h3 class="explore-wow-title">Week-on-Week Comparison</h3>
    ${wowDeltas.periodLabel ? `<p class="wow-period-label" style="font-size:0.8rem;color:var(--text-tertiary);margin:0 0 0.5rem 0;">${esc(wowDeltas.periodLabel)}${dq ? ' · ' + dq.recentDaysCount + '/7 days with data' : ''}</p>` : ''}
    <table class="wow-data-table">
      <thead>
        <tr>
          <th>Metric</th>
          <th>This Week</th>
          <th>Last Week</th>
          <th>Change</th>
        </tr>
      </thead>
      <tbody>
        ${metrics.map(m => {
          const thisWeek = m.format(m.data?.current);
          const lastWeek = m.format(m.data?.previous);
          const delta = m.data?.delta;
          const isPositive = m.lowerBetter ? delta < 0 : delta > 0;
          const color = delta == null || Math.abs(delta) < 1 ? 'var(--text-tertiary)' : isPositive ? 'var(--success)' : 'var(--sev-critical)';
          const arrow = delta == null ? '' : delta > 0 ? '↑' : delta < 0 ? '↓' : '→';
          return `<tr>
            <td class="wow-metric-label">${m.label}</td>
            <td class="wow-metric-value">${thisWeek}</td>
            <td class="wow-metric-value">${lastWeek}</td>
            <td class="wow-metric-delta" style="color:${color}">${arrow} ${delta != null ? Math.abs(delta).toFixed(1) + '%' : '—'}</td>
          </tr>`;
        }).join('')}
      </tbody>
    </table>
    ${lagNote}
  </section>`;
}

function buildHealthDiagnostic(health) {
  if (!health?.breakdown?.length) return '';

  // Remove letter grade if Core Web Vitals is artificially suppressing due to missing data
  const showGrade = health.hasCWVData || health.score >= 50;
  const gradeDisplay = showGrade ? ` ${health.grade}` : '';

  return `
    <details class="explore-card">
      <summary class="ec-summary">
        <span class="ec-icon">🩺</span>
        <div class="ec-info">
          <span class="ec-title">Health Score Breakdown</span>
          <span class="ec-hook">${health.score}/100${gradeDisplay} ▾</span>
        </div>
        <span class="ec-chevron">▸</span>
      </summary>
      <div class="ec-body">
        <div class="health-overall">
          <div class="health-score-display">
            <div class="health-score-number">${health.score}/100</div>
            ${showGrade ? `<div class="health-score-grade">${health.grade}</div>` : ''}
          </div>
          ${health.score < 50 ? `<div class="health-path-to-c">
            <strong>What gets you to a C (50+):</strong> ${esc(health.pathToC)}
          </div>` : ''}
        </div>

        <div class="health-breakdown-detailed">
          ${health.breakdown.map(b => {
            const pct = Math.round(b.score / b.max * 100);
            const barClass = pct < 40 ? 'hb-bar-critical' : pct < 70 ? 'hb-bar-warn' : 'hb-bar-good';
            // TODO: Add task links when priority ID mapping is implemented
            // const taskLink = b.taskId ? `<a href="#" onclick="window.startPriority('${b.taskId}'); return false;" class="health-task-link">→ See task #${b.taskId} in Action tab</a>` : '';

            return `<div class="hb-detailed-item">
              <div class="hb-header">
                <span class="hb-label">${esc(b.label)}</span>
                <span class="hb-score">${b.score}/${b.max}</span>
              </div>
              <div class="hb-bar-track">
                <div class="hb-bar-fill ${barClass}" style="width:${pct}%"></div>
              </div>
              <div class="hb-meaning">${esc(b.meaning)}</div>
              <div class="hb-action">${esc(b.action)}</div>
            </div>`;
          }).join('')}
        </div>

        <div class="ec-so-what">
          <span class="ec-sw-icon">💡</span>
          <span>Each sub-score reflects a different dimension of your search visibility. Low scores indicate specific areas where targeted improvements will have the most impact on your overall ranking potential.</span>
        </div>
      </div>
    </details>`;
}

function buildKeywordSection(sparklineData, siteStats, consolidatedData, intentAnalysis) {
  // Enhanced: Full keyword ranking table with filters and sorting
  // Use GSC query data for accurate keyword metrics (clicks, impressions, CTR, position)
  const gscQueries = consolidatedData?.gsc?.queries || [];
  
  // Build intent lookup from intentAnalysis.intentMap (populated by keyword-intent.mjs)
  const intentMap = intentAnalysis?.intentMap || {};
  
  // Create a trend lookup from sparklineData for direction analysis
  const trendMap = new Map();
  (sparklineData?.sparklines || []).forEach(spark => {
    trendMap.set(spark.query, {
      direction: spark.direction || 'stable',
      slope7d: spark.slope7d || 0,
      slope28d: spark.slope28d || 0
    });
  });
  
  // Map GSC queries to include trend info + intent classification
  const allKeywords = gscQueries.map(gsc => {
    const trend = trendMap.get(gsc.query) || {};
    const positionChange = trend.slope7d || 0;
    const intentData = intentMap[gsc.query] || null;
    
    return {
      query: gsc.query,
      keyword: gsc.query,
      position: gsc.position || 0,
      positionChange: positionChange,
      impressions: gsc.impressions || 0,
      clicks: gsc.clicks || 0,
      ctr: gsc.ctr || 0,
      intent: intentData?.intent || gsc.intent || null,
      intentType: intentData?.intent || gsc.intentType || null,
      businessValue: intentData?.businessValue || null,
      trend: trend.direction || 'stable'
    };
  });
  
  // Calculate trend data
  const decl = allKeywords.filter(kw => (kw.trend === 'declining' || kw.positionChange < -2));
  const impr = allKeywords.filter(kw => (kw.trend === 'improving' || kw.positionChange > 2));
  const p1NoClicks = allKeywords.filter(kw => (kw.position || 0) <= 10 && (!kw.clicks || kw.clicks === 0));
  
  // Build filter tabs HTML
  const filterTabs = `
    <div class="kw-filter-tabs">
      <button class="kw-filter-btn active" data-filter="all">All (${allKeywords.length})</button>
      <button class="kw-filter-btn" data-filter="declining">↓ Declining (${decl.length})</button>
      <button class="kw-filter-btn" data-filter="improving">↑ Improving (${impr.length})</button>
      <button class="kw-filter-btn kw-critical" data-filter="p1-no-clicks">🚨 Page 1 No Clicks (${p1NoClicks.length})</button>
      ${p1NoClicks.length > 0 ? `<a href="#" class="kw-fix-link" onclick="switchView('action', 'task-10')" title="Fix page 1 no-click keywords">→ Fix this</a>` : ''}
    </div>`;
  
  // Build keyword ranking table with sorting, pagination, and tooltips
  const buildKeywordTable = (keywords, filterId) => {
    const ROWS_PER_PAGE = 25;
    const tableId = `kw-table-${filterId}`;
    
    // Sort keywords: declining first (by magnitude), then stable, then improving
    const sorted = [...keywords].sort((a, b) => {
      const aPos = a.positionChange || 0;
      const bPos = b.positionChange || 0;
      
      // Declining keywords first, sorted by magnitude of loss
      if (aPos < -2 && bPos < -2) return aPos - bPos; // Both declining, most declining first
      if (aPos < -2) return -1; // a is declining, comes first
      if (bPos < -2) return 1; // b is declining, comes first
      
      // Then improving
      if (aPos > 2 && bPos > 2) return bPos - aPos; // Both improving, most improving first
      if (aPos > 2) return 1; // a is improving, comes second
      if (bPos > 2) return -1; // b is improving, comes second
      
      // Stable keywords last
      return 0;
    });
    
    const totalPages = Math.ceil(sorted.length / ROWS_PER_PAGE);
    
    const rows = sorted.map((kw, idx) => {
      const query = kw.query || kw.keyword || '';
      const pos = kw.position || 0;
      const posChange = kw.positionChange || 0;
      const impressions = kw.impressions || 0;
      const clicks = kw.clicks || 0;
      const ctr = kw.ctr || 0;
      
      // Determine trend indicator
      let trendIcon = '→';
      let trendClass = 'stable';
      if (posChange > 2) { trendIcon = '↑'; trendClass = 'improving'; }
      else if (posChange < -2) { trendIcon = '↓'; trendClass = 'declining'; }
      
      // Determine row border styling
      let borderClass = '';
      if (trendClass === 'declining') borderClass = 'kw-row-declining';
      else if (trendClass === 'improving') borderClass = 'kw-row-improving';
      
      const page = Math.floor(idx / ROWS_PER_PAGE) + 1;
      
      return `
        <tr class="kw-row ${borderClass}" data-trend="${trendClass}" data-p1-no-clicks="${pos <= 10 && clicks === 0 ? 'true' : 'false'}" data-page="${page}">
          <td class="kw-col-keyword" title="${esc(query)}">${esc(query)}</td>
          <td class="kw-col-position" title="Current ranking position on Google">
            <span class="kw-pos-value">${pos.toFixed(1)}</span>
            <span class="kw-pos-trend" title="7-day trend indicator">${trendIcon}</span>
          </td>
          <td class="kw-col-change ${posChange > 0 ? 'positive' : posChange < 0 ? 'negative' : ''}" title="Position change: negative=dropped ranking, positive=improved ranking">
            ${posChange > 0 ? '+' : ''}${posChange.toFixed(1)}
          </td>
          <td class="kw-col-impressions" title="Search impressions this month (times your result appeared in search)">${impressions.toLocaleString()}</td>
          <td class="kw-col-clicks" title="Clicks from search results this month">${clicks.toLocaleString()}</td>
          <td class="kw-col-ctr" title="Click-through rate: (clicks ÷ impressions) — higher is better">${formatCTR(ctr)}</td>
          <td class="kw-col-intent" title="Search intent classification">${kw.intent ? `<span class="kw-intent-badge kw-intent-${kw.intent}">${kw.intent.slice(0, 5)}</span>` : '—'}</td>
          <td class="kw-col-action">
            <button class="kw-optimize-btn" onclick="window.location.hash='#action'" title="Jump to Action tab to optimize this keyword">Opt. →</button>
          </td>
        </tr>`;
    }).join('');
    
    // Build pagination controls
    const paginationHtml = totalPages > 1 ? `
      <div class="kw-pagination">
        <button class="kw-page-btn kw-page-prev" data-table="${tableId}" disabled>← Prev</button>
        <span class="kw-page-info"><span class="kw-current-page">1</span> / ${totalPages}</span>
        <button class="kw-page-btn kw-page-next" data-table="${tableId}" ${totalPages <= 1 ? 'disabled' : ''}>Next →</button>
      </div>` : '';
    
    // Build column headers with sort capability
    const headerHtml = `
      <tr>
        <th class="kw-col-header" data-sort="keyword">Keyword</th>
        <th class="kw-col-header" data-sort="position" title="Click to sort by position">Position</th>
        <th class="kw-col-header" data-sort="change" title="Click to sort by position change">±</th>
        <th class="kw-col-header" data-sort="impressions" title="Click to sort by impressions">Impressions</th>
        <th class="kw-col-header" data-sort="clicks" title="Click to sort by clicks">Clicks</th>
        <th class="kw-col-header" data-sort="ctr" title="Click to sort by CTR">CTR</th>
        <th class="kw-col-header" data-sort="intent">Intent</th>
        <th>Action</th>
      </tr>`;
    
    return `
      <div class="kw-table-container" id="${tableId}-container">
        <table class="kw-ranking-table" id="${tableId}" data-total-rows="${sorted.length}" data-rows-per-page="${ROWS_PER_PAGE}">
          <thead>
            ${headerHtml}
          </thead>
          <tbody>
            ${rows || '<tr><td colspan="8" class="kw-empty-state">No keywords found</td></tr>'}
          </tbody>
        </table>
        ${paginationHtml}
      </div>`;
  };

  return `
    <details class="explore-card" open>
      <summary class="ec-summary">
        <span class="ec-icon">📈</span>
        <div class="ec-info">
          <span class="ec-title">Keyword Ranking Trends</span>
          <span class="ec-hook">${allKeywords.length} keywords · ↓ ${decl.length} declining · ↑ ${impr.length} improving · 🚨 ${p1NoClicks.length} page 1 no-click</span>
        </div>
        <span class="ec-chevron">▾</span>
      </summary>
      <div class="ec-body">
        ${filterTabs}
        
        <div class="kw-table-wrapper" id="kw-table-all">
          ${buildKeywordTable(allKeywords, 'all')}
        </div>
        
        <div class="kw-table-wrapper" id="kw-table-declining" style="display:none;">
          ${buildKeywordTable(decl, 'declining')}
        </div>
        
        <div class="kw-table-wrapper" id="kw-table-improving" style="display:none;">
          ${buildKeywordTable(impr, 'improving')}
        </div>
        
        <div class="kw-table-wrapper kw-critical-view" id="kw-table-p1-no-clicks" style="display:none;">
          <div class="kw-critical-header">
            <span class="kw-critical-icon">🚨</span>
            <span class="kw-critical-message"><strong>${p1NoClicks.length} keywords ranking on page 1</strong> but getting <strong>zero clicks</strong>. Your ranking is won but your snippet isn't convincing.</span>
          </div>
          ${buildKeywordTable(p1NoClicks, 'p1-no-clicks')}
        </div>
        
        <script>
          (function() {
            // ── Tab Switching ──
            const tabs = document.querySelectorAll('.kw-filter-btn');
            tabs.forEach(tab => {
              tab.addEventListener('click', function() {
                const filterId = this.dataset.filter;
                tabs.forEach(t => t.classList.remove('active'));
                this.classList.add('active');
                document.querySelectorAll('.kw-table-wrapper').forEach(w => w.style.display = 'none');
                const target = document.getElementById('kw-table-' + filterId);
                if (target) target.style.display = 'block';
                // Reset pagination when tab changes
                const table = target?.querySelector('.kw-ranking-table');
                if (table) {
                  table.dataset.currentPage = '1';
                  showPage(table, 1);
                }
              });
            });
            
            // ── Pagination ──
            function showPage(table, pageNum) {
              const rows = table.querySelectorAll('tbody tr');
              const rowsPerPage = parseInt(table.dataset.rowsPerPage);
              const totalPages = Math.ceil(rows.length / rowsPerPage);
              
              pageNum = Math.max(1, Math.min(pageNum, totalPages));
              table.dataset.currentPage = pageNum;
              
              rows.forEach(row => {
                const page = parseInt(row.dataset.page);
                row.style.display = (page === pageNum) ? '' : 'none';
              });
              
              const container = table.closest('.kw-table-container');
              const pageInfo = container?.querySelector('.kw-current-page');
              const prevBtn = container?.querySelector('.kw-page-prev');
              const nextBtn = container?.querySelector('.kw-page-next');
              
              if (pageInfo) pageInfo.textContent = pageNum;
              if (prevBtn) prevBtn.disabled = pageNum === 1;
              if (nextBtn) nextBtn.disabled = pageNum === totalPages;
            }
            
            // Pagination button listeners
            document.querySelectorAll('.kw-page-prev').forEach(btn => {
              btn.addEventListener('click', function() {
                const tableId = this.dataset.table;
                const table = document.getElementById(tableId);
                const currentPage = parseInt(table.dataset.currentPage) || 1;
                showPage(table, currentPage - 1);
              });
            });
            
            document.querySelectorAll('.kw-page-next').forEach(btn => {
              btn.addEventListener('click', function() {
                const tableId = this.dataset.table;
                const table = document.getElementById(tableId);
                const currentPage = parseInt(table.dataset.currentPage) || 1;
                showPage(table, currentPage + 1);
              });
            });
            
            // Initialize pagination for all tables
            document.querySelectorAll('.kw-ranking-table').forEach(table => {
              table.dataset.currentPage = '1';
              showPage(table, 1);
            });
          })();
        </script>
        
        <div class="ec-so-what">
          <span class="ec-sw-icon">💡</span>
          <span><strong>Page 1 no-click keywords are your highest-priority fix:</strong> You've won the ranking battle, but your title/description isn't compelling enough to earn the click. Rewrite these snippets and you'll immediately see CTR lift.</span>
        </div>
      </div>
    </details>`;
}

// ═══════════════════════════════════════════════════════════════════
// KEYWORD OPPORTUNITY MAP — THE BIG INSIGHT
// ═══════════════════════════════════════════════════════════════════

function buildKeywordOpportunityMap(d) {
  const scatter = d.scatter || {};
  const points = scatter.points || [];
  
  // Calculate bottom-right opportunities (high impressions, low position)
  const bottomRightOpportunities = points
    .filter(p => p.x > 1000 && p.y > 10) // High impressions, below page 1
    .sort((a, b) => (b.x * (b.y - 10)) - (a.x * (a.y - 10))) // Sort by opportunity score
    .slice(0, 3); // Top 3
  
  const opportunityCount = points.filter(p => p.x > 1000 && p.y > 10).length;
  
  return `
  <section class="keyword-opportunity-map">
    <div class="kom-header">
      <h3 class="kom-title">🎯 Keyword Opportunity Map</h3>
      <p class="kom-narrative">Your biggest opportunity is in the bottom-right — ${opportunityCount} keywords with high visibility but below page 1.</p>
    </div>
    <div class="kom-chart-container">
      <div class="kom-quadrants">
        <div class="kom-quadrant kom-quadrant-tl">
          <span class="kom-quadrant-label">Long-tail wins<br><small>niche but valuable</small></span>
        </div>
        <div class="kom-quadrant kom-quadrant-tr">
          <span class="kom-quadrant-label">Your winners<br><small>protect these</small></span>
        </div>
        <div class="kom-quadrant kom-quadrant-bl">
          <span class="kom-quadrant-label">Low priority<br><small>not worth optimizing yet</small></span>
        </div>
        <div class="kom-quadrant kom-quadrant-br">
          <span class="kom-quadrant-label">Biggest opportunities<br><small>high visibility, not ranking</small></span>
          ${bottomRightOpportunities.length > 0 ? '<div class="kom-callout">💡 Start here</div>' : ''}
        </div>
      </div>
      <div class="kom-chart" id="keyword-opportunity-chart"></div>
    </div>
    <div class="kom-legend">
      <span class="kom-legend-item"><span class="kom-legend-dot" style="background:var(--success)"></span> Top 3</span>
      <span class="kom-legend-item"><span class="kom-legend-dot" style="background:var(--sev-medium)"></span> Page 1 (4-10)</span>
      <span class="kom-legend-item"><span class="kom-legend-dot" style="background:var(--sev-high)"></span> Page 2 (11-20)</span>
      <span class="kom-legend-item"><span class="kom-legend-dot" style="background:var(--sev-critical)"></span> Page 3+ (20+)</span>
    </div>
  </section>`;
}

// ═══════════════════════════════════════════════════════════════
// Generic card builders imported from ./card-library.mjs:
//   buildIntentDistributionCard, buildDeviceBreakdownCard,
//   buildIndexingCard, buildCompetitorCard, buildMismatchCard,
//   buildVitalsCard, buildAuthorityCard, buildBriefsCard
// ═══════════════════════════════════════════════════════════════
