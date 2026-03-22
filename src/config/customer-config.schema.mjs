/**
 * Customer Configuration Schema
 * 
 * The single source of truth for ALL customer-specific configuration.
 * Every value that differs between deployments lives here.
 * 
 * Design principles:
 *   1. Everything configurable, nothing hardcoded
 *   2. Sensible defaults for every optional field
 *   3. Secrets reference names, not values (actual secrets stored via `wrangler secret`)
 *   4. Schema is the contract — if it's not here, it's not configurable
 *   5. Backward compatible — missing fields fall back to defaults
 * 
 * Usage:
 *   import { customerConfigDefaults, mergeWithDefaults } from './customer-config.schema.mjs';
 *   const config = mergeWithDefaults(storedConfig);
 */

// ─── Schema Definition with Defaults ─────────────────────────────────────────

import { PLATFORM_DEFAULTS } from './brand.mjs';

export const customerConfigDefaults = Object.freeze({

  // ── Site Identity ──────────────────────────────────────────────────
  // Who is this customer? What domain are we analyzing?
  site: {
    id: '',                          // Unique ID: 'store-abc123' (required)
    domain: '',                      // Bare domain: 'example-store.com' (required)
    siteUrl: '',                     // GSC property: 'sc-domain:example-store.com' (required)
    name: '',                        // Display name: 'Example Store' (required)
    description: '',                 // For AI context: 'Premium handcrafted widgets store'
    platform: 'custom',             // 'shopify' | 'wordpress' | 'webflow' | 'wix' | 'custom'
    industry: '',                    // 'ecommerce-fashion', 'saas', 'local-bakery', etc.
    language: 'en',                  // Primary content language (ISO 639-1)
    country: 'US',                   // Primary market (ISO 3166-1 alpha-2)
  },

  // ── Credentials Configuration ──────────────────────────────────────
  // How do we authenticate to data sources?
  // Actual secrets stored as Wrangler secrets, not in config.
  // This section defines WHICH auth method to use and which secret names to look up.
  credentials: {
    gscAuthMethod: 'service_account',  // 'service_account' | 'oauth'
    // Secret names (resolved from env at runtime):
    // - GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_KEY (service_account)
    // - GOOGLE_SEARCH_CONSOLE_CLIENT_ID, _CLIENT_SECRET, _REFRESH_TOKEN (oauth)
    // - BING_WEBMASTER_API_KEY
    // - PAGESPEED_API_KEY
    // - EMAIL_API_KEY
    // - AI_ENGINE_TOKEN
    // - ADMIN_TOKEN
  },

  // ── OAuth Configuration ────────────────────────────────────────────
  // Multi-tenant OAuth apps for Google, Microsoft, etc.
  // Each provider can have multiple apps (test vs prod vs regional).
  // Actual credentials stored as Wrangler Secrets.
  // 
  // Usage pattern:
  //   1. Customer initiates OAuth flow → /api/oauth/google/initiate?provider=gsc
  //   2. System reads oauth.google.gsc config + env secrets
  //   3. Redirects to Google consent screen
  //   4. Google redirects back → /api/oauth/callback?code=...&state=...
  //   5. Tokens encrypted and stored per-tenant in KV
  oauth: {
    // Google OAuth apps (can have multiple for test/prod)
    google: {
      // GSC (Google Search Console) OAuth app
      gsc: {
        enabled: true,
        clientIdSecret: 'GOOGLE_CLIENT_ID',        // Wrangler secret name for client ID
        clientSecretSecret: 'GOOGLE_CLIENT_SECRET', // Wrangler secret name for client secret
        // Refresh tokens stored encrypted in KV per-tenant
        // Access tokens auto-fetched on first use & cached for 3600s
        scopes: ['https://www.googleapis.com/auth/webmasters.readonly', 'openid', 'email'],
      },
      // Gmail API (optional, for future email integration)
      gmail: {
        enabled: false,
        clientIdSecret: 'GOOGLE_CLIENT_ID',
        clientSecretSecret: 'GOOGLE_CLIENT_SECRET',
        scopes: ['https://www.googleapis.com/auth/gmail.readonly'],
      },
      // Google Drive (optional, for content backups)
      drive: {
        enabled: false,
        clientIdSecret: 'GOOGLE_CLIENT_ID',
        clientSecretSecret: 'GOOGLE_CLIENT_SECRET',
        scopes: ['https://www.googleapis.com/auth/drive.readonly'],
      },
    },
    // Microsoft OAuth (for future Bing Webmaster Tools / Microsoft Graph)
    microsoft: {
      enabled: false,
      // Future support for Microsoft services
    },
  },

  // ── Data Sources ───────────────────────────────────────────────────
  // Which data sources to extract from on each pipeline run.
  dataSources: {
    gsc: true,                       // Google Search Console (primary)
    bing: false,                     // Bing Webmaster Tools (<5% traffic for most sites)
    cloudflare: false,               // Cloudflare Analytics (only if on CF)
    pagespeed: true,                 // Google PageSpeed Insights / Core Web Vitals
    shopify: false,                  // Shopify Admin API (only for Shopify stores)
    contentAudit: true,              // Crawl-based content analysis
  },

  // ── Scoring Weights ────────────────────────────────────────────────
  // Per-industry customization of opportunity scoring.
  // Weights should sum to ~1.0 but are normalized at runtime.
  scoring: {
    positionWeight: 0.30,            // How much current position matters
    ctrWeight: 0.25,                 // How much CTR gap matters
    impressionsWeight: 0.20,         // How much search volume matters
    trendWeight: 0.15,               // How much recent trend matters
    contentQualityWeight: 0.10,      // How much content quality score matters
  },

  // ── Thresholds ─────────────────────────────────────────────────────
  // Minimum values for data to be considered significant.
  thresholds: {
    minImpressions: 100,             // Minimum impressions to include a query
    minClicks: 5,                    // Minimum clicks to include a query
    ctrThreshold: 0.01,              // Minimum CTR to not flag as "low CTR"
    positionThreshold: 50,           // Maximum position to consider (higher = ignore)
    anomalyPositionDrop: 5,          // Position drop that triggers anomaly alert
    anomalyTrafficSurge: 3.0,        // Traffic multiplier that triggers surge alert
    anomalyCtrCollapse: 0.4,         // CTR ratio (current/previous) that triggers collapse alert
    strikingDistanceMax: 20,         // Position ceiling for "striking distance" opportunities
    strikingDistanceMin: 4,          // Position floor for striking distance
    pageOnePushMax: 10,              // Position ceiling for "page one push" opportunities
    quickWinMinImpressions: 50,      // Minimum impressions for quick-win classification
  },

  // ── Feature Flags ──────────────────────────────────────────────────
  // Which features are enabled for this customer.
  // Tied to billing tier in Shopify context (starter/growth/pro).
  features: {
    improvementRecords: false,       // Track content changes → measure impact
    schemaGeneration: true,          // Detect page types, generate JSON-LD
    predictiveTemplates: false,      // Pre-publish guidance (requires 3+ months data)
    aiChat: false,                   // AI chat interface (frozen — commodity feature)
    anomalyAlerts: true,             // Alert on significant ranking changes
    weeklyEmail: true,               // Weekly email summary
    contentAudit: true,              // Automated crawl-based content analysis
    trendAnalysis: true,             // 7/14/28-day slope analysis
    predictiveAnalytics: true,       // Forecasting models
    competitiveAnalysis: false,      // Frozen — can't compete with Ahrefs
    realTimeUpdates: false,          // Dashboard auto-refresh
  },

  // ── Branding ───────────────────────────────────────────────────────
  // Visual customization for dashboard and emails.
  branding: {
    productName: PLATFORM_DEFAULTS.productName,   // Dashboard title / product name
    logoGlyph: '◉',                      // Unicode glyph used as logo
    logoUrl: '',                         // URL to logo image (overrides glyph)
    primaryColor: '#3b82f6',             // CSS accent color
    accentHoverColor: '#2563eb',         // Hover state
    accentBgColor: '#eff6ff',            // Light accent background
    successColor: '#10b981',             // Positive indicators
    theme: 'light',                      // 'light' | 'dark'
    emailHeaderGradient: 'linear-gradient(135deg, #667eea, #764ba2)',
    // ── Labels (used in HTML templates) ──
    dashboardTitle: 'SEO Analytics Dashboard',  // <title> and <h1>
    dashboardSubtitle: '',                      // Sub-heading (empty = domain auto-filled)
    emailHeading: 'SEO Analytics Report',       // Email report heading
    reportFooter: 'Generated by Visibility Analytics', // Footer text in exported reports
    userAgent: 'Mozilla/5.0 (compatible; VisibilityAnalytics/1.0)', // HTTP User-Agent for crawling
  },

  // ── Email Sender Identity ──────────────────────────────────────────
  // Who do emails appear to come from?
  email: {
    fromAddress: '',                        // From address (MUST be set per customer)
    fromName: '',                           // Sender display name (MUST be set per customer)
    subjectPrefix: '📊',                    // Emoji prefix for subjects
    subjectTemplate: '{prefix} {frequency} SEO Analytics Report - {siteName}',
    provider: 'brevo',                      // 'brevo' | 'sendgrid' | 'mailgun' | 'resend'
    // API key stored as Wrangler secret: EMAIL_API_KEY
  },

  // ── Notifications ──────────────────────────────────────────────────
  // How and where to send alerts and reports.
  notifications: {
    frequency: 'weekly',             // 'daily' | 'weekly' | 'none'
    channels: {
      email: {
        enabled: true,
        recipient: '',               // Webmaster email address
      },
      whatsapp: {
        enabled: false,
        phoneNumber: '',             // E.164 format: +1234567890
      },
      slack: {
        enabled: false,
        webhookUrl: '',              // Slack incoming webhook URL
        channel: '#analytics',       // Channel name
      },
    },
  },

  // ── Pipeline Configuration ─────────────────────────────────────────
  // Controls for the data extraction and analysis pipeline.
  pipeline: {
    retentionDays: 90,               // How many days of data to keep
    cacheTtlSeconds: 3600,           // KV cache TTL
    extractionTimeout: 30000,        // Timeout for API extractions (ms)
    aiAnalysisEnabled: true,         // Whether to run AI analysis step
    parallelProcessing: true,        // Parallel vs sequential extraction
    urlInspectionBudget: 50,         // Max URL inspections per GSC run
    contentAuditMaxPages: 15,        // Max pages to crawl per content audit
    contentAuditRefreshDays: 3,      // Days between content audit refreshes
    pagespeedConcurrency: 2,         // Parallel PageSpeed requests
    pagespeedStrategy: 'mobile',     // 'mobile' | 'desktop' | 'both'
  },

  // ── AI Engine ──────────────────────────────────────────────────────
  // Configuration for AI-powered analysis.
  ai: {
    engineUrl: '',                   // AI engine worker URL (or use service binding)
    useServiceBinding: true,         // Prefer service binding over HTTP call
    // Token stored as Wrangler secret: AI_ENGINE_TOKEN
  },

  // ── Shopify-Specific ──────────────────────────────────────────────
  // Only populated when site.platform === 'shopify'
  shopify: {
    shopDomain: '',                  // 'example-store.myshopify.com'
    // Access token stored as Wrangler secret: SHOPIFY_ACCESS_TOKEN
    planTier: 'growth',              // 'starter' | 'growth' | 'pro'
    webhooksRegistered: false,       // Whether Shopify webhooks are set up
    appInstallDate: '',              // ISO date string
  },

  // ── Schedule ───────────────────────────────────────────────────────
  // Cron timing (informational — actual crons set in wrangler.toml).
  schedule: {
    timezone: 'UTC',
    dailyCron: '0 9 * * *',         // Daily extraction
    weeklyCron: '0 3 * * 7',        // Weekly lifecycle
    monthlyCron: '0 4 1 * *',       // Monthly cleanup
  },
});


// ─── Required Fields ─────────────────────────────────────────────────────────

/** Fields that MUST be provided — no valid deployment without these. */
export const REQUIRED_FIELDS = [
  'site.id',
  'site.domain',
  'site.siteUrl',
  'site.name',
];


// ─── Deep Merge Utility ──────────────────────────────────────────────────────

/**
 * Deep merge source into target. Source values override target.
 * Arrays are replaced, not concatenated.
 * 
 * @param {Object} target - Base object (defaults)
 * @param {Object} source - Overrides (customer config)
 * @returns {Object} Merged config
 */
export function deepMerge(target, source) {
  if (!source || typeof source !== 'object') {return target;}
  if (!target || typeof target !== 'object') {return source;}

  const result = { ...target };

  for (const key of Object.keys(source)) {
    const sourceVal = source[key];
    const targetVal = target[key];

    if (
      sourceVal !== null &&
      typeof sourceVal === 'object' &&
      !Array.isArray(sourceVal) &&
      targetVal !== null &&
      typeof targetVal === 'object' &&
      !Array.isArray(targetVal)
    ) {
      result[key] = deepMerge(targetVal, sourceVal);
    } else {
      result[key] = sourceVal;
    }
  }

  return result;
}


// ─── Merge With Defaults ─────────────────────────────────────────────────────

/**
 * Merge a partial customer config with the defaults.
 * Any field not specified in customerConfig falls back to the default.
 * 
 * @param {Object} customerConfig - Partial config from KV or file
 * @returns {Object} Complete config with all fields populated
 */
export function mergeWithDefaults(customerConfig) {
  // Deep-clone defaults first so callers can safely mutate the result
  // without polluting the frozen defaults (which are shallow-frozen).
  const clonedDefaults = JSON.parse(JSON.stringify(customerConfigDefaults));
  return deepMerge(clonedDefaults, customerConfig);
}
