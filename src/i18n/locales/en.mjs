/**
 * English Message Catalog — Default locale for Visibility Engine.
 *
 * Namespaced by feature area:
 *   common.*    — Shared labels, buttons, status text
 *   pulse.*     — Pulse tab content
 *   action.*    — Action Center / mission content
 *   explore.*   — Explore tab content
 *   ai.*        — AI features content
 *   billing.*   — Payment and plan-related
 *   settings.*  — User settings page
 *   email.*     — Email template content
 *   error.*     — Error messages
 *   auth.*      — Authentication flow
 *
 * @module i18n/locales/en
 */

const en = {
  // ── Common ────────────────────────────────────────────────────────
  'common.loading': 'Loading…',
  'common.save': 'Save',
  'common.cancel': 'Cancel',
  'common.close': 'Close',
  'common.retry': 'Retry',
  'common.refreshData': 'Refresh data →',
  'common.openSettings': 'Open Settings →',
  'common.back': 'Back',
  'common.next': 'Next',
  'common.done': 'Done',
  'common.search': 'Search',
  'common.noData': 'No data available',
  'common.noResults': 'No results found',
  'common.error': 'Something went wrong',
  'common.success': 'Success',
  'common.copy': 'Copy',
  'common.copied': 'Copied!',
  'common.learnMore': 'Learn more',
  'common.seeAll': 'See all',
  'common.expand': 'Show more',
  'common.collapse': 'Show less',
  'common.clicks': 'Clicks',
  'common.impressions': 'Impressions',
  'common.ctr': 'CTR',
  'common.position': 'Avg. Position',
  'common.pages': 'Pages',
  'common.queries': 'Keywords',
  'common.country': 'Country',
  'common.device': 'Device',
  'common.date': 'Date',
  'common.days': '{count, plural, one {# day} other {# days}}',
  'common.items': '{count, plural, one {# item} other {# items}}',
  'common.visitors': 'Visitors',
  'common.sessions': 'Sessions',
  'common.pageviews': 'Page Views',
  'common.activeUsers': 'Active Users',
  'common.bounceRate': 'Bounce Rate',
  'common.bandwidth': 'Bandwidth',

  // ── Navigation ────────────────────────────────────────────────────
  'nav.pulse': 'Pulse',
  'nav.pulseSubtitle': 'Status',
  'nav.action': 'Action',
  'nav.actionSubtitle': 'Tasks',
  'nav.explore': 'Explore',
  'nav.exploreSubtitle': 'Data',
  'nav.ai': 'AI',
  'nav.aiSubtitle': 'Insights',
  'nav.settings': 'Settings',
  'nav.logout': 'Logout',

  // ── Pulse Tab ─────────────────────────────────────────────────────
  'pulse.greeting.morning': 'Good morning',
  'pulse.greeting.afternoon': 'Good afternoon',
  'pulse.greeting.evening': 'Good evening',
  'pulse.healthScore': 'Health Score',
  'pulse.siteHealth': 'Site Health',
  'pulse.trafficTrend': 'Traffic Trend',
  'pulse.weeklyMission': "This Week's Mission",
  'pulse.weeklyMissionHelp': 'Focus on one task at a time — 3 per week',
  'pulse.noGaps':
    "No gaps found — people searching for what you offer are finding you and clicking through. Keep doing what you're doing.",
  'pulse.noDataYet':
    "You're showing up in search results but haven't received clicks yet — we'll surface specific recommendations once your traffic builds.",
  'pulse.missedClicks': '+{count} people you could be reaching',
  'pulse.kpiClicksLabel': 'Clicks',
  'pulse.kpiImpressionsLabel': 'Impressions',
  'pulse.kpiCtrLabel': 'CTR',
  'pulse.kpiPositionLabel': 'Avg. Position',
  'pulse.impactCheckIn': 'Results Check-in',
  'pulse.anomalyDetected': 'Anomaly detected',
  'pulse.streakLabel': 'Day Streak',
  'pulse.streakCelebration': '{count}-day streak! Keep the momentum going.',
  'pulse.primarySource.gsc': 'Google Search',
  'pulse.primarySource.cloudflare': 'Cloudflare Edge',
  'pulse.primarySource.firebase': 'Firebase / GA4',
  'pulse.primarySource.vercel': 'Vercel Analytics',
  'pulse.primarySource.netlify': 'Netlify Analytics',
  'pulse.primarySource.none': 'No data sources',

  // ── Pulse: Narrative Stack (D1 consolidated card) ─────────────────
  'pulse.narrativeStack.toggleExpand': 'Show details',
  'pulse.narrativeStack.toggleCollapse': 'Hide details',
  'pulse.narrativeStack.summaryGatheringData': 'Gathering data…',
  'pulse.narrativeStack.summaryOnTrack': 'On track',
  'pulse.narrativeStack.severity.needs_attention': 'Action needed',
  'pulse.narrativeStack.severity.watch_this': 'Watch this',
  'pulse.narrativeStack.severity.on_track': 'On track',
  'pulse.narrativeStack.healthPillLabel': 'Site Health',
  'pulse.narrativeStack.streakPillLabel':
    '{count, plural, one {# week streak} other {# weeks streak}}',
  'pulse.kpiVisitorsLabel': 'Visitors',
  'pulse.kpiPageviewsLabel': 'Page Views',
  'pulse.kpiSessionsLabel': 'Sessions',
  'pulse.kpiSectionOrganic': 'Organic Search',
  'pulse.kpiPeriodDefault': 'Last 7 days',
  'pulse.kpiClicksFriendly': 'People Who Chose You',
  'pulse.kpiImpressionsFriendly': 'People Who Saw You',
  'pulse.kpiPositionFriendly': 'How Visible',
  'pulse.kpiAllTraffic': 'All Traffic Sources',
  'pulse.applyToSimilar': 'Apply to Similar',
  'pulse.gotIt': 'Got it',
  'pulse.seeClickPages': 'See which pages earned these clicks →',
  'pulse.seeSearches': 'See which searches showed you →',
  'pulse.seeTopRanked': 'See your top-ranked searches →',
  'pulse.viewOpportunities': 'View all {count} opportunities in Action tab →',
  'pulse.digDeeper': 'Dig deeper',
  'pulse.execSummary.heading': 'Executive Summary',
  'pulse.execSummary.timeWindow': '90-day view',
  'pulse.execSummary.timeWindowLabel': 'Based on: {window}',
  'pulse.mission.topPageLabel': 'Top page:',
  // HTTP health + cache triage
  'pulse.techHealth.heading': 'Technical Health',
  'pulse.techHealth.hook': '{errorPct}% of requests failing · {cachePct}% cache hit',
  'pulse.techHealth.errorRate4xx': '{pct}% client errors (4xx)',
  'pulse.techHealth.error404': '{count} 404 Not Found',
  'pulse.techHealth.errorRate5xx': '{pct}% server errors (5xx)',
  'pulse.techHealth.cacheHit': 'Cache hit rate: {pct}%',
  'pulse.techHealth.cacheLow': 'Cache below 20% — every request hits origin, slowing response and wasting crawl budget.',
  'pulse.techHealth.explanation': 'High error rates waste crawl budget and signal unreliability to search engines. Fix 404s by adding redirects; fix 5xx by reviewing server logs.',
  // Forecast callout
  'pulse.forecast.heading': 'What to Expect Next Week',
  'pulse.forecast.impressionsTrend': 'Impressions trending {direction}',
  'pulse.forecast.situation': 'Signal',
  'pulse.forecast.theOneThing': 'One Thing',
  'pulse.forecast.lowConfidence': '(low confidence)',
  // Pages not scanned notice
  'pulse.unscannedNotice': 'Pages not yet scanned — title/description advice is estimated, not verified.',
  'pulse.unscannedAction': 'Scan My Pages →',
  // Keyword trend chip
  'pulse.keywordTrendChip': '{declining} keywords declining · {improving} improving',
  // Capability score dimensions
  'pulse.capScores.heading': 'Why You\'re Underperforming',
  'pulse.capScores.technicalReliability': 'Technical',
  'pulse.capScores.semanticClarity': 'Content',
  'pulse.capScores.answerability': 'Answer-Readiness',
  'pulse.capScores.trustEvidence': 'Trust',
  'pulse.capScores.opportunityEconomics': 'Opportunity',
  'pulse.capScores.low': 'weak',
  'pulse.capScores.medium': 'moderate',
  'pulse.capScores.high': 'strong',
  'pulse.periodDays': '{count} days',
  'pulse.periodReadiness':
    '{remaining, plural, one {Need # more day to unlock 28-day view} other {Need # more days to unlock 28-day view}}',
  'pulse.staleDataWarning':
    'Data is {days} days old — insights may not reflect recent changes.',
  'pulse.staleDataAction': 'Run refresh now',
  'pulse.periodCompareTitle': 'This period vs prior period',
  'pulse.periodCompareThisPeriod': 'This period',
  'pulse.periodComparePriorPeriod': 'Prior period',
  'pulse.periodCompareNoBaseline': 'No prior baseline',
  'pulse.periodCompareNoChange': 'No material change',
  'pulse.aeo.hardGatesHeading': 'Hard gates',
  'pulse.aeo.gateSchemaParity': 'Schema-page parity',
  'pulse.aeo.gateFreshnessP90': 'Freshness p90 SLO',
  'pulse.aeo.gatePass': 'Pass',
  'pulse.aeo.gateFail': 'Fail',
  'pulse.aeo.discoveryHeading': 'Discovery artifacts',
  'pulse.aeo.discoveryRobots': 'robots.txt',
  'pulse.aeo.discoverySitemap': 'sitemap.xml',
  'pulse.aeo.discoveryLlms': 'LLMs artifact',
  'pulse.aeo.discoveryOnline': 'Online',
  'pulse.aeo.discoveryMissing': 'Missing',
  'pulse.aeo.mentionCitation': 'Brand mention share: {mentionPct}% · Citation-share proxy: {citationPct}%',
  'pulse.aeo.notVerifiable': 'Not verifiable from current telemetry.',
  'pulse.aeo.whyNotVerifiableHeading': 'Why not verifiable?',
  'pulse.aeo.connectSourceCta': 'Connect source',
  'pulse.aeo.unlockMetricCount': '{count} blocked metrics',
  'pulse.aeo.sourceActionFallbackPillar': 'Multiple pillars affected',
  'pulse.aeo.sourceActionFallbackMetric': 'Telemetry unlocks after source setup',
  'pulse.aeo.noSourceActions': 'No blocked-source actions detected for this cycle.',
  'pulse.aeo.noCriticalRisks': 'No critical AEO risks detected in this payload window.',
  'pulse.aeo.title': 'AEO Readiness',
  'pulse.aeo.summaryBody':
    'Tracks direct-answer quality, extractability, freshness, discovery, and volatility readiness.',
  'pulse.aeo.topRisksHeading': 'Top risks this cycle:',
  'pulse.aeo.measurementState.measured': 'Measured',
  'pulse.aeo.measurementState.estimated': 'Estimated',
  'pulse.aeo.measurementState.not_verifiable': 'Not verifiable',
  'pulse.aeo.confidenceLine':
    'Confidence state: {state} (cap {cap}). Raw score {rawScore}/100 → usable score {score}/100.',

  // ── Action Center ─────────────────────────────────────────────────
  'action.todaysMission': "Today's Mission",
  'action.topPriorities': 'Top Priorities',
  'action.topPrioritiesDesc': 'Focus on these top opportunities for maximum impact.',
  'action.allRecommendations': 'All Recommendations',
  'action.actionCenter': 'Action Center',
  'action.actionCenterDesc': 'Complete high-impact tasks to drive more organic traffic.',
  'action.inProgress': '🔧 In Progress',
  'action.todaysMissionDesc': 'Focus on these top 3 opportunities for maximum impact.',
  'action.missionCoverage':
    'Showing {shown} of {total} prioritized recommendations{hidden, plural, =0 {} other { - {hidden} more available below}}.',
  'action.moreOpportunities': '{count} more opportunities → See all',
  'action.allOpportunities': '📋 All Opportunities',
  'action.searchTasks': 'Search tasks…',
  'action.allEffort': 'All effort',
  'action.effortQuick': 'Quick (<15 min)',
  'action.effortTask': 'Task (15-60 min)',
  'action.effortProject': 'Project (1hr+)',
  'action.allTypes': 'All types',
  'action.noMatchingTasks':
    'No tasks match your current filters. Try broadening your search or resetting filters.',
  'action.whatYoullAchieve': "What You'll Achieve",
  'action.doneNextPage': 'Done → Next Page',
  'action.skipPage': 'Skip this page',
  'action.addNote': 'Add Note',
  'action.back': '← Back',
  'action.quickWins': "⚡ While You're At It",
  'action.quickWinsSubtitle': 'Quick wins you can knock out in under 15 minutes each.',
  // Keyword opportunity section
  'action.kwOpp.heading': '🎯 Keyword Opportunities',
  'action.kwOpp.hook': '{count} keywords with {totalClicks} potential clicks/month you are not capturing yet',
  'action.kwOpp.seeAllExplore': 'See all in Explore →',
  'action.kwOpp.potentialClicks': '~{n} clicks/mo',
  'action.kwOpp.strikeDistance': 'Striking distance',
  'action.kwOpp.pageOnePush': 'Page 1 push',
  'action.kwOpp.contentGap': 'Content gap',
  'action.kwOpp.position': 'pos {n}',
  'action.kwOpp.impressions': '{n} imp',
  'action.kwOpp.noData': 'No keyword opportunity data yet — refresh to compute.',
  // Action view — why-tasks diagnosis context
  'action.diagContext.label': 'Why these tasks:',
  // Action view — data staleness strip
  'action.dataLag.strip': 'Based on data from {days} {days, plural, one {day} other {days}} ago',
  'action.dataLag.refresh': 'Refresh →',
  // Action view — indexing gap precondition notice
  'action.indexingGap.notice': '{unindexed} of your {total} pages aren\'t indexed yet — task improvements on these pages may not register until indexing is fixed',
  'action.indexingGap.fix': 'See indexing status →',
  'action.resume': 'Resume →',
  'action.startHereTitle': 'Start here',
  'action.startHereDesc':
    "Take the highest-leverage fix first. Once this is done, the rest of today's queue will make more sense.",
  'action.startHereButton': 'Start top task →',
  'action.startHereSecondary': 'See supporting data',
  'action.startHereFallbackReason':
    'This task is ranked first based on the clearest visibility gap in your latest data.',
  'action.startHereFallbackTitle': 'Top priority',
  'action.startHereFallbackScope': 'Site-wide',
  'action.startHereFallbackEffort': 'Task',
  'action.awaitingTasksTitle': 'Your first task is still being prepared',
  'action.awaitingTasksDesc':
    'Refresh your synced data or scan pages to generate the first ranked fixes. This tab will narrow you to one best next step as soon as that analysis lands.',
  'action.awaitingTasksRefresh': 'Refresh data →',
  'action.awaitingTasksScan': 'Scan pages →',
  'action.noTasksTitle': 'No new tasks right now',
  'action.noTasksDesc':
    'You are caught up for now. Refresh after the next sync to pull a fresh ranked queue.',
  'action.noTasksRefresh': 'Refresh data →',
  'action.start': 'Start',
  'action.startTask': 'Start this task',
  'action.markComplete': 'Mark complete',
  'action.dismiss': 'Dismiss',
  'action.resuming': 'Resuming from where you left off',
  'action.whyMatters': 'Why this matters',
  'action.howToFix': 'How to fix',
  'action.projectedImpact': 'Expected: {metric} from {from} to {to}',
  'action.progress': '{done} done · {inProgress} in progress · {ready} ready',
  'action.allComplete':
    '{count, plural, one {# task} other {# tasks}} completed this week. Estimated impact: +{low}–{high} clicks over 2–4 weeks.',
  'action.contentBrief': 'Content Brief',
  'action.contentRewrite': 'AI content rewrite',
  'action.missionTabAutoSwitch': 'Showing full queue because your top priorities are already in progress.',
  'action.searchTasksPlaceholder': 'Search tasks by title or page…',

  // ── Insight Titles & Descriptions ─────────────────────────────────
  // Used by insight builders — keep {placeholders} for interpolation
  'insight.page1Keywords.title':
    "You're on page 1 for {count} searches — but no one is clicking. Fix the headline.",
  'insight.page1Keywords.why':
    "You rank in the top 10 for {count} searches across {pageCount, plural, one {# page} other {# pages}} ({topPages}) — but {impressions} impressions generated zero clicks. At these positions, industry averages suggest ~{projected} clicks/month. Your titles and descriptions aren't compelling enough to win the click.",
  'insight.page1Keywords.actionWithTitle': '{path}: rewrite title — {diagnosis}',
  'insight.page1Keywords.actionNoTitle': '{path}: add title targeting "{keyword}"',

  'insight.ctrCrisis.title':
    '{count, plural, one {# page ranking} other {# pages ranking}} on page 1 with near-zero CTR — {impTotal} impressions wasted',
  'insight.ctrCrisis.why':
    "{count, plural, one {# page has} other {# pages have}} significant impressions but almost no clicks. {issuesSummary}. Fix the snippets searchers see in Google and you'll recover this traffic.",

  'insight.criticalPages.title':
    '{count, plural, one {# page} other {# pages}} underperforming across multiple signals — full review needed',
  'insight.criticalPages.why':
    '{count, plural, one {# page needs} other {# pages need}} attention across content, technical, and SEO issues. Top pages affected: {topPages}. Combined {issueCount} fixes identified.',

  'insight.strikingDistance.title':
    '{count, plural, one {# keyword} other {# keywords}} within striking distance of page 1 — push them over',
  'insight.strikingDistance.why':
    '{count, plural, one {# keyword sits} other {# keywords sit}} at positions 11–20, just off page 1. A small position improvement would move them into the top 10 where clicks happen.',

  'insight.declining.title':
    '{count, plural, one {# keyword} other {# keywords}} losing position — act before they drop further',
  'insight.declining.why':
    '{count, plural, one {# keyword has} other {# keywords have}} declined in position recently. Refreshing content and strengthening internal links can reverse the trend.',

  'insight.schema.title':
    '{count, plural, one {# page} other {# pages}} missing structured data — no rich snippets in search',
  'insight.schema.why':
    '{count, plural, one {# page lacks} other {# pages lack}} JSON-LD schema markup. Adding structured data makes your listing eligible for rich results (stars, FAQs, breadcrumbs) which increase CTR by 20–30%.',

  'insight.images.title':
    '{count, plural, one {# image issue} other {# image issues}} affecting SEO across {pageCount, plural, one {# page} other {# pages}}',
  'insight.images.why':
    '{altIssues, plural, one {# image is} other {# images are}} missing alt text, and {noImageCount, plural, one {# page has} other {# pages have}} no images at all. Image alt text helps Google understand page content and drives image search traffic.',

  'insight.contentDepth.title':
    '{count, plural, one {# page} other {# pages}} with thin content — below the {target}-word target',
  'insight.contentDepth.why':
    '{count, plural, one {# page has} other {# pages have}} materially less content than what ranks well for similar queries. Expanding with FAQs, examples, and detail can improve rankings.',

  'insight.internalLinking.title':
    "{count, plural, one {# page} other {# pages}} with weak internal linking — isolated from your site's link equity",
  'insight.internalLinking.why':
    '{count, plural, one {# page has} other {# pages have}} fewer than 3 internal links pointing to it. Internal links distribute ranking authority and help Google discover content.',

  'insight.technical.title':
    '{count} technical SEO {count, plural, one {issue} other {issues}} across {pageCount, plural, one {# page} other {# pages}}',
  'insight.technical.why':
    '{issueBreakdown}. Technical issues directly affect crawling, indexing, and mobile usability.',

  'insight.intentMismatch.title':
    "{count, plural, one {# page} other {# pages}} misaligned with search intent — content doesn't match what searchers want",
  'insight.intentMismatch.why':
    'Searchers with {intentType} intent are landing on pages designed for a different purpose. Aligning content with searcher intent is the highest-leverage CTR fix.',

  'insight.serpFeatures.title':
    "{count} SERP feature {count, plural, one {opportunity} other {opportunities}} — your competitors have rich results, you don't",
  'insight.serpFeatures.why':
    'Competitors show {features} in search results for queries you rank for. Adding the right schema and content format can win these features.',

  'insight.contentGaps.title':
    "{count} content {count, plural, one {gap} other {gaps}} — topics your competitors cover but you don't",
  'insight.contentGaps.why':
    '{count, plural, one {# topic} other {# topics}} where competitors rank but you have no content. Creating targeted pages for these queries opens new traffic channels.',

  'insight.crossPlatform.title':
    '{count} cross-platform {count, plural, one {gap} other {gaps}} — performance differs between search engines',
  'insight.crossPlatform.why':
    '{count, plural, one {# query performs} other {# queries perform}} differently across search engines. Investigating these gaps can uncover platform-specific optimisation opportunities.',

  'insight.indexing.title':
    '{count, plural, one {# page} other {# pages}} not indexed — invisible to searchers',
  'insight.indexing.why':
    "{count, plural, one {# page is} other {# pages are}} not appearing in Google's index. Until indexed, these pages receive zero search traffic regardless of content quality.",

  'insight.anomaly.title':
    '{count} traffic {count, plural, one {anomaly} other {anomalies}} detected — investigation needed',
  'insight.anomaly.why':
    '{count, plural, one {# metric shows} other {# metrics show}} unusual changes. These may indicate algorithm updates, technical issues, or seasonal shifts. Investigation recommended.',

  // ── Insight Card Titles (used by insights-cards.mjs) ──────────────
  'insightCard.engine.title': 'Insights Engine',
  'insightCard.engine.noIssues': 'No issues detected — your site looks healthy',
  'insightCard.engine.noIssuesDetail':
    "No significant SEO issues detected in the latest analysis. We'll keep monitoring and alert you when action is needed.",
  'insightCard.engine.focusHint':
    'These insights are auto-detected from your GSC data. {agentCount} can be acted on by agents automatically. Focus on high-severity items first for maximum impact.',

  'insightCard.cannibalization.title': 'Keyword Cannibalization',
  'insightCard.cannibalization.hook':
    '{count} cannibalized {count, plural, one {keyword} other {keywords}}{impact}',
  'insightCard.cannibalization.why':
    "When multiple pages compete for the same keyword, Google can't decide which to rank — hurting both. Consolidate by setting canonicals or merging content.",

  'insightCard.contentDecay.title': 'Content Decay Alert',
  'insightCard.contentDecay.hook':
    '{count} {count, plural, one {page} other {pages}} losing traffic{impact}',
  'insightCard.contentDecay.why':
    'Content decay is natural — pages lose relevance over time. Refresh top-traffic pages before they slide off page 1. Prioritize pages with the largest absolute traffic loss.',

  'insightCard.quickWins.title': 'Quick Wins',
  'insightCard.quickWins.hook':
    '{count} {count, plural, one {opportunity} other {opportunities}} · +{impact} projected monthly clicks',
  'insightCard.quickWins.strikingDistance': 'Striking Distance',
  'insightCard.quickWins.strikingHint': 'Position 4-10, high impressions',
  'insightCard.quickWins.lowCTR': 'High Impressions, Low CTR',
  'insightCard.quickWins.lowCTRHint': 'Being seen but not clicked',
  'insightCard.quickWins.why':
    'Quick wins are the fastest path to more traffic. Striking distance keywords need a small ranking boost (internal links, content refresh). Low-CTR keywords need better titles and descriptions.',

  'insightCard.searchAppearance.title': 'Search Appearance',
  'insightCard.searchAppearance.hook':
    '{count} rich result {count, plural, one {opportunity} other {opportunities}}{impact}',
  'insightCard.searchAppearance.why':
    'Rich results (FAQ, How-to, Reviews) take up more space in search and boost CTR by 20-30%. Adding the right schema markup is a one-time fix with lasting returns.',

  'insightCard.brandSplit.title': 'Brand vs Non-Brand',
  'insightCard.brandSplit.hook': '{brandPct}% brand · {nonBrandPct}% non-brand traffic',
  'insightCard.brandSplit.why':
    'A healthy brand/non-brand mix shows your site attracts both existing customers and new visitors. If brand traffic dominates, content strategy needs to target more informational queries.',

  'insightCard.linkProspects.title': 'Link Prospects',
  'insightCard.linkProspects.hook':
    '{count} link {count, plural, one {prospect} other {prospects}} identified',
  'insightCard.linkProspects.why':
    'External links remain one of the strongest ranking signals. These prospects are pages that link to similar content or competitors but not to you — making outreach more likely to succeed.',

  // ── Explore UX refinement ───────────────────────────────────────
  'explore.header.title': 'Understand Your Audience',
  'explore.header.subtitle':
    'Start with trend and keyword intent, then drill into diagnostics when you need to decide what to do next.',
  'explore.visitorsUnavailable': 'No visitor source connected',
  'explore.visitorsAction': 'Refresh traffic sources',
  'explore.keywordFixAction': 'Open action plan',
  'explore.keywordFixActionTitle': 'Open Action plan for page-1 no-click terms',

  // ── Header status helpers ───────────────────────────────────────
  'header.aiOfflineHelp':
    'AI is offline right now. You can continue with rule-based recommendations, then retry AI from the AI tab.',
  'header.aiOfflineAction': 'Why offline?',
  'header.nav.overviewHint': 'See current performance and what changed',
  'header.nav.workHint': 'Execute the highest-impact tasks',
  'header.nav.deepDiveHint': 'Diagnose trends and root causes',

  // ── Insight Severity Labels ───────────────────────────────────────
  'insightCard.severity.critical': 'Critical',
  'insightCard.severity.high': 'High',
  'insightCard.severity.medium': 'Medium',
  'insightCard.severity.low': 'Low',
  'insightCard.severity.info': 'Info',

  // ── Insight Type Labels (used for grouped summaries) ──────────────
  'insightCard.type.cannibalization': '🔄 Keyword Cannibalization',
  'insightCard.type.contentDecay': '📉 Content Decay',
  'insightCard.type.quickWin': '⚡ Quick Wins',
  'insightCard.type.searchAppearance': '✨ Search Appearance',
  'insightCard.type.brandAnalysis': '🏷️ Brand Analysis',
  'insightCard.type.linkProspect': '🔗 Link Prospects',
  'insightCard.type.crossSignal': '🔗 Cross-Signal',
  'insightCard.type.emdRisk': '⚠️ EMD Risk',
  'insightCard.type.thinContent': '📄 Thin Content',
  'insightCard.type.disappearingPages': '👻 Disappearing Pages',
  'insightCard.type.seoExperiment': '🧪 SEO Experiments',
  'insightCard.type.migrationTracker': '📦 Migration Recovery',

  // ── Cross-Signal Insight Card ─────────────────────────────────────
  'insightCard.crossSignal.title': 'Decay + Cannibalization',
  'insightCard.crossSignal.hook':
    '{count} {count, plural, one {page} other {pages}} affected{impact}',
  'insightCard.crossSignal.why':
    'When a page is both losing traffic AND competing with another page for the same keyword, internal competition is likely accelerating the decline. Consolidating competing pages resolves both issues at once.',

  // ── EMD Risk Insight Card ─────────────────────────────────────────
  'insightCard.emdRisk.title': 'EMD Over-Optimization Risk',
  'insightCard.emdRisk.hook':
    '{count} {count, plural, one {page} other {pages}} with keyword saturation{siteWide}',
  'insightCard.emdRisk.why':
    "Repeating the same domain keyword across title, H1, and meta description on multiple pages signals over-optimization. Google's EMD algorithm devalues sites that rely on keyword repetition rather than content quality.",
  'insightCard.emdRisk.siteWideTag': ' · site-wide pattern',

  // ── Thin Content Cluster Card ─────────────────────────────────────
  'insightCard.thinContent.title': 'Thin Content Clusters',
  'insightCard.thinContent.hook':
    '{count} thin {count, plural, one {page} other {pages}} across {clusters} URL {clusters, plural, one {pattern} other {patterns}}',
  'insightCard.thinContent.why':
    "Google's Helpful Content system evaluates site-wide quality. A high proportion of thin, templated pages suppresses rankings for ALL content — not just the thin pages. Consolidate or expand these pages before they drag down your entire domain.",

  // ── Disappearing Pages Insight Card ────────────────────────────────
  'insightCard.disappearingPages.title': 'Disappearing Pages',
  'insightCard.disappearingPages.hook':
    '{count} {count, plural, one {page} other {pages}} silently dropped from the index{impact}',
  'insightCard.disappearingPages.why':
    "Pages can quietly disappear from Google's index without manual action. When a previously indexed page shows zero impressions for 7+ consecutive days, it's likely been deindexed. Request re-indexing via URL Inspection before traffic loss compounds.",

  // ── SEO Experiment Insight Card ────────────────────────────────────
  'insightCard.seoExperiment.title': 'SEO Experiments',
  'insightCard.seoExperiment.hook':
    '{count} {count, plural, one {experiment} other {experiments}} detected · {improvements} improved, {regressions} regressed',
  'insightCard.seoExperiment.why':
    'Comparing CTR before and after title/meta changes with a statistical t-test proves whether a change actually worked. Significant improvements should be replicated across similar pages; significant regressions should be reverted immediately.',

  // ── Migration Tracker Insight Card ─────────────────────────────────
  'insightCard.migrationTracker.title': 'Migration Recovery',
  'insightCard.migrationTracker.hook':
    'Traffic at {recoveryPct}% of pre-migration levels · {pagesLost} pages lost, {pagesGained} gained',
  'insightCard.migrationTracker.why':
    "After a site migration, traffic typically drops 20-40% and should recover within 2-6 weeks if redirects are properly configured. Pages that haven't recovered after 4 weeks likely have redirect or canonicalization issues that need manual investigation.",

  // ── Content Decay — Staleness Cause ───────────────────────────────
  'insightCard.contentDecay.causeRankingDrop': 'Position is dropping',
  'insightCard.contentDecay.causeCtrDecline': 'CTR is declining',
  'insightCard.contentDecay.causeStaleness': 'Content losing relevance (staleness)',

  // ── Confidence Labels ─────────────────────────────────────────────
  'insight.confidence.high': 'High confidence',
  'insight.confidence.moderate': 'Moderate confidence',
  'insight.confidence.low': 'Low confidence',
  'insight.confidence.exploratory': 'Exploratory',
  'insight.confidence.industryAvg': 'Based on industry avg CTR (estimate)',
  'insight.confidence.tooltip': '{percent} — based on {signals}',

  // ── Share Buttons ─────────────────────────────────────────────────
  'share.twitter': 'Share',
  'share.linkedin': 'Share',
  'share.buttonLabel': 'Share this insight',

  // ── Backlink Starter Pack (Prospect Report) ───────────────────────
  'report.starterPack.title': 'Backlink Starter Pack',
  'report.starterPack.subtitle': 'Matched to your tech stack',
  'report.starterPack.description':
    "These high-authority platforms accept free listings or profiles. Claiming them builds your domain's backlink foundation — essential for ranking.",
  'report.starterPack.claim': 'Claim',
  'report.starterPack.effort.low': 'Quick',
  'report.starterPack.effort.medium': 'Medium',
  'report.starterPack.effort.high': 'Detailed',

  // ── Foundation Platform Categories ────────────────────────────────
  'platform.category.developer': 'Developer',
  'platform.category.startup': 'Startup',
  'platform.category.content': 'Content',
  'platform.category.design': 'Design',
  'platform.category.directory': 'Directory',
  'platform.category.social': 'Social',

  // ── Effort Humanization ───────────────────────────────────────────
  'effort.about15min': 'About 15 minutes',
  'effort.about30min': 'About 30 minutes',
  'effort.aboutAnHour': 'About an hour',
  'effort.about2Hours': 'About 2 hours',
  'effort.multiSession': 'Multi-session task',
  'effort.default': 'About {time}',

  // ── Component Renderers ───────────────────────────────────────────
  'component.weekComplete': 'Week complete',
  'component.startThisTask': 'Start this task',
  'component.markComplete': 'Mark complete ✓',
  'component.pagesAffected': 'Pages affected:',
  'component.doneMeans': 'Done means:',
  'component.topPageDiagnosis': 'Top page diagnosis:',
  'component.estimated': 'Estimated',
  'component.nextMilestone': 'Next:',
  'component.startNow': 'Start this now →',
  'component.whyMatters': 'Why this matters',
  'component.improvedVisibility': 'Improved visibility',
  'component.highImpact': 'High impact',
  'component.mediumImpact': 'Medium impact',
  'component.lowImpact': 'Low impact',
  'component.dataDriven': '📊 Data-driven',
  'component.aiAnalysis': '🤖 AI analysis',
  'component.revenueCritical': '💎 Revenue-critical',
  // Mission card contextual signals
  'component.mc.unscannedNotice': 'Page not yet scanned — title suggestion is estimated from keywords, not the live page content.',
  'component.mc.unscannedAction': 'Scan now to verify →',
  'component.mc.capScores.heading': 'Why this is underperforming',
  'component.mc.capScores.weakDims': '{dims} {count, plural, one {is} other {are}} weak — this explains the gap.',
  'component.mc.capScores.allModerate': 'Foundation scores are moderate — refinement will lift results.',
  'component.mc.capScores.strong': 'Foundation scores are strong — competitive factors are the main barrier.',

  // ── Explore Row Extras ────────────────────────────────────────────
  'explore.impactBadge': '~+{clicks} clicks',
  'explore.confidenceBadge': '{percent} confidence',

  // ── Explore Tab ───────────────────────────────────────────────────
  'explore.trafficTrend': 'Traffic Trend',
  // HTTP health strip inside Traffic Trend
  'explore.httpHealth.strip': '{errorPct}% of requests are errors — some of your visitors hit dead ends',
  'explore.httpHealth.errors': '{errorPct}% error rate · {count} 404s draining crawl budget',
  'explore.httpHealth.cache': 'Cache hit rate: {cachePct}% — all requests hitting origin, slowing load time',
  'explore.httpHealth.fix': 'Fix in Action →',
  // Explore: indexing coverage notice (near stats bar)
  'explore.indexCoverage.notice': '{unindexed} of {total} pages not yet indexed — traffic data only covers the {indexed} indexed pages',
  'explore.indexCoverage.fix': 'Fix indexing →',
  // Explore: site health summary strip
  'explore.siteHealth.strip': 'Site health {score}/100 — {statusLine}',
  // Geographic reach stats
  'explore.geo.globalCTR': 'avg. CTR {pct}% across all countries',
  'explore.geo.lowCTRCountry': '{country}: {impressions} impressions, {clicks} {clicks, plural, one {click} other {clicks}} — CTR far below average',
  'explore.topQueries': 'Top Keywords',
  'explore.topPages': 'Top Pages',
  'explore.geoReach': 'Geographic Reach',
  'explore.deviceBreakdown': 'Device Breakdown',
  'explore.intentDistribution': 'Search Intent Distribution',
  'explore.keywordOpportunityMap': 'Keyword Opportunity Map',
  'explore.keywordTopicClusters': 'Keyword Topic Clusters',
  'explore.indexingStatus': 'Indexing & Crawl Status',
  'explore.competitorLeaderboard': 'Competitor Leaderboard',
  'explore.domainAuthorityBacklinks': 'Domain Authority & Backlinks',
  'explore.searchAppearance': 'Search Appearance',
  'explore.compareRange': 'Compare range',
  'explore.filterBy': 'Filter by {dimension}',
  'explore.empty.trafficTrendHeading': 'Traffic trend is still filling in',
  'explore.empty.trafficTrendBodyFirstVisit':
    'We need a few synced days before the trend line is useful. Your dashboard will populate this automatically after the next Search Console refresh.',
  'explore.empty.trafficTrendBodyReturning':
    'Daily search totals are not available yet. Refresh once your latest Search Console data has synced.',
  'explore.empty.topicClustersSparseHeading': 'Topic clusters need a bit more signal',
  'explore.empty.topicClustersSparseBody':
    'We found queries, but not enough overlapping phrases to group them into reliable themes yet. Another sync usually gives this section enough context.',
  'explore.empty.topicClustersHeading': 'Topic clusters need more search data',
  'explore.empty.topicClustersBodyFirstVisit':
    'We group queries into themes once enough distinct searches have landed. Check back after your next sync for cluster-level opportunities.',
  'explore.empty.topicClustersBodyReturning':
    'Topic clustering will appear after we collect more query history for this property.',
  'explore.empty.deviceBreakdownHeading': 'Device split is still syncing',
  'explore.empty.deviceBreakdownBodyFirstVisit':
    'Mobile and desktop performance will appear here once Search Console finishes splitting your traffic by device.',
  'explore.empty.deviceBreakdownBodyReturning':
    'Device-level performance has not been returned yet. Refresh after the next data sync to compare mobile versus desktop.',
  'explore.empty.keywordOpportunityHeading': 'Opportunity mapping needs a little history first',
  'explore.empty.keywordOpportunityBodyFirstVisit':
    'This chart highlights high-impression keywords that are close to page one. It will appear once your first round of opportunity analysis finishes.',
  'explore.empty.keywordOpportunityBodyReturning':
    'Opportunity analysis has not completed yet. Refresh after the next sync to surface page-two keywords worth attacking.',
  'explore.empty.intentHeading': 'Intent breakdown arrives with the first analysis run',
  'explore.empty.intentBody':
    'We classify every query by what people are trying to do — buy, learn, find, compare. This view populates automatically after the first scheduled analysis pass, usually overnight.',
  'explore.empty.indexingHeading': 'Crawl diagnostics run on a schedule',
  'explore.empty.indexingBody':
    'Page indexability, redirect chains, and crawl errors are checked automatically each analysis cycle. Your first indexing report will appear within 24 hours of the next scheduled run — no action needed.',
  'explore.empty.competitorHeading': 'Competitor data is being gathered automatically',
  'explore.empty.competitorBody':
    'We pull SERP rankings for your top keywords each night to show who is outranking you — and by how much. Your first competitor report will appear after the next scheduled analysis pass.',
  'explore.empty.authorityHeading': 'Authority context is not connected yet',
  'explore.empty.authorityBody':
    'Backlink and authority comparisons appear once that source is connected or imported for this property.',
  'explore.empty.geoHeading': 'Geographic reach needs more segmented traffic',
  'explore.empty.geoBody':
    'Country-level performance appears once Search Console returns enough location data for this property.',
  'explore.firstRun.roadmapTitle': 'What Unlocks Next',
  'explore.firstRun.roadmapHook':
    '{count, plural, one {# more module unlocks after the next sync} other {# more modules unlock after the next sync}}',
  'explore.firstRun.roadmapHeading': 'Explore is intentionally slim on day 1',
  'explore.firstRun.roadmapBody':
    'We keep the signal-heavy views visible first, then expand the deeper diagnostic modules once the next sync produces stable data.',
  'explore.firstRun.roadmapNextStep':
    'Start with the Action tab for the first fix, then come back here after the next refresh to open the rest of the lab.',
  'explore.firstRun.roadmapActionStart': 'Start with Action →',
  'explore.firstRun.roadmapActionRefresh': 'Refresh data',
  'explore.firstRun.group.keywordDetail.label': 'Keyword detail',
  'explore.firstRun.group.keywordDetail.detail':
    'Query-level rankings, trend lines, and topic clusters open after the next Search Console sync adds enough history.',
  'explore.firstRun.group.audienceBreakdown.label': 'Audience breakdown',
  'explore.firstRun.group.audienceBreakdown.detail':
    'Device, intent, and geo views appear once we have enough segmented traffic to avoid noisy conclusions.',
  'explore.firstRun.group.externalContext.label': 'External context',
  'explore.firstRun.group.externalContext.detail':
    'Competitor, indexing, and backlink modules wait for their first enrichment pass so you do not start from placeholders.',
  'explore.aeo.hardGatesHeading': 'Hard gates',
  'explore.aeo.gateSchemaParity': 'Schema-page parity',
  'explore.aeo.gateFreshnessP90': 'Freshness p90 SLO',
  'explore.aeo.gatePass': 'Pass',
  'explore.aeo.gateFail': 'Fail',
  'explore.aeo.discoveryHeading': 'Discovery artifacts',
  'explore.aeo.discoveryRobots': 'robots.txt',
  'explore.aeo.discoverySitemap': 'sitemap.xml',
  'explore.aeo.discoveryLlms': 'LLMs artifact',
  'explore.aeo.discoveryOnline': 'Online',
  'explore.aeo.discoveryMissing': 'Missing',
  'explore.aeo.mentionCitation': 'Brand mention share is {mentionPct}% while citation-share proxy is {citationPct}%.',
  'explore.aeo.notVerifiable': 'Not verifiable from current telemetry.',
  'explore.aeo.whyNotVerifiableHeading': 'Why not verifiable?',
  'explore.aeo.connectSourceCta': 'Connect source',
  'explore.aeo.unlockMetricCount': '{count} blocked metrics',
  'explore.aeo.sourceActionFallbackPillar': 'Multiple pillars affected',
  'explore.aeo.sourceActionFallbackMetric': 'Telemetry unlocks after source setup',
  'explore.aeo.noSourceActions': 'No blocked-source actions detected for this cycle.',
  'explore.aeo.topFindingsHeading': 'Top AEO Findings',
  'explore.aeo.title': 'AEO Readiness',
  'explore.aeo.focusNote':
    'Focus first on dimensions below 2.5/5 and every "Not verifiable" dimension, then validate with contract gates before rollout.',
  'explore.aeo.measurementState.measured': 'Measured',
  'explore.aeo.measurementState.estimated': 'Estimated',
  'explore.aeo.measurementState.not_verifiable': 'Not verifiable',
  'explore.aeo.confidenceLine':
    'Confidence state: {state} (cap {cap}). Raw score {rawScore}/100 becomes {score}/100 until source gaps are resolved.',
  'explore.volatility.title': 'Ownership volatility panel',
  'explore.volatility.subtitle':
    'Retention and churn are estimated from rollup deltas so you can spot unstable channels before ownership losses compound.',
  'explore.volatility.hook':
    '{channel} is currently the most unstable channel at {volatility}% average volatility.',
  'explore.volatility.row':
    'Retention {retention}% • Churn {churn}% • Volatility {volatility}%',
  'explore.volatility.samples': '{count} supporting samples in daily/weekly/monthly rollups',
  'explore.volatility.note':
    'Proxy metric: use this panel to prioritize stabilization work, then confirm impact in ownership root-cause trends.',
  'explore.volatility.channel.geo': 'Geo',
  'explore.volatility.channel.aeo': 'AEO',
  'explore.volatility.channel.aio': 'AIO',
  'explore.volatility.channel.pz': 'PZ',

  // ── Source Readiness Labels ───────────────────────────────────────
  'source.label.gsc': 'Google Search Console',
  'source.label.bing': 'Bing Webmaster Tools',
  'source.label.cloudflare': 'Cloudflare Analytics',
  'source.label.pageSpeed': 'PageSpeed Insights',
  'source.label.contentAudit': 'Content Audit',
  'source.label.discoveryArtifacts': 'Discovery Artifacts',
  'source.label.citationTelemetry': 'Citation Telemetry',
  'source.label.aiReferrers': 'AI Referrer Analytics',
  'source.label.externalConsensus': 'External Consensus Signals',
  'source.label.ownershipTrendline': 'Ownership Trendline',
  'source.label.unknown': 'Source',
  'pillar.label.organicSeo': 'Organic SEO',
  'pillar.label.technicalSeo': 'Technical SEO',
  'pillar.label.aeo': 'AEO',
  'pillar.label.aio': 'AIO',
  'pillar.metric.queryCoverage': 'Query coverage',
  'pillar.metric.crossEngineValidation': 'Cross-engine validation',
  'pillar.metric.snippetCtr': 'Snippet CTR',
  'pillar.metric.coreWebVitals': 'Core Web Vitals',
  'pillar.metric.serverReliability': 'Server reliability',
  'pillar.metric.crawlIntegrity': 'Crawl integrity',
  'pillar.metric.schemaParityGate': 'Schema parity hard gate',
  'pillar.metric.freshnessGate': 'Freshness hard gate',
  'pillar.metric.discoveryReadiness': 'Discovery readiness',
  'pillar.metric.citationShare': 'Citation share',
  'pillar.metric.aiReferralShare': 'AI referral share',
  'pillar.metric.externalConsensus': 'External consensus',
  'pillar.metric.ownershipVolatility': 'Ownership volatility',

  // ── AI Features ───────────────────────────────────────────────────
  'ai.outlook': 'AI Outlook',
  'ai.chat': 'Chat with your data',
  'ai.chatPlaceholder': "Ask anything about your site's SEO…",
  'ai.forecast': 'SEO Forecast',
  'ai.rewrite': 'Content Rewrite',
  'ai.credits': '{count, plural, one {# credit} other {# credits}}',
  'ai.creditsRemaining': '{count} credits remaining',
  'ai.creditsExhausted': 'AI credits exhausted',
  'ai.topUp': 'Top up credits',
  'ai.poweredBy': 'Powered by AI',
  'ai.generating': 'Generating…',
  'ai.fallbackMode': 'Limited mode — using rule-based analysis',
  // AI: live anomaly signal banner
  'ai.anomaly.drop': '{metric} dropped {pct}% in {days, plural, one {# day} other {# days}} — this may override the forecast below',
  'ai.anomaly.spike': '{metric} spiked {pct}% in {days, plural, one {# day} other {# days}}',
  'ai.anomaly.viewExplore': 'See trend in Explore →',
  // AI: stale analysis strip
  'ai.staleness.strip': 'Forecast uses {days, plural, one {#-day} other {#-day}}-old data — live signals may differ',
  'ai.staleness.refresh': 'Refresh →',
  // AI: live diagnosis override inline label
  'ai.diagOverride.label': 'Live signal:',

  // ── Billing ───────────────────────────────────────────────────────
  'billing.currentPlan': 'Current Plan',
  'billing.upgrade': 'Upgrade',
  'billing.topUpCredits': 'Top Up Credits',
  'billing.trialDaysLeft': '{count, plural, one {# day left} other {# days left}} in trial',
  'billing.planExpiring': 'Plan expires in {count, plural, one {# day} other {# days}}',
  'billing.selectPlan': 'Select a plan',
  'billing.perMonth': '/month',
  'billing.perYear': '/year',
  'billing.savePercent': 'Save {percent}%',
  'billing.bestValue': 'Best value',
  'billing.includedCredits': '{count} AI credits included',
  'billing.prepaid': 'Prepaid',
  'billing.postpaid': 'Postpaid (usage-based)',
  'billing.topUp': 'Top Up',
  'billing.addOn': 'Add-on',

  // ── Growth Tab ─────────────────────────────────────────────────────
  'growth.capContext.heading': 'Foundation Scores',
  'growth.capContext.weakDims': '{dims} {count, plural, one {is} other {are}} weak — paths that depend on these carry lower confidence until fixed',
  'growth.capContext.allStrong': 'Foundation scores are solid — growth plan paths should be high confidence',
  'growth.capContext.fixAction': 'Fix weak dimensions in Action →',
  // Growth: data-lag confidence strip
  'growth.dataLag.strip': 'Projections use data from {days} {days, plural, one {day} other {days}} ago — confidence may be reduced',
  'growth.dataLag.refresh': 'Refresh →',

  // ── Plan Labels ───────────────────────────────────────────────────
  'billing.plan.trial': 'Trial',
  'billing.plan.pro': 'Pro',
  'billing.plan.expired': 'Expired',
  'billing.plan.free': 'Free',

  // ── Setup Banner ──────────────────────────────────────────────────
  'setup.banner.title': 'Data Sources: {connected} of {total} connected',
  'setup.banner.showDetails': '{missing} source items need setup — show details',
  'setup.banner.setupSources': 'Setup Sources',
  'setup.banner.aiCredits': 'AI Credits & Billing',
  'setup.source.gsc': 'Google Search Console',
  'setup.source.bing': 'Bing Webmaster Tools',
  'setup.source.cloudflare': 'Cloudflare Analytics',
  'setup.source.ai': 'AI Engine',
  'setup.source.pageSpeed': 'PageSpeed Insights',
  'setup.source.contentAudit': 'Content Audit',

  // ── Decision Readiness Banner ─────────────────────────────────────
  'readiness.banner.heading': 'Decision Readiness',
  'readiness.banner.state.ready': 'Ready',
  'readiness.banner.state.partial': 'Partial',
  'readiness.banner.state.blocked': 'Blocked',
  'readiness.banner.summary': '{blocked} blocked · {degraded} degraded · {info} advisory',
  'readiness.banner.showDetails': 'Show readiness details',
  'readiness.banner.sourcesSection': 'Data source coverage',
  'readiness.level.blocked': 'Blocked',
  'readiness.level.degraded': 'Degraded',
  'readiness.level.info': 'Advisory',
  'readiness.issue.noSources': 'No data sources are connected yet, so recommendations are blocked.',
  'readiness.issue.missingSources': '{count} data source connections are still missing.',
  'readiness.issue.dataLag': 'Data is {days} days behind; confidence is reduced until the next refresh.',
  'readiness.issue.aiNotConnected': 'AI source is not connected; AI-assisted insights stay in limited mode.',
  'readiness.issue.aiAccessLimited': 'AI connection exists but access is currently limited by plan or credits.',
  'readiness.issue.analysisPending': 'Initial AI analysis has not completed yet.',
  'readiness.issue.lowCredits': 'AI credits are low ({count} remaining).',
  'readiness.issue.planInactive': 'Your paid plan is inactive, which limits premium AI features.',
  'readiness.issue.sourceUnlock': 'Connect {source} to unlock {count} blocked metrics.',

  // ── Credit Bar ────────────────────────────────────────────────────
  'credits.label': '{count, plural, one {credit} other {credits}}',
  'credits.noCredits': 'No AI credits',
  'credits.lowCredits': 'Low credits',
  'credits.topUp': 'top up',
  'credits.renew': 'renew',
  'credits.reactivate': 'reactivate',
  'credits.planExpired': 'Plan expired',
  'credits.expiring': '{days}d remaining',
  'credits.manageBilling': 'Manage billing',

  // ── Common (additions) ────────────────────────────────────────────
  'common.dismiss': 'Dismiss',

  // ── Settings ──────────────────────────────────────────────────────
  'settings.title': 'Settings',
  'settings.dataSources': 'Connected Data Sources',
  'settings.schedule': 'Report Schedule',
  'settings.emailPrefs': 'Email Preferences',
  'settings.apiKey': 'API Key',
  'settings.saved': 'Settings saved',
  'settings.connect': 'Connect',
  'settings.disconnect': 'Disconnect',
  'settings.connected': 'Connected',
  'settings.accessWithoutGsc':
    'You can access settings with any connected data source — Google Search Console is not required.',
  'settings.platformCredentials': 'Platform Credentials',

  // ── Authentication ────────────────────────────────────────────────
  'auth.signIn': 'Sign in with Google',
  'auth.signOut': 'Sign out',
  'auth.welcomeBack': 'Welcome back',
  'auth.notYou': 'Not you?',
  'auth.connecting': 'Connecting your Google Search Console…',
  'auth.connectCloudflare': 'Connect Cloudflare',
  'auth.connectGA4': 'Connect Firebase / GA4',
  'auth.connectVercel': 'Connect Vercel',
  'auth.connectNetlify': 'Connect Netlify',
  'auth.noGscAlternatives':
    "Don't have Google Search Console? Connect another data source to get started.",
  'auth.validating': 'Validating credentials…',
  'auth.connected': 'Connected! Redirecting to your cockpit…',
  'auth.connectionFailed': 'Connection failed — please check your credentials.',
  'auth.apiKeyRequired': 'API key is required',

  // ── Errors ────────────────────────────────────────────────────────
  'error.generic': 'Something went wrong. Please try again.',
  'error.network': 'Connection error — check your internet and try again.',
  'error.timeout': 'Request timed out. Please try again.',
  'error.unauthorized': 'Session expired. Please sign in again.',
  'error.rateLimit': 'Too many requests. Please wait {seconds} seconds.',
  'error.copyFailed': 'Copy failed — try manually',
  'error.refreshFailed': 'Refresh failed: {error}',

  // ── Platform: Google Search Console ───────────────────────────────
  'platform.gsc.displayName': 'Google Search Console',
  'platform.gsc.description': 'Organic search performance — clicks, impressions, position, CTR',

  // ── Platform: Cloudflare ──────────────────────────────────────────
  'platform.cloudflare.displayName': 'Cloudflare Analytics',
  'platform.cloudflare.description': 'Edge traffic — visitors, requests, bots, cache, status codes',
  'platform.cloudflare.field.token.label': 'API Token',
  'platform.cloudflare.field.token.help': 'Create at dash.cloudflare.com → My Profile → API Tokens',
  'platform.cloudflare.field.zoneId.label': 'Zone ID',
  'platform.cloudflare.field.zoneId.help': "Found on your domain's overview page in Cloudflare",
  'platform.cloudflare.error.missingCredentials': 'API Token and Zone ID are required',
  'platform.cloudflare.error.zoneNotFound': 'Zone not found — check your Zone ID',
  'platform.cloudflare.error.invalidToken':
    'Invalid API token — check permissions (Zone Analytics:Read required)',

  // ── Platform: Bing ────────────────────────────────────────────────
  'platform.bing.displayName': 'Bing Webmaster Tools',
  'platform.bing.description': 'Bing search visibility — queries, pages, crawl stats',
  'platform.bing.field.apiKey.label': 'API Key',
  'platform.bing.field.apiKey.help': 'From Bing Webmaster Tools → Settings → API Access',

  // ── Platform: PageSpeed ───────────────────────────────────────────
  'platform.pagespeed.displayName': 'PageSpeed Insights',
  'platform.pagespeed.description': 'Core Web Vitals — LCP, CLS, INP, TTFB, performance score',
  'platform.pagespeed.field.apiKey.label': 'API Key (optional)',
  'platform.pagespeed.field.apiKey.help': 'Increases rate limit. Works without key at lower quota.',

  // ── Platform: Firebase / GA4 ─────────────────────────────────────
  'platform.firebase.displayName': 'Firebase / GA4',
  'platform.firebase.description':
    'User behaviour — sessions, pageviews, bounce rate, events, conversions',
  'platform.firebase.field.propertyId.label': 'GA4 Property ID',
  'platform.firebase.field.propertyId.help':
    'Format: properties/123456789. Found in GA4 → Admin → Property Details',
  'platform.firebase.error.missingCredentials': 'GA4 Property ID and Access Token are required',
  'platform.firebase.error.invalidToken':
    'Invalid or expired access token — re-authenticate with Google',
  'platform.firebase.error.propertyNotFound':
    'GA4 property not found — check your Property ID (format: properties/123456789)',
  'platform.firebase.error.apiError': 'GA4 API error: {status} {statusText}',
  'platform.firebase.cap.sessions': 'Sessions',
  'platform.firebase.cap.pageviews': 'Page Views',
  'platform.firebase.cap.bounceRate': 'Bounce Rate',
  'platform.firebase.cap.sessionDuration': 'Avg Session Duration',
  'platform.firebase.cap.events': 'Event Tracking',
  'platform.firebase.cap.conversions': 'Conversions',
  'platform.firebase.cap.trafficSources': 'Traffic Sources',
  'platform.firebase.cap.activeUsers': 'Active Users',
  'platform.firebase.cap.newVsReturning': 'New vs Returning Users',

  // ── Platform: Vercel ──────────────────────────────────────────────
  'platform.vercel.displayName': 'Vercel Analytics',
  'platform.vercel.description': 'Edge analytics — visitors, web vitals, top pages',
  'platform.vercel.field.token.label': 'API Token',
  'platform.vercel.field.token.help': 'From vercel.com → Settings → Tokens',
  'platform.vercel.field.projectId.label': 'Project ID',
  'platform.vercel.field.projectId.help': 'From your project settings',
  'platform.vercel.error.missingCredentials': 'API Token and Project ID are required',
  'platform.vercel.error.invalidToken':
    'Invalid API Token — generate one at vercel.com → Settings → Tokens',
  'platform.vercel.error.projectNotFound':
    'Project not found — check your Project ID in project settings',
  'platform.vercel.error.apiError': 'Vercel API error: {status}',
  'platform.vercel.error.speedInsightsError': 'Speed Insights API error: {status}',
  'platform.vercel.cap.visitors': 'Unique Visitors',
  'platform.vercel.cap.pageviews': 'Page Views',
  'platform.vercel.cap.webVitals': 'Web Vitals (CWV)',
  'platform.vercel.cap.topPages': 'Top Pages',
  'platform.vercel.cap.referrers': 'Top Referrers',
  'platform.vercel.cap.countries': 'Traffic by Country',
  'platform.vercel.cap.devices': 'Device Breakdown',
  'platform.vercel.cap.speed': 'Speed Insights',

  // ── Platform: Netlify ─────────────────────────────────────────────
  'platform.netlify.displayName': 'Netlify Analytics',
  'platform.netlify.description': 'Server-side analytics — pageviews, visitors, bandwidth',
  'platform.netlify.field.token.label': 'Personal Access Token',
  'platform.netlify.field.token.help': 'From app.netlify.com → User Settings → Applications',
  'platform.netlify.field.siteId.label': 'Site ID',
  'platform.netlify.field.siteId.help': 'From Site Settings → General → Site ID',
  'platform.netlify.error.missingCredentials': 'Personal Access Token and Site ID are required',
  'platform.netlify.error.invalidToken':
    'Invalid access token — generate one at app.netlify.com → User Settings → Applications',
  'platform.netlify.error.siteNotFound':
    'Site not found — check your Site ID in Site Settings → General',
  'platform.netlify.error.apiError': 'Netlify API error: {status}',
  'platform.netlify.cap.visitors': 'Unique Visitors',
  'platform.netlify.cap.pageviews': 'Page Views',
  'platform.netlify.cap.bandwidth': 'Bandwidth Usage',
  'platform.netlify.cap.topPages': 'Top Pages',
  'platform.netlify.cap.topSources': 'Top Sources',
  'platform.netlify.cap.notFound': '404 Pages',
  'platform.netlify.cap.statusCodes': 'Status Code Breakdown',

  // ── Action Center: Completion UX ──────────────────────────────────
  'action.completion.subtitle': 'Task completed successfully',
  'action.completion.expectedImpact': 'Expected impact',
  'action.completion.defaultMetric': 'Performance',
  'action.completion.timelineTitle': 'Impact tracking timeline',
  'action.completion.step.now': 'Now',
  'action.completion.step.nowDesc': 'Baseline captured',
  'action.completion.step.7d': '7 days',
  'action.completion.step.7dDesc': 'Early signals',
  'action.completion.step.14d': '14 days',
  'action.completion.step.14dDesc': 'Trend emerges',
  'action.completion.step.28d': '28 days',
  'action.completion.step.28dDesc': 'Full measurement',
  'action.completion.streak': '{count, plural, one {# task} other {# tasks}} completed',
  'action.completion.resultsMeta': 'Results will appear in your Pulse tab and Impact Ledger.',
  'action.completion.continueBtn': 'Continue',
  'action.noteDefault': 'Completed from cockpit',
  'action.allPagesNote': 'All pages processed from cockpit',
  'action.error.notFound': 'Priority not found',
  // ...existing code...
  'action.definitionOfDone': 'Definition of Done',
  'action.outcomeDefault':
    'Complete this task to improve your search visibility and drive more organic traffic.',
  'action.error.pageSaveFailed':
    '⚠️ Page completion may not have been saved — check your connection',
  'action.error.completionNotRecorded':
    '⚠️ Completion may not have been recorded — please check and retry',
  'action.pageMarkedDone': 'Page marked done — {remaining} remaining',
  'action.nextPriorityReady': '💡 Next priority ready: "{title}"',
  'action.noSimilarPages': 'No similar pages found',
  'action.startingSimilar': 'Starting next similar task…',

  // ── Auth Gate Page — Landing Copy ─────────────────────────────────
  'auth.gate.heroLabel': 'For site owners who do their own SEO',
  'auth.gate.heroTitle': 'Know what changed.\nWhy it matters.\nWhat to do next.',
  'auth.gate.heroSub':
    'Most SEO tools show you charts and leave you to figure out what they mean. This one diagnoses whats happening in your search data, prescribes the single highest-impact action, and measures whether it worked — so the next recommendation is even better.',
  'auth.gate.pageTitle': 'Know what changed, why it matters, what to do next',
  'auth.gate.metaDescription':
    'Your search data, interpreted. Not another dashboard — an operating system for organic growth. Connect Google Search Console and get actionable insights in 30 seconds.',

  // Auth Gate — Feature Differentiation
  'auth.gate.diffTitle': 'This isn\u2019t another SEO dashboard',
  'auth.gate.diff.diagnoses.title': 'Diagnoses, not dashboards',
  'auth.gate.diff.diagnoses.desc':
    'A causal diagnostic engine reads your data and tells you <strong>why</strong> impressions went up but clicks didn\u2019t. Not a chart \u2014 a diagnosis with a next step.',
  'auth.gate.diff.diagnoses.instead':
    'Other tools: \u201CHere\u2019s a graph. You figure it out.\u201D',
  'auth.gate.diff.learns.title': 'It learns from your actions',
  'auth.gate.diff.learns.desc':
    'Complete a task, and the system measures the impact. Did clicks increase? Did rankings improve? That feedback sharpens every future recommendation.',
  'auth.gate.diff.learns.instead':
    'Other tools: give the same advice whether you follow it or not.',
  'auth.gate.diff.contradictions.title': 'Spots contradictions',
  'auth.gate.diff.contradictions.desc':
    'Detects when your metrics don\u2019t add up \u2014 like impressions growing while clicks flatline, or position improving but CTR dropping. Surfaces the real problem, not just the symptom.',
  'auth.gate.diff.contradictions.instead': 'Other tools: show each metric in isolation.',
  'auth.gate.diff.oneAction.title': 'One action at a time',
  'auth.gate.diff.oneAction.desc':
    'Today\u2019s single most impactful task, with step-by-step instructions. Three tasks per week. Changes are measured automatically.',
  'auth.gate.diff.oneAction.instead': 'Other tools: \u201CWe found 847 issues. Fix them all.\u201D',

  // Auth Gate — Data Sources Section
  'auth.gate.sources.label': 'Connect any source \u2014 or several',
  'auth.gate.sources.desc':
    'Start with whichever source you have. Google Search Console shows search rankings. Firebase/GA4 shows user sessions and conversions. Cloudflare shows edge traffic and bot visits. Add more sources anytime from Settings \u2014 each one deepens the picture.',
  'auth.gate.sources.legend.included': 'included with Google sign-in',
  'auth.gate.sources.legend.credentials': 'bring your own credentials',
  'auth.gate.sources.legend.addon': 'add-on integration',

  // Auth Gate — Alternative Connections
  'auth.gate.altConnect.divider': 'Don\u2019t have Google Search Console?',
  'auth.gate.altConnect.cfSubmit': 'Connect & view your cockpit',
  'auth.gate.altConnect.ga4Desc':
    'GA4 uses the same Google sign-in as Search Console. We\u2019ll request analytics read-only access instead.',
  'auth.gate.altConnect.ga4Submit': 'Sign in with Google (Analytics)',
  'auth.gate.altConnect.validateError.cfFields': 'Please enter both API Token and Zone ID.',
  'auth.gate.altConnect.validateError.ga4Field':
    'Please enter your GA4 Property ID (e.g. properties/123456789).',

  // Auth Gate — CTA Section
  'auth.gate.cta.trialBadge': 'GUIDED SETUP',
  'auth.gate.cta.trialTitle': 'Connect your site',
  'auth.gate.cta.trialDesc':
    'Sign in with Google, pick your site, and your cockpit is ready. Most first connections complete in under a minute.',
  'auth.gate.cta.trialStep1': 'Sign in with your Google account',
  'auth.gate.cta.trialStep2': 'Pick which site to analyze',
  'auth.gate.cta.trialStep3': 'Read this week\u2019s headline \u2014 done',
  'auth.gate.cta.connectGoogle': 'Connect Google Account',
  'auth.gate.cta.connectGoogleLoading': 'Opening Google Sign-in\u2026',
  'auth.gate.cta.enterpriseBadge': 'ENTERPRISE',
  'auth.gate.cta.enterpriseTitle': 'Self-hosted deployment',
  'auth.gate.cta.enterpriseDesc':
    'Run the cockpit on your own Cloudflare account. Full data sovereignty, custom domain, white-label branding.',
  'auth.gate.cta.enterpriseStep1': 'Your Cloudflare account, your data',
  'auth.gate.cta.enterpriseStep2': 'Custom domain & branding',
  'auth.gate.cta.enterpriseStep3': 'Multi-site management',
  'auth.gate.cta.requestCallback': 'Request a call back',
  'auth.gate.cta.reconnectGoogle': 'Reconnect Google Account',
  'auth.gate.cta.reconnecting': 'Reconnecting\u2026',

  // Auth Gate — Enterprise Form
  'auth.gate.enterprise.nameLabel': 'Name *',
  'auth.gate.enterprise.companyLabel': 'Company',
  'auth.gate.enterprise.emailLabel': 'Email *',
  'auth.gate.enterprise.phoneLabel': 'Phone *',
  'auth.gate.enterprise.submit': 'Submit inquiry',
  'auth.gate.enterprise.submitting': 'Submitting...',
  'auth.gate.enterprise.thankYou': 'Thank you',
  'auth.gate.enterprise.thankYouDesc': 'We\u2019ll get back to you within 24 hours.',

  // ── Plan Gating ───────────────────────────────────────────────────
  'plan.locked.title': 'Pro Feature',
  'plan.locked.desc': 'This feature requires a Pro or Enterprise plan.',
  'plan.locked.upgradeBtn': 'Upgrade to unlock',
  'plan.locked.aiForecasts': 'AI-powered SEO forecasts are available on Pro plans.',
  'plan.locked.contentRewrites': 'AI content rewrites with reasoning are available on Pro plans.',
  'plan.locked.contentDepth': 'Content depth analysis is available on Pro plans.',
  'plan.locked.schemaGenerator': 'Schema markup generator is available on Pro plans.',
  'plan.locked.insufficientCredits': 'Insufficient AI credits. Top up to continue.',
  'plan.locked.activePlanRequired': 'An active plan is required for AI features.',
  'plan.tier.free': 'Free',
  'plan.tier.starter': 'Starter',
  'plan.tier.growth': 'Growth',
  'plan.tier.pro': 'Pro',
  'plan.tier.enterprise': 'Enterprise',

  // Auth Gate — Insight Preview
  'auth.gate.insight.liveLabel': 'LIVE EXAMPLE',
  'auth.gate.insight.headline':
    'Impressions grew 36% but clicks didn\u2019t follow \u2014 snippet gap',
  'auth.gate.insight.body':
    'More people are seeing your site in search results but aren\u2019t choosing to click. Your titles and meta descriptions need to be more compelling, or you\u2019re ranking too low for searchers to notice you.',
  'auth.gate.insight.kpi1Label': 'People who saw you',
  'auth.gate.insight.kpi2Label': 'People who chose you',
  'auth.gate.insight.kpi3Label': 'Avg position',
  'auth.gate.insight.soWhatStrong': 'The interpretation:',
  'auth.gate.insight.soWhatBody':
    'This is a real headline from a {productName} user. Not a chart. Not a number. A sentence that tells you what happened and why \u2014 so you know what to do without being an SEO expert.',

  // Auth Gate — Four Views
  'auth.gate.layers.title': 'Four views, one cockpit',
  'auth.gate.layers.pulse.title': 'Pulse',
  'auth.gate.layers.pulse.tag': 'INCLUDED',
  'auth.gate.layers.pulse.desc':
    '5-second glance. What happened this week, summarized in a headline. KPI strip with human-readable labels. Traffic trend. Weekly mission card.',
  'auth.gate.layers.action.title': 'Action',
  'auth.gate.layers.action.tag': 'INCLUDED',
  'auth.gate.layers.action.desc':
    'Today\u2019s work. Three prioritized tasks with step-by-step guides, quick wins grouped by page, progress tracking. Complete one, get the next.',
  'auth.gate.layers.explore.title': 'Explore',
  'auth.gate.layers.explore.tag': 'INCLUDED',
  'auth.gate.layers.explore.desc':
    'Deep dive when you want it. Keyword rankings, geographic reach, search intent mapping, health diagnostics, competitor leaderboard. 15+ data cards, each with a \u201CSo what?\u201D summary.',
  'auth.gate.layers.ai.title': 'AI',
  'auth.gate.layers.ai.tag': 'AI CREDITS',
  'auth.gate.layers.ai.desc':
    'Ask your data anything. Content rewrites with reasoning. SEO forecasts. Schema markup generator. Uses AI credits \u2014 you control exactly how much you spend.',

  // Auth Gate — Footer & Welcome-back
  'auth.gate.footer': '{productName} \u00B7 Built on Cloudflare Workers \u00B7 {demoLink}',
  'auth.gate.footerDemo': 'Demo',
  'auth.gate.welcomeBack.continueBtn': 'Continue to your cockpit',
  'auth.gate.welcomeBack.divider': 'or',
  'auth.gate.welcomeBack.differentAccount': 'Sign in with a different Google account',
  'auth.gate.welcomeBack.notYou': 'Not {email}?',
  'auth.gate.welcomeBack.useOther': 'Use a different account',
  'auth.gate.welcomeBack.sessionExpired': 'Session expired \u2014 redirecting to Google\u2026',
  'auth.gate.welcomeBack.connectionError': 'Connection error \u2014 trying Google sign-in\u2026',

  // ── Notification Messages ─────────────────────────────────────────
  'notification.anomaly.title': 'Anomaly Detected',
  'notification.anomaly.desc': '{metric} changed by {delta}% compared to the previous period.',
  'notification.weeklyDigest.title': 'Weekly SEO Digest',
  'notification.weeklyDigest.desc': 'Your weekly summary for {site} is ready.',
  'notification.creditExhausted.title': 'AI Credits Exhausted',
  'notification.creditExhausted.desc':
    'You\u2019ve used all your AI credits. Top up to continue using AI features.',

  // ── API Error Messages (agent-facing) ─────────────────────────────
  'api.error.rateLimited': 'Rate limited \u2014 try again in {seconds} seconds',
  'api.error.unauthorized': 'Session expired. Please sign in again.',
  'api.error.forbidden': 'You do not have permission to access this resource.',
  'api.error.notFound': 'The requested resource was not found.',
  'api.error.badRequest': 'Invalid request. Check your parameters and try again.',
  'api.error.internalError': 'An unexpected error occurred. Please try again later.',

  // ── Admin Dashboard ───────────────────────────────────────────────
  'admin.dashboard.title': 'Admin Dashboard',
  'admin.dashboard.tenantOverview': 'Tenant Overview',
  'admin.dashboard.systemHealth': 'System Health',
  'admin.dashboard.activeUsers': 'Active Users',
  'admin.dashboard.totalTenants': 'Total Tenants',
  'admin.dashboard.revenueToday': 'Revenue Today',
  'admin.dashboard.errorRate': 'Error Rate',

  // ── Branding / White-Label Settings ───────────────────────────────
  'settings.branding.title': 'White-Label Branding',
  'settings.branding.description':
    'Customize the look and feel of your cockpit instance. Changes apply to all pages and emails.',
  'settings.branding.productName': 'Product Name',
  'settings.branding.productNameHint': 'Replaces "Visibility Engine" throughout the UI',
  'settings.branding.logoUrl': 'Logo URL',
  'settings.branding.logoUrlHint':
    'Square image (min 64\u00D764px). Leave blank to use the default glyph.',
  'settings.branding.primaryColor': 'Primary Color',
  'settings.branding.primaryColorHint': 'Used for buttons, links, and accent elements',
  'settings.branding.accentBgColor': 'Accent Background',
  'settings.branding.accentBgColorHint': 'Light background for highlighted areas',
  'settings.branding.supportEmail': 'Support Email',
  'settings.branding.supportEmailHint': 'Shown in footer and email templates',
  'settings.branding.reset': 'Reset to Defaults',
  'settings.branding.resetConfirm': 'Reset all branding to platform defaults?',
  'settings.branding.saved': 'Branding settings saved',
  'settings.branding.preview': 'Live Preview',
  'settings.branding.previewHint': 'Changes are previewed here before saving',

  // ── Guided Tour (P3.1) ──────────────────────────────
  'tour.skipBtn': 'Skip tour',
  'tour.nextBtn': 'Next',
  'tour.doneBtn': 'Done',
  'tour.pulse.title': 'Pulse',
  'tour.pulse.text': 'Your weekly headline — one sentence that tells you what changed and why.',
  'tour.action.title': 'Action',
  'tour.action.text': "Today's single most impactful task. Do this, and watch the needle move.",
  'tour.explore.title': 'Explore',
  'tour.explore.text': 'Deep-dive into keywords, pages, and health scores.',
  'tour.ai.title': 'AI',
  'tour.ai.text': 'Ask your data anything — rewrites, forecasts, and recommendations.',

  // ── First-Run Banner (P3.2) ─────────────────────────
  'firstRun.welcome': 'Welcome to {productName}!',
  'firstRun.headline': "Here's your first headline",
  'firstRun.loop.read': 'Read your insight',
  'firstRun.loop.act': 'Take the action',
  'firstRun.loop.measure': 'Measure the impact',
  'firstRun.loop.repeat': 'Repeat',
  'firstRun.dismiss': 'Got it',

  // ── Rate Limiting (P3.4) ────────────────────────────
  'error.rateLimitRetry': 'Too many requests. Please wait {seconds} seconds and try again.',

  // ── Share System ──────────────────────────────────────
  // Management page
  'share.title': 'Share Links',
  'share.subtitle':
    'Give freelancers, clients, and partners scoped access to your cockpit — no signup needed.',
  'share.create': 'Create Share Link',
  'share.createDescription': 'Choose which views to share and what the recipient can do.',
  'share.noShares': 'No active share links yet. Create one to collaborate with your team.',
  'share.quotaLabel': '{used} of {max} shares used',
  'share.quotaFull': 'Share limit reached. Upgrade for more.',

  // Scope labels
  'share.scope.pulse': 'Pulse',
  'share.scope.pulseDescription': 'Weekly headline, key metrics, and trend direction',
  'share.scope.action': 'Action',
  'share.scope.actionDescription': 'Priority tasks with progress tracking',
  'share.scope.explore': 'Explore',
  'share.scope.exploreDescription': 'Keywords, pages, data tables, and charts',
  'share.scope.ai': 'AI',
  'share.scope.aiDescription': 'AI-powered analysis and recommendations',
  'share.scope.report': 'Report',
  'share.scope.reportDescription': 'Print-optimized read-only summary',

  // Role labels
  'share.role.viewer': 'Viewer',
  'share.role.viewerDescription': 'Can see data but not modify anything',
  'share.role.collaborator': 'Collaborator',
  'share.role.collaboratorDescription': 'Can mark tasks as done and add notes',
  'share.role.contributor': 'Contributor',
  'share.role.contributorDescription': 'Can interact with AI and trigger crawls',

  // Expiry labels
  'share.expiry.short': '7 days',
  'share.expiry.medium': '30 days',
  'share.expiry.long': '90 days',
  'share.expiry.permanent': '1 year',

  // Status labels
  'share.status.active': 'Active',
  'share.status.paused': 'Paused',
  'share.status.revoked': 'Revoked',
  'share.status.expired': 'Expired',

  // Actions
  'share.action.copy': 'Copy Link',
  'share.action.copied': 'Link copied!',
  'share.action.pause': 'Pause',
  'share.action.resume': 'Resume',
  'share.action.revoke': 'Revoke',
  'share.action.revokeConfirm':
    'Revoke this share link? The recipient will lose access immediately.',
  'share.action.label': 'Label (optional)',
  'share.action.labelPlaceholder': 'e.g. "SEO freelancer — May report"',

  // Share button labels (used across all task touchpoints)
  'share.button.share': 'Share',
  'share.button.shareTask': 'Share this task',
  'share.button.copyContext': 'Copy context',
  'share.button.copyContextJSON': 'Copy task context as JSON',
  'share.button.copyFullContext': 'Copy full task context as JSON',
  'share.button.shareOutcome': 'Share outcome',
  'share.button.shareResult': 'Share result',
  'share.button.copyOutcomeContext': 'Copy outcome context',
  'share.button.contextLabel': 'Context',

  // Share toasts (clipboard feedback)
  'share.toast.gathering': 'Gathering task context…',
  'share.toast.contextCopied': 'Full task context copied as JSON',
  'share.toast.linkCopied': 'Share link copied!',
  'share.toast.copyFailed': 'Failed to copy — check permissions',
  'share.toast.createFailed': 'Failed to create share link',
  'share.toast.couldNotCreate': 'Could not create share link',
  'share.toast.taskNotFound': 'Task not found',
  'share.toast.emailSent': 'Share link sent via email!',
  'share.toast.emailFailed': 'Failed to send email — link copied instead',
  'share.toast.downloadStarted': 'JSON file downloading…',

  // Share channels
  'share.channel.copyLink': 'Copy link',
  'share.channel.email': 'Email',
  'share.channel.whatsapp': 'WhatsApp',
  'share.channel.slack': 'Slack',
  'share.channel.download': 'Download JSON',
  'share.channel.menuTitle': 'Share this task',
  'share.channel.emailPlaceholder': 'recipient@example.com',
  'share.channel.sendEmail': 'Send',
  'share.channel.emailSubject': 'SEO task shared with you: {title}',

  // Share view (recipient)
  'share.view.banner': 'Shared view — {scopes} · {role}',
  'share.view.expiresIn': 'Expires in {days} days',
  'share.view.expired': 'This share link has expired',
  'share.view.invalid': 'This share link is no longer valid',
  'share.view.paused': 'This share link has been paused by the owner',

  // CTA
  'share.cta.poweredBy': 'Powered by {productName}',
  'share.cta.startFree': 'Start Free →',
  'share.cta.seeYourData': 'See your own data — takes 60 seconds',
  'share.cta.getOwnDashboard': 'Get Your Own Dashboard →',

  // Errors
  'share.error.scopeNotAllowed':
    'Your plan doesn\'t include the "{scope}" scope. Upgrade to unlock it.',
  'share.error.roleNotAllowed': 'The "{role}" role requires a higher plan.',
  'share.error.quotaExceeded': "You've reached the share limit for your plan ({max} active).",
  'share.error.invalidExpiry': "That expiry duration isn't available on your plan.",
  'share.error.labelTooLong': 'Label must be under {max} characters.',
  'share.error.noScopes': 'Select at least one scope to share.',

  // ── Free Audit Funnel ───────────────────────────────────────────
  'audit.pageTitle': 'Free Search Visibility Diagnostic',
  'audit.subtitle': 'Enter any URL for an instant search visibility check. No login required.',
  'audit.cta.run': 'Audit now',
  'audit.cta.running': 'Analyzing…',
  'audit.cta.another': '← Audit another URL',
  'audit.cta.unlock': 'Unlock My Data →',
  'audit.cta.connectGSC': 'Connect GSC — Free →',
  'audit.cta.sendReport': 'Send my report & track changes weekly →',
  'audit.cta.differentEmail': 'Use a different email',
  'audit.score.excellent': 'Excellent',
  'audit.score.good': 'Good',
  'audit.score.needsWork': 'Needs work',
  'audit.score.poor': 'Poor',
  'audit.score.critical': 'Critical',
  'audit.section.onPage': 'On-Page Checks',
  'audit.section.topics': 'Topic Coverage',
  'audit.section.serp': 'SERP Preview',
  'audit.section.potential': 'Visibility Potential',
  'audit.section.keywords': 'Keyword Rankings',
  'audit.section.traffic': 'Traffic Trends',
  'audit.section.decay': 'Content Decay',
  'audit.section.aiRecs': 'AI Recommendations',
  'audit.section.history': 'Historical Trends',
  'audit.section.rewrites': 'AI Content Rewrites',
  'audit.section.backlinks': 'Backlink Monitor',
  'audit.tier.public': 'Level 1 — Public Audit',
  'audit.tier.trial': 'Level 2 — Connect GSC',
  'audit.tier.paid': 'Level 3 — Growth Plan',
  'audit.blurred.keywords': 'Connect GSC to reveal your actual keywords & rankings',
  'audit.blurred.traffic': 'Connect GSC to see real traffic trends over time',
  'audit.blurred.decay': 'Connect GSC to detect content decay before it costs you traffic',
  'audit.blurred.aiRecs': 'Connect GSC for AI-powered optimization recommendations',
  'audit.blurred.history': 'Upgrade to Growth for 90-day historical trend analysis',
  'audit.blurred.rewrites': 'Upgrade to Growth for AI-generated content rewrites',
  'audit.blurred.backlinks': 'Upgrade to Growth for backlink monitoring & alerts',
  'audit.potential.label': 'Visibility Potential',
  'audit.potential.niche': 'Niche topic — estimated {min}–{max} impressions/month',
  'audit.potential.moderate': 'Moderate competition — estimated {min}–{max} impressions/month',
  'audit.potential.competitive': 'Competitive topic — estimated {min}–{max} impressions/month',
  'audit.potential.unlockCTA': 'Your actual impressions are ░░░░. Connect GSC to reveal them.',
  'audit.contact.found': 'We found these contacts on your site:',
  'audit.contact.confirm': "We'll email your report here and track your score weekly.",
  'audit.contact.fallback': 'Enter your email to save your report & get weekly score tracking',
  'audit.contact.privacy': 'One report + weekly score updates. Unsubscribe anytime.',
  'audit.topic.coverage': 'Your page covers these topics:',
  'audit.topic.missing': "Related topics your competitors cover that you don't:",
  'audit.topic.gapLabel': 'Topic gap',
  'audit.serp.preview': 'How your page appears in Google:',
  'audit.serp.truncated': 'Title will be truncated in search results',
  'audit.error.rateLimit': 'Rate limit exceeded. Please try again in an hour.',
  'audit.error.fetchFailed':
    'Failed to fetch the page: {error}. Make sure the URL is publicly accessible.',
  'audit.error.invalidUrl': 'Invalid URL format. Please enter a valid website address.',
  'audit.error.invalidProtocol': 'Only HTTP and HTTPS URLs are supported.',
  'audit.error.privateNetwork': 'Cannot audit internal or private network addresses.',
  'audit.email.subject': 'Your Visibility Diagnostic: {grade} ({score}/100)',
  'audit.email.scoreChanged': 'Your visibility score changed: {oldGrade} → {newGrade} ({delta})',
  'audit.email.inviteSubject': '{siteName} — your free visibility report is ready',

  // CSV Export
  'export.csv': 'Export CSV',
  'export.csvDownloaded': '{count} rows exported',
  'export.noData': 'No data to export',
  'export.json': 'Export JSON',
  'export.print': 'Print',
  'export.shareLink': 'Share Link',

  // ── Agent Execution Queue ──────────────────────────────────────────────
  'agent.tab.label': 'Agent',
  'agent.tab.subtitle': 'Autopilot',
  'agent.heading': 'Agent Control Center',
  'agent.subheading': 'Automated actions detected, proposed, and verified',

  // Queue sections
  'agent.section.pendingApproval': 'Pending Approval',
  'agent.section.pendingApproval.desc': 'Agent-proposed fixes awaiting your review',
  'agent.section.inFlight': 'In Flight',
  'agent.section.inFlight.desc': 'Actions currently executing or awaiting measurement',
  'agent.section.winsLedger': 'Wins Ledger',
  'agent.section.winsLedger.desc': 'Verified impact from completed actions',
  'agent.section.operatingMode': 'Operating Mode',
  'agent.section.operatingMode.desc':
    'How recommendations are filtered and prioritized for your plan',
  'agent.section.policy': 'Automation Policy',
  'agent.section.policy.desc': 'Control what agents can do automatically',

  // Operating mode control
  'agent.operatingMode.current': 'Current mode',
  'agent.operatingMode.confidenceThreshold': 'Minimum confidence',
  'agent.operatingMode.confidenceHint':
    'Recommendations scoring below this level are held back from your priority list',
  'agent.operatingMode.source.explicit-mode': 'Set explicitly for this session',
  'agent.operatingMode.source.app-state': 'Set from account preferences',
  'agent.operatingMode.source.subscription-tier': 'Derived from your plan',
  'agent.operatingMode.source.fallback': 'Default mode',
  'agent.operatingMode.compareHeading': 'Available modes',
  'agent.operatingMode.compare.mode': 'Mode',
  'agent.operatingMode.compare.focus': 'Focus',
  'agent.operatingMode.activeRowLabel': 'Active mode: {label}',
  'agent.operatingMode.settingsLinkAria': 'Manage subscription plan to change operating mode',
  'agent.operatingMode.changeHint':
    'Mode is tied to your subscription plan. Upgrade to unlock more aggressive prioritization.',
  'agent.operatingMode.openSettings': 'Manage plan',
  'agent.operatingMode.mode.essential.label': 'Essential',
  'agent.operatingMode.mode.essential.summary':
    'Protect baseline visibility and technical integrity.',
  'agent.operatingMode.mode.survival.label': 'Survival',
  'agent.operatingMode.mode.survival.summary': 'Stabilize declines with reliable, fast wins.',
  'agent.operatingMode.mode.sustenance.label': 'Sustenance',
  'agent.operatingMode.mode.sustenance.summary':
    'Compound gains with balanced quality and economics.',
  'agent.operatingMode.mode.growth.label': 'Growth',
  'agent.operatingMode.mode.growth.summary':
    'Accelerate share capture across search and answer surfaces.',

  // Queue item states
  'agent.status.proposed': 'Proposed',
  'agent.status.pending_approval': 'Awaiting Approval',
  'agent.status.auto_approved': 'Auto-Approved',
  'agent.status.approved': 'Approved',
  'agent.status.executing': 'Executing',
  'agent.status.completed': 'Completed',
  'agent.status.measured': 'Measured',
  'agent.status.rejected': 'Rejected',
  'agent.status.policy_denied': 'Policy Denied',
  'agent.status.failed': 'Failed',
  'agent.status.rolled_back': 'Rolled Back',
  'agent.status.expired': 'Expired',

  // Actions
  'agent.action.approve': 'Approve',
  'agent.action.approveAll': 'Approve All',
  'agent.action.reject': 'Reject',
  'agent.action.rollback': 'Rollback',
  'agent.action.retry': 'Retry',
  'agent.action.viewDetails': 'View Details',
  'agent.action.dismiss': 'Dismiss',

  // Risk levels
  'agent.risk.low': 'Low Risk',
  'agent.risk.medium': 'Medium Risk',
  'agent.risk.high': 'High Risk',

  // Approval modes
  'agent.approvalMode.manual': 'Manual — all actions require your approval',
  'agent.approvalMode.semi_auto': 'Semi-Auto — low-risk actions auto-approve',
  'agent.approvalMode.full_auto': 'Full Auto — all actions auto-approve (policy limits apply)',

  // Origins
  'agent.origin.insights_engine': 'Insights Engine',
  'agent.origin.growth_path': 'Growth Path',
  'agent.origin.mcp_tool': 'MCP Agent',
  'agent.origin.agent_api': 'Agent API',
  'agent.origin.user_manual': 'Manual',

  // Impact / measurement
  'agent.impact.positive': 'Positive — target met',
  'agent.impact.neutral': 'Neutral — partial improvement',
  'agent.impact.negative': 'Negative — below target',
  'agent.impact.pending': 'Measuring — {days} days remaining',
  'agent.impact.cumulative': '+{clicks} clicks/month from {count} verified actions',
  'agent.impact.noWins': 'No verified wins yet. Approve an action to get started.',

  // Empty states
  'agent.empty.queue': 'No pending actions. The agent will propose fixes when issues are detected.',
  'agent.empty.inFlight': 'No actions in flight.',
  'agent.empty.ledger': 'No measured outcomes yet.',

  // Policy controls
  'agent.policy.enabled': 'Automation Enabled',
  'agent.policy.disabled': 'Automation Paused',
  'agent.policy.quietHours': 'Quiet Hours',
  'agent.policy.dailyLimit': 'Daily Limit',
  'agent.policy.cooldown': 'Cooldown Between Actions',
  'agent.policy.approvalMode': 'Approval Mode',
  'agent.policy.lastDecision': 'Last Decision',

  // Notifications
  'agent.notify.actionProposed': 'Agent proposed: {title}',
  'agent.notify.actionCompleted': 'Action completed: {title}',
  'agent.notify.impactMeasured': '{title} — {outcome} ({delta})',
  'agent.notify.hypothesisConfirmed': 'Hypothesis confirmed: {hypothesis}',
  'agent.notify.hypothesisRejected': 'Hypothesis not confirmed: {hypothesis}',

  // MCP
  'mcp.tool.get_insights': 'Get detected SEO insights and issues',
  'mcp.tool.get_recommendations': 'Get prioritized recommendations',
  'mcp.tool.get_execution_queue': 'Get the agent execution queue',
  'mcp.tool.approve_action': 'Approve a proposed action',
  'mcp.tool.reject_action': 'Reject a proposed action',
  'mcp.tool.execute_action': 'Execute an approved action',
  'mcp.tool.rollback_action': 'Rollback an applied action',
  'mcp.tool.get_impact_ledger': 'Get impact measurement results',
  'mcp.tool.get_analytics': 'Get consolidated analytics data',
  'mcp.tool.get_growth_paths': 'Get growth path projections',
  'mcp.tool.ask_ai': 'Ask an AI question about site SEO',
  'mcp.tool.export_data': 'Export bulk analytics data',
  'mcp.tool.get_automation_policy': 'Get the automation policy settings',
  'mcp.tool.update_automation_policy': 'Update automation policy settings',
  'mcp.tool.get_site_summary': 'Get a concise site health summary optimized for AI context',

  // ── Outbound Admin ────────────────────────────────────────────────
  // Visible in /admin/outbound, /admin/outbound/high-intent, /admin/outbound/metrics, /admin/outbound/prospect/:id.
  // Kept vendor-agnostic — do not hardcode a product name in values here;
  // renderers pull the product name from APP_BRAND_DEFAULTS at render time.
  'outbound.admin.pipeline.title': 'Outbound Pipeline',
  'outbound.admin.highIntent.title': 'High-Intent Queue',
  'outbound.admin.highIntent.subtitle':
    'Qualified prospects with score \u2265 {minScore}. Rich intelligence per row for manual review, LinkedIn outreach, or direct-channel contact before the email sequence fires.',
  'outbound.admin.highIntent.link':
    '\u2192 High-Intent Queue (score \u2265 {minScore}, full intelligence per prospect)',
  'outbound.admin.metrics.title': 'Email Metrics',
  'outbound.admin.metrics.subtitle':
    'Sent / scheduled / failed distribution over the last {windowDays} days, with capability-hook attribution.',
  'outbound.admin.metrics.link': '\u2192 Email Metrics (capability-hook attribution, suppression breakdown)',
  'outbound.admin.prospect.title': 'Prospect Detail',
  'outbound.admin.prospect.subtitle': 'Full enrichment + email timeline for {domain}.',
  'outbound.admin.filter.minScore': 'Min score',
  'outbound.admin.filter.techContains': 'Tech contains',
  'outbound.admin.filter.industry': 'Industry contains',
  'outbound.admin.filter.limit': 'Limit',
  'outbound.admin.filter.submit': 'Filter',
  'outbound.admin.capability.distribution': 'Capability hook distribution',
  'outbound.admin.button.enqueue': 'Enqueue now',
  'outbound.admin.button.viewTimeline': 'View timeline',
  'outbound.admin.button.jsonExport': 'JSON',
  'outbound.admin.enqueue.success': 'Enrolled {count} step(s) for {email}.',
  'outbound.admin.enqueue.skipped': 'Skipped: {reason}',
  'outbound.admin.enqueue.failed': 'Enqueue failed: {error}',
  'outbound.admin.empty.prospects': 'No prospects match these filters.',
  'outbound.admin.empty.timeline': 'No email history for this contact.',
  'outbound.admin.empty.metrics': 'No email activity in the selected window.',
  'outbound.admin.section.contact': 'Contact',
  'outbound.admin.section.primaryTopic': 'Primary topic',
  'outbound.admin.section.source': 'Source',
  'outbound.admin.section.angles': 'Personalization angles (audit-driven)',
  'outbound.admin.section.channels': 'Reach channels',
  'outbound.admin.section.emailHook': 'Email hook (capability)',
  'outbound.admin.section.statusDistribution': 'Status distribution',
  'outbound.admin.section.byCapability': 'By capability hook',
  'outbound.admin.section.bySequence': 'By sequence',
  'outbound.admin.section.suppression': 'Suppression',
};

export default en;
