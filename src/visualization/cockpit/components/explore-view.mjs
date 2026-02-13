/**
 * Explore View Component — Data laboratory with card-based discovery
 * Card-based exploration of keywords, intent, devices, competitors, etc.
 */

import { esc } from '../utils/escaping.mjs';
import { formatCTR } from '../utils/formatters.mjs';
import { renderExploreRow } from '../utils/component-renderers.mjs';

export function buildExploreView(d) {
  const { keywordTrends, intentAnalysis, siteStats, pageData, indexingResults, serpAnalysis, geoOpportunities, pageSpeed, ranked = [] } = d;
  const mismatches = d.intentAnalysis?.intentMismatches || [];

  const intentDistribution = buildIntentDistributionCard(intentAnalysis);
  const deviceBreakdown = buildDeviceBreakdownCard(siteStats, pageData);
  const indexing = buildIndexingCard(indexingResults);
  const competitors = buildCompetitorCard(serpAnalysis);
  const mismatched = buildMismatchCard(mismatches);
  const vitals = buildVitalsCard(d.pageSpeed);
  const authority = buildAuthorityCard(d.backlinks);
  const briefs = buildBriefsCard(d.contentBriefs);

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

  <div class="explore-cards">

    <!-- Keyword Ranking Trends (open by default — most visual) -->
    <details class="explore-card" open>
      <summary class="ec-summary">
        <span class="ec-icon">📈</span>
        <div class="ec-info">
          <span class="ec-title">Keyword Ranking Trends</span>
          <span class="ec-hook">${keywordTrends.improving > 0 ? keywordTrends.improving + ' keywords improving' : ''}${keywordTrends.declining > 0 ? (keywordTrends.improving > 0 ? ', ' : '') + keywordTrends.declining + ' declining' : ''}${keywordTrends.improving === 0 && keywordTrends.declining === 0 ? 'Monitoring ' + keywordTrends.total + ' keywords' : ' — click to see which'}</span>
        </div>
        <span class="ec-chevron">▾</span>
      </summary>
      <div class="ec-body">
        <div class="sparkline-container" id="explore-sparklines"></div>
        <div class="ec-so-what">
          <span class="ec-sw-icon">💡</span>
          <span>Declining keywords mean users who used to find you are now finding competitors instead. They're not searching less — they're choosing someone else. <button class="ec-action-btn" onclick="filterExplore('high', document.querySelector('.filter-btn[data-filter=high]'));switchView('explore')">See which ones →</button></span>
        </div>
      </div>
    </details>

    <!-- Search Intent Distribution -->
    ${intentDistribution}

    <!-- Device Breakdown -->
    ${deviceBreakdown}

    <!-- Indexing & Crawl Status -->
    ${indexing}

    <!-- Competitor Leaderboard -->
    ${competitors}

    <!-- Keyword Opportunity Map -->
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

    <!-- Geographic Reach -->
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

    <!-- Intent Mismatches -->
    ${mismatched}

    <!-- Core Web Vitals & Page Speed -->
    ${vitals}

    <!-- Domain Authority & Backlinks -->
    ${authority}

    <!-- Content Briefs — Gaps to Fill -->
    ${briefs}

  </div><!-- end explore-cards -->

  <!-- All Insights — the complete action queue -->
  <section class="explore-section" style="margin-top:var(--space-xl)">
    <h2 class="section-heading">Every Opportunity <span class="count-badge">${ranked.length}</span></h2>
    <p class="section-desc">Each row is a gap between what users want and what they get from you right now. Click "Start →" to close that gap, page by page.</p>
    <div class="explore-filter-bar">
      <button class="filter-btn active" data-filter="all" data-type="severity" onclick="filterExplore('all', this)">All (${ranked.length})</button>
      <button class="filter-btn" data-filter="critical" data-type="severity" onclick="filterExplore('critical', this)">Critical</button>
      <button class="filter-btn" data-filter="high" data-type="severity" onclick="filterExplore('high', this)">High</button>
      <button class="filter-btn" data-filter="medium" data-type="severity" onclick="filterExplore('medium', this)">Medium</button>
      <button class="filter-btn" data-filter="low" data-type="severity" onclick="filterExplore('low', this)">Low</button>
    </div>
    <div class="explore-insights" id="explore-insights">
      ${ranked.map((p, i) => renderExploreRow(p, i)).join('')}
    </div>
    ${ranked.length === 0 ? '<p class="empty-state">No insights yet — click ⟳ in the top bar to run an analysis.</p>' : ''}
  </section>
</main>`;
}

function buildIntentDistributionCard(intentAnalysis) {
  if (!intentAnalysis?.distribution && !intentAnalysis?.queries?.length) return '';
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

function buildIndexingCard(indexingResults) {
  if (!indexingResults) return '';
  const summary = (indexingResults.indexed != null ? indexingResults.indexed + ' indexed' : '') + 
    (indexingResults.notIndexed ? ' · ' + indexingResults.notIndexed + ' not indexed' : '') +
    (indexingResults.errors ? ' · ' + indexingResults.errors + ' errors' : '');

  let summaryGrid = '';
  if (indexingResults.indexed != null) {
    summaryGrid += '<div class="idx-card idx-ok"><span class="idx-value">' + indexingResults.indexed + '</span><span class="idx-label">Indexed</span></div>';
  }
  if (indexingResults.notIndexed != null) {
    summaryGrid += '<div class="idx-card idx-warn"><span class="idx-value">' + indexingResults.notIndexed + '</span><span class="idx-label">Not Indexed</span></div>';
  }
  if (indexingResults.crawled != null) {
    summaryGrid += '<div class="idx-card"><span class="idx-value">' + indexingResults.crawled + '</span><span class="idx-label">Crawled</span></div>';
  }
  if (indexingResults.errors != null) {
    summaryGrid += '<div class="idx-card idx-bad"><span class="idx-value">' + indexingResults.errors + '</span><span class="idx-label">Errors</span></div>';
  }

  let details = '';
  if (indexingResults.mobileUsability) {
    details += '<div class="idx-detail-row"><span class="idx-detail-label">📱 Mobile Usability:</span><span class="idx-detail-value">' + (indexingResults.mobileUsability.valid || 0) + ' valid / ' + (indexingResults.mobileUsability.errors || 0) + ' errors</span></div>';
  }
  if (indexingResults.richResults) {
    details += '<div class="idx-detail-row"><span class="idx-detail-label">⭐ Rich Results:</span><span class="idx-detail-value">' + (indexingResults.richResults.valid || 0) + ' valid / ' + (indexingResults.richResults.errors || 0) + ' errors</span></div>';
  }
  if (indexingResults.sitemaps) {
    const sitemapCount = Array.isArray(indexingResults.sitemaps) ? indexingResults.sitemaps.length : (typeof indexingResults.sitemaps === 'number' ? indexingResults.sitemaps : 'Data available');
    details += '<div class="idx-detail-row"><span class="idx-detail-label">🗺️ Sitemaps:</span><span class="idx-detail-value">' + sitemapCount + ' submitted</span></div>';
  }
  if (indexingResults.canonicalIssues) {
    const canCount = typeof indexingResults.canonicalIssues === 'number' ? indexingResults.canonicalIssues : (indexingResults.canonicalIssues.count || 0);
    details += '<div class="idx-detail-row"><span class="idx-detail-label">🔗 Canonical Issues:</span><span class="idx-detail-value" style="color:var(--sev-high)">' + canCount + ' pages</span></div>';
  }

  let pageList = '';
  if (indexingResults.pages?.length) {
    pageList = '<details class="idx-pages-detail"><summary class="subsection-heading" style="cursor:pointer">Page-level indexing status (' + indexingResults.pages.length + ' pages)</summary><div class="idx-pages-grid">' + indexingResults.pages.slice(0, 10).map(p => {
      const path = (p.url || '').replace(/^https?:\/\/[^/]+/, '') || '/';
      const status = p.coverageState || p.indexingState || p.status || 'unknown';
      const color = status === 'Submitted and indexed' || status === 'indexed' ? 'var(--success)' : 'var(--sev-high)';
      return '<div class="idx-page-row"><span class="idx-page-path">' + esc(path) + '</span><span class="idx-page-status" style="color:' + color + '">' + esc(status) + '</span></div>';
    }).join('') + '</div></details>';
  }

  return `<details class="explore-card">
    <summary class="ec-summary">
      <span class="ec-icon">🔍</span>
      <div class="ec-info">
        <span class="ec-title">Indexing & Crawl Status</span>
        <span class="ec-hook">${summary}</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      <div class="indexing-summary-grid">${summaryGrid}</div>
      ${details}
      ${pageList}
      <div class="ec-so-what">
        <span class="ec-sw-icon">💡</span>
        <span>If Google hasn't indexed a page, no one can find it through search — period. It's like having a shop with no door. Fix indexing errors to let people in.</span>
      </div>
    </div>
  </details>`;
}

function buildCompetitorCard(serpAnalysis) {
  if (!serpAnalysis?.competitors?.length) return '';
  const topDomain = serpAnalysis.competitors[0] ? esc(serpAnalysis.competitors[0].domain || '') : '';
  const compCards = serpAnalysis.competitors.slice(0, 10).map((c, i) => {
    let stats = '';
    if (c.overlapCount != null) stats += '<span class="comp-stat">' + c.overlapCount + ' shared keywords</span>';
    if (c.avgPosition != null) stats += '<span class="comp-stat">avg pos ' + c.avgPosition.toFixed(1) + '</span>';
    if (c.frequency != null) stats += '<span class="comp-stat">' + c.frequency + '× seen</span>';
    if (c.threat != null) {
      const threatColor = c.threat === 'high' ? 'var(--sev-critical)' : c.threat === 'medium' ? 'var(--sev-medium)' : 'var(--success)';
      stats += '<span class="comp-stat comp-threat" style="color:' + threatColor + '">' + c.threat + ' threat</span>';
    }
    return '<div class="competitor-card"><span class="comp-rank">#' + (i + 1) + '</span><span class="comp-domain">' + esc(c.domain || c.url || '') + '</span><div class="comp-stats">' + stats + '</div></div>';
  }).join('');

  return `<details class="explore-card">
    <summary class="ec-summary">
      <span class="ec-icon">🏅</span>
      <div class="ec-info">
        <span class="ec-title">Competitor Leaderboard</span>
        <span class="ec-hook">${serpAnalysis.competitors.length} domains competing for your keywords${topDomain ? ' · Top: ' + topDomain : ''}</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      <div class="competitor-grid">${compCards}</div>
      <div class="ec-so-what">
        <span class="ec-sw-icon">💡</span>
        <span>These domains are competing for the same people you want. Study their top-ranking pages — what questions do they answer that you don't? What trust signals do they have that you're missing?</span>
      </div>
    </div>
  </details>`;
}

function buildMismatchCard(mismatches) {
  if (mismatches.length === 0) return '';
  const mmCards = mismatches.map(m => {
    let impact = '';
    if (m.impressions) impact = '<span class="mm-impact">' + m.impressions.toLocaleString() + ' people search this way</span>';
    return '<div class="mismatch-card"><div class="mm-header"><span class="mm-query">"' + esc(m.query) + '"</span><span class="mm-type mm-type-' + (m.intent || '').toLowerCase() + '">' + esc(m.intent || '') + '</span></div><div class="mm-explanation">' + esc(m.explanation || '') + '</div><div class="mm-fix"><span class="mm-fix-icon">🛠️</span><span>' + esc(m.fix || '') + '</span></div>' + impact + '</div>';
  }).join('');

  return `<details class="explore-card">
    <summary class="ec-summary">
      <span class="ec-icon">⚠️</span>
      <div class="ec-info">
        <span class="ec-title">Journey-Stage Mismatches</span>
        <span class="ec-hook">${mismatches.length} pages where your content doesn't match what the user actually wants</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      <p class="section-desc">When someone searches with buying intent but lands on an informational page (or vice versa), they bounce. These mismatches are your highest-ROI fixes.</p>
      <div class="mismatch-list">${mmCards}</div>
      <div class="ec-so-what">
        <span class="ec-sw-icon">💡</span>
        <span>Each mismatch is a broken promise. The searcher expected X, you delivered Y. Aligning content to intent is the single highest-ROI SEO activity.</span>
      </div>
    </div>
  </details>`;
}

function buildVitalsCard(pageSpeed) {
  if (!pageSpeed?.pages?.length) {
    return `<details class="explore-card">
      <summary class="ec-summary">
        <span class="ec-icon">⚡</span>
        <div class="ec-info">
          <span class="ec-title">Core Web Vitals</span>
          <span class="ec-hook">Awaiting first analysis run</span>
        </div>
        <span class="ec-chevron">▸</span>
      </summary>
      <div class="ec-body">
        <div class="empty-state-card">
          <div class="empty-state-icon">⚡</div>
          <h3 class="empty-state-title">Page Speed & Core Web Vitals</h3>
          <p class="empty-state-desc">After the next analysis run, this section will show your Lighthouse performance scores, LCP, INP, CLS metrics per page, and the top fixable speed issues across your site.</p>
          <p class="empty-state-hint">Google uses CWV as a ranking signal — slow pages get penalized in search results.</p>
        </div>
      </div>
    </details>`;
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

function buildBriefsCard(contentBriefs) {
  if (!contentBriefs?.briefs?.length) return `<details class="explore-card">
    <summary class="ec-summary">
      <span class="ec-icon">📝</span>
      <div class="ec-info">
        <span class="ec-title">Content Briefs</span>
        <span class="ec-hook">Awaiting first analysis run</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      <div class="empty-state-card">
        <div class="empty-state-icon">📝</div>
        <h3 class="empty-state-title">Content Briefs & Opportunities</h3>
        <p class="empty-state-desc">After the next analysis, this section will present ready-to-write article blueprints — complete with titles, outlines, word count targets, and keyword clusters — for topics your audience searches but you haven't covered yet.</p>
        <p class="empty-state-hint">Each brief is a gap where your competitors are capturing traffic by default. Start with the highest-potential one.</p>
      </div>
    </div>
  </details>`;

  const briefCards = contentBriefs.briefs.slice(0, 6).map(brief => {
    const displayTitle = (brief.titles && brief.titles[0]) || brief.title || brief.primaryKeyword || 'Untitled';
    const intentType = brief.intent?.type || brief.searchIntent || '';
    const traffic = brief.trafficPotential || brief.estimatedTraffic;
    const wordCount = typeof brief.wordCountTarget === 'object' ? brief.wordCountTarget?.target : (brief.wordCountTarget || brief.recommendedWordCount);
    let outline = '';
    if (brief.outline?.length) {
      outline = '<div class="cb-outline"><strong>Outline:</strong><ol class="cb-outline-list">' + brief.outline.slice(0, 4).map(h => '<li>' + esc(h.heading || h) + '</li>').join('') + (brief.outline.length > 4 ? '<li class="cb-more">+' + (brief.outline.length - 4) + ' more sections</li>' : '') + '</ol></div>';
    }
    let related = '';
    if (brief.relatedKeywords?.length) {
      related = '<div class="cb-related">Related: ' + brief.relatedKeywords.slice(0, 4).map(k => '<span class="cb-kw-chip">' + esc(k) + '</span>').join('') + '</div>';
    }
    return '<div class="cb-card"><div class="cb-header"><span class="cb-title">' + esc(displayTitle) + '</span>' + (intentType ? '<span class="cb-intent cb-intent-' + intentType.toLowerCase() + '">' + esc(intentType) + '</span>' : '') + '</div>' + (brief.primaryKeyword ? '<div class="cb-keyword">🎯 "' + esc(brief.primaryKeyword) + '"</div>' : '') + '<div class="cb-meta">' + (traffic ? '<span class="cb-traffic">~' + Math.round(traffic).toLocaleString() + ' visits/mo</span>' : '') + (wordCount ? '<span class="cb-length">' + wordCount.toLocaleString() + ' words</span>' : '') + (brief.competitionLevel ? '<span class="cb-comp">' + esc(brief.competitionLevel) + ' competition</span>' : '') + '</div>' + outline + related + '</div>';
  }).join('');

  return `<details class="explore-card">
    <summary class="ec-summary">
      <span class="ec-icon">📝</span>
      <div class="ec-info">
        <span class="ec-title">Content Briefs</span>
        <span class="ec-hook">${contentBriefs.briefs.length} content opportunities${contentBriefs.summary?.estimatedTotalTrafficPotential ? ' · ~' + Math.round(contentBriefs.summary.estimatedTotalTrafficPotential).toLocaleString() + ' potential monthly visits' : ''}</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      <p class="section-desc">These are topics your audience searches for but you haven't covered yet. Each brief is a ready-to-write article blueprint.</p>
      <div class="content-briefs-grid">${briefCards}</div>
      <div class="ec-so-what">
        <span class="ec-sw-icon">💡</span>
        <span>Each brief represents people who are searching for answers you could provide — but currently can't find you. Creating this content captures traffic your competitors are getting by default. Start with the highest-traffic-potential brief.</span>
      </div>
    </div>
  </details>`;
}
