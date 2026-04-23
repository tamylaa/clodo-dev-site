/**
 * Card Library — Reusable card-builder functions for cockpit views
 *
 * Any view (Explore, Pulse, Action, etc.) can import cards from here.
 * Each function returns an HTML string for a collapsible `<details>` card.
 *
 * Available cards:
 *   - buildIntentDistributionCard(intentAnalysis)
 *   - buildDeviceBreakdownCard(siteStats, pageData)
 *   - buildIndexingCard(indexingResults)
 *   - buildCompetitorCard(serpAnalysis)
 *   - buildMismatchCard(mismatches)
 *   - buildVitalsCard(pageSpeed)
 *   - buildAuthorityCard(backlinks)
 *   - buildBriefsCard(contentBriefs)
 *
 * Dependencies: esc() from escaping.mjs, formatCTR() from formatters.mjs
 */

import { esc } from '../utils/escaping.mjs';
import { formatCTR } from '../utils/formatters.mjs';

// ═══════════════════════════════════════════════════════════════
// Empty State Component — Consistent empty states across sections
// ═══════════════════════════════════════════════════════════════

/**
 * Builds a consistent empty state card following the spec:
 * - Context-specific icon
 * - 3-line hierarchy: heading (what), body (why), CTA (how)
 * - Actionable guidance for users
 *
 * When ctaAction is null/falsy the CTA renders as a non-interactive
 * "⟳ Updates automatically" badge instead of a button, signalling
 * that no user action is required — the data arrives via scheduled cron.
 */
export function buildEmptyStateCard(config) {
  const { icon, heading, body, ctaText, ctaAction, sectionTitle, sectionIcon, hookText } = config;

  // Scheduled sections: hook says "Updating automatically", not "Setup required"
  const hookLabel = hookText || (ctaAction ? 'Setup required' : 'Updating automatically');

  // CTA: button for user-triggered actions, badge for cron-auto sections
  const ctaHtml = ctaAction
    ? `<button class="empty-state-cta" onclick="${ctaAction}">${ctaText}</button>`
    : `<span class="empty-state-auto-badge">⟳ ${ctaText || 'Updates automatically'}</span>`;

  return `<details class="explore-card" open>
    <summary class="ec-summary">
      <span class="ec-icon">${sectionIcon || icon}</span>
      <div class="ec-info">
        <span class="ec-title">${sectionTitle || heading.split(' ').slice(0, 3).join(' ')}</span>
        <span class="ec-hook">${hookLabel}</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      <div class="empty-state-card">
        <div class="empty-state-icon">${icon}</div>
        <h3 class="empty-state-heading">${heading}</h3>
        <p class="empty-state-body">${body}</p>
        ${ctaHtml}
      </div>
    </div>
  </details>`;
}

// ═══════════════════════════════════════════════════════════════
// Search Intent Distribution
// ═══════════════════════════════════════════════════════════════

export function buildIntentDistributionCard(intentAnalysis) {
  if (!intentAnalysis?.distribution || Object.keys(intentAnalysis.distribution).length === 0) {
    return buildEmptyStateCard({
      icon: '🧭',
      heading: 'Search intent analysis for every keyword',
      body: 'People search with different goals — some want to buy, others want to learn, others want your location. Understanding this drives your content strategy.',
      ctaText: 'Run first analysis →',
      ctaAction: 'triggerContentCrawl()',
      sectionTitle: 'Search Intent Distribution',
      sectionIcon: '🧭',
    });
  }

  // Check if all distribution values are zero (classifier ran but found nothing)
  const totalClassified =
    intentAnalysis.totalClassified ||
    Object.values(intentAnalysis.distribution).reduce(
      (s, v) => s + (typeof v === 'number' ? v : v.count || 0),
      0
    );
  if (totalClassified === 0) {
    return `<details class="explore-card">
      <summary class="ec-summary">
        <span class="ec-icon">🧭</span>
        <div class="ec-info">
          <span class="ec-title">Search Intent Distribution</span>
          <span class="ec-hook">Intent classification will populate on next analysis run</span>
        </div>
        <span class="ec-chevron">▸</span>
      </summary>
      <div class="ec-body">
        <div class="ec-so-what">
          <span class="ec-sw-icon">⏳</span>
          <span>Intent classification needs to run against your search queries. This happens automatically during the next scheduled analysis, or you can trigger a full analysis from your dashboard.</span>
        </div>
      </div>
    </details>`;
  }
  const summary = intentAnalysis.distribution
    ? Object.entries(intentAnalysis.distribution)
        .map(([k, v]) => {
          const count = typeof v === 'number' ? v : v.count || 0;
          return count + ' ' + k;
        })
        .join(', ')
    : 'Understanding why users search for you';
  // Support both .queries (legacy) and .highValueQueries (classifyAllQueries output)
  const allQueries = intentAnalysis.queries || intentAnalysis.highValueQueries || [];
  const highValueQueries =
    intentAnalysis.highValueQueries || allQueries.filter((q) => (q.businessValue || 0) >= 7);
  const highValue = highValueQueries.length;

  let distGrid = '';
  if (intentAnalysis.distribution) {
    distGrid =
      '<div class="intent-dist-grid">' +
      Object.entries(intentAnalysis.distribution)
        .map(([intent, data]) => {
          const count = typeof data === 'number' ? data : data.count || 0;
          const pct = typeof data === 'object' && data.percentage ? data.percentage : 0;
          const colors = {
            informational: 'var(--accent)',
            navigational: 'var(--sev-medium)',
            transactional: 'var(--success)',
            commercial: 'var(--sev-high)',
          };
          const icons = {
            informational: 'ℹ️',
            navigational: '🧭',
            transactional: '💰',
            commercial: '🛒',
          };
          return (
            '<div class="intent-card"><div class="intent-icon">' +
            (icons[intent] || '🔍') +
            '</div><div class="intent-name">' +
            esc(intent) +
            '</div><div class="intent-count">' +
            count +
            ' keyword' +
            (count !== 1 ? 's' : '') +
            (pct ? ' (' + pct.toFixed(0) + '%)' : '') +
            '</div><div class="intent-bar"><div class="intent-bar-fill" style="width:' +
            Math.min(
              100,
              pct ||
                (count /
                  Math.max(
                    1,
                    Object.values(intentAnalysis.distribution).reduce(
                      (s, v) => s + (typeof v === 'number' ? v : v.count || 0),
                      0
                    )
                  )) *
                  100
            ) +
            '%;background:' +
            (colors[intent] || 'var(--text-tertiary)') +
            '"></div></div></div>'
          );
        })
        .join('') +
      '</div>';
  }

  let hvqList = '';
  if (highValue > 0) {
    hvqList =
      '<div class="high-value-queries"><h3 class="subsection-heading">💎 High-Value Keywords <span class="help-text">business value ≥ 7/10</span></h3><div class="hvq-grid">' +
      highValueQueries
        .slice(0, 10)
        .map(
          (q) =>
            '<div class="hvq-card"><span class="hvq-query">"' +
            esc(q.query) +
            '"</span><span class="hvq-intent">' +
            esc(q.intent || '') +
            '</span><span class="hvq-value">' +
            q.businessValue +
            '/10</span>' +
            (q.contentType
              ? '<span class="hvq-content-type">' + esc(q.contentType) + '</span>'
              : '') +
            '</div>'
        )
        .join('') +
      '</div></div>';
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
        <span>Transactional and commercial searches are people ready to act — buy, sign up, contact you. If you're not visible here, competitors close the deal instead. Prioritize these in your content calendar.</span>
      </div>
    </div>
  </details>`;
}

// ═══════════════════════════════════════════════════════════════
// Device Breakdown
// ═══════════════════════════════════════════════════════════════

export function buildDeviceBreakdownCard(siteStats, pageData) {
  if (!siteStats.devices && !pageData?.cards?.length) {
    return '';
  }

  // Normalize devices: handle both array [{device:"DESKTOP",...}] and object {DESKTOP:{...}} formats
  let devicesObj = siteStats.devices;
  if (Array.isArray(devicesObj)) {
    const normalized = {};
    for (const entry of devicesObj) {
      const key = entry.device || entry.name || 'unknown';
      normalized[key] = entry;
    }
    devicesObj = normalized;
  }

  const deviceSummary = devicesObj
    ? Object.entries(devicesObj)
        .map(([dev, data]) => {
          const clicks = typeof data === 'number' ? data : data.clicks || 0;
          const imp = typeof data === 'object' ? data.impressions || 0 : 0;
          // Show impressions when clicks are 0 (site may have visibility but no clicks yet)
          if (clicks > 0) {
            return clicks + ' ' + dev.toLowerCase() + ' visitors';
          }
          if (imp > 0) {
            return imp + ' ' + dev.toLowerCase() + ' searches';
          }
          return dev.toLowerCase();
        })
        .join(' · ')
    : 'See how people access you by device';

  let deviceGrid = '';
  if (devicesObj) {
    deviceGrid =
      '<div class="device-dist-grid">' +
      Object.entries(devicesObj)
        .map(([device, data]) => {
          const clicks = typeof data === 'number' ? data : data.clicks || 0;
          const imp = typeof data === 'object' ? data.impressions || 0 : 0;
          const ctr =
            typeof data === 'object' && data.ctr != null
              ? data.ctr
              : typeof data === 'object' && data.avgCTR != null
                ? data.avgCTR
                : 0;
          const pos =
            typeof data === 'object' && data.position != null
              ? data.position
              : typeof data === 'object' && data.avgPosition != null
                ? data.avgPosition
                : 0;
          const qCount = typeof data === 'object' ? data.queryCount || 0 : 0;
          const icons = {
            MOBILE: '📱',
            DESKTOP: '💻',
            TABLET: '📲',
            mobile: '📱',
            desktop: '💻',
            tablet: '📲',
          };
          return (
            '<div class="device-card"><div class="device-icon">' +
            (icons[device] || '🖥️') +
            '</div><div class="device-name">' +
            esc(device.toLowerCase()) +
            '</div><div class="device-stats">' +
            (clicks > 0 ? '<span>' + clicks.toLocaleString() + ' visitors</span>' : '') +
            (imp > 0 ? '<span>' + imp.toLocaleString() + ' searches</span>' : '') +
            (qCount > 0 ? '<span>' + qCount + ' keywords</span>' : '') +
            (ctr > 0 ? '<span>' + formatCTR(ctr) + ' chose you</span>' : '') +
            (pos > 0 ? '<span>rank #' + pos.toFixed(1) + '</span>' : '') +
            (clicks === 0 && imp === 0 ? '<span class="text-muted">No data yet</span>' : '') +
            '</div></div>'
          );
        })
        .join('') +
      '</div>';
  }

  let pageDetails = '';
  if (pageData?.cards?.length) {
    const paths = pageData.cards
      .slice(0, 8)
      .map((card) => {
        const path = (card.url || '').replace(/^https?:\/\/[^/]+/, '') || '/';
        const devices = card.devices || card.deviceBreakdown || {};
        return (
          '<div class="device-page-row"><span class="dp-path">' +
          esc(path) +
          '</span><div class="dp-devices">' +
          Object.entries(devices)
            .map(([dev, stats]) => {
              const c = typeof stats === 'number' ? stats : stats.clicks || 0;
              return '<span class="dp-chip">' + dev.toLowerCase() + ': ' + c + '</span>';
            })
            .join('') +
          '</div></div>'
        );
      })
      .join('');
    pageDetails =
      '<details class="device-page-details"><summary class="subsection-heading" style="cursor:pointer">Per-page device breakdown (' +
      pageData.cards.length +
      ' pages)</summary><div class="device-pages-grid">' +
      paths +
      '</div></details>';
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
        <span>Mobile visitors have less patience and smaller screens. If your mobile choice rate is lower than desktop, your titles are too long or your pages load too slowly for them.</span>
      </div>
    </div>
  </details>`;
}

// ═══════════════════════════════════════════════════════════════
// Indexing & Crawl Status
// ═══════════════════════════════════════════════════════════════

export function buildIndexingCard(indexingResults) {
  if (!indexingResults) {
    return `<details class="explore-card explore-card--empty">
    <summary class="ec-summary">
      <span class="ec-icon">🔍</span>
      <div class="ec-info">
        <span class="ec-title">Indexing & Crawl Status</span>
        <span class="ec-hook">Not yet analysed — indexing data will appear after the next scheduled analysis</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      <div class="ec-empty-state">
        <p>Indexing & crawl data requires the admin analysis pipeline to run. Once complete, you'll see how many of your pages Google has found, which are missing, and any crawl errors to fix.</p>
        <div class="ec-so-what">
          <span class="ec-sw-icon">💡</span>
          <span>If Google can't find your pages, nobody can find them through search. This section will show you exactly what to fix.</span>
        </div>
      </div>
    </div>
  </details>`;
  }

  // Handle both direct properties and nested summary structure
  const summary = indexingResults.summary || indexingResults;

  const summaryText =
    (summary.indexed != null ? summary.indexed + ' pages found' : '') +
    (summary.notIndexed ? ' · ' + summary.notIndexed + ' pages missing' : '') +
    (summary.errors ? ' · ' + summary.errors + ' errors' : '');

  let summaryGrid = '';
  if (summary.indexed != null) {
    summaryGrid +=
      '<div class="idx-card idx-ok"><span class="idx-value">' +
      summary.indexed +
      '</span><span class="idx-label">Found</span></div>';
  }
  if (summary.notIndexed != null) {
    summaryGrid +=
      '<div class="idx-card idx-warn"><span class="idx-value">' +
      summary.notIndexed +
      '</span><span class="idx-label">Missing</span></div>';
  }
  if (summary.crawled != null) {
    summaryGrid +=
      '<div class="idx-card"><span class="idx-value">' +
      summary.crawled +
      '</span><span class="idx-label">Crawled</span></div>';
  }
  if (summary.errors != null) {
    summaryGrid +=
      '<div class="idx-card idx-bad"><span class="idx-value">' +
      summary.errors +
      '</span><span class="idx-label">Errors</span></div>';
  }

  let details = '';
  if (summary.mobileFriendly != null || summary.mobileIssueCount != null) {
    details +=
      '<div class="idx-detail-row"><span class="idx-detail-label">📱 Mobile Usability:</span><span class="idx-detail-value">' +
      (summary.mobileFriendly || 0) +
      ' valid / ' +
      (summary.mobileIssueCount || 0) +
      ' issues</span></div>';
  }
  if (summary.withRichResults != null) {
    details +=
      '<div class="idx-detail-row"><span class="idx-detail-label">⭐ Rich Results:</span><span class="idx-detail-value">' +
      (summary.withRichResults || 0) +
      ' pages with structured data</span></div>';
  }
  if (summary.sitemaps) {
    const sitemapCount = Array.isArray(summary.sitemaps)
      ? summary.sitemaps.length
      : typeof summary.sitemaps === 'number'
        ? summary.sitemaps
        : 'Data available';
    details +=
      '<div class="idx-detail-row"><span class="idx-detail-label">🗺️ Sitemaps:</span><span class="idx-detail-value">' +
      sitemapCount +
      ' submitted</span></div>';
  }
  if (summary.canonicalIssues) {
    const canCount =
      typeof summary.canonicalIssues === 'number'
        ? summary.canonicalIssues
        : summary.canonicalIssues.count || 0;
    details +=
      '<div class="idx-detail-row"><span class="idx-detail-label">🔗 Canonical Issues:</span><span class="idx-detail-value" style="color:var(--sev-high)">' +
      canCount +
      ' pages</span></div>';
  }

  let pageList = '';
  if (indexingResults.results?.length) {
    pageList =
      '<details class="idx-pages-detail"><summary class="subsection-heading" style="cursor:pointer">Page-level indexing status (' +
      indexingResults.results.length +
      ' pages)</summary><div class="idx-pages-grid">' +
      indexingResults.results
        .slice(0, 10)
        .map((p) => {
          const path = (p.url || '').replace(/^https?:\/\/[^/]+/, '') || '/';
          const status = p.indexingState || p.coverageState || p.verdict || p.status || 'unknown';
          const color =
            status === 'Submitted and indexed' || status === 'indexed' || status === 'PASS'
              ? 'var(--success)'
              : status === 'FAIL'
                ? 'var(--sev-high)'
                : 'var(--text-muted)';
          return (
            '<div class="idx-page-row"><span class="idx-page-path">' +
            esc(path) +
            '</span><span class="idx-page-status" style="color:' +
            color +
            '">' +
            esc(status) +
            '</span></div>'
          );
        })
        .join('') +
      '</div></details>';
  }

  return `<details class="explore-card">
    <summary class="ec-summary">
      <span class="ec-icon">🔍</span>
      <div class="ec-info">
        <span class="ec-title">Indexing & Crawl Status</span>
        <span class="ec-hook">${summaryText}</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      <div class="indexing-summary-grid">${summaryGrid}</div>
      ${details}
      ${pageList}
      <div class="ec-so-what">
        <span class="ec-sw-icon">💡</span>
        <span>If Google hasn't found a page, no one can find it through search — period. It's like having a shop with no door. Fix indexing errors to let people in.</span>
      </div>
    </div>
  </details>`;
}

// ═══════════════════════════════════════════════════════════════
// Competitor Leaderboard
// ═══════════════════════════════════════════════════════════════

export function buildCompetitorCard(serpAnalysis) {
  if (!serpAnalysis?.competitors?.length) {
    return `<details class="explore-card explore-card--empty">
    <summary class="ec-summary">
      <span class="ec-icon">🏅</span>
      <div class="ec-info">
        <span class="ec-title">Competitor Leaderboard</span>
        <span class="ec-hook">Not yet analysed — competitor data will appear after the next scheduled analysis</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      <div class="ec-empty-state">
        <p>Competitor intelligence requires SERP analysis data from the admin pipeline. Once enabled, you'll see which domains are competing for your keywords and how they rank.</p>
        <div class="ec-so-what">
          <span class="ec-sw-icon">💡</span>
          <span>Knowing who else appears for your keywords helps you understand the competitive landscape and find gaps to exploit.</span>
        </div>
      </div>
    </div>
  </details>`;
  }
  const topDomain = serpAnalysis.competitors[0]
    ? esc(serpAnalysis.competitors[0].domain || '')
    : '';
  const compCards = serpAnalysis.competitors
    .slice(0, 10)
    .map((c, i) => {
      let stats = '';
      if (c.overlapCount != null) {
        stats += '<span class="comp-stat">' + c.overlapCount + ' shared searches</span>';
      }
      if (c.avgPosition != null) {
        stats += '<span class="comp-stat">avg rank #' + c.avgPosition.toFixed(1) + '</span>';
      }
      if (c.frequency != null) {
        stats += '<span class="comp-stat">' + c.frequency + '× seen</span>';
      }
      if (c.threat != null) {
        const threatColor =
          c.threat === 'high'
            ? 'var(--sev-critical)'
            : c.threat === 'medium'
              ? 'var(--sev-medium)'
              : 'var(--success)';
        stats +=
          '<span class="comp-stat comp-threat" style="color:' +
          threatColor +
          '">' +
          c.threat +
          ' threat</span>';
      }
      return (
        '<div class="competitor-card"><span class="comp-rank">#' +
        (i + 1) +
        '</span><span class="comp-domain">' +
        esc(c.domain || c.url || '') +
        '</span><div class="comp-stats">' +
        stats +
        '</div></div>'
      );
    })
    .join('');

  return `<details class="explore-card">
    <summary class="ec-summary">
      <span class="ec-icon">🏅</span>
      <div class="ec-info">
        <span class="ec-title">Competitor Leaderboard</span>
        <span class="ec-hook">${serpAnalysis.competitors.length} domains competing for your visitors${topDomain ? ' · Top: ' + topDomain : ''}</span>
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

// ═══════════════════════════════════════════════════════════════
// Journey-Stage Mismatches
// ═══════════════════════════════════════════════════════════════

export function buildMismatchCard(mismatches) {
  if (!Array.isArray(mismatches) || mismatches.length === 0) {
    return '';
  }
  const mmCards = mismatches
    .map((m) => {
      let impact = '';
      if (m.impressions) {
        impact =
          '<span class="mm-impact">' +
          m.impressions.toLocaleString() +
          ' people search this way</span>';
      }
      return (
        '<div class="mismatch-card"><div class="mm-header"><span class="mm-query">"' +
        esc(m.query) +
        '"</span><span class="mm-type mm-type-' +
        (m.intent || '').toLowerCase() +
        '">' +
        esc(m.intent || '') +
        '</span></div><div class="mm-explanation">' +
        esc(m.explanation || '') +
        '</div><div class="mm-fix"><span class="mm-fix-icon">🛠️</span><span>' +
        esc(m.fix || '') +
        '</span></div>' +
        impact +
        '</div>'
      );
    })
    .join('');

  return `<details class="explore-card">
    <summary class="ec-summary">
      <span class="ec-icon">⚠️</span>
      <div class="ec-info">
        <span class="ec-title">Journey-Stage Mismatches</span>
        <span class="ec-hook">${mismatches.length} pages where your content doesn't match what people actually want</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      <p class="section-desc">When someone searches with buying intent but lands on an informational page (or vice versa), they bounce. These mismatches are your highest-ROI fixes.</p>
      <div class="mismatch-list">${mmCards}</div>
      <div class="ec-so-what">
        <span class="ec-sw-icon">💡</span>
        <span>Each mismatch is a broken promise. People expected X, you delivered Y. Aligning content to intent is the single highest-ROI SEO activity.</span>
      </div>
    </div>
  </details>`;
}

// ═══════════════════════════════════════════════════════════════
// Core Web Vitals & Page Speed
// ═══════════════════════════════════════════════════════════════

export function buildVitalsCard(pageSpeed, systemStatus) {
  // If we have PageSpeed data with API errors, show error state
  if (pageSpeed?.apiError) {
    return buildEmptyStateCard({
      icon: '⚡',
      heading: 'PageSpeed API temporarily unavailable',
      body: "Google's PageSpeed Insights API is currently rate limiting requests. Core Web Vitals data will be available once the API quota resets. This usually resolves within a few hours.",
      ctaText: 'Retest Now',
      ctaAction: 'retestPageSpeed()',
      sectionTitle: 'Core Web Vitals',
      sectionIcon: '⚡',
    });
  }

  // Normalize flat enrichment object (from admin/enrich or OAuth) into pages[] format
  if (pageSpeed && !pageSpeed.pages?.length && pageSpeed.scores) {
    pageSpeed = {
      auditedAt: pageSpeed.timestamp,
      strategy: pageSpeed.strategy || 'mobile',
      pages: [
        {
          url: pageSpeed.url,
          performanceScore: pageSpeed.scores.performance,
          cwv: {
            lcp: {
              value: pageSpeed.cwv?.lcp,
              rating:
                (pageSpeed.cwv?.lcp || 0) < 2500
                  ? 'good'
                  : (pageSpeed.cwv?.lcp || 0) < 4000
                    ? 'needs-improvement'
                    : 'poor',
            },
            inp: {
              value: pageSpeed.cwv?.fid,
              rating:
                (pageSpeed.cwv?.fid || 0) < 200
                  ? 'good'
                  : (pageSpeed.cwv?.fid || 0) < 500
                    ? 'needs-improvement'
                    : 'poor',
            },
            cls: {
              value: pageSpeed.cwv?.cls || 0,
              rating:
                (pageSpeed.cwv?.cls || 0) < 0.1
                  ? 'good'
                  : (pageSpeed.cwv?.cls || 0) < 0.25
                    ? 'needs-improvement'
                    : 'poor',
            },
          },
        },
      ],
      summary: {
        avgPerformanceScore: pageSpeed.scores.performance,
        cwvFailing: pageSpeed.scores.performance < 50 ? 1 : 0,
      },
    };
  }

  if (!pageSpeed?.pages?.length) {
    const hasRunAnalytics = systemStatus?.hasRunAnalytics || false;

    if (!hasRunAnalytics) {
      return buildEmptyStateCard({
        icon: '⚡',
        heading: 'Page speed scores are on their way',
        body: 'Core Web Vitals are measured automatically once Search Console data lands. Your first results will appear after the next scheduled analysis — usually within 24 hours of connecting GSC.',
        ctaText: 'First results arriving within 24 hours',
        ctaAction: null,
        sectionTitle: 'Core Web Vitals',
        sectionIcon: '⚡',
      });
    }

    return buildEmptyStateCard({
      icon: '⚡',
      heading: 'Page speed scores for every page on your site',
      body: 'Google uses speed as a ranking signal — slow pages lose ground to faster competitors. Scores update automatically each day, or click to run a fresh test now.',
      ctaText: 'Run Speed Test →',
      ctaAction: 'retestPageSpeed()',
      sectionTitle: 'Core Web Vitals',
      sectionIcon: '⚡',
    });
  }

  // Timestamp display
  const auditedAt = pageSpeed.auditedAt ? new Date(pageSpeed.auditedAt) : null;
  let freshness = '';
  if (auditedAt) {
    const mins = Math.floor((Date.now() - auditedAt.getTime()) / 60000);
    if (mins < 2) {
      freshness = 'just now';
    } else if (mins < 60) {
      freshness = mins + 'm ago';
    } else if (mins < 1440) {
      freshness = Math.floor(mins / 60) + 'h ago';
    } else {
      freshness = Math.floor(mins / 1440) + 'd ago';
    }
  }

  const pageCards = pageSpeed.pages
    .slice(0, 8)
    .map((p) => {
      const path = p.url
        ? (() => {
            try {
              return new URL(p.url).pathname;
            } catch {
              return p.url;
            }
          })()
        : '?';
      const score = p.performanceScore != null ? Math.round(p.performanceScore) : '?';
      const cwv = p.cwv || {};
      const scoreColor =
        score >= 90 ? 'var(--success)' : score >= 50 ? 'var(--sev-medium)' : 'var(--sev-critical)';
      let metrics = '';
      if (cwv.lcp?.value != null) {
        metrics +=
          '<span class="cwv-metric cwv-' +
          (cwv.lcp.rating || 'unknown') +
          '">LCP ' +
          (cwv.lcp.value / 1000).toFixed(2) +
          's</span>';
      }
      if (cwv.inp?.value != null) {
        metrics +=
          '<span class="cwv-metric cwv-' +
          (cwv.inp.rating || 'unknown') +
          '">INP ' +
          Math.round(cwv.inp.value) +
          'ms</span>';
      }
      if (cwv.cls?.value != null) {
        metrics +=
          '<span class="cwv-metric cwv-' +
          (cwv.cls.rating || 'unknown') +
          '">CLS ' +
          cwv.cls.value.toFixed(3) +
          '</span>';
      }
      if (cwv.fcp?.value != null) {
        metrics += '<span class="cwv-metric">FCP ' + (cwv.fcp.value / 1000).toFixed(2) + 's</span>';
      }
      return (
        '<div class="cwv-page-card"><div class="cwv-page-header"><span class="cwv-page-path">' +
        esc(path) +
        '</span><span class="cwv-page-score" style="color:' +
        scoreColor +
        '">' +
        score +
        '/100</span></div><div class="cwv-metrics">' +
        metrics +
        '</div></div>'
      );
    })
    .join('');

  let issues = '';
  if (pageSpeed.summary?.topIssues?.length) {
    issues =
      '<div class="cwv-opportunities"><h3 class="subsection-heading" style="margin-top:var(--space-lg)">🔧 Top Fixable Issues</h3><div class="cwv-opp-list">' +
      pageSpeed.summary.topIssues
        .slice(0, 6)
        .map((issue) => {
          let row =
            '<div class="cwv-opp-row"><span class="cwv-opp-title">' + esc(issue.title) + '</span>';
          if (issue.count) {
            row += '<span class="cwv-opp-pages">' + issue.count + ' pages</span>';
          }
          if (issue.severity) {
            row += '<span class="cwv-opp-savings">' + issue.severity + '</span>';
          }
          return row + '</div>';
        })
        .join('') +
      '</div></div>';
  }

  const strategy = pageSpeed.strategy || 'mobile';

  return `<details class="explore-card" open>
    <summary class="ec-summary">
      <span class="ec-icon">⚡</span>
      <div class="ec-info">
        <span class="ec-title">Core Web Vitals</span>
        <span class="ec-hook">${pageSpeed.pages.length} pages tested${pageSpeed.summary?.avgPerformanceScore != null ? ' · Avg ' + Math.round(pageSpeed.summary.avgPerformanceScore) + '/100' : ''}${pageSpeed.summary?.cwvFailing ? ' · ' + pageSpeed.summary.cwvFailing + ' need work' : ''}${freshness ? ' · <span class="cwv-freshness">' + freshness + '</span>' : ''}</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      <!-- Controls toolbar -->
      <div class="cwv-toolbar">
        <div class="cwv-toolbar-left">
          <div class="cwv-strategy-toggle">
            <button class="cwv-strat-btn ${strategy === 'mobile' ? 'active' : ''}" onclick="retestPageSpeed('mobile')" title="Test mobile performance">📱 Mobile</button>
            <button class="cwv-strat-btn ${strategy === 'desktop' ? 'active' : ''}" onclick="retestPageSpeed('desktop')" title="Test desktop performance">🖥 Desktop</button>
          </div>
          <button class="cwv-retest-btn" onclick="retestPageSpeed()" id="cwv-retest-btn" title="Re-run speed test on current pages">⟳ Retest</button>
          <button class="cwv-trend-btn" onclick="loadPageSpeedTrends()" id="cwv-trend-btn" title="Show score trends over time">📈 Trends</button>
        </div>
        <div class="cwv-toolbar-right">
          <form class="cwv-url-form" onsubmit="testCustomUrl(event)">
            <input type="url" class="cwv-url-input" id="cwv-url-input" placeholder="https://example.com/page" title="Test a specific URL" />
            <button type="submit" class="cwv-url-go" title="Test this URL">Test →</button>
          </form>
        </div>
      </div>

      <!-- Trend chart area (hidden until loaded) -->
      <div id="cwv-trend-area" class="cwv-trend-area" style="display:none"></div>

      <!-- Page score cards -->
      <div class="cwv-summary-grid" id="cwv-results-grid">${pageCards}</div>
      ${issues}
      <div class="ec-so-what">
        <span class="ec-sw-icon">💡</span>
        <span>Google uses Core Web Vitals as a ranking signal. Pages scoring below 50 are actively penalized in search results. Fast, smooth pages earn higher positions AND more engagement — people don't wait for slow sites.</span>
      </div>
    </div>
  </details>`;
}

// ═══════════════════════════════════════════════════════════════
// Domain Authority & Backlinks
// ═══════════════════════════════════════════════════════════════

/**
 * Convert raw signal names to human-readable descriptions
 */
function getSignalLabel(signalName, description) {
  const labelMap = {
    weak_top3: 'Only {{count}} searches ranking in top 3 positions',
    moderate_top3: '{{count}} searches in top 3 positions',
    strong_top3: '{{count}} searches competing well in top 3',
    strong_page1: '{{percent}}% of searches on page 1 (industry avg: 45%)',
    moderate_page1: '{{percent}}% of searches on page 1 (industry avg: 45%)',
    weak_page1: 'Limited page 1 coverage — only {{percent}}% ranking on page 1',
    competitive_rankings: 'Competing for {{count}} competitive short-tail searches',
    long_tail_focus:
      '{{percent}}% of searches are long-tail (3+ words) — limited competitive reach',
    high_impressions: 'Strong index coverage with {{value}} total searches',
    moderate_impressions: 'Moderate reach with {{value}} total searches',
    low_impressions: 'Limited index coverage — under {{value}} total searches',
    broad_content: '{{count}} pages actively receiving organic visitors',
    moderate_content: '{{count}} pages receiving organic visitors',
    thin_content: 'Thin content base — only {{count}} pages generating visitors',
  };

  if (!description) {
    return signalName;
  }

  const label = labelMap[signalName];
  if (!label) {
    return description;
  }

  // Extract numeric values from description
  let result = label;
  const matches = description.match(/\d+/g);
  if (matches) {
    if (description.includes('%')) {
      result = result.replace('{{percent}}', matches[0]);
      result = result.replace('{{count}}', matches[0]);
    } else if (description.includes('M')) {
      result = result.replace('{{value}}', matches[0] + 'M');
    } else if (description.includes('K')) {
      result = result.replace('{{value}}', matches[0] + 'K');
    } else {
      result = result.replace('{{count}}', matches[0]);
      result = result.replace('{{value}}', matches[0]);
    }
  }

  return result;
}

/**
 * Generate site-specific backlink recommendations based on domain
 */
function getSiteSpecificRecommendations(signals, authority, domain, queries) {
  const recs = [];

  // Extract topic from domain
  const topic = domain.split('.')[0];
  const topicKeywords = {
    clodo: 'developer communities, DevOps platforms, and open-source projects',
    cloudflare: 'edge computing, CDN services, security solutions, and developer tools',
    stripe: 'fintech partnerships, payment solutions, and e-commerce platforms',
    vercel: 'frontend frameworks, JAMstack community, and developer tooling',
    github: 'open source communities, code hosting, and developer documentation',
  };

  const targetTopic = topicKeywords[topic] || 'industry-specific and niche community sites';

  if (authority === 'low') {
    recs.push(
      `Target backlinks from ${targetTopic} — sites already linking to competitors in your space.`,
      'Create original research or benchmarks that other sites will cite naturally.',
      'Prioritize backlinks from platforms where your audience actively participates (forums, GitHub, Stack Overflow).',
      'Aim for 2-3 new referring domains per month from sites with relevant topical authority.'
    );
  } else if (authority === 'medium') {
    recs.push(
      `Increase authority by targeting ${targetTopic}.`,
      'Your highest-impact opportunity: Get featured in partner directories or official documentation of complementary platforms.',
      'Pursue digital PR and thought leadership coverage in industry publications.',
      'Focus link-building on your 4-10 ranking searches — strategic backlinks will push these into top 3.'
    );
  } else {
    recs.push(
      `Your domain authority is strong. Maintain it by sponsoring or contributing to ${targetTopic}.`,
      'Continue strategic link-building for emerging competitive searches.',
      'Focus on topical authority by building authority within your specific niche.'
    );
  }

  // Add authority bottleneck recommendation if relevant
  const authorityBottlenecks = queries.filter(
    (q) =>
      q.position >= 4 &&
      q.position <= 10 &&
      (q.impressions || 0) >= 500 &&
      (q.query.split(/\s+/).length || 0) <= 3
  );

  if (authorityBottlenecks.length > 0) {
    const topBottleneck = authorityBottlenecks.sort(
      (a, b) => (b.impressions || 0) - (a.impressions || 0)
    )[0];
    recs.push(
      `Authority bottleneck: "${topBottleneck.query}" (${topBottleneck.impressions} searches at position ${Math.round(topBottleneck.position || 0)}) ` +
        `needs backlinks to break top 3. This single search could unlock significant visitors.`
    );
  }

  return recs.slice(0, 4);
}

/**
 * Render a small sparkline showing backlink trend over the last 90 days
 */
function renderBacklinkSparkline(backlinkTrends) {
  if (!backlinkTrends?.dataPoints?.length) {
    return '';
  }

  const data = backlinkTrends.dataPoints;
  if (data.length < 2) {
    return '';
  }

  // Get last 30 days for the sparkline
  const recentData = data.slice(-30);
  const values = recentData.map((d) => d.referringDomains || 0);

  if (values.length < 2) {
    return '';
  }

  // Calculate dimensions
  const width = 120;
  const height = 24;
  const padding = 2;

  // Scale values to fit in the chart
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;

  // Create SVG path
  const points = values.map((value, index) => {
    const x = padding + (index / (values.length - 1)) * (width - 2 * padding);
    const y = height - padding - ((value - min) / range) * (height - 2 * padding);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });

  const pathData = points.join(' ');

  // Calculate trend
  const first = values[0];
  const last = values[values.length - 1];
  const change = last - first;
  const changePercent = first > 0 ? (change / first) * 100 : 0;

  let trendColor = 'var(--text-tertiary)';
  let trendSymbol = '→';
  if (change > 0) {
    trendColor = 'var(--success)';
    trendSymbol = '↗';
  } else if (change < 0) {
    trendColor = 'var(--sev-medium)';
    trendSymbol = '↘';
  }

  return `
    <div class="backlink-sparkline-container">
      <div class="backlink-sparkline-label">90d trend</div>
      <svg class="backlink-sparkline" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
        <polyline points="${pathData}" fill="none" stroke="${trendColor}" stroke-width="1.5" stroke-linecap="round"/>
      </svg>
      <div class="backlink-sparkline-stats">
        <span class="backlink-current">${last}</span>
        <span class="backlink-trend" style="color:${trendColor}">${trendSymbol} ${change >= 0 ? '+' : ''}${change}</span>
      </div>
    </div>
  `;
}

export function buildAuthorityCard(
  backlinks,
  siteDomain = 'your domain',
  queries = [],
  backlinkTrends = null
) {
  if (!backlinks) {
    return buildEmptyStateCard({
      icon: '🔗',
      heading: 'Domain Authority Analysis',
      body: 'Connect your backlink data to see domain authority scores, identify authority bottlenecks, and get personalized backlink strategies.',
      ctaText: 'Connect Backlink API',
      ctaAction: 'connectBacklinkAPI()',
      sectionTitle: 'Domain Authority',
      sectionIcon: '🔗',
    });
  }

  // Get site-specific recommendations
  const recommendations = backlinks.recommendations?.length
    ? backlinks.recommendations
    : getSiteSpecificRecommendations(
        backlinks.signals || [],
        backlinks.estimatedAuthority || 'medium',
        siteDomain,
        queries
      );

  return backlinks
    ? `<details class="explore-card">
    <summary class="ec-summary">
      <span class="ec-icon">🔗</span>
      <div class="ec-info">
        <span class="ec-title">Domain Authority</span>
        <span class="ec-hook">Visibility Authority Score: ${backlinks.authorityScore != null ? Math.round(backlinks.authorityScore) + '/100' : '?'} ${backlinks.mode === 'moz' ? '(Moz DA)' : backlinks.mode === 'ahrefs' ? '(Ahrefs DR)' : '(GSC-based estimate)'}${backlinks.pageBottlenecks?.length ? ' · ' + backlinks.pageBottlenecks.length + ' pages need backlinks' : ''}</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      <div class="authority-overview">
        <div class="authority-score-ring">
          <span class="authority-score-value" style="color:${backlinks.authorityScore >= 60 ? 'var(--success)' : backlinks.authorityScore >= 30 ? 'var(--sev-medium)' : 'var(--sev-critical)'}">${Math.round(backlinks.authorityScore || 0)}</span>
          <span class="authority-score-label">Score</span>
          <span class="authority-score-source">${backlinks.mode === 'moz' ? 'Moz DA' : backlinks.mode === 'ahrefs' ? 'Ahrefs' : 'GSC-based'}</span>
        </div>
        <div class="authority-mode-badge">${backlinks.mode === 'moz' ? '🎯 Moz Data' : backlinks.mode === 'ahrefs' ? '📡 Ahrefs Data' : '📊 Estimated from GSC'}</div>
        ${backlinkTrends?.dataPoints?.length > 1 ? '<div class="authority-sparkline">' + renderBacklinkSparkline(backlinkTrends) + '</div>' : ''}
      </div>
      ${
        backlinks.signals?.length
          ? '<div class="authority-signals"><h3 class="subsection-heading">🔍 Authority Diagnostics</h3><p class="section-desc">What your ranking data reveals about domain authority:</p>' +
            backlinks.signals
              .slice(0, 4)
              .map((sig) => {
                const label = getSignalLabel(
                  sig.signal || sig.name || '',
                  sig.description || sig.value || ''
                );
                return (
                  '<div class="auth-signal-row"><span class="auth-signal-name">' +
                  esc(label) +
                  '</span><span class="auth-signal-interp ' +
                  (sig.impact === 'positive'
                    ? 'auth-positive'
                    : sig.impact === 'negative'
                      ? 'auth-negative'
                      : '') +
                  '">' +
                  (sig.impact === 'positive'
                    ? '✓ Strength'
                    : sig.impact === 'negative'
                      ? '⚠ Weakness'
                      : '→ Neutral') +
                  '</span></div>'
                );
              })
              .join('') +
            '</div>'
          : ''
      }
      ${
        backlinks.pageBottlenecks?.length
          ? '<div class="authority-bottlenecks"><h3 class="subsection-heading" style="margin-top:var(--space-lg)">🚧 Authority Bottlenecks</h3><p class="section-desc">Pages ranking 4-10 for high-volume searches — likely need backlinks, not content changes:</p>' +
            backlinks.pageBottlenecks
              .slice(0, 5)
              .map((pb) => {
                const path = pb.page
                  ? (() => {
                      try {
                        return new URL(pb.page).pathname;
                      } catch {
                        return pb.page;
                      }
                    })()
                  : '?';
                return (
                  '<div class="auth-bn-row"><span class="auth-bn-path">' +
                  esc(path) +
                  '</span><span class="auth-bn-pos">Pos #' +
                  (pb.avgPosition?.toFixed(0) || '?') +
                  '</span><span class="auth-bn-imp">' +
                  (pb.impressions || 0).toLocaleString() +
                  ' imp</span></div>'
                );
              })
              .join('') +
            '</div>'
          : ''
      }
      ${
        recommendations?.length
          ? '<div class="authority-recs"><h3 class="subsection-heading" style="margin-top:var(--space-lg)">🎯 Backlink Strategy for ' +
            esc(siteDomain) +
            '</h3>' +
            recommendations
              .slice(0, 4)
              .map((rec, idx) => {
                const isString = typeof rec === 'string';
                const action = isString ? rec : rec.action || '';
                return (
                  '<div class="auth-rec-row auth-rec-' +
                  (idx === 0 ? 'priority' : 'standard') +
                  '"><span class="auth-rec-num">' +
                  (idx + 1) +
                  '.</span><span class="auth-rec-action">' +
                  esc(action) +
                  '</span></div>'
                );
              })
              .join('') +
            '</div>'
          : ''
      }
      <div class="ec-so-what">
        <span class="ec-sw-icon">💡</span>
        <span><strong>Authority bottleneck?</strong> If a page ranks 4-10 for high-traffic searches but can't break top 3, backlinks are likely the blocker, not content quality. A well-placed backlink or two can unlock rankings. See the Authority Bottlenecks section above for your highest-impact opportunities.</span>
      </div>
    </div>
  </details>`
    : buildEmptyStateCard({
        icon: '🔗',
        heading: 'Domain Authority Analysis',
        body: 'Connect your backlink data to see domain authority scores, identify authority bottlenecks, and get personalized backlink strategies.',
        ctaText: 'Connect Backlink API',
        ctaAction: 'connectBacklinkAPI()',
        sectionTitle: 'Domain Authority',
        sectionIcon: '🔗',
      });
}

// ═══════════════════════════════════════════════════════════════
// Content Briefs (currently used by Action tab)
// ═══════════════════════════════════════════════════════════════

export function buildBriefsCard(contentBriefs) {
  if (!contentBriefs?.briefs?.length) {
    return buildEmptyStateCard({
      icon: '📝',
      heading: 'Content Gap Analysis',
      body: "Discover topics your audience searches for but you haven't covered yet. Get ready-to-write article blueprints with titles, outlines, and keyword strategies.",
      ctaText: 'Run Content Analysis',
      ctaAction: 'runContentAnalysis()',
      sectionTitle: 'Content Briefs',
      sectionIcon: '📝',
    });
  }

  const briefCards = contentBriefs.briefs
    .slice(0, 6)
    .map((brief) => {
      const displayTitle =
        (brief.titles && brief.titles[0]) || brief.title || brief.primaryKeyword || 'Untitled';
      const intentType = brief.intent?.type || brief.searchIntent || '';
      const traffic = brief.trafficPotential || brief.estimatedTraffic;
      const wordCount =
        typeof brief.wordCountTarget === 'object'
          ? brief.wordCountTarget?.target
          : brief.wordCountTarget || brief.recommendedWordCount;
      let outline = '';
      if (brief.outline?.length) {
        outline =
          '<div class="cb-outline"><strong>Outline:</strong><ol class="cb-outline-list">' +
          brief.outline
            .slice(0, 4)
            .map((h) => '<li>' + esc(h.heading || h) + '</li>')
            .join('') +
          (brief.outline.length > 4
            ? '<li class="cb-more">+' + (brief.outline.length - 4) + ' more sections</li>'
            : '') +
          '</ol></div>';
      }
      let related = '';
      if (brief.relatedKeywords?.length) {
        related =
          '<div class="cb-related">Related: ' +
          brief.relatedKeywords
            .slice(0, 4)
            .map((k) => '<span class="cb-kw-chip">' + esc(k) + '</span>')
            .join('') +
          '</div>';
      }
      return (
        '<div class="cb-card"><div class="cb-header"><span class="cb-title">' +
        esc(displayTitle) +
        '</span>' +
        (intentType
          ? '<span class="cb-intent cb-intent-' +
            intentType.toLowerCase() +
            '">' +
            esc(intentType) +
            '</span>'
          : '') +
        '</div>' +
        (brief.primaryKeyword
          ? '<div class="cb-keyword">🎯 "' + esc(brief.primaryKeyword) + '"</div>'
          : '') +
        '<div class="cb-meta">' +
        (traffic
          ? '<span class="cb-traffic">~' +
            Math.round(traffic).toLocaleString() +
            ' visits/mo</span>'
          : '') +
        (wordCount
          ? '<span class="cb-length">' + wordCount.toLocaleString() + ' words</span>'
          : '') +
        (brief.competitionLevel
          ? '<span class="cb-comp">' + esc(brief.competitionLevel) + ' competition</span>'
          : '') +
        '</div>' +
        outline +
        related +
        '</div>'
      );
    })
    .join('');

  return `<details class="explore-card">
    <summary class="ec-summary">
      <span class="ec-icon">📝</span>
      <div class="ec-info">
        <span class="ec-title">Content Briefs</span>
        <span class="ec-hook">${contentBriefs.briefs.length} content opportunities${contentBriefs.summary?.estimatedTotalTrafficPotential ? ' · ~' + Math.round(contentBriefs.summary.estimatedTotalTrafficPotential).toLocaleString() + ' potential monthly visitors' : ''}</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      <p class="section-desc">These are topics people search for but you haven't covered yet. Each brief is a ready-to-write article blueprint.</p>
      <div class="content-briefs-grid">${briefCards}</div>
      <div class="ec-so-what">
        <span class="ec-sw-icon">💡</span>
        <span>Each brief represents people who are searching for answers you could provide — but currently can't find you. Creating this content captures traffic your competitors are getting by default. Start with the highest-traffic-potential brief.</span>
      </div>
    </div>
  </details>`;
}

// ═══════════════════════════════════════════════════════════════
// Platform Analytics Card — Firebase/GA4, Vercel, Netlify data
// The "agentic traffic gap" insight: traffic that GSC never sees
// ═══════════════════════════════════════════════════════════════

/**
 * Builds a card showing analytics from connected platform adapters.
 * Highlights AI-agent traffic — the key gap GSC misses.
 *
 * @param {Object} siteStats — from cockpit-renderer (contains .firebase, .vercel, .netlify)
 * @returns {string} HTML
 */
export function buildPlatformAnalyticsCard(siteStats) {
  const fb = siteStats?.firebase;
  const vc = siteStats?.vercel;
  const nl = siteStats?.netlify;
  const cf = siteStats?.cloudflare;

  if (!fb && !vc && !nl && !cf) {
    return '';
  }

  // Aggregate AI-agent referrals across all connected platforms
  const totalAiReferrals =
    (fb?.aiAgentReferrals || 0) + (vc?.aiAgentReferrals || 0) + (nl?.aiAgentReferrals || 0);
  const allAiSources = [
    ...(fb?.aiAgentSources || []),
    ...(vc?.aiAgentSources || []),
    ...(nl?.aiAgentSources || []),
  ];

  // Build KPI strip
  let kpiStrip = '<div class="platform-kpi-strip">';

  if (fb) {
    kpiStrip += `
      <div class="platform-kpi"><span class="platform-kpi-icon">🔥</span><div class="platform-kpi-num">${_fmtK(fb.sessions)}</div><div class="platform-kpi-label">GA4 Sessions</div></div>
      <div class="platform-kpi"><span class="platform-kpi-icon">👁️</span><div class="platform-kpi-num">${_fmtK(fb.pageviews)}</div><div class="platform-kpi-label">GA4 Pageviews</div></div>`;
    if (fb.conversions > 0) {
      kpiStrip += `<div class="platform-kpi"><span class="platform-kpi-icon">🎯</span><div class="platform-kpi-num">${_fmtK(fb.conversions)}</div><div class="platform-kpi-label">Conversions</div></div>`;
    }
  }
  if (vc) {
    kpiStrip += `
      <div class="platform-kpi"><span class="platform-kpi-icon">▲</span><div class="platform-kpi-num">${_fmtK(vc.visitors)}</div><div class="platform-kpi-label">Vercel Visitors</div></div>
      <div class="platform-kpi"><span class="platform-kpi-icon">👁️</span><div class="platform-kpi-num">${_fmtK(vc.pageviews)}</div><div class="platform-kpi-label">Vercel Pageviews</div></div>`;
  }
  if (nl) {
    kpiStrip += `
      <div class="platform-kpi"><span class="platform-kpi-icon">◆</span><div class="platform-kpi-num">${_fmtK(nl.visitors)}</div><div class="platform-kpi-label">Netlify Visitors</div></div>
      <div class="platform-kpi"><span class="platform-kpi-icon">📊</span><div class="platform-kpi-num">${_fmtBandwidth(nl.bandwidth)}</div><div class="platform-kpi-label">Bandwidth</div></div>`;
  }
  if (cf) {
    kpiStrip += `
      <div class="platform-kpi"><span class="platform-kpi-icon">☁️</span><div class="platform-kpi-num">${_fmtK(cf.visitors)}</div><div class="platform-kpi-label">CF Visitors</div></div>
      <div class="platform-kpi"><span class="platform-kpi-icon">📊</span><div class="platform-kpi-num">${_fmtK(cf.pageviews)}</div><div class="platform-kpi-label">CF Pageviews</div></div>`;
    if (cf.requests) {
      kpiStrip += `<div class="platform-kpi"><span class="platform-kpi-icon">🔄</span><div class="platform-kpi-num">${_fmtK(cf.requests)}</div><div class="platform-kpi-label">CF Requests</div></div>`;
    }
    if (cf.bandwidth) {
      kpiStrip += `<div class="platform-kpi"><span class="platform-kpi-icon">📦</span><div class="platform-kpi-num">${_fmtBandwidth(cf.bandwidth)}</div><div class="platform-kpi-label">CF Bandwidth</div></div>`;
    }
    if (cf.threats) {
      kpiStrip += `<div class="platform-kpi"><span class="platform-kpi-icon">🛡️</span><div class="platform-kpi-num">${_fmtK(cf.threats)}</div><div class="platform-kpi-label">Threats Blocked</div></div>`;
    }
  }

  kpiStrip += '</div>';

  // AI-agent traffic insight (the key differentiator)
  let aiInsightHtml = '';
  if (totalAiReferrals > 0) {
    const topAi = allAiSources
      .sort((a, b) => (b.sessions || b.visitors || 0) - (a.sessions || a.visitors || 0))
      .slice(0, 5);

    const sourceRows = topAi
      .map((s) => {
        const name = esc(s.source || s.referrer || 'unknown');
        const count = s.sessions || s.visitors || 0;
        return `<div class="ai-source-row"><span class="ai-source-name">\ud83e\udd16 ${name}</span><span class="ai-source-count">${_fmtK(count)}</span></div>`;
      })
      .join('');

    aiInsightHtml = `
      <div class="platform-ai-insight">
        <div class="platform-ai-header">
          <span class="platform-ai-badge">\ud83e\udd16 AI-Agent Traffic Detected</span>
          <span class="platform-ai-total">${_fmtK(totalAiReferrals)} sessions from AI agents</span>
        </div>
        <p class="platform-ai-explanation">
          These are visits from ChatGPT, Perplexity, Claude, Copilot and other AI assistants.
          GSC doesn\u2019t track these \u2014 they appear as \u201cdirect\u201d or not at all. This is your <strong>agentic traffic gap</strong>.
        </p>
        ${sourceRows ? '<div class="ai-source-list">' + sourceRows + '</div>' : ''}
      </div>`;
  }

  // Traffic source breakdown bars (if Firebase has source data)
  let sourceBreakdownHtml = '';
  if (fb && (fb.organicTraffic || fb.directTraffic || fb.socialTraffic || fb.aiAgentReferrals)) {
    const total =
      (fb.organicTraffic || 0) +
      (fb.directTraffic || 0) +
      (fb.socialTraffic || 0) +
      (fb.paidTraffic || 0) +
      (fb.referralTraffic || 0) +
      (fb.aiAgentReferrals || 0);
    if (total > 0) {
      const pct = (v) => Math.round((v / total) * 100);
      sourceBreakdownHtml = `
        <div class="platform-source-breakdown">
          <div class="platform-source-title">GA4 Traffic Source Mix</div>
          <div class="platform-source-bars">
            ${fb.organicTraffic ? '<div class="source-bar-item"><span class="source-bar-label">\ud83d\udd0d Organic</span><div class="source-bar-track"><div class="source-bar-fill source-bar-organic" style="width:' + pct(fb.organicTraffic) + '%"></div></div><span class="source-bar-pct">' + pct(fb.organicTraffic) + '%</span></div>' : ''}
            ${fb.directTraffic ? '<div class="source-bar-item"><span class="source-bar-label">\ud83c\udfe0 Direct</span><div class="source-bar-track"><div class="source-bar-fill source-bar-direct" style="width:' + pct(fb.directTraffic) + '%"></div></div><span class="source-bar-pct">' + pct(fb.directTraffic) + '%</span></div>' : ''}
            ${fb.aiAgentReferrals ? '<div class="source-bar-item"><span class="source-bar-label">\ud83e\udd16 AI Agent</span><div class="source-bar-track"><div class="source-bar-fill source-bar-ai" style="width:' + pct(fb.aiAgentReferrals) + '%"></div></div><span class="source-bar-pct">' + pct(fb.aiAgentReferrals) + '%</span></div>' : ''}
            ${fb.socialTraffic ? '<div class="source-bar-item"><span class="source-bar-label">\ud83d\udcf1 Social</span><div class="source-bar-track"><div class="source-bar-fill source-bar-social" style="width:' + pct(fb.socialTraffic) + '%"></div></div><span class="source-bar-pct">' + pct(fb.socialTraffic) + '%</span></div>' : ''}
            ${fb.referralTraffic ? '<div class="source-bar-item"><span class="source-bar-label">\ud83d\udd17 Referral</span><div class="source-bar-track"><div class="source-bar-fill source-bar-referral" style="width:' + pct(fb.referralTraffic) + '%"></div></div><span class="source-bar-pct">' + pct(fb.referralTraffic) + '%</span></div>' : ''}
            ${fb.paidTraffic ? '<div class="source-bar-item"><span class="source-bar-label">\ud83d\udcb0 Paid</span><div class="source-bar-track"><div class="source-bar-fill source-bar-paid" style="width:' + pct(fb.paidTraffic) + '%"></div></div><span class="source-bar-pct">' + pct(fb.paidTraffic) + '%</span></div>' : ''}
          </div>
        </div>`;
    }
  }

  // Vercel Web Vitals
  let vitalsHtml = '';
  if (vc?.webVitals) {
    const wv = vc.webVitals;
    vitalsHtml = `
      <div class="platform-vitals">
        <div class="platform-vitals-title">Vercel Web Vitals (Edge-measured)</div>
        <div class="platform-vitals-grid">
          ${wv.lcp != null ? '<div class="pv-metric"><div class="pv-value">' + Math.round(wv.lcp) + 'ms</div><div class="pv-label">LCP</div></div>' : ''}
          ${wv.cls != null ? '<div class="pv-metric"><div class="pv-value">' + wv.cls.toFixed(3) + '</div><div class="pv-label">CLS</div></div>' : ''}
          ${wv.fid != null ? '<div class="pv-metric"><div class="pv-value">' + Math.round(wv.fid) + 'ms</div><div class="pv-label">FID</div></div>' : ''}
          ${wv.inp != null ? '<div class="pv-metric"><div class="pv-value">' + Math.round(wv.inp) + 'ms</div><div class="pv-label">INP</div></div>' : ''}
        </div>
      </div>`;
  }

  const platformNames = [fb && 'GA4', vc && 'Vercel', nl && 'Netlify', cf && 'Cloudflare']
    .filter(Boolean)
    .join(' + ');
  const soWhat =
    totalAiReferrals > 0
      ? 'Your site received <strong>' +
        _fmtK(totalAiReferrals) +
        ' AI-agent visits</strong> that Google Search Console doesn\u2019t report. This \u201cinvisible traffic\u201d means your real audience is larger than GSC suggests. Monitor this trend \u2014 AI-driven visits are growing across the web.'
      : platformNames +
        ' data gives you a complete traffic picture beyond organic search. As AI assistants start driving traffic, you\u2019ll see those referrals surface here \u2014 giving you visibility GSC can\u2019t provide.';

  return `<details class="explore-card" open>
    <summary class="ec-summary">
      <span class="ec-icon">\ud83d\udcca</span>
      <span class="ec-title">Platform Analytics</span>
      <span class="ec-subtitle">${platformNames}${totalAiReferrals > 0 ? ' \u00b7 ' + _fmtK(totalAiReferrals) + ' AI-agent visits' : ''}</span>
      <span class="ec-chevron">\u25b8</span>
    </summary>
    <div class="ec-body">
      <p class="section-desc">Cross-platform analytics from ${platformNames}. Captures traffic that GSC misses \u2014 including AI-agent visits, direct sessions, and edge-level metrics.</p>
      ${kpiStrip}
      ${aiInsightHtml}
      ${sourceBreakdownHtml}
      ${vitalsHtml}
      <div class="ec-so-what">
        <span class="ec-sw-icon">\ud83d\udca1</span>
        <span>${soWhat}</span>
      </div>
    </div>
  </details>`;
}

// \u2500\u2500 Platform card helpers \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500

function _fmtK(n) {
  if (!n || n === 0) {
    return '0';
  }
  if (n >= 1000000) {
    return (n / 1000000).toFixed(1) + 'M';
  }
  if (n >= 1000) {
    return (n / 1000).toFixed(1) + 'K';
  }
  return String(n);
}

function _fmtBandwidth(bytes) {
  if (!bytes || bytes === 0) {
    return '0 B';
  }
  if (bytes >= 1073741824) {
    return (bytes / 1073741824).toFixed(1) + ' GB';
  }
  if (bytes >= 1048576) {
    return (bytes / 1048576).toFixed(1) + ' MB';
  }
  if (bytes >= 1024) {
    return (bytes / 1024).toFixed(1) + ' KB';
  }
  return bytes + ' B';
}
