/**
 * Firebase / GA4 Analytics Adapter
 *
 * Extracts user-behaviour analytics from Google Analytics 4 via the
 * GA4 Data API (v1beta). Captures what GSC misses — sessions, pageviews,
 * bounce rate, traffic sources, events, and conversions.
 *
 * Crucially, GA4 captures ALL traffic including agentic/bot sessions
 * that send JavaScript-executed beacons — traffic GSC never sees as
 * "organic search". This fills the visibility gap for AI-driven traffic.
 *
 * Auth: OAuth2 access token (Google OAuth flow, same as GSC).
 * API:  https://analyticsdata.googleapis.com/v1beta/
 *
 * @module platforms/adapters/firebase-ga4
 */

import { PlatformAdapter } from '../adapter-base.mjs';

const GA4_API_BASE = 'https://analyticsdata.googleapis.com/v1beta';

export class FirebaseGA4Adapter extends PlatformAdapter {
  static id = 'firebase';
  static displayName = 'Firebase / GA4';
  static authType = 'oauth';
  static icon = '🔥';
  static requiredCredentials = ['propertyId', 'accessToken'];
  static optionalCredentials = [];
  static capabilities = [
    { id: 'sessions',         label: 'Sessions',                category: 'traffic' },
    { id: 'pageviews',        label: 'Page Views',              category: 'traffic' },
    { id: 'bounce_rate',      label: 'Bounce Rate',             category: 'engagement' },
    { id: 'session_duration', label: 'Avg Session Duration',    category: 'engagement' },
    { id: 'events',           label: 'Event Tracking',          category: 'engagement' },
    { id: 'conversions',      label: 'Conversions',             category: 'engagement' },
    { id: 'traffic_sources',  label: 'Traffic Sources',         category: 'traffic' },
    { id: 'active_users',     label: 'Active Users',            category: 'traffic' },
    { id: 'new_vs_returning', label: 'New vs Returning Users',  category: 'traffic' },
  ];

  async validate(credentials) {
    const { propertyId, accessToken } = credentials;
    if (!propertyId || !accessToken) {
      return { valid: false, error: 'GA4 Property ID and Access Token are required' };
    }

    // Normalize propertyId — accept "properties/123" or just "123"
    const propId = _normalizePropertyId(propertyId);

    try {
      // Lightweight check: fetch metadata to verify credentials + property access
      const response = await fetch(`${GA4_API_BASE}/${propId}/metadata`, {
        headers: { 'Authorization': `Bearer ${accessToken}` },
      });

      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          return { valid: false, error: 'Invalid or expired access token — re-authenticate with Google' };
        }
        if (response.status === 404) {
          return { valid: false, error: 'GA4 property not found — check your Property ID (format: properties/123456789)' };
        }
        return { valid: false, error: `GA4 API error: ${response.status} ${response.statusText}` };
      }

      const metadata = await response.json();
      return {
        valid: true,
        details: {
          propertyId: propId,
          dimensionCount: metadata.dimensions?.length || 0,
          metricCount: metadata.metrics?.length || 0,
        },
      };
    } catch (error) {
      return { valid: false, error: error.message };
    }
  }

  async extract(credentials, options = {}) {
    return this._wrapExtraction(async () => {
      const { accessToken } = credentials;
      const propertyId = _normalizePropertyId(credentials.propertyId);
      const days = options.days || 30;

      const endDate = 'today';
      const startDate = `${days}daysAgo`;

      console.log(`[GA4-Adapter] Extracting ${days}-day analytics for ${propertyId}…`);

      // ── Run ALL queries in parallel ─────────────────────────────────
      const [
        overviewResult,
        dailyResult,
        topPagesResult,
        trafficSourcesResult,
        eventsResult,
        userTypeResult,
      ] = await Promise.allSettled([
        _fetchOverviewMetrics(accessToken, propertyId, startDate, endDate),
        _fetchDailyMetrics(accessToken, propertyId, startDate, endDate),
        _fetchTopPages(accessToken, propertyId, startDate, endDate),
        _fetchTrafficSources(accessToken, propertyId, startDate, endDate),
        _fetchTopEvents(accessToken, propertyId, startDate, endDate),
        _fetchUserType(accessToken, propertyId, startDate, endDate),
      ]);

      const _v = (r, fallback) => r.status === 'fulfilled' ? r.value : fallback;
      const errors = [];
      const labels = ['overview', 'daily', 'topPages', 'trafficSources', 'events', 'userType'];
      [overviewResult, dailyResult, topPagesResult, trafficSourcesResult, eventsResult, userTypeResult]
        .forEach((r, i) => {
          if (r.status === 'rejected') {
            errors.push({ source: labels[i], error: r.reason?.message });
            console.warn(`[GA4-Adapter] ${labels[i]} query failed:`, r.reason?.message);
          }
        });

      const overview = _v(overviewResult, { sessions: 0, pageviews: 0, activeUsers: 0, newUsers: 0, bounceRate: 0, avgSessionDuration: 0, engagementRate: 0, conversions: 0, totalRevenue: 0 });
      const daily = _v(dailyResult, []);
      const topPages = _v(topPagesResult, []);
      const trafficSources = _v(trafficSourcesResult, []);
      const events = _v(eventsResult, []);
      const userType = _v(userTypeResult, { newUsers: 0, returningUsers: 0 });

      // ── Classify traffic sources into categories (including AI/agent) ─
      const sourceBreakdown = _classifyTrafficSources(trafficSources);

      console.log(`[GA4-Adapter] ✓ Done — ${overview.sessions} sessions, ${overview.pageviews} pageviews, ${sourceBreakdown.aiAgent} AI-agent referrals, ${errors.length} partial failures`);

      return {
        timestamp: new Date().toISOString(),
        period: { start: startDate, end: endDate, days },
        overview,
        daily,
        topPages,
        trafficSources,
        sourceBreakdown,
        events,
        userType,
        errors,
      };
    });
  }

  _buildSummary(data) {
    if (!data) return {};
    return {
      sessions: data.overview?.sessions || 0,
      pageviews: data.overview?.pageviews || 0,
      activeUsers: data.overview?.activeUsers || 0,
      bounceRate: data.overview?.bounceRate || 0,
      engagementRate: data.overview?.engagementRate || 0,
      conversions: data.overview?.conversions || 0,
      aiAgentReferrals: data.sourceBreakdown?.aiAgent || 0,
      topSource: data.trafficSources?.[0]?.source || null,
    };
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// GA4 DATA API QUERIES
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Aggregate overview: sessions, pageviews, users, bounce rate, conversions.
 */
async function _fetchOverviewMetrics(accessToken, propertyId, startDate, endDate) {
  const body = {
    dateRanges: [{ startDate, endDate }],
    metrics: [
      { name: 'sessions' },
      { name: 'screenPageViews' },
      { name: 'activeUsers' },
      { name: 'newUsers' },
      { name: 'bounceRate' },
      { name: 'averageSessionDuration' },
      { name: 'engagementRate' },
      { name: 'conversions' },
      { name: 'totalRevenue' },
    ],
  };

  const data = await _ga4RunReport(accessToken, propertyId, body);
  const row = data.rows?.[0]?.metricValues || [];

  return {
    sessions: _num(row[0]),
    pageviews: _num(row[1]),
    activeUsers: _num(row[2]),
    newUsers: _num(row[3]),
    bounceRate: _pct(row[4]),
    avgSessionDuration: _num(row[5]),
    engagementRate: _pct(row[6]),
    conversions: _num(row[7]),
    totalRevenue: _num(row[8]),
  };
}

/**
 * Daily time-series for sparklines and trend analysis.
 */
async function _fetchDailyMetrics(accessToken, propertyId, startDate, endDate) {
  const body = {
    dateRanges: [{ startDate, endDate }],
    dimensions: [{ name: 'date' }],
    metrics: [
      { name: 'sessions' },
      { name: 'screenPageViews' },
      { name: 'activeUsers' },
      { name: 'bounceRate' },
      { name: 'conversions' },
    ],
    orderBys: [{ dimension: { dimensionName: 'date' } }],
    limit: 90,
  };

  const data = await _ga4RunReport(accessToken, propertyId, body);
  return (data.rows || []).map(row => ({
    date: _formatGA4Date(row.dimensionValues?.[0]?.value),
    sessions: _num(row.metricValues?.[0]),
    pageviews: _num(row.metricValues?.[1]),
    activeUsers: _num(row.metricValues?.[2]),
    bounceRate: _pct(row.metricValues?.[3]),
    conversions: _num(row.metricValues?.[4]),
  }));
}

/**
 * Top pages by pageviews — shows which content drives traffic.
 */
async function _fetchTopPages(accessToken, propertyId, startDate, endDate) {
  const body = {
    dateRanges: [{ startDate, endDate }],
    dimensions: [{ name: 'pagePath' }],
    metrics: [
      { name: 'screenPageViews' },
      { name: 'sessions' },
      { name: 'averageSessionDuration' },
      { name: 'bounceRate' },
    ],
    orderBys: [{ metric: { metricName: 'screenPageViews' }, desc: true }],
    limit: 50,
  };

  const data = await _ga4RunReport(accessToken, propertyId, body);
  return (data.rows || []).map(row => ({
    page: row.dimensionValues?.[0]?.value || '(unknown)',
    pageviews: _num(row.metricValues?.[0]),
    sessions: _num(row.metricValues?.[1]),
    avgDuration: _num(row.metricValues?.[2]),
    bounceRate: _pct(row.metricValues?.[3]),
  }));
}

/**
 * Traffic sources — crucial for detecting AI/agent traffic.
 * Uses sessionSource + sessionMedium to break down where visitors come from.
 */
async function _fetchTrafficSources(accessToken, propertyId, startDate, endDate) {
  const body = {
    dateRanges: [{ startDate, endDate }],
    dimensions: [
      { name: 'sessionSource' },
      { name: 'sessionMedium' },
    ],
    metrics: [
      { name: 'sessions' },
      { name: 'activeUsers' },
      { name: 'screenPageViews' },
      { name: 'conversions' },
    ],
    orderBys: [{ metric: { metricName: 'sessions' }, desc: true }],
    limit: 100,
  };

  const data = await _ga4RunReport(accessToken, propertyId, body);
  return (data.rows || []).map(row => ({
    source: row.dimensionValues?.[0]?.value || '(direct)',
    medium: row.dimensionValues?.[1]?.value || '(none)',
    sessions: _num(row.metricValues?.[0]),
    users: _num(row.metricValues?.[1]),
    pageviews: _num(row.metricValues?.[2]),
    conversions: _num(row.metricValues?.[3]),
  }));
}

/**
 * Top events — engagement signals beyond pageviews.
 */
async function _fetchTopEvents(accessToken, propertyId, startDate, endDate) {
  const body = {
    dateRanges: [{ startDate, endDate }],
    dimensions: [{ name: 'eventName' }],
    metrics: [
      { name: 'eventCount' },
      { name: 'totalUsers' },
    ],
    orderBys: [{ metric: { metricName: 'eventCount' }, desc: true }],
    limit: 30,
  };

  const data = await _ga4RunReport(accessToken, propertyId, body);
  return (data.rows || []).map(row => ({
    event: row.dimensionValues?.[0]?.value || '(unknown)',
    count: _num(row.metricValues?.[0]),
    users: _num(row.metricValues?.[1]),
  }));
}

/**
 * New vs returning users — retention signal.
 */
async function _fetchUserType(accessToken, propertyId, startDate, endDate) {
  const body = {
    dateRanges: [{ startDate, endDate }],
    dimensions: [{ name: 'newVsReturning' }],
    metrics: [
      { name: 'activeUsers' },
      { name: 'sessions' },
    ],
  };

  const data = await _ga4RunReport(accessToken, propertyId, body);
  const result = { newUsers: 0, returningUsers: 0, newSessions: 0, returningSessions: 0 };
  for (const row of (data.rows || [])) {
    const type = row.dimensionValues?.[0]?.value?.toLowerCase() || '';
    const users = _num(row.metricValues?.[0]);
    const sessions = _num(row.metricValues?.[1]);
    if (type === 'new') {
      result.newUsers = users;
      result.newSessions = sessions;
    } else {
      result.returningUsers = users;
      result.returningSessions = sessions;
    }
  }
  return result;
}

// ═══════════════════════════════════════════════════════════════════════════
// TRAFFIC SOURCE CLASSIFICATION  (AI/Agent traffic detection)
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Classify traffic sources into categories, specifically identifying
 * AI-agent referral traffic that GSC doesn't capture.
 */
function _classifyTrafficSources(sources) {
  const breakdown = {
    organic: 0,
    direct: 0,
    referral: 0,
    social: 0,
    aiAgent: 0,
    paid: 0,
    email: 0,
    other: 0,
    aiAgentSources: [],
  };

  for (const s of sources) {
    const source = (s.source || '').toLowerCase();
    const medium = (s.medium || '').toLowerCase();
    const category = _categorizeSource(source, medium);

    breakdown[category] = (breakdown[category] || 0) + s.sessions;

    if (category === 'aiAgent') {
      breakdown.aiAgentSources.push({
        source: s.source,
        sessions: s.sessions,
        pageviews: s.pageviews,
      });
    }
  }

  return breakdown;
}

/**
 * Categorize a source/medium pair into a traffic bucket.
 * AI agent sources are detected by known referrer domains and
 * medium values that indicate programmatic/API access.
 */
function _categorizeSource(source, medium) {
  // ── AI / Agent traffic (the key insight — GSC misses these) ─────
  const aiSources = [
    'chatgpt', 'openai', 'chat.openai',
    'perplexity', 'perplexity.ai',
    'claude', 'anthropic',
    'bard', 'bard.google', 'gemini', 'gemini.google',
    'copilot', 'copilot.microsoft', 'bing-copilot',
    'you.com', 'you',
    'phind', 'phind.com',
    'poe', 'poe.com',
    'writesonic', 'jasper', 'jasper.ai',
    'searchgpt',
    'kagi', 'kagi.com',
    'brave-search', 'brave',
    'neeva',
    'andi', 'andi.search',
    'arc-search',
    'meta.ai',
    'pi.ai',
    'huggingchat',
  ];
  if (aiSources.some(ai => source.includes(ai))) return 'aiAgent';
  if (medium === 'ai' || medium === 'chatbot' || medium === 'assistant') return 'aiAgent';

  // ── Standard categories ─────────────────────────────────────────
  if (medium === 'organic' || medium === 'organic-search') return 'organic';
  if (source === '(direct)' || medium === '(none)') return 'direct';
  if (medium === 'cpc' || medium === 'ppc' || medium === 'paid') return 'paid';
  if (medium === 'email' || medium === 'newsletter') return 'email';

  // Social
  const socialSources = ['facebook', 'twitter', 'x.com', 'linkedin', 'reddit', 'instagram', 'tiktok', 'youtube', 'pinterest', 'threads'];
  if (socialSources.some(s => source.includes(s)) || medium === 'social') return 'social';

  if (medium === 'referral') return 'referral';

  return 'other';
}

// ═══════════════════════════════════════════════════════════════════════════
// GA4 API CLIENT
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Run a GA4 Data API report.
 */
async function _ga4RunReport(accessToken, propertyId, requestBody) {
  const url = `${GA4_API_BASE}/${propertyId}:runReport`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(requestBody),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(`GA4 API error: ${response.status} ${response.statusText} — ${text.slice(0, 200)}`);
  }

  return response.json();
}

// ═══════════════════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════════════════

/** Normalize property ID to "properties/123456789" format */
function _normalizePropertyId(id) {
  if (!id) return id;
  const str = String(id).trim();
  return str.startsWith('properties/') ? str : `properties/${str}`;
}

/** GA4 returns dates as "YYYYMMDD" — convert to "YYYY-MM-DD" */
function _formatGA4Date(dateStr) {
  if (!dateStr || dateStr.length !== 8) return dateStr;
  return `${dateStr.slice(0,4)}-${dateStr.slice(4,6)}-${dateStr.slice(6,8)}`;
}

/** Extract number from GA4 metric value object */
function _num(metricValue) {
  const val = metricValue?.value;
  if (val === undefined || val === null) return 0;
  const n = parseFloat(val);
  return isNaN(n) ? 0 : Math.round(n * 100) / 100;
}

/** Extract percentage from GA4 metric value (0-1 → 0-100) */
function _pct(metricValue) {
  const val = _num(metricValue);
  // GA4 returns bounce/engagement rates as 0-1 fractions
  return val <= 1 ? Math.round(val * 10000) / 100 : Math.round(val * 100) / 100;
}

// ─── Test-friendly exports ───────────────────────────────────────────────────
export const _testing = {
  _normalizePropertyId,
  _formatGA4Date,
  _num,
  _pct,
  _categorizeSource,
  _classifyTrafficSources,
};
