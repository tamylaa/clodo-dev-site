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
  const { keywordTrends, intentAnalysis, siteStats, pageData, indexingResults, serpAnalysis, geoOpportunities, pageSpeed, health, kpiTrend, wowDeltas } = d;

  const statsBar = buildStatsBar(siteStats, d.geoData);
  const trafficTrend = buildTrafficTrendSection(kpiTrend, siteStats);
  const wowTable = buildWowTable(wowDeltas);
  const healthDiag = buildHealthDiagnostic(health);
  const keywordSection = buildKeywordSection(keywordTrends, siteStats);
  const intentDistribution = buildIntentDistributionCard(intentAnalysis);
  const deviceBreakdown = buildDeviceBreakdownCard(siteStats, pageData);
  const indexing = buildIndexingCard(indexingResults);
  const competitors = buildCompetitorCard(serpAnalysis);
  const mismatched = buildMismatchCard(d.intentAnalysis?.intentMismatches || []);
  const vitals = buildVitalsCard(d.pageSpeed);
  const authority = buildAuthorityCard(d.backlinks);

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
  ${trafficTrend}

  <!-- 3. Keyword Opportunity Map — THE BIG INSIGHT -->
  ${buildKeywordOpportunityMap(d)}

  <!-- 4. Week-on-Week Comparison — detailed table -->
  ${wowTable}

  <div class="explore-cards">

    <!-- 4. Health Score Diagnostic Panel (collapsed by default) -->
    ${healthDiag}

    <!-- 5. Keyword Ranking Trends + Intelligence (open by default — most visual) -->
    ${keywordSection}

    <!-- 6. Search Intent Distribution (only if data exists) -->
    ${intentDistribution}

    <!-- 7. Device Breakdown -->
    ${deviceBreakdown}

    <!-- 8. Indexing & Crawl Status -->
    ${indexing}

    <!-- 9. Competitor Leaderboard -->
    ${competitors}

    <!-- 10. Geographic Reach -->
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

    <!-- 12. Intent Mismatches -->
    ${mismatched}

    <!-- 13. Core Web Vitals & Page Speed (only if data exists) -->
    ${vitals}

    <!-- 14. Domain Authority & Backlinks -->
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

  return `
  <section class="explore-wow-table">
    <h3 class="explore-wow-title">Week-on-Week Comparison</h3>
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
  </section>`;
}

function buildHealthDiagnostic(health) {
  if (!health?.breakdown?.length) return '';

  const summaryHint = health.breakdown.map(b => b.label + ' ' + b.score + '/' + b.max).join(' · ');

  return `
    <details class="explore-card">
      <summary class="ec-summary">
        <span class="ec-icon">🩺</span>
        <div class="ec-info">
          <span class="ec-title">Health Score Breakdown</span>
          <span class="ec-hook">Overall: ${health.score}/100 ${health.grade} — ${summaryHint}</span>
        </div>
        <span class="ec-chevron">▸</span>
      </summary>
      <div class="ec-body">
        <div class="health-diagnostic-grid">
          ${health.breakdown.map(b => {
            const pct = Math.round(b.score / b.max * 100);
            const barClass = pct < 40 ? 'hb-bar-critical' : pct < 70 ? 'hb-bar-warn' : 'hb-bar-good';
            return `<div class="hb-item">
              <div class="hb-bar-track"><div class="hb-bar-fill ${barClass}" style="width:${pct}%"></div></div>
              <span class="hb-label">${esc(b.label)}</span>
              <span class="hb-score">${b.score}/${b.max}</span>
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

function buildKeywordSection(keywordTrends, siteStats) {
  // Merged: Keyword Ranking Trends + Keyword Intelligence from Pulse
  const topQueries = siteStats.topQueries || [];
  const strikingDistance = siteStats.strikingDistance || [];
  const highImpLowCtr = siteStats.highImpLowCtr || [];

  // Build sub-sections for keyword intelligence
  let topKwHtml = '';
  if (topQueries.length > 0) {
    topKwHtml = `<div class="kw-intel-section">
      <h4 class="subsection-heading">🔑 Top Keywords</h4>
      <div class="top-kw-grid">
        ${topQueries.slice(0, 10).map(q => {
          const query = q.query || q;
          const clicks = q.clicks != null ? q.clicks : '';
          const imp = q.impressions != null ? q.impressions : '';
          const ctrVal = q.ctr != null ? formatCTR(q.ctr) : '';
          return `<div class="top-kw-row">
            <span class="top-kw-query">${esc(query)}</span>
            ${clicks ? `<span class="top-kw-stat">${clicks} clicks</span>` : ''}
            ${imp ? `<span class="top-kw-stat">${imp.toLocaleString()} imp</span>` : ''}
            ${ctrVal ? `<span class="top-kw-stat">${ctrVal} CTR</span>` : ''}
          </div>`;
        }).join('')}
      </div>
    </div>`;
  }

  let strikingHtml = '';
  if (strikingDistance.length > 0) {
    strikingHtml = `<div class="kw-intel-section">
      <h4 class="subsection-heading">🎯 Almost Page 1 — push these to top 10</h4>
      <div class="sd-grid">
        ${strikingDistance.slice(0, 8).map(q => {
          const pos = (q.position || 0).toFixed(1);
          const gap = q.position ? Math.max(0, q.position - 10).toFixed(1) : '?';
          const imp = q.impressions || 0;
          const ctrVal = q.ctr != null ? formatCTR(q.ctr) : '—';
          const projClicks = imp > 0 && q.position > 10 ? Math.round(imp * 0.05) : 0;
          return `<div class="sd-row">
            <span class="sd-query">${esc(q.query || q)}</span>
            <span class="sd-pos">pos ${pos}</span>
            <span class="sd-gap">${gap} to page 1</span>
            <span class="sd-impressions">${imp.toLocaleString()} imp</span>
            <span class="sd-ctr">${ctrVal}</span>
            ${projClicks > 0 ? `<span class="sd-projected">+${projClicks} clicks if page 1</span>` : ''}
          </div>`;
        }).join('')}
      </div>
    </div>`;
  }

  let hilcHtml = '';
  if (highImpLowCtr.length > 0) {
    hilcHtml = `<div class="kw-intel-section">
      <h4 class="subsection-heading">⚠️ High Impressions, Low CTR — titles/descriptions need work</h4>
      <div class="hilc-grid">
        ${highImpLowCtr.slice(0, 5).map(q => {
          const query = q.query || q;
          const imp = q.impressions || 0;
          const ctrVal = q.ctr != null ? formatCTR(q.ctr) : '—';
          return `<div class="hilc-row">
            <span class="hilc-query">${esc(query)}</span>
            <span class="hilc-imp">${imp.toLocaleString()} imp</span>
            <span class="hilc-ctr" style="color:var(--sev-high)">${ctrVal} CTR</span>
          </div>`;
        }).join('')}
      </div>
    </div>`;
  }

  return `
    <details class="explore-card" open>
      <summary class="ec-summary">
        <span class="ec-icon">📈</span>
        <div class="ec-info">
          <span class="ec-title">Keyword Ranking Trends</span>
          <span class="ec-hook">${keywordTrends.total || 0} keywords tracked${keywordTrends.improving > 0 ? ' · ↑ ' + keywordTrends.improving + ' improving' : ''}${keywordTrends.declining > 0 ? ' · ↓ ' + keywordTrends.declining + ' declining' : ''}${strikingDistance.length > 0 ? ' · 🎯 ' + strikingDistance.length + ' almost page 1' : ''}</span>
        </div>
        <span class="ec-chevron">▾</span>
      </summary>
      <div class="ec-body">
        <div class="kt-chips">
          <span class="kt-chip kt-improving">↑ ${keywordTrends.improving} improving</span>
          <span class="kt-chip kt-stable">→ ${keywordTrends.stable} stable</span>
          <span class="kt-chip kt-declining">↓ ${keywordTrends.declining} declining</span>
        </div>
        <div class="sparkline-container" id="explore-sparklines"></div>
        ${topKwHtml}
        ${strikingHtml}
        ${hilcHtml}
        <div class="ec-so-what">
          <span class="ec-sw-icon">💡</span>
          <span>Declining keywords mean users who used to find you are now finding competitors instead. They're not searching less — they're choosing someone else.</span>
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
