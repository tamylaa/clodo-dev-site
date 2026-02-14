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

export function buildExploreView(d) {
  const { keywordTrends, intentAnalysis, siteStats, pageData, indexingResults, serpAnalysis, geoOpportunities, pageSpeed, health, kpiTrend, wowDeltas } = d;

  const statsBar = buildStatsBar(siteStats, d.geoData);
  const trafficTrend = buildTrafficTrendSection(kpiTrend, siteStats);
  const wowTable = buildWowTable(wowDeltas);
  const healthDiag = buildHealthDiagnostic(health);
  const keywordSection = buildKeywordSection(keywordTrends, siteStats);
  const intentDistribution = buildIntentDistributionCard(intentAnalysis);
  const deviceBreakdown = buildDeviceBreakdownCard(siteStats, pageData);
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

  <!-- 3. Week-on-Week Comparison — detailed table -->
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

    <!-- 8. Keyword Opportunity Map -->
    <details class="explore-card">
      <summary class="ec-summary">
        <span class="ec-icon">🗺️</span>
        <div class="ec-info">
          <span class="ec-title">Keyword Opportunity Map</span>
          <span class="ec-hook">Visual map of impressions vs. position — find your biggest opportunities in the bottom-right quadrant</span>
        </div>
        <span class="ec-chevron">▸</span>
      </summary>
      <div class="ec-body">
        <div class="chart-legend">
          <span class="legend-item"><span class="legend-dot" style="background:var(--success)"></span> Top 3</span>
          <span class="legend-item"><span class="legend-dot" style="background:var(--sev-medium)"></span> Page 1 (4-10)</span>
          <span class="legend-item"><span class="legend-dot" style="background:var(--sev-high)"></span> Page 2 (11-20)</span>
          <span class="legend-item"><span class="legend-dot" style="background:var(--sev-critical)"></span> Page 3+ (20+)</span>
        </div>
        <div class="chart-container" id="explore-scatter"></div>
        <div class="ec-so-what">
          <span class="ec-sw-icon">💡</span>
          <span>Bottom-right dots = people who are searching for what you offer but choosing competitors because your result isn't on page 1. These are the easiest wins — they're already looking for you.</span>
        </div>
      </div>
    </details>

    <!-- 9. Geographic Reach -->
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

    <!-- 10. Core Web Vitals & Page Speed (only if data exists) -->
    ${vitals}

    <!-- 11. Domain Authority & Backlinks -->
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

function buildIntentDistributionCard(intentAnalysis) {
  if (!intentAnalysis?.distribution || Object.keys(intentAnalysis.distribution).length === 0) return '';
  const summary = intentAnalysis.distribution ? Object.entries(intentAnalysis.distribution).map(([k,v]) => {
    const count = typeof v === 'number' ? v : v.count || 0;
    return count + ' ' + k;
  }).join(', ') : 'Understanding why users search for you';
  const highValue = intentAnalysis.queries?.filter(q => (q.businessValue || 0) >= 7)?.length || 0;
  
  let distGrid = '';
  if (intentAnalysis.distribution) {
    distGrid = '<div class="intent-dist-grid">' + Object.entries(intentAnalysis.distribution).map(([intent, data]) => {
      const count = typeof data === 'number' ? data : data.count || 0;
      const pct = typeof data === 'object' && data.percentage ? data.percentage : 0;
      const colors = { informational: 'var(--accent)', navigational: 'var(--sev-medium)', transactional: 'var(--success)', commercial: 'var(--sev-high)' };
      const icons = { informational: 'ℹ️', navigational: '🧭', transactional: '💰', commercial: '🛒' };
      return '<div class="intent-card"><div class="intent-icon">' + (icons[intent] || '🔍') + '</div><div class="intent-name">' + esc(intent) + '</div><div class="intent-count">' + count + ' keyword' + (count !== 1 ? 's' : '') + (pct ? ' (' + pct.toFixed(0) + '%)' : '') + '</div><div class="intent-bar"><div class="intent-bar-fill" style="width:' + Math.min(100, pct || (count / Math.max(1, Object.values(intentAnalysis.distribution).reduce((s, v) => s + (typeof v === 'number' ? v : v.count || 0), 0)) * 100)) + '%;background:' + (colors[intent] || 'var(--text-tertiary)') + '"></div></div></div>';
    }).join('') + '</div>';
  }

  let hvqList = '';
  if (highValue > 0) {
    hvqList = '<div class="high-value-queries"><h3 class="subsection-heading">💎 High-Value Keywords <span class="help-text">business value ≥ 7/10</span></h3><div class="hvq-grid">' + intentAnalysis.queries.filter(q => (q.businessValue || 0) >= 7).slice(0, 10).map(q => '<div class="hvq-card"><span class="hvq-query">"' + esc(q.query) + '"</span><span class="hvq-intent">' + esc(q.intent || '') + '</span><span class="hvq-value">' + q.businessValue + '/10</span>' + (q.contentType ? '<span class="hvq-content-type">' + esc(q.contentType) + '</span>' : '') + '</div>').join('') + '</div></div>';
  }

  return `<details class="explore-card">
    <summary class="ec-summary">
      <span class="ec-icon">🧭</span>
      <div class="ec-info">
        <span class="ec-title">Search Intent Distribution</span>
        <span class="ec-hook">${summary}${highValue > 0 ? ' · ' + highValue + ' high-value keywords' : ''}</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      ${distGrid}
      ${hvqList}
      <div class="ec-so-what">
        <span class="ec-sw-icon">💡</span>
        <span>Transactional and commercial keywords are people ready to act — buy, sign up, contact you. If you're not visible here, competitors close the deal instead. Prioritize these in your content calendar.</span>
      </div>
    </div>
  </details>`;
}

function buildDeviceBreakdownCard(siteStats, pageData) {
  if (!siteStats.devices && !pageData?.cards?.length) return '';
  const deviceSummary = siteStats.devices ? Object.entries(siteStats.devices).map(([dev, data]) => {
    const clicks = typeof data === 'number' ? data : data.clicks || 0;
    return clicks + ' ' + dev.toLowerCase() + ' clicks';
  }).join(' · ') : 'See how users access your site by device';

  let deviceGrid = '';
  if (siteStats.devices) {
    deviceGrid = '<div class="device-dist-grid">' + Object.entries(siteStats.devices).map(([device, data]) => {
      const clicks = typeof data === 'number' ? data : data.clicks || 0;
      const imp = typeof data === 'object' ? data.impressions || 0 : 0;
      const ctr = typeof data === 'object' && data.ctr != null ? data.ctr : 0;
      const pos = typeof data === 'object' && data.position != null ? data.position : 0;
      const icons = { MOBILE: '📱', DESKTOP: '💻', TABLET: '📲', mobile: '📱', desktop: '💻', tablet: '📲' };
      return '<div class="device-card"><div class="device-icon">' + (icons[device] || '🖥️') + '</div><div class="device-name">' + esc(device.toLowerCase()) + '</div><div class="device-stats"><span>' + clicks.toLocaleString() + ' clicks</span>' + (imp > 0 ? '<span>' + imp.toLocaleString() + ' imp</span>' : '') + (ctr > 0 ? '<span>' + formatCTR(ctr) + ' CTR</span>' : '') + (pos > 0 ? '<span>pos ' + pos.toFixed(1) + '</span>' : '') + '</div></div>';
    }).join('') + '</div>';
  }

  let pageDetails = '';
  if (pageData?.cards?.length) {
    const paths = pageData.cards.slice(0, 8).map(card => {
      const path = (card.url || '').replace(/^https?:\/\/[^/]+/, '') || '/';
      const devices = card.devices || card.deviceBreakdown || {};
      return '<div class="device-page-row"><span class="dp-path">' + esc(path) + '</span><div class="dp-devices">' + Object.entries(devices).map(([dev, stats]) => {
        const c = typeof stats === 'number' ? stats : stats.clicks || 0;
        return '<span class="dp-chip">' + dev.toLowerCase() + ': ' + c + '</span>';
      }).join('') + '</div></div>';
    }).join('');
    pageDetails = '<details class="device-page-details"><summary class="subsection-heading" style="cursor:pointer">Per-page device breakdown (' + pageData.cards.length + ' pages)</summary><div class="device-pages-grid">' + paths + '</div></details>';
  }

  return `<details class="explore-card">
    <summary class="ec-summary">
      <span class="ec-icon">📱</span>
      <div class="ec-info">
        <span class="ec-title">Device Breakdown</span>
        <span class="ec-hook">${deviceSummary}${pageData?.cards?.length ? ' · ' + pageData.cards.length + ' pages analyzed' : ''}</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      ${deviceGrid}
      ${pageDetails}
      <div class="ec-so-what">
        <span class="ec-sw-icon">💡</span>
        <span>People on phones have less patience and smaller screens. If your mobile CTR is lower than desktop, your titles are too long or your page loads too slowly for them.</span>
      </div>
    </div>
  </details>`;
}

// buildIndexingCard removed — not part of Explore tab target layout

// buildCompetitorCard removed — not part of Explore tab target layout

// buildMismatchCard removed — not part of Explore tab target layout

function buildVitalsCard(pageSpeed) {
  if (!pageSpeed?.pages?.length) {
    return '<div class="explore-card connect-prompt">⚡ Connect Pagespeed API to see per-page LCP, INP, and CLS scores →</div>';
  }

  const pageCards = pageSpeed.pages.slice(0, 8).map(p => {
    const path = p.url ? (() => { try { return new URL(p.url).pathname; } catch { return p.url; } })() : '?';
    const score = p.performanceScore != null ? Math.round(p.performanceScore) : '?';
    const cwv = p.cwv || {};
    const scoreColor = score >= 90 ? 'var(--success)' : score >= 50 ? 'var(--sev-medium)' : 'var(--sev-critical)';
    let metrics = '';
    if (cwv.lcp?.value != null) metrics += '<span class="cwv-metric cwv-' + (cwv.lcp.rating || 'unknown') + '">LCP ' + (cwv.lcp.value / 1000).toFixed(2) + 's</span>';
    if (cwv.inp?.value != null) metrics += '<span class="cwv-metric cwv-' + (cwv.inp.rating || 'unknown') + '">INP ' + Math.round(cwv.inp.value) + 'ms</span>';
    if (cwv.cls?.value != null) metrics += '<span class="cwv-metric cwv-' + (cwv.cls.rating || 'unknown') + '">CLS ' + cwv.cls.value.toFixed(3) + '</span>';
    if (cwv.fcp?.value != null) metrics += '<span class="cwv-metric">FCP ' + (cwv.fcp.value / 1000).toFixed(2) + 's</span>';
    return '<div class="cwv-page-card"><div class="cwv-page-header"><span class="cwv-page-path">' + esc(path) + '</span><span class="cwv-page-score" style="color:' + scoreColor + '">' + score + '/100</span></div><div class="cwv-metrics">' + metrics + '</div></div>';
  }).join('');

  let issues = '';
  if (pageSpeed.summary?.topIssues?.length) {
    issues = '<div class="cwv-opportunities"><h3 class="subsection-heading" style="margin-top:var(--space-lg)">🔧 Top Fixable Issues</h3><div class="cwv-opp-list">' + pageSpeed.summary.topIssues.slice(0, 6).map(issue => {
      let row = '<div class="cwv-opp-row"><span class="cwv-opp-title">' + esc(issue.title) + '</span>';
      if (issue.count) row += '<span class="cwv-opp-pages">' + issue.count + ' pages</span>';
      if (issue.severity) row += '<span class="cwv-opp-savings">' + issue.severity + '</span>';
      return row + '</div>';
    }).join('') + '</div></div>';
  }

  return `<details class="explore-card">
    <summary class="ec-summary">
      <span class="ec-icon">⚡</span>
      <div class="ec-info">
        <span class="ec-title">Core Web Vitals</span>
        <span class="ec-hook">${pageSpeed.pages.length} pages audited${pageSpeed.summary?.avgPerformanceScore != null ? ' · Avg score: ' + Math.round(pageSpeed.summary.avgPerformanceScore) + '/100' : ''}${pageSpeed.summary?.cwvFailing ? ' · ' + pageSpeed.summary.cwvFailing + ' pages failing CWV' : ''}</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      <div class="cwv-summary-grid">${pageCards}</div>
      ${issues}
      <div class="ec-so-what">
        <span class="ec-sw-icon">💡</span>
        <span>Google uses Core Web Vitals as a ranking signal. Pages scoring below 50 are actively penalized in search results. Fast, smooth pages earn higher positions AND more engagement — people don't wait for slow sites.</span>
      </div>
    </div>
  </details>`;
}

function buildAuthorityCard(backlinks) {
  if (!backlinks) return '';
  return backlinks ? `<details class="explore-card">
    <summary class="ec-summary">
      <span class="ec-icon">🔗</span>
      <div class="ec-info">
        <span class="ec-title">Domain Authority</span>
        <span class="ec-hook">Authority score: ${backlinks.authorityScore != null ? Math.round(backlinks.authorityScore) + '/100' : '?'} (${esc(backlinks.estimatedAuthority || 'unknown')})${backlinks.pageBottlenecks?.length ? ' · ' + backlinks.pageBottlenecks.length + ' pages bottlenecked by authority' : ''}</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      <div class="authority-overview">
        <div class="authority-score-ring">
          <span class="authority-score-value" style="color:${backlinks.authorityScore >= 60 ? 'var(--success)' : backlinks.authorityScore >= 30 ? 'var(--sev-medium)' : 'var(--sev-critical)'}">${Math.round(backlinks.authorityScore || 0)}</span>
          <span class="authority-score-label">Authority</span>
        </div>
        <div class="authority-mode-badge">${backlinks.mode === 'api' ? '📡 API Data' : '📊 GSC Estimate'}</div>
      </div>
      ${backlinks.signals?.length ? '<div class="authority-signals"><h3 class="subsection-heading">Authority Signals</h3>' + backlinks.signals.map(sig => '<div class="auth-signal-row"><span class="auth-signal-name">' + esc(sig.signal || sig.name || '') + '</span><span class="auth-signal-value">' + esc(String(sig.description || sig.value || '')) + '</span><span class="auth-signal-interp ' + (sig.impact === 'positive' ? 'auth-positive' : sig.impact === 'negative' ? 'auth-negative' : '') + '">' + esc(sig.impact || sig.interpretation || '') + '</span></div>').join('') + '</div>' : ''}
      ${backlinks.pageBottlenecks?.length ? '<div class="authority-bottlenecks"><h3 class="subsection-heading" style="margin-top:var(--space-lg)">🚧 Authority Bottlenecks</h3><p class="section-desc">Pages where content is good but backlinks are limiting rankings</p>' + backlinks.pageBottlenecks.slice(0, 6).map(pb => {
        const path = pb.page ? (() => { try { return new URL(pb.page).pathname; } catch { return pb.page; } })() : '?';
        return '<div class="auth-bn-row"><span class="auth-bn-path">' + esc(path) + '</span><span class="auth-bn-pos">pos ' + (pb.avgPosition?.toFixed(1) || '?') + '</span><span class="auth-bn-imp">' + (pb.impressions || 0).toLocaleString() + ' imp</span><span class="auth-bn-reason">' + esc(pb.bottleneck || '') + '</span></div>';
      }).join('') + '</div>' : ''}
      ${backlinks.recommendations?.length ? '<div class="authority-recs"><h3 class="subsection-heading" style="margin-top:var(--space-lg)">📋 Recommendations</h3>' + backlinks.recommendations.slice(0, 4).map(rec => {
        const isString = typeof rec === 'string';
        const action = isString ? rec : (rec.action || '');
        const priority = isString ? 'medium' : (rec.priority || 'medium');
        return '<div class="auth-rec-row"><span class="auth-rec-priority" style="color:' + (priority === 'high' ? 'var(--sev-high)' : priority === 'critical' ? 'var(--sev-critical)' : 'var(--sev-medium)') + '">' + esc(priority) + '</span><span class="auth-rec-action">' + esc(action) + '</span></div>';
      }).join('') + '</div>' : ''}
      <div class="ec-so-what">
        <span class="ec-sw-icon">💡</span>
        <span>Domain authority represents how much others trust your site. High authority = higher rankings for competitive keywords. Build it through quality content others want to reference and strategic outreach to industry sites.</span>
      </div>
    </div>
  </details>` : `<details class="explore-card">
    <summary class="ec-summary">
      <span class="ec-icon">🔗</span>
      <div class="ec-info">
        <span class="ec-title">Domain Authority</span>
        <span class="ec-hook">Awaiting first analysis run</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      <div class="empty-state-card">
        <div class="empty-state-icon">🔗</div>
        <h3 class="empty-state-title">Domain Authority & Backlink Analysis</h3>
        <p class="empty-state-desc">After the next analysis, this section will estimate your domain authority score, show authority signals, identify pages bottlenecked by weak backlinks, and give link-building recommendations.</p>
        <p class="empty-state-hint">Authority determines how well you compete for high-value keywords — it's the #1 off-page ranking factor.</p>
      </div>
    </div>
  </details>`;
}

// buildBriefsCard removed — content briefs live in Action tab only
