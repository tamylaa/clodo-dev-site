/**
 * English Message Catalog — Default locale for Visibility Cockpit.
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
  'common.loading':              'Loading…',
  'common.save':                 'Save',
  'common.cancel':               'Cancel',
  'common.close':                'Close',
  'common.retry':                'Retry',
  'common.back':                 'Back',
  'common.next':                 'Next',
  'common.done':                 'Done',
  'common.search':               'Search',
  'common.noData':               'No data available',
  'common.noResults':            'No results found',
  'common.error':                'Something went wrong',
  'common.success':              'Success',
  'common.copy':                 'Copy',
  'common.copied':               'Copied!',
  'common.learnMore':            'Learn more',
  'common.seeAll':               'See all',
  'common.expand':               'Show more',
  'common.collapse':             'Show less',
  'common.clicks':               'Clicks',
  'common.impressions':          'Impressions',
  'common.ctr':                  'CTR',
  'common.position':             'Avg. Position',
  'common.pages':                'Pages',
  'common.queries':              'Keywords',
  'common.country':              'Country',
  'common.device':               'Device',
  'common.date':                 'Date',
  'common.days':                 '{count, plural, one {# day} other {# days}}',
  'common.items':                '{count, plural, one {# item} other {# items}}',

  // ── Navigation ────────────────────────────────────────────────────
  'nav.pulse':                   'Pulse',
  'nav.pulseSubtitle':           'Status',
  'nav.action':                  'Action',
  'nav.actionSubtitle':          'Tasks',
  'nav.explore':                 'Explore',
  'nav.exploreSubtitle':         'Data',
  'nav.ai':                      'AI',
  'nav.aiSubtitle':              'Insights',
  'nav.settings':                'Settings',
  'nav.logout':                  'Logout',

  // ── Pulse Tab ─────────────────────────────────────────────────────
  'pulse.greeting.morning':      'Good morning',
  'pulse.greeting.afternoon':    'Good afternoon',
  'pulse.greeting.evening':      'Good evening',
  'pulse.healthScore':           'Health Score',
  'pulse.siteHealth':            'Site Health',
  'pulse.trafficTrend':          'Traffic Trend',
  'pulse.weeklyMission':         'This Week\'s Mission',
  'pulse.weeklyMissionHelp':     'Focus on one task at a time — 3 per week',
  'pulse.noGaps':                'No gaps found — people searching for what you offer are finding you and clicking through. Keep doing what you\'re doing.',
  'pulse.missedClicks':          '+{count} people you could be reaching',
  'pulse.kpiClicksLabel':        'Clicks',
  'pulse.kpiImpressionsLabel':   'Impressions',
  'pulse.kpiCtrLabel':           'CTR',
  'pulse.kpiPositionLabel':      'Avg. Position',
  'pulse.weekOverWeek':          'Week over Week',
  'pulse.impactCheckIn':         'Results Check-in',
  'pulse.anomalyDetected':       'Anomaly detected',
  'pulse.streakLabel':           'Day Streak',
  'pulse.streakCelebration':     '{count}-day streak! Keep the momentum going.',

  // ── Action Center ─────────────────────────────────────────────────
  'action.todaysMission':        'Today\'s Mission',
  'action.quickWins':            '⚡ While You\'re At It',
  'action.quickWinsSubtitle':    'Tasks under 15 min, grouped by page',
  'action.startTask':            'Start this task',
  'action.markComplete':         'Mark complete',
  'action.dismiss':              'Dismiss',
  'action.resuming':             'Resuming from where you left off',
  'action.whyMatters':           'Why this matters',
  'action.howToFix':             'How to fix',
  'action.projectedImpact':      'Expected: {metric} from {from} to {to}',
  'action.progress':             '{done} done · {inProgress} in progress · {ready} ready',
  'action.allComplete':          '{count, plural, one {# task} other {# tasks}} completed this week. Estimated impact: +{low}–{high} clicks over 2–4 weeks.',
  'action.contentBrief':         'Content Brief',
  'action.contentRewrite':       'AI content rewrite',

  // ── Explore Tab ───────────────────────────────────────────────────
  'explore.trafficTrend':        'Traffic Trend',
  'explore.topQueries':          'Top Keywords',
  'explore.topPages':            'Top Pages',
  'explore.geoReach':            'Geographic Reach',
  'explore.deviceBreakdown':     'Device Breakdown',
  'explore.searchAppearance':    'Search Appearance',
  'explore.compareRange':        'Compare range',
  'explore.filterBy':            'Filter by {dimension}',

  // ── AI Features ───────────────────────────────────────────────────
  'ai.outlook':                  'AI Outlook',
  'ai.chat':                     'Chat with your data',
  'ai.chatPlaceholder':          'Ask anything about your site\'s SEO…',
  'ai.forecast':                 'SEO Forecast',
  'ai.rewrite':                  'Content Rewrite',
  'ai.credits':                  '{count, plural, one {# credit} other {# credits}}',
  'ai.creditsRemaining':         '{count} credits remaining',
  'ai.creditsExhausted':         'AI credits exhausted',
  'ai.topUp':                    'Top up credits',
  'ai.poweredBy':                'Powered by AI',
  'ai.generating':               'Generating…',
  'ai.fallbackMode':             'Limited mode — using rule-based analysis',

  // ── Billing ───────────────────────────────────────────────────────
  'billing.currentPlan':         'Current Plan',
  'billing.upgrade':             'Upgrade',
  'billing.topUpCredits':        'Top Up Credits',
  'billing.trialDaysLeft':       '{count, plural, one {# day left} other {# days left}} in trial',
  'billing.planExpiring':        'Plan expires in {count, plural, one {# day} other {# days}}',
  'billing.selectPlan':          'Select a plan',
  'billing.perMonth':            '/month',
  'billing.perYear':             '/year',
  'billing.savePercent':         'Save {percent}%',
  'billing.bestValue':           'Best value',
  'billing.includedCredits':     '{count} AI credits included',
  'billing.prepaid':             'Prepaid',
  'billing.postpaid':            'Postpaid (usage-based)',
  'billing.topUp':               'Top Up',
  'billing.addOn':               'Add-on',

  // ── Settings ──────────────────────────────────────────────────────
  'settings.title':              'Settings',
  'settings.dataSources':        'Connected Data Sources',
  'settings.schedule':           'Report Schedule',
  'settings.emailPrefs':         'Email Preferences',
  'settings.apiKey':             'API Key',
  'settings.saved':              'Settings saved',
  'settings.connect':            'Connect',
  'settings.disconnect':         'Disconnect',
  'settings.connected':          'Connected',

  // ── Authentication ────────────────────────────────────────────────
  'auth.signIn':                 'Sign in with Google',
  'auth.signOut':                'Sign out',
  'auth.welcomeBack':            'Welcome back',
  'auth.notYou':                 'Not you?',
  'auth.connecting':             'Connecting your Google Search Console…',

  // ── Errors ────────────────────────────────────────────────────────
  'error.generic':               'Something went wrong. Please try again.',
  'error.network':               'Connection error — check your internet and try again.',
  'error.timeout':               'Request timed out. Please try again.',
  'error.unauthorized':          'Session expired. Please sign in again.',
  'error.rateLimit':             'Too many requests. Please wait {seconds} seconds.',
  'error.copyFailed':            'Copy failed — try manually',
  'error.refreshFailed':         'Refresh failed: {error}',

  // ── Platform: Google Search Console ───────────────────────────────
  'platform.gsc.displayName':               'Google Search Console',
  'platform.gsc.description':               'Organic search performance — clicks, impressions, position, CTR',

  // ── Platform: Cloudflare ──────────────────────────────────────────
  'platform.cloudflare.displayName':         'Cloudflare Analytics',
  'platform.cloudflare.description':         'Edge traffic — visitors, requests, bots, cache, status codes',
  'platform.cloudflare.field.token.label':   'API Token',
  'platform.cloudflare.field.token.help':    'Create at dash.cloudflare.com → My Profile → API Tokens',
  'platform.cloudflare.field.zoneId.label':  'Zone ID',
  'platform.cloudflare.field.zoneId.help':   'Found on your domain\'s overview page in Cloudflare',
  'platform.cloudflare.error.missingCredentials': 'API Token and Zone ID are required',
  'platform.cloudflare.error.zoneNotFound':  'Zone not found — check your Zone ID',
  'platform.cloudflare.error.invalidToken':  'Invalid API token — check permissions (Zone Analytics:Read required)',

  // ── Platform: Bing ────────────────────────────────────────────────
  'platform.bing.displayName':               'Bing Webmaster Tools',
  'platform.bing.description':               'Bing search visibility — queries, pages, crawl stats',
  'platform.bing.field.apiKey.label':        'API Key',
  'platform.bing.field.apiKey.help':         'From Bing Webmaster Tools → Settings → API Access',

  // ── Platform: PageSpeed ───────────────────────────────────────────
  'platform.pagespeed.displayName':          'PageSpeed Insights',
  'platform.pagespeed.description':          'Core Web Vitals — LCP, CLS, INP, TTFB, performance score',
  'platform.pagespeed.field.apiKey.label':   'API Key (optional)',
  'platform.pagespeed.field.apiKey.help':    'Increases rate limit. Works without key at lower quota.',

  // ── Platform: Firebase / GA4 ─────────────────────────────────────
  'platform.firebase.displayName':           'Firebase / GA4',
  'platform.firebase.description':           'User behaviour — sessions, pageviews, bounce rate, events, conversions',
  'platform.firebase.field.propertyId.label':'GA4 Property ID',
  'platform.firebase.field.propertyId.help': 'Format: properties/123456789. Found in GA4 → Admin → Property Details',
  'platform.firebase.error.missingCredentials': 'GA4 Property ID and Access Token are required',
  'platform.firebase.error.invalidToken':    'Invalid or expired access token — re-authenticate with Google',
  'platform.firebase.error.propertyNotFound':'GA4 property not found — check your Property ID (format: properties/123456789)',
  'platform.firebase.error.apiError':        'GA4 API error: {status} {statusText}',
  'platform.firebase.cap.sessions':          'Sessions',
  'platform.firebase.cap.pageviews':         'Page Views',
  'platform.firebase.cap.bounceRate':        'Bounce Rate',
  'platform.firebase.cap.sessionDuration':   'Avg Session Duration',
  'platform.firebase.cap.events':            'Event Tracking',
  'platform.firebase.cap.conversions':       'Conversions',
  'platform.firebase.cap.trafficSources':    'Traffic Sources',
  'platform.firebase.cap.activeUsers':       'Active Users',
  'platform.firebase.cap.newVsReturning':    'New vs Returning Users',

  // ── Platform: Vercel ──────────────────────────────────────────────
  'platform.vercel.displayName':             'Vercel Analytics',
  'platform.vercel.description':             'Edge analytics — visitors, web vitals, top pages',
  'platform.vercel.field.token.label':       'API Token',
  'platform.vercel.field.token.help':        'From vercel.com → Settings → Tokens',
  'platform.vercel.field.projectId.label':   'Project ID',
  'platform.vercel.field.projectId.help':    'From your project settings',
  'platform.vercel.error.missingCredentials':'API Token and Project ID are required',
  'platform.vercel.error.invalidToken':      'Invalid API Token — generate one at vercel.com → Settings → Tokens',
  'platform.vercel.error.projectNotFound':   'Project not found — check your Project ID in project settings',
  'platform.vercel.error.apiError':          'Vercel API error: {status}',
  'platform.vercel.error.speedInsightsError':'Speed Insights API error: {status}',
  'platform.vercel.cap.visitors':            'Unique Visitors',
  'platform.vercel.cap.pageviews':           'Page Views',
  'platform.vercel.cap.webVitals':           'Web Vitals (CWV)',
  'platform.vercel.cap.topPages':            'Top Pages',
  'platform.vercel.cap.referrers':           'Top Referrers',
  'platform.vercel.cap.countries':           'Traffic by Country',
  'platform.vercel.cap.devices':             'Device Breakdown',
  'platform.vercel.cap.speed':               'Speed Insights',

  // ── Platform: Netlify ─────────────────────────────────────────────
  'platform.netlify.displayName':            'Netlify Analytics',
  'platform.netlify.description':            'Server-side analytics — pageviews, visitors, bandwidth',
  'platform.netlify.field.token.label':      'Personal Access Token',
  'platform.netlify.field.token.help':       'From app.netlify.com → User Settings → Applications',
  'platform.netlify.field.siteId.label':     'Site ID',
  'platform.netlify.field.siteId.help':      'From Site Settings → General → Site ID',
  'platform.netlify.error.missingCredentials':'Personal Access Token and Site ID are required',
  'platform.netlify.error.invalidToken':     'Invalid access token — generate one at app.netlify.com → User Settings → Applications',
  'platform.netlify.error.siteNotFound':     'Site not found — check your Site ID in Site Settings → General',
  'platform.netlify.error.apiError':         'Netlify API error: {status}',
  'platform.netlify.cap.visitors':           'Unique Visitors',
  'platform.netlify.cap.pageviews':          'Page Views',
  'platform.netlify.cap.bandwidth':          'Bandwidth Usage',
  'platform.netlify.cap.topPages':           'Top Pages',
  'platform.netlify.cap.topSources':         'Top Sources',
  'platform.netlify.cap.notFound':           '404 Pages',
  'platform.netlify.cap.statusCodes':        'Status Code Breakdown',

  // ── Action Center: Completion UX ──────────────────────────────────
  'action.completion.subtitle':              'Task completed successfully',
  'action.completion.expectedImpact':        'Expected impact',
  'action.completion.defaultMetric':         'Performance',
  'action.completion.timelineTitle':         'Impact tracking timeline',
  'action.completion.step.now':              'Now',
  'action.completion.step.nowDesc':          'Baseline captured',
  'action.completion.step.7d':              '7 days',
  'action.completion.step.7dDesc':          'Early signals',
  'action.completion.step.14d':             '14 days',
  'action.completion.step.14dDesc':         'Trend emerges',
  'action.completion.step.28d':             '28 days',
  'action.completion.step.28dDesc':         'Full measurement',
  'action.completion.streak':               '{count, plural, one {# task} other {# tasks}} completed',
  'action.completion.resultsMeta':          'Results will appear in your Pulse tab and Impact Ledger.',
  'action.completion.continueBtn':          'Continue',
  'action.noteDefault':                     'Completed from cockpit',
  'action.allPagesNote':                    'All pages processed from cockpit',
  'action.error.pageSaveFailed':            '⚠️ Page completion may not have been saved — check your connection',
  'action.error.completionNotRecorded':     '⚠️ Completion may not have been recorded — please check and retry',
  'action.pageMarkedDone':                  'Page marked done — {remaining} remaining',
  'action.nextPriorityReady':               '💡 Next priority ready: "{title}"',
  'action.noSimilarPages':                  'No similar pages found',
  'action.startingSimilar':                 'Starting next similar task…',
  'action.resume':                          'Resume →',
};

export default en;
