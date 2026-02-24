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
};

export default en;
