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
import {
  formatCTR,
  formatTrendArrow,
  formatTrendWord,
  formatTrendColor,
} from '../utils/formatters.mjs';
import { t } from '../../../i18n/index.mjs';
import { EXPLORE_FIRST_RUN_DEFERRED_GROUPS } from '../../../config/cockpit-first-run.mjs';
import {
  buildEmptyStateCard,
  buildIntentDistributionCard,
  buildDeviceBreakdownCard,
  buildIndexingCard,
  buildCompetitorCard,
  buildMismatchCard,
  buildVitalsCard,
  buildAuthorityCard,
  buildPlatformAnalyticsCard,
} from './card-library.mjs';
import {
  buildInsightsSummaryCard,
  buildCannibalizationCard,
  buildContentDecayCard,
  buildQuickWinsCard,
  buildSearchAppearanceCard,
  buildBrandSplitCard,
  buildLinkProspectsCard,
  buildCrossSignalCard,
  buildEmdRiskCard,
  buildThinContentCard,
  buildDisappearingPagesCard,
  buildSEOExperimentCard,
  buildMigrationTrackerCard,
  buildSemanticCannibalizationCard,
  buildLinkGraphCard,
  buildOwnershipRootCauseCard,
  buildDetectorHealthPanel,
} from './insights-cards.mjs';
import { sectionGate } from '../utils/data-helpers.mjs';

function buildDeferredExploreRoadmapCard(groups) {
  if (!groups.length) {
    return '';
  }

  const moduleCount = groups.reduce((sum, group) => sum + group.sections.length, 0);
  const roadmapTitle = t('explore.firstRun.roadmapTitle');
  const roadmapHook = t('explore.firstRun.roadmapHook', { count: moduleCount });
  const roadmapHeading = t('explore.firstRun.roadmapHeading');
  const roadmapBody = t('explore.firstRun.roadmapBody');
  const roadmapNextStep = t('explore.firstRun.roadmapNextStep');
  const roadmapActionStart = t('explore.firstRun.roadmapActionStart');
  const roadmapActionRefresh = t('explore.firstRun.roadmapActionRefresh');

  return `<details class="explore-card">
    <summary class="ec-summary">
      <span class="ec-icon">🪜</span>
      <div class="ec-info">
        <span class="ec-title">${esc(roadmapTitle)}</span>
        <span class="ec-hook">${esc(roadmapHook)}</span>
      </div>
      <span class="ec-chevron">▸</span>
    </summary>
    <div class="ec-body">
      <div class="empty-state-card">
        <div class="empty-state-icon">🧭</div>
        <h3 class="empty-state-heading">${esc(roadmapHeading)}</h3>
        <p class="empty-state-body">${esc(roadmapBody)}</p>
        <div class="ec-so-what">
          <span class="ec-sw-icon">⏭</span>
          <span>${esc(roadmapNextStep)}</span>
        </div>
        <div class="first-run-roadmap-groups">
          ${groups
      .map(
        (group) => `<div class="ec-so-what">
            <span class="ec-sw-icon">•</span>
            <span><strong>${esc(group.label)}:</strong> ${esc(group.detail)}</span>
          </div>`
      )
      .join('')}
        </div>
        <div class="empty-state-actions">
          <button class="empty-state-cta" onclick="switchView('action')">${esc(roadmapActionStart)}</button>
          <button class="btn-secondary" onclick="triggerRefresh()">${esc(roadmapActionRefresh)}</button>
        </div>
      </div>
    </div>
  </details>`;
}

export function buildExploreView(d) {
  const {
    keywordTrends,
    intentAnalysis,
    siteStats,
    pageData,
    indexingResults,
    serpAnalysis,
    geoOpportunities,
    pageSpeed,
    health,
    kpiTrend,
    wowDeltas,
    sparklineData,
    consolidatedData,
    ownershipTrendline,
  } = d;

  const isFirstVisit = Boolean(d.appState?.isFirstVisit);
  const refreshCtaText = t('common.refreshData');
  const sectionVisible = (sectionName, fallback = true) => {
    const state = d.appState?.sections?.[sectionName];
    return state ? state !== 'hidden' : fallback;
  };
  const buildExploreEmptyCard = (
    sectionTitle,
    sectionIcon,
    heading,
    body,
    ctaText = refreshCtaText,
    ctaAction = 'triggerRefresh()'
  ) =>
    buildEmptyStateCard({
      icon: sectionIcon,
      heading,
      body,
      ctaText,
      ctaAction,
      sectionTitle,
      sectionIcon,
    });

  const hasGeoSignals = Boolean((d.geoData?.rows || []).length || (geoOpportunities || []).length);
  const isFirstRunDeferredSection = (sectionName) => {
    if (!isFirstVisit) {
      return false;
    }

    const state = d.appState?.sections?.[sectionName];
    if (!state || state === 'hidden') {
      return false;
    }

    if (sectionName === 'exploreGeoReach') {
      return !hasGeoSignals;
    }

    return state === 'empty';
  };
  const deferredExploreGroups = EXPLORE_FIRST_RUN_DEFERRED_GROUPS.map((group) => ({
    ...group,
    label: t(`explore.firstRun.group.${group.key}.label`),
    detail: t(`explore.firstRun.group.${group.key}.detail`),
    sections: group.sections.filter((sectionName) => isFirstRunDeferredSection(sectionName)),
  })).filter((group) => group.sections.length > 0);
  const deferredExploreSections = new Set(deferredExploreGroups.flatMap((group) => group.sections));
  const deferFirstRunSection = (sectionName) => deferredExploreSections.has(sectionName);

  const statsBar = sectionVisible('exploreStatsBar', true)
    ? buildStatsBar(siteStats, d.geoData)
    : '';
  const trafficTrend = sectionGate(
    'exploreTrafficTrend',
    d,
    () => buildTrafficTrendSection(kpiTrend, siteStats),
    {
      emptyHtml: buildExploreEmptyCard(
        t('explore.trafficTrend'),
        '📈',
        t('explore.empty.trafficTrendHeading'),
        isFirstVisit
          ? t('explore.empty.trafficTrendBodyFirstVisit')
          : t('explore.empty.trafficTrendBodyReturning')
      ),
    }
  );
  const wowTable = sectionVisible('exploreWoW', true) ? buildWowTable(wowDeltas) : '';
  const healthDiag = sectionVisible('exploreHealthDiagnostic', true)
    ? buildHealthDiagnostic(health)
    : '';
  const keywordTrendCards =
    !sectionVisible(
      'exploreKeywordSparklines',
      Boolean(sparklineData?.sparklines?.length || sparklineData?.keywords?.length)
    ) || deferFirstRunSection('exploreKeywordSparklines')
      ? ''
      : `<details class="explore-card" open>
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
    </details>`;
  const keywordSection =
    deferFirstRunSection('exploreKeywordTable') || !sectionVisible('exploreKeywordTable', true)
      ? ''
      : buildKeywordSection(sparklineData, siteStats, consolidatedData, intentAnalysis);
  const keywordClusters = deferFirstRunSection('exploreTopicClusters')
    ? ''
    : sectionGate(
      'exploreTopicClusters',
      d,
      () =>
        buildKeywordClusterCard(consolidatedData, intentAnalysis) ||
        buildExploreEmptyCard(
          t('explore.keywordTopicClusters'),
          '🧩',
          t('explore.empty.topicClustersSparseHeading'),
          t('explore.empty.topicClustersSparseBody')
        ),
      {
        emptyHtml: buildExploreEmptyCard(
          t('explore.keywordTopicClusters'),
          '🧩',
          t('explore.empty.topicClustersHeading'),
          isFirstVisit
            ? t('explore.empty.topicClustersBodyFirstVisit')
            : t('explore.empty.topicClustersBodyReturning')
        ),
      }
    );
  const pageDashboard =
    deferFirstRunSection('explorePagePerformance') ||
      !sectionVisible('explorePagePerformance', true)
      ? ''
      : buildPageDashboard(pageData, consolidatedData);
  const intentDistribution = deferFirstRunSection('exploreIntentDistribution')
    ? ''
    : sectionGate(
      'exploreIntentDistribution',
      d,
      () => buildIntentDistributionCard(intentAnalysis),
      {
        emptyHtml: buildExploreEmptyCard(
          t('explore.intentDistribution'),
          '🧭',
          t('explore.empty.intentHeading'),
          t('explore.empty.intentBody')
        ),
      }
    );
  const deviceBreakdown = deferFirstRunSection('exploreDeviceBreakdown')
    ? ''
    : sectionGate(
      'exploreDeviceBreakdown',
      d,
      () => buildDeviceBreakdownCard(siteStats, pageData),
      {
        emptyHtml: buildExploreEmptyCard(
          t('explore.deviceBreakdown'),
          '📱',
          t('explore.empty.deviceBreakdownHeading'),
          isFirstVisit
            ? t('explore.empty.deviceBreakdownBodyFirstVisit')
            : t('explore.empty.deviceBreakdownBodyReturning')
        ),
      }
    );
  const indexing = deferFirstRunSection('exploreIndexing')
    ? ''
    : sectionGate('exploreIndexing', d, () => buildIndexingCard(indexingResults), {
      emptyHtml: buildExploreEmptyCard(
        t('explore.indexingStatus'),
        '🕸️',
        t('explore.empty.indexingHeading'),
        t('explore.empty.indexingBody'),
        'First report arriving within 24 hours',
        null
      ),
    });
  const competitors = deferFirstRunSection('exploreCompetitorLeaderboard')
    ? ''
    : sectionGate('exploreCompetitorLeaderboard', d, () => buildCompetitorCard(serpAnalysis), {
      emptyHtml: buildExploreEmptyCard(
        t('explore.competitorLeaderboard'),
        '🥊',
        t('explore.empty.competitorHeading'),
        t('explore.empty.competitorBody'),
        'First report arriving within 24 hours',
        null
      ),
    });
  const mismatched = buildMismatchCard(d.intentAnalysis?.intentMismatches || []);
  const vitals = buildVitalsCard(d.pageSpeed, {
    hasRunAnalytics: Boolean(consolidatedData) && Object.keys(consolidatedData).length > 0,
  });
  const siteDomain = d.meta?.siteDomain || 'your domain';
  const authority = deferFirstRunSection('exploreDomainAuthority')
    ? ''
    : sectionGate(
      'exploreDomainAuthority',
      d,
      () =>
        buildAuthorityCard(
          d.backlinks,
          siteDomain,
          consolidatedData?.gsc?.queries || [],
          d.backlinkTrends
        ),
      {
        emptyHtml: buildExploreEmptyCard(
          t('explore.domainAuthorityBacklinks'),
          '🔗',
          t('explore.empty.authorityHeading'),
          t('explore.empty.authorityBody'),
          t('common.openSettings'),
          "window.location.href='/my/settings'"
        ),
      }
    );
  const platformAnalytics = buildPlatformAnalyticsCard(siteStats);
  const keywordOpportunityMap = sectionGate(
    'exploreKeywordOpportunityMap',
    d,
    () => buildKeywordOpportunityMap(d),
    {
      emptyHtml: buildExploreEmptyCard(
        t('explore.keywordOpportunityMap'),
        '🎯',
        t('explore.empty.keywordOpportunityHeading'),
        isFirstVisit
          ? t('explore.empty.keywordOpportunityBodyFirstVisit')
          : t('explore.empty.keywordOpportunityBodyReturning')
      ),
    }
  );
  const geoReach =
    deferFirstRunSection('exploreGeoReach') || !sectionVisible('exploreGeoReach', true)
      ? ''
      : buildGeoReachSection(d.geoData, geoOpportunities);
  const deferredExploreRoadmap = buildDeferredExploreRoadmapCard(deferredExploreGroups);

  // Insights Engine cards (auto-detected issues + opportunities)
  const insightsOutput = {
    ...(d.insightsEngine || {}),
    authContext: d.authContext || null,
  };
  const insightsList = Array.isArray(insightsOutput.insights) ? insightsOutput.insights : [];
  const insightCardOptions = { authContext: d.authContext || null };
  const insightsSummary = buildInsightsSummaryCard(insightsOutput);
  const cannibalizationCard = buildCannibalizationCard(insightsList);
  const contentDecayCard = buildContentDecayCard(insightsList);
  const quickWinsCard = buildQuickWinsCard(insightsList, insightCardOptions);
  const searchAppearanceCard = buildSearchAppearanceCard(insightsList, insightCardOptions);
  const brandSplitCard = buildBrandSplitCard(insightsList, insightCardOptions);
  const linkProspectsCard = buildLinkProspectsCard(d.linkProspects);
  const crossSignalCard = buildCrossSignalCard(insightsList);
  const emdRiskCard = buildEmdRiskCard(insightsList);
  const thinContentCard = buildThinContentCard(insightsList, insightCardOptions);
  const disappearingPagesCard = buildDisappearingPagesCard(insightsList);
  const seoExperimentCard = buildSEOExperimentCard(insightsList);
  const migrationTrackerCard = buildMigrationTrackerCard(insightsList);
  const semanticCannibalizationCard = buildSemanticCannibalizationCard(insightsList);
  const linkGraphCard = buildLinkGraphCard(insightsList);
  const ownershipRootCauseCard = buildOwnershipRootCauseCard(ownershipTrendline);
  const detectorHealthPanel = buildDetectorHealthPanel(
    insightsOutput.summary,
    insightsOutput.confidenceSummary
  );
  const keywordAreaVisible = Boolean(
    keywordTrendCards || keywordSection || keywordClusters || pageDashboard
  );

  // Build section nav TOC — gives users a jump-link ribbon to navigate the 17+ sections
  const sectionNavItems = [
    ...(statsBar ? [{ id: 'explore-stats', icon: '📊', label: 'Stats' }] : []),
    ...(trafficTrend
      ? [{ id: 'explore-traffic-trend-content', icon: '📈', label: 'Traffic' }]
      : []),
    ...(wowTable ? [{ id: 'explore-wow', icon: '↔', label: 'WoW' }] : []),
    ...(keywordAreaVisible ? [{ id: 'explore-keywords', icon: '🔑', label: 'Keywords' }] : []),
    ...(healthDiag ? [{ id: 'explore-health', icon: '💊', label: 'Health' }] : []),
    ...(intentDistribution ? [{ id: 'explore-intent', icon: '🎯', label: 'Intent' }] : []),
    ...(deviceBreakdown ? [{ id: 'explore-devices', icon: '📱', label: 'Devices' }] : []),
    ...(geoReach ? [{ id: 'explore-geo', icon: '🌍', label: 'Geo' }] : []),
    ...(ownershipRootCauseCard
      ? [{ id: 'explore-ownership-root-cause', icon: '🧭', label: 'Ownership' }]
      : []),
    ...(vitals ? [{ id: 'explore-vitals', icon: '⚡', label: 'Vitals' }] : []),
    ...(insightsList.length > 0
      ? [
        {
          id: 'explore-insights-engine',
          icon: '🔍',
          label: 'Insights (' + insightsList.length + ')',
        },
      ]
      : []),
  ];
  const sectionNav = `<nav class="explore-section-nav explore-section-nav--sticky" aria-label="Jump to section">
    ${sectionNavItems
      .map(
        (s) =>
          `<a href="#${s.id}" class="esn-link" onclick="event.preventDefault();document.getElementById('${s.id}')?.scrollIntoView({behavior:'smooth',block:'start'})">
        <span class="esn-icon">${s.icon}</span><span class="esn-label">${esc(s.label)}</span>
      </a>`
      )
      .join('')}
  </nav>`;

  return `<!-- ═══════════════════════════════════════════════════════════════
     EXPLORE VIEW — Data Laboratory
     Card-based discovery: each section has a hook summary
     that expands to reveal full analysis + "so what" action link
     ═══════════════════════════════════════════════════════════════ -->
<main class="view view-explore" id="view-explore" role="tabpanel" aria-labelledby="tab-explore" aria-hidden="true">
  <div class="view-shell">

  <section class="explore-header">
    <h2>Understand Your Audience</h2>
    <p class="section-desc">Every chart here is a window into how real people search, what they expect, and where you're meeting — or missing — their needs.</p>
  </section>

  <!-- Section Jump-Link Navigation -->
  ${sectionNav}

  <!-- 1. Stats Bar — compact horizontal row -->
  <div id="explore-stats">${statsBar}</div>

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
    ${keywordOpportunityMap}
  </div>

  ${deferredExploreRoadmap}

  <!-- 4. Week-on-Week Comparison — collapsible detailed table -->
  <details class="explore-card" id="explore-wow">
    <summary class="ec-summary">
      <span class="ec-icon">⇔</span>
      <div class="ec-info">
        <span class="ec-title">Week-on-Week Comparison</span>
        <span class="ec-hook">Detailed metric changes vs prior 7-day period</span>
      </div>
      <span class="ec-chevron">▾</span>
    </summary>
    <div class="ec-body">${wowTable}</div>
  </details>

  <!-- 5. Keyword Ranking Trends with Sparklines (open by default — most visual) -->
  <div id="explore-keywords" class="explore-cards">
    ${keywordTrendCards}

    <!-- 6. Full Keyword Ranking Table (collapse by default) -->
    ${keywordSection}

    <!-- 6b. Keyword Topic Clusters -->
    ${keywordClusters}

    <!-- 6c. Page-Level Dashboard -->
    ${pageDashboard}

    <!-- 7. Health Score Diagnostic Panel (collapsed by default) -->
    <div id="explore-health">${healthDiag}</div>

    <!-- 8. Search Intent Distribution (only if data exists) -->
    <div id="explore-intent">${intentDistribution}</div>

    <!-- 9. Device Breakdown -->
    <div id="explore-devices">${deviceBreakdown}</div>

    <!-- 10. Indexing & Crawl Status -->
    ${indexing}

    <!-- 11. Competitor Leaderboard -->
    ${competitors}

    <!-- 12. Geographic Reach -->
    ${geoReach}

    <!-- 12b. Ownership Root-Cause Breakdown -->
    <div id="explore-ownership-root-cause">${ownershipRootCauseCard}</div>

    <!-- 13. Intent Mismatches -->
    ${mismatched}

    <!-- 14. Core Web Vitals & Page Speed (only if data exists) -->
    <div id="explore-vitals">${vitals}</div>

    <!-- 15. Domain Authority & Backlinks -->
    ${authority}

    <!-- 16. Insights Engine — Auto-detected SEO issues & opportunities -->
    ${insightsSummary
      ? `
    <details id="explore-insights-engine" class="explore-card insights-engine-section"${insightsList.filter((i) => i.severity === 'critical' || i.severity === 'high').length > 0 ? ' open' : ''}>
      <summary class="ec-summary">
        <span class="ec-icon">🔍</span>
        <div class="ec-info">
          <span class="ec-title">Insights Engine</span>
          <span class="ec-hook">${insightsList.length} auto-detected insight${insightsList.length !== 1 ? 's' : ''}${insightsList.filter((i) => i.severity === 'critical' || i.severity === 'high').length > 0 ? ' · ' + insightsList.filter((i) => i.severity === 'critical' || i.severity === 'high').length + ' high-priority' : ''}</span>
        </div>
        <span class="ec-chevron">▸</span>
      </summary>
      <div class="ec-body insights-engine-cards">
        ${quickWinsCard}
        ${crossSignalCard}
        ${cannibalizationCard}
        ${contentDecayCard}
        ${emdRiskCard}
        ${thinContentCard}
        ${searchAppearanceCard}
        ${brandSplitCard}
        ${linkProspectsCard}
        ${disappearingPagesCard}
        ${seoExperimentCard}
        ${migrationTrackerCard}
        ${semanticCannibalizationCard}
        ${linkGraphCard}
      </div>
    </details>`
      : ''
    }

    <!-- 17. Platform Analytics (Firebase/GA4, Vercel, Netlify) -->
    ${platformAnalytics}

    <!-- 18. Analysis Module Health (collapsed panel — only visible on partial failures) -->
    ${detectorHealthPanel}

  </div><!-- end explore-cards -->
  </div>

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
      <span class="mtl-item"><span class="mtl-dot" style="background:var(--sev-medium)"></span> Impressions (right axis)</span>
    </div>
  </section>`;
}

function buildGeoReachSection(geoData, geoOpportunities) {
  const rows = geoData?.rows || [];
  const opportunities = geoOpportunities || [];

  if (!rows.length && opportunities.length === 0) {
    return buildEmptyStateCard({
      icon: '🌍',
      heading: t('explore.empty.geoHeading'),
      body: t('explore.empty.geoBody'),
      ctaText: t('common.refreshData'),
      ctaAction: 'triggerRefresh()',
      sectionTitle: t('explore.geoReach'),
      sectionIcon: '🌍',
    });
  }

  return `<details class="explore-card" id="explore-geo">
      <summary class="ec-summary">
        <span class="ec-icon">🌍</span>
        <div class="ec-info">
          <span class="ec-title">${esc(t('explore.geoReach'))}</span>
          <span class="ec-hook">${rows.length} countries${opportunities.length > 0 ? ' · ' + opportunities.length + ' markets with untapped potential' : ''}</span>
        </div>
        <span class="ec-chevron">▸</span>
      </summary>
      <div class="ec-body">
        <div class="geo-table-container" id="explore-geo-table"></div>
        ${opportunities.length > 0 ? `<div class="geo-opportunities"><h3 class="subsection-heading" style="margin-top:var(--space-lg)">🌍 Geographic Opportunities</h3><p class="section-desc">Countries where your CTR is significantly below average.</p><div class="geo-opp-list">${opportunities.map((g) => '<div class="geo-opp-card"><div class="geo-opp-header"><strong>' + esc(g.country) + '</strong><span class="geo-opp-gap" style="color:var(--sev-high)">' + g.gapPercent + '% below avg CTR</span></div><div class="geo-opp-stats"><span>' + g.impressions.toLocaleString() + ' impressions</span><span>' + g.clicks + ' clicks</span><span>' + ((g.ctr || 0) * 100).toFixed(1) + '% CTR (avg: ' + ((g.avgCTR || 0) * 100).toFixed(1) + '%)</span></div><p class="geo-opp-rec">' + esc(g.recommendation) + '</p></div>').join('')}</div></div>` : ''}
        <div class="ec-so-what">
          <span class="ec-sw-icon">💡</span>
          <span>People in these countries are interested in what you offer but your search result is not resonating in their context. Consider localized titles, cultural references, or language-specific landing pages.</span>
        </div>
      </div>
    </details>`;
}

function buildWowTable(wowDeltas) {
  if (!wowDeltas) {
    return '';
  }

  const metrics = [
    {
      label: 'Impressions',
      data: wowDeltas.impressions,
      format: (v) => v?.toLocaleString() || '—',
    },
    { label: 'Clicks', data: wowDeltas.clicks, format: (v) => v?.toLocaleString() || '—' },
    { label: 'CTR', data: wowDeltas.ctr, format: (v) => (v != null ? v.toFixed(2) + '%' : '—') },
    {
      label: 'Position',
      data: wowDeltas.position,
      format: (v) => (v != null ? v.toFixed(1) : '—'),
      lowerBetter: true,
    },
  ];

  const dq = wowDeltas.dataQuality;
  const lagNote =
    dq?.dataLagDays > 3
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
        ${metrics
      .map((m) => {
        const thisWeek = m.format(m.data?.current);
        const lastWeek = m.format(m.data?.previous);
        const delta = m.data?.delta;
        const isPositive = m.lowerBetter ? delta < 0 : delta > 0;
        const color =
          delta == null || Math.abs(delta) < 1
            ? 'var(--text-tertiary)'
            : isPositive
              ? 'var(--success)'
              : 'var(--sev-critical)';
        const arrow = delta == null ? '' : delta > 0 ? '↑' : delta < 0 ? '↓' : '→';
        return `<tr>
            <td class="wow-metric-label">${m.label}</td>
            <td class="wow-metric-value">${thisWeek}</td>
            <td class="wow-metric-value">${lastWeek}</td>
            <td class="wow-metric-delta" style="color:${color}">${arrow} ${delta != null ? Math.abs(delta).toFixed(1) + '%' : '—'}</td>
          </tr>`;
      })
      .join('')}
      </tbody>
    </table>
    ${lagNote}
  </section>`;
}

function buildHealthDiagnostic(health) {
  if (!health?.breakdown?.length) {
    return '';
  }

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
          ${health.score < 50
      ? `<div class="health-path-to-c">
            <strong>What gets you to a C (50+):</strong> ${esc(health.pathToC)}
          </div>`
      : ''
    }
        </div>

        <div class="health-breakdown-detailed">
          ${health.breakdown
      .map((b) => {
        const pct = Math.round((b.score / b.max) * 100);
        const barClass =
          pct < 40 ? 'hb-bar-critical' : pct < 70 ? 'hb-bar-warn' : 'hb-bar-good';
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
      })
      .join('')}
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

  // Early return: no keyword data available
  if (gscQueries.length === 0) {
    return `
    <details class="explore-card">
      <summary class="ec-summary">
        <span class="ec-icon">📈</span>
        <div class="ec-info">
          <span class="ec-title">Keyword Ranking Trends</span>
          <span class="ec-hook">No keyword data available yet</span>
        </div>
        <span class="ec-chevron">▾</span>
      </summary>
      <div class="ec-body">
        <div class="empty-state-card">
          <span class="empty-icon">🔍</span>
          <p>No keyword ranking data has been collected yet.</p>
          <p class="help-text">Keyword data comes from Google Search Console. Connect GSC to see which search terms bring visitors to your site, their ranking positions, and trend directions.</p>
        </div>
      </div>
    </details>`;
  }

  // Build intent lookup from intentAnalysis.intentMap (populated by keyword-intent.mjs)
  const intentMap = intentAnalysis?.intentMap || {};

  // Create a trend lookup from sparklineData for direction analysis
  const trendMap = new Map();
  (sparklineData?.sparklines || []).forEach((spark) => {
    trendMap.set(spark.query, {
      direction: spark.direction || 'stable',
      slope7d: spark.slope7d || 0,
      slope28d: spark.slope28d || 0,
    });
  });

  // Map GSC queries to include trend info + intent classification
  const allKeywords = gscQueries.map((gsc) => {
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
      trend: trend.direction || 'stable',
    };
  });

  // Calculate trend data
  const decl = allKeywords.filter((kw) => kw.trend === 'declining' || kw.positionChange < -2);
  const impr = allKeywords.filter((kw) => kw.trend === 'improving' || kw.positionChange > 2);
  const p1NoClicks = allKeywords.filter(
    (kw) => (kw.position || 0) <= 10 && (!kw.clicks || kw.clicks === 0)
  );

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
      if (aPos < -2 && bPos < -2) {
        return aPos - bPos;
      } // Both declining, most declining first
      if (aPos < -2) {
        return -1;
      } // a is declining, comes first
      if (bPos < -2) {
        return 1;
      } // b is declining, comes first

      // Then improving
      if (aPos > 2 && bPos > 2) {
        return bPos - aPos;
      } // Both improving, most improving first
      if (aPos > 2) {
        return 1;
      } // a is improving, comes second
      if (bPos > 2) {
        return -1;
      } // b is improving, comes second

      // Stable keywords last
      return 0;
    });

    const totalPages = Math.ceil(sorted.length / ROWS_PER_PAGE);

    const rows = sorted
      .map((kw, idx) => {
        const query = kw.query || kw.keyword || '';
        const pos = kw.position || 0;
        const posChange = kw.positionChange || 0;
        const impressions = kw.impressions || 0;
        const clicks = kw.clicks || 0;
        const ctr = kw.ctr || 0;

        // Determine trend indicator
        let trendIcon = '→';
        let trendClass = 'stable';
        if (posChange > 2) {
          trendIcon = '↑';
          trendClass = 'improving';
        } else if (posChange < -2) {
          trendIcon = '↓';
          trendClass = 'declining';
        }

        // Determine row border styling
        let borderClass = '';
        if (trendClass === 'declining') {
          borderClass = 'kw-row-declining';
        } else if (trendClass === 'improving') {
          borderClass = 'kw-row-improving';
        }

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
      })
      .join('');

    // Build pagination controls
    const paginationHtml =
      totalPages > 1
        ? `
      <div class="kw-pagination">
        <button class="kw-page-btn kw-page-prev" data-table="${tableId}" disabled>← Prev</button>
        <span class="kw-page-info"><span class="kw-current-page">1</span> / ${totalPages}</span>
        <button class="kw-page-btn kw-page-next" data-table="${tableId}" ${totalPages <= 1 ? 'disabled' : ''}>Next →</button>
      </div>`
        : '';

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
            function showPage(table, pageNum) {
              if (!table) {
                return;
              }

              const rows = table.querySelectorAll('tbody tr');
              const rowsPerPage = parseInt(table.dataset.rowsPerPage, 10) || rows.length || 1;
              const totalPages = Math.max(1, Math.ceil(rows.length / rowsPerPage));
              const safePage = Math.max(1, Math.min(pageNum, totalPages));

              table.dataset.currentPage = String(safePage);
              rows.forEach((row) => {
                const page = parseInt(row.dataset.page, 10) || 1;
                row.style.display = page === safePage ? '' : 'none';
              });

              const container = table.closest('.kw-table-container');
              const pageInfo = container?.querySelector('.kw-current-page');
              const prevBtn = container?.querySelector('.kw-page-prev');
              const nextBtn = container?.querySelector('.kw-page-next');

              if (pageInfo) {
                pageInfo.textContent = String(safePage);
              }
              if (prevBtn) {
                prevBtn.disabled = safePage === 1;
              }
              if (nextBtn) {
                nextBtn.disabled = safePage === totalPages;
              }
            }

            function initializeTables(root = document) {
              root.querySelectorAll('.kw-ranking-table').forEach((table) => {
                if (!table.dataset.currentPage) {
                  table.dataset.currentPage = '1';
                }
                showPage(table, parseInt(table.dataset.currentPage, 10) || 1);
              });
            }

            // Re-initialize table state after each render.
            initializeTables();

            // Bind listeners only once globally to avoid duplicated handlers.
            if (window.__cockpitKeywordTableListenersBound) {
              return;
            }
            window.__cockpitKeywordTableListenersBound = true;

            document.addEventListener('click', (event) => {
              const filterBtn = event.target.closest('.kw-filter-btn');
              if (filterBtn) {
                const filterId = filterBtn.dataset.filter;
                const body = filterBtn.closest('.ec-body') || document;

                body.querySelectorAll('.kw-filter-btn').forEach((tab) => tab.classList.remove('active'));
                filterBtn.classList.add('active');

                body.querySelectorAll('.kw-table-wrapper').forEach((wrapper) => {
                  wrapper.style.display = 'none';
                });

                const target = body.querySelector('#kw-table-' + filterId);
                if (target) {
                  target.style.display = 'block';
                  const table = target.querySelector('.kw-ranking-table');
                  if (table) {
                    table.dataset.currentPage = '1';
                    showPage(table, 1);
                  }
                }
                return;
              }

              const prevBtn = event.target.closest('.kw-page-prev');
              if (prevBtn) {
                const container = prevBtn.closest('.kw-table-container');
                const table = container?.querySelector('.kw-ranking-table');
                if (table) {
                  const currentPage = parseInt(table.dataset.currentPage, 10) || 1;
                  showPage(table, currentPage - 1);
                }
                return;
              }

              const nextBtn = event.target.closest('.kw-page-next');
              if (nextBtn) {
                const container = nextBtn.closest('.kw-table-container');
                const table = container?.querySelector('.kw-ranking-table');
                if (table) {
                  const currentPage = parseInt(table.dataset.currentPage, 10) || 1;
                  showPage(table, currentPage + 1);
                }
              }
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
// KEYWORD TOPIC CLUSTERS — Semantic Grouping
// ═══════════════════════════════════════════════════════════════════

/**
 * Groups keywords into topic clusters based on shared n-grams (bigrams).
 * Pure client-side clustering — no ML needed, just shared word overlap.
 *
 * Approach:
 *   1. Extract 2-word phrases (bigrams) from each keyword
 *   2. Group keywords sharing the same bigram
 *   3. Score clusters by total impressions + keyword count
 *   4. Render as expandable cards showing cluster health
 *
 * @param {Object} consolidatedData - Full data payload
 * @param {Object} intentAnalysis - Intent classification data
 * @returns {string} HTML
 */
function buildKeywordClusterCard(consolidatedData, intentAnalysis) {
  const gscQueries = consolidatedData?.gsc?.queries || [];
  if (gscQueries.length < 5) {
    return '';
  } // Need enough keywords to cluster

  const intentMap = intentAnalysis?.intentMap || {};
  const queryPageMap = consolidatedData?.gsc?.queryPageMap || {};
  const sparklines = consolidatedData?.gsc?.querySparklines || {};

  const STOP_WORDS = new Set([
    'a',
    'an',
    'the',
    'and',
    'or',
    'but',
    'in',
    'on',
    'at',
    'to',
    'for',
    'of',
    'with',
    'by',
    'from',
    'is',
    'it',
    'as',
    'be',
    'was',
    'are',
    'that',
    'this',
    'how',
    'what',
    'why',
    'when',
    'where',
    'which',
    'who',
    'do',
    'does',
    'can',
    'vs',
    'my',
    'your',
    'i',
    'you',
    'we',
    'they',
  ]);

  // Step 1: Extract bigrams from each keyword
  const bigramToKeywords = new Map();

  for (const q of gscQueries) {
    const words = (q.query || '')
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length > 1 && !STOP_WORDS.has(w));
    if (words.length < 2) {
      // Single meaningful word — use it as its own "unigram cluster"
      if (words.length === 1) {
        const key = words[0];
        if (!bigramToKeywords.has(key)) {
          bigramToKeywords.set(key, []);
        }
        bigramToKeywords.get(key).push(q);
      }
      continue;
    }

    // Generate bigrams
    for (let i = 0; i < words.length - 1; i++) {
      const bigram = words[i] + ' ' + words[i + 1];
      if (!bigramToKeywords.has(bigram)) {
        bigramToKeywords.set(bigram, []);
      }
      bigramToKeywords.get(bigram).push(q);
    }

    // Also single significant words for broader grouping
    for (const word of words) {
      if (word.length >= 4) {
        // Only cluster on words with 4+ chars
        if (!bigramToKeywords.has(word)) {
          bigramToKeywords.set(word, []);
        }
        bigramToKeywords.get(word).push(q);
      }
    }
  }

  // Step 2: Score clusters, deduplicate keywords within clusters
  const clusters = [];
  const usedKeywords = new Set();

  for (const [phrase, keywords] of bigramToKeywords) {
    // Deduplicate keywords in this cluster
    const unique = [];
    const seen = new Set();
    for (const kw of keywords) {
      if (!seen.has(kw.query)) {
        seen.add(kw.query);
        unique.push(kw);
      }
    }

    if (unique.length < 2) {
      continue;
    } // Need at least 2 keywords to form a cluster

    const totalImpressions = unique.reduce((s, k) => s + (k.impressions || 0), 0);
    const totalClicks = unique.reduce((s, k) => s + (k.clicks || 0), 0);
    const avgPosition = unique.reduce((s, k) => s + (k.position || 0), 0) / unique.length;
    const avgCTR = totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : 0;

    // Dominant intent
    const intents = {};
    for (const kw of unique) {
      const intent = intentMap[kw.query]?.intent || 'unknown';
      intents[intent] = (intents[intent] || 0) + 1;
    }
    const dominantIntent = Object.entries(intents).sort((a, b) => b[1] - a[1])[0]?.[0] || 'unknown';

    clusters.push({
      phrase,
      keywords: unique,
      keywordCount: unique.length,
      totalImpressions,
      totalClicks,
      avgPosition,
      avgCTR,
      dominantIntent,
      score: totalImpressions * 0.5 + unique.length * 100, // Prioritize high-impression, large clusters
    });
  }

  // Step 3: Sort by score and pick top clusters, avoiding excessive overlap
  clusters.sort((a, b) => b.score - a.score);

  const finalClusters = [];
  for (const cluster of clusters) {
    if (finalClusters.length >= 8) {
      break;
    }

    // Check overlap with already-selected clusters
    const clusterKeywordSet = new Set(cluster.keywords.map((k) => k.query));
    const overlapRatio =
      finalClusters.length > 0
        ? Math.max(
          ...finalClusters.map((fc) => {
            const fcSet = new Set(fc.keywords.map((k) => k.query));
            const overlap = [...clusterKeywordSet].filter((k) => fcSet.has(k)).length;
            return overlap / Math.min(clusterKeywordSet.size, fcSet.size);
          })
        )
        : 0;

    if (overlapRatio < 0.6) {
      // Less than 60% overlap with existing clusters
      finalClusters.push(cluster);
    }
  }

  if (finalClusters.length === 0) {
    return '';
  }

  // Step 4: Enrich clusters with page mapping and trend data
  for (const cluster of finalClusters) {
    // Find pages that rank for keywords in this cluster
    const clusterPages = new Map(); // url → { count, bestPosition }
    for (const kw of cluster.keywords) {
      const pages = queryPageMap[kw.query] || queryPageMap[kw.query?.toLowerCase()];
      if (Array.isArray(pages)) {
        for (const page of pages) {
          const url = typeof page === 'string' ? page : page?.page || page?.url || '';
          if (!url) {
            continue;
          }
          const existing = clusterPages.get(url) || { count: 0, bestPosition: 999 };
          existing.count++;
          const pos = typeof page === 'object' ? page.position || page.avgPosition || 999 : 999;
          if (pos < existing.bestPosition) {
            existing.bestPosition = pos;
          }
          clusterPages.set(url, existing);
        }
      }
    }
    cluster.pages = [...clusterPages.entries()]
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 3)
      .map(([url, info]) => ({ url, count: info.count, position: info.bestPosition }));

    // Compute cluster trend from keyword position changes
    let improvingKWs = 0,
      decliningKWs = 0;
    for (const kw of cluster.keywords) {
      const spark = sparklines[kw.query];
      if (spark?.direction === 'improving') {
        improvingKWs++;
      } else if (spark?.direction === 'declining') {
        decliningKWs++;
      }
    }
    if (improvingKWs > decliningKWs * 1.5) {
      cluster.trend = 'improving';
    } else if (decliningKWs > improvingKWs * 1.5) {
      cluster.trend = 'declining';
    } else {
      cluster.trend = 'stable';
    }

    // Detect cannibalization (multiple pages targeting same cluster)
    cluster.cannibalizationRisk =
      cluster.pages.length > 1 && cluster.pages.filter((p) => p.position < 30).length > 1;
  }

  // Step 5: Render
  const clusterCards = finalClusters
    .map((c, idx) => {
      const intentIcon =
        c.dominantIntent === 'transactional'
          ? '💰'
          : c.dominantIntent === 'commercial'
            ? '🛒'
            : c.dominantIntent === 'informational'
              ? 'ℹ️'
              : '🔍';

      const posClass =
        c.avgPosition <= 10
          ? 'cluster-pos-good'
          : c.avgPosition <= 20
            ? 'cluster-pos-mid'
            : 'cluster-pos-low';

      const trendIcon =
        c.trend === 'improving'
          ? '<span class="page-trend-up" title="Cluster trending up">↑</span>'
          : c.trend === 'declining'
            ? '<span class="page-trend-down" title="Cluster trending down">↓</span>'
            : '<span class="page-trend-flat" title="Cluster stable">→</span>';

      const topKeywords = c.keywords
        .sort((a, b) => (b.impressions || 0) - (a.impressions || 0))
        .slice(0, 5)
        .map(
          (k) =>
            `<span class="cluster-kw" title="pos ${(k.position || 0).toFixed(1)} · ${(k.impressions || 0).toLocaleString()} imp">${esc(k.query)}</span>`
        )
        .join('');

      // Page mapping section
      const pagesHtml =
        c.pages.length > 0
          ? `<div class="cluster-pages">
      <span class="cluster-pages-label">Pages:</span>
      ${c.pages
            .map((p) => {
              const path = p.url.replace(/^https?:\/\/[^/]+/, '') || '/';
              return `<a class="cluster-page-link" href="${esc(p.url)}" target="_blank" rel="noopener" title="${esc(p.url)} (${p.count} keywords, pos ${p.position < 999 ? p.position.toFixed(1) : '?'})">${esc(path.length > 30 ? '…' + path.slice(-28) : path)}</a>`;
            })
            .join('')}
      ${c.cannibalizationRisk ? '<span class="cd-issue-chip cd-issue-warning" style="font-size:0.6rem">⚠ cannibalization</span>' : ''}
    </div>`
          : '';

      // Action buttons
      const encodedPhrase = encodeURIComponent(c.phrase);
      const actionsHtml = `<div class="cluster-actions">
      <button class="cluster-action-btn" onclick="askAISuggestion('How should I optimize my content for the topic cluster: ${esc(c.phrase).replace(/'/g, "\\'")}? I have ${c.keywordCount} keywords with avg position ${c.avgPosition.toFixed(1)}')" title="Ask AI for optimization advice">Optimize cluster</button>
      <button class="cluster-action-btn cluster-action-secondary" onclick="switchToTab('action')" title="Go to Action tab for guided tasks">→ Actions</button>
    </div>`;

      return `
      <div class="cluster-card">
        <div class="cluster-header">
          <span class="cluster-topic">${esc(c.phrase)} ${trendIcon}</span>
          <span class="cluster-count">${c.keywordCount} keywords</span>
        </div>
        <div class="cluster-metrics">
          <span class="cluster-metric">${c.totalImpressions.toLocaleString()} imp</span>
          <span class="cluster-metric">${c.totalClicks.toLocaleString()} clicks</span>
          <span class="cluster-metric ${posClass}">avg #${c.avgPosition.toFixed(1)}</span>
          <span class="cluster-metric">${c.avgCTR.toFixed(1)}% CTR</span>
          <span class="cluster-intent">${intentIcon} ${c.dominantIntent}</span>
        </div>
        <div class="cluster-keywords">${topKeywords}${c.keywordCount > 5 ? `<span class="cluster-more">+${c.keywordCount - 5} more</span>` : ''}</div>
        ${pagesHtml}
        ${actionsHtml}
      </div>`;
    })
    .join('');

  const totalClustered = new Set(finalClusters.flatMap((c) => c.keywords.map((k) => k.query))).size;

  return `
    <details class="explore-card">
      <summary class="ec-summary">
        <span class="ec-icon">🧩</span>
        <div class="ec-info">
          <span class="ec-title">Keyword Topic Clusters</span>
          <span class="ec-hook">${finalClusters.length} topic groups covering ${totalClustered} keywords</span>
        </div>
        <span class="ec-chevron">▸</span>
      </summary>
      <div class="ec-body">
        <p class="section-desc">Keywords grouped by shared topics. Optimize whole clusters at once instead of one keyword at a time for compound ranking gains.</p>
        <div class="cluster-grid">
          ${clusterCards}
        </div>
        <div class="ec-so-what">
          <span class="ec-sw-icon">💡</span>
          <span><strong>Topic authority compounds.</strong> When you rank for multiple keywords in the same cluster, Google treats you as an authority on that topic, boosting all related keywords together.</span>
        </div>
      </div>
    </details>`;
}

// ═══════════════════════════════════════════════════════════════════
// KEYWORD OPPORTUNITY MAP — THE BIG INSIGHT
// ═══════════════════════════════════════════════════════════════════

function buildKeywordOpportunityMap(d) {
  const scatter = d.scatterData || d.scatter || {};
  const points = scatter.points || [];
  const getPointLabel = (point, index) =>
    point.keyword || point.query || point.label || `Keyword ${index + 1}`;

  // Calculate bottom-right opportunities (high impressions, low position)
  const bottomRightOpportunities = points
    .filter((p) => p.x > 1000 && p.y > 10) // High impressions, below page 1
    .sort((a, b) => b.x * (b.y - 10) - a.x * (a.y - 10)) // Sort by opportunity score
    .slice(0, 3); // Top 3

  const opportunityCount = points.filter((p) => p.x > 1000 && p.y > 10).length;
  const mobileSummaryHtml =
    bottomRightOpportunities.length > 0
      ? `<div class="kom-mobile-summary" role="list" aria-label="Top keyword opportunities for mobile">
      <p class="kom-mobile-intro">Start with these visible-but-not-ranking keywords while you are on mobile.</p>
      <div class="kom-mobile-list">
        ${bottomRightOpportunities
        .map(
          (point, index) => `<article class="kom-mobile-card" role="listitem">
          <div class="kom-mobile-rank">#${index + 1}</div>
          <div class="kom-mobile-copy">
            <div class="kom-mobile-keyword">${esc(getPointLabel(point, index))}</div>
            <div class="kom-mobile-metrics">
              <span>${Math.round(point.x || 0).toLocaleString()} impressions</span>
              <span>Pos ${(point.y || 0).toFixed(1)}</span>
              ${(point.clicks || 0) > 0 ? `<span>${Math.round(point.clicks).toLocaleString()} clicks</span>` : ''}
            </div>
          </div>
        </article>`
        )
        .join('')}
      </div>
      <p class="kom-mobile-note">Open Explore on desktop for the full quadrant map.</p>
    </div>`
      : `<div class="kom-mobile-summary kom-mobile-summary-empty">
      <p class="kom-mobile-intro">The full quadrant map is available on desktop. On mobile, this card will surface your highest-impression page-two keywords once enough data is collected.</p>
    </div>`;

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
    ${mobileSummaryHtml}
    <div class="kom-legend">
      <span class="kom-legend-item"><span class="kom-legend-dot" style="background:var(--success)"></span> Top 3</span>
      <span class="kom-legend-item"><span class="kom-legend-dot" style="background:var(--sev-medium)"></span> Page 1 (4-10)</span>
      <span class="kom-legend-item"><span class="kom-legend-dot" style="background:var(--sev-high)"></span> Page 2 (11-20)</span>
      <span class="kom-legend-item"><span class="kom-legend-dot" style="background:var(--sev-critical)"></span> Page 3+ (20+)</span>
    </div>
  </section>`;
}

// ═══════════════════════════════════════════════════════════════
// PAGE-LEVEL DASHBOARD
// ═══════════════════════════════════════════════════════════════

function buildPageDashboard(pageData, consolidatedData) {
  const pages = pageData?.pages || [];
  if (!pages.length) {
    return `<details class="explore-card">
      <summary class="ec-summary">
        <span class="ec-icon">📄</span>
        <div class="ec-info">
          <span class="ec-title">Page Performance</span>
          <span class="ec-hook">No page data available yet — run analytics to populate</span>
        </div>
        <span class="ec-chevron">▸</span>
      </summary>
      <div class="ec-body">
        <div class="page-empty-state">Run the analytics pipeline to see per-page health, metrics, and keyword data.</div>
      </div>
    </details>`;
  }

  const greenCount = pages.filter((p) => p.health === 'green').length;
  const yellowCount = pages.filter((p) => p.health === 'yellow').length;
  const redCount = pages.filter((p) => p.health === 'red').length;

  const trendLabel = (dir) => {
    if (dir === 'improving') {
      return '<span class="page-trend-up">↑ improving</span>';
    }
    if (dir === 'declining') {
      return '<span class="page-trend-down">↓ declining</span>';
    }
    return '<span class="page-trend-flat">→ stable</span>';
  };

  const formatPos = (p) => (p != null ? p.toFixed(1) : '—');
  const formatCtrVal = (c) => (c != null ? (c < 1 ? c.toFixed(2) : c.toFixed(1)) + '%' : '—');

  const pageCardsHtml = pages
    .map((pg, idx) => {
      const url = pg.page || '';
      const path = url.replace(/^https?:\/\/[^/]+/, '') || '/';
      const m = pg.metrics || {};
      const rawHealth = pg.health;
      const healthValue =
        typeof rawHealth === 'string'
          ? rawHealth
          : (rawHealth?.status || rawHealth?.level || rawHealth?.grade || 'yellow');
      const normalizedHealth = ['green', 'yellow', 'red'].includes(healthValue)
        ? healthValue
        : 'yellow';
      const keywords = pg.keywords || [];
      const deviceInfo = (pg.devices || [])
        .map((dv) => {
          const dev = dv.device || dv.type || 'unknown';
          return dev.charAt(0).toUpperCase() + dev.slice(1);
        })
        .join(', ');

      return `<div class="page-card" data-page-index="${idx}" data-page-url="${esc(path).toLowerCase()}" onclick="if(event.target.tagName!=='A')openPageDetail('${esc(url)}')" style="cursor:pointer">
      <div class="page-card-header">
        <a class="page-card-url" href="${esc(url)}" target="_blank" rel="noopener" title="${esc(url)}">${esc(path)}</a>
        <span class="page-health-dot ${esc(normalizedHealth)}" title="${esc(normalizedHealth)} health"></span>
      </div>
      <div class="page-metrics-row">
        <span class="page-metric">Pos <strong>${formatPos(m.position)}</strong></span>
        <span class="page-metric">Imp <strong>${m.impressions != null ? m.impressions.toLocaleString() : '—'}</strong></span>
        <span class="page-metric">Clicks <strong>${m.clicks != null ? m.clicks.toLocaleString() : '—'}</strong></span>
        <span class="page-metric">CTR <strong>${formatCtrVal(m.ctr)}</strong></span>
        ${m.keywordCount ? `<span class="page-metric">KWs <strong>${m.keywordCount}</strong></span>` : ''}
      </div>
      <div class="page-trend-indicator">
        Position ${trendLabel(pg.positionTrend)} · Clicks ${trendLabel(pg.clicksTrend)}
        ${pg.volatility > 3 ? ' · <span style="color:var(--sev-high)">⚡ volatile</span>' : ''}
      </div>
      ${keywords.length > 0
          ? `<div class="page-keywords-row">${keywords
            .slice(0, 6)
            .map((kw) => {
              const kwText = typeof kw === 'string' ? kw : kw.query || kw.keyword || '';
              return `<span class="page-kw-tag">${esc(kwText)}</span>`;
            })
            .join(
              ''
            )}${keywords.length > 6 ? `<span class="page-kw-tag">+${keywords.length - 6}</span>` : ''}</div>`
          : ''
        }
      ${m.opportunityScore > 0 || m.potentialClicks > 0
          ? `<div class="page-card-details">
        ${m.opportunityScore > 0 ? `Opportunity: <strong>${Math.round(m.opportunityScore)}</strong>` : ''}
        ${m.potentialClicks > 0 ? ` · Potential: <strong>+${Math.round(m.potentialClicks)} clicks</strong>` : ''}
        ${deviceInfo ? ` · Devices: ${esc(deviceInfo)}` : ''}
      </div>`
          : ''
        }
    </div>`;
    })
    .join('');

  return `<details class="explore-card" open>
    <summary class="ec-summary">
      <span class="ec-icon">📄</span>
      <div class="ec-info">
        <span class="ec-title">Page Performance Dashboard</span>
        <span class="ec-hook">${pages.length} pages · ${greenCount} healthy · ${yellowCount} needs attention · ${redCount} critical</span>
      </div>
      <span class="ec-chevron">▾</span>
    </summary>
    <div class="ec-body page-dashboard-section">
      <div class="page-dashboard-controls">
        <input type="text" class="page-search-input" placeholder="Filter pages…"
          oninput="(function(v){document.querySelectorAll('.page-card').forEach(function(c){c.style.display=c.dataset.pageUrl.includes(v.toLowerCase())?'':'none'});})(this.value)">
        <select class="page-sort-select" onchange="(function(s){var g=document.querySelector('.page-health-grid');if(!g)return;var cards=[].slice.call(g.children);cards.sort(function(a,b){var ai=+a.dataset.pageIndex,bi=+b.dataset.pageIndex;return ai-bi;});if(s==='position'){cards.sort(function(a,b){return a.querySelector('.page-metric strong').textContent-b.querySelector('.page-metric strong').textContent;});}cards.forEach(function(c){g.appendChild(c);});})(this.value)">
          <option value="default">Sort: Default</option>
          <option value="position">Sort: Best Position</option>
        </select>
      </div>
      <div class="page-health-grid">
        ${pageCardsHtml}
      </div>
      <div class="ec-so-what">
        <span class="ec-sw-icon">💡</span>
        <span>Pages with red health scores and declining trends are your highest-priority optimization targets. Click through to see which keywords each page ranks for.</span>
      </div>
    </div>
  </details>`;
}

// ═══════════════════════════════════════════════════════════════
// Generic card builders imported from ./card-library.mjs:
//   buildIntentDistributionCard, buildDeviceBreakdownCard,
//   buildIndexingCard, buildCompetitorCard, buildMismatchCard,
//   buildVitalsCard, buildAuthorityCard, buildBriefsCard
// ═══════════════════════════════════════════════════════════════
