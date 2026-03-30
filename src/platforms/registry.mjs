/**
 * Platform Registry
 *
 * Central catalog of all analytics platform adapters.
 * Handles lazy-loading, credential resolution, and batch extraction.
 *
 * Usage:
 *   const registry = createPlatformRegistry();
 *   const cf = await registry.getAdapter('cloudflare');
 *   const result = await cf.extract({ apiToken: '..', zoneId: '..' });
 *
 *   // Or batch-extract all connected platforms:
 *   const results = await registry.extractAll(env, userSettings);
 */

// Adapter metadata — static, no imports needed until extract() is called.
// This keeps the registry lightweight for the common path (cockpit render).
const PLATFORM_CATALOG = {
  gsc: {
    id: 'gsc',
    i18nPrefix: 'platform.gsc',
    displayName: 'Google Search Console',
    icon: '🔍',
    authType: 'oauth',
    category: 'search',
    included: true,
    description: 'Organic search performance — clicks, impressions, position, CTR',
    capabilities: [
      'organic_clicks',
      'impressions',
      'position',
      'ctr',
      'queries',
      'pages',
      'devices',
      'countries',
    ],
    requiredCredentials: [], // OAuth — handled by OAuthIntegration
    settingsFields: [],
    adapterPath: '../extractors/gsc.mjs',
    adapterExport: 'extractGSCData',
  },
  cloudflare: {
    id: 'cloudflare',
    i18nPrefix: 'platform.cloudflare',
    displayName: 'Cloudflare Analytics',
    icon: '☁️',
    authType: 'api-key',
    category: 'traffic',
    included: false,
    description: 'Edge traffic — visitors, requests, bots, cache, status codes',
    capabilities: [
      'visitors',
      'requests',
      'bot_traffic',
      'status_codes',
      'cache_performance',
      'top_pages',
      'countries',
      'referrers',
      'content_types',
    ],
    requiredCredentials: ['cloudflareToken', 'cloudflareZoneId'],
    settingsFields: [
      {
        key: 'cloudflareToken',
        label: 'API Token',
        type: 'password',
        help: 'Create at dash.cloudflare.com → My Profile → API Tokens',
      },
      {
        key: 'cloudflareZoneId',
        label: 'Zone ID',
        type: 'text',
        help: "Found on your domain's overview page in Cloudflare",
      },
    ],
    adapterPath: './adapters/cloudflare-analytics.mjs',
    adapterExport: 'CloudflareAnalyticsAdapter',
  },
  bing: {
    id: 'bing',
    i18nPrefix: 'platform.bing',
    displayName: 'Bing Webmaster Tools',
    icon: '🅱️',
    authType: 'api-key',
    category: 'search',
    included: false,
    description: 'Bing search visibility — queries, pages, crawl stats',
    capabilities: ['organic_clicks', 'impressions', 'position', 'queries', 'pages', 'crawl_stats'],
    requiredCredentials: ['bingApiKey'],
    settingsFields: [
      {
        key: 'bingApiKey',
        label: 'API Key',
        type: 'password',
        help: 'From Bing Webmaster Tools → Settings → API Access',
      },
    ],
    adapterPath: '../extractors/bing.mjs',
    adapterExport: 'extractBingWebmaster',
  },
  pagespeed: {
    id: 'pagespeed',
    i18nPrefix: 'platform.pagespeed',
    displayName: 'PageSpeed Insights',
    icon: '⚡',
    authType: 'api-key',
    category: 'performance',
    included: true,
    description: 'Core Web Vitals — LCP, CLS, INP, TTFB, performance score',
    capabilities: ['lcp', 'cls', 'inp', 'ttfb', 'performance_score'],
    requiredCredentials: [],
    settingsFields: [
      {
        key: 'pageSpeedApiKey',
        label: 'API Key (optional)',
        type: 'password',
        help: 'Increases rate limit. Works without key at lower quota.',
      },
    ],
    adapterPath: '../extractors/pagespeed.mjs',
    adapterExport: 'extractPageSpeedData',
  },
  firebase: {
    id: 'firebase',
    i18nPrefix: 'platform.firebase',
    displayName: 'Firebase / GA4',
    icon: '🔥',
    authType: 'oauth',
    category: 'analytics',
    included: false,
    comingSoon: false,
    description: 'User behaviour — sessions, pageviews, bounce rate, events, conversions',
    capabilities: [
      'sessions',
      'pageviews',
      'bounce_rate',
      'session_duration',
      'events',
      'conversions',
      'traffic_sources',
    ],
    requiredCredentials: ['ga4PropertyId'],
    settingsFields: [
      {
        key: 'ga4PropertyId',
        label: 'GA4 Property ID',
        type: 'text',
        help: 'Format: properties/123456789. Found in GA4 → Admin → Property Details',
      },
    ],
    adapterPath: './adapters/firebase-ga4.mjs',
    adapterExport: 'FirebaseGA4Adapter',
  },
  vercel: {
    id: 'vercel',
    i18nPrefix: 'platform.vercel',
    displayName: 'Vercel Analytics',
    icon: '▲',
    authType: 'api-key',
    category: 'analytics',
    included: false,
    comingSoon: false,
    description: 'Edge analytics — visitors, web vitals, top pages',
    capabilities: ['visitors', 'pageviews', 'web_vitals', 'top_pages'],
    requiredCredentials: ['vercelToken', 'vercelProjectId'],
    settingsFields: [
      {
        key: 'vercelToken',
        label: 'API Token',
        type: 'password',
        help: 'From vercel.com → Settings → Tokens',
      },
      {
        key: 'vercelProjectId',
        label: 'Project ID',
        type: 'text',
        help: 'From your project settings',
      },
    ],
    adapterPath: './adapters/vercel-analytics.mjs',
    adapterExport: 'VercelAnalyticsAdapter',
  },
  netlify: {
    id: 'netlify',
    i18nPrefix: 'platform.netlify',
    displayName: 'Netlify Analytics',
    icon: '◆',
    authType: 'api-key',
    category: 'analytics',
    included: false,
    comingSoon: false,
    description: 'Server-side analytics — pageviews, visitors, bandwidth',
    capabilities: ['visitors', 'pageviews', 'bandwidth', 'top_pages'],
    requiredCredentials: ['netlifyToken', 'netlifySiteId'],
    settingsFields: [
      {
        key: 'netlifyToken',
        label: 'Personal Access Token',
        type: 'password',
        help: 'From app.netlify.com → User Settings → Applications',
      },
      {
        key: 'netlifySiteId',
        label: 'Site ID',
        type: 'text',
        help: 'From Site Settings → General → Site ID',
      },
    ],
    adapterPath: './adapters/netlify-analytics.mjs',
    adapterExport: 'NetlifyAnalyticsAdapter',
  },
};

// ── Adapter instance cache (per-isolate) ─────────────────────────────────

const _adapterCache = new Map();

/**
 * Create the platform registry.
 */
export function createPlatformRegistry() {
  return {
    /**
     * List all registered platforms with metadata (no imports).
     * @param {Object} [options]
     * @param {boolean} [options.includeComingSoon] — Include platforms marked comingSoon
     * @returns {Object[]}
     */
    listPlatforms(options = {}) {
      return Object.values(PLATFORM_CATALOG).filter(
        (p) => options.includeComingSoon || !p.comingSoon
      );
    },

    /**
     * Get metadata for a single platform (no imports).
     * @param {string} platformId
     * @returns {Object|null}
     */
    getPlatform(platformId) {
      return PLATFORM_CATALOG[platformId] || null;
    },

    /**
     * Lazy-load and return an adapter instance.
     * @param {string} platformId
     * @returns {Promise<PlatformAdapter>}
     */
    async getAdapter(platformId) {
      const meta = PLATFORM_CATALOG[platformId];
      if (!meta) {
        throw new Error(`Unknown platform: ${platformId}`);
      }
      if (meta.comingSoon) {
        throw new Error(`Platform ${platformId} is coming soon`);
      }

      if (_adapterCache.has(platformId)) {
        return _adapterCache.get(platformId);
      }

      const mod = await import(meta.adapterPath);
      const AdapterClass = mod[meta.adapterExport] || mod.default;
      if (!AdapterClass) {
        throw new Error(`Adapter export "${meta.adapterExport}" not found in ${meta.adapterPath}`);
      }

      // Adapter can be a class (instantiate) or a plain function (wrap)
      let adapter;
      if (typeof AdapterClass === 'function' && AdapterClass.prototype?.extract) {
        adapter = new AdapterClass();
      } else {
        // Legacy extractor function — wrap in adapter interface
        adapter = _wrapLegacyExtractor(platformId, AdapterClass);
      }

      _adapterCache.set(platformId, adapter);
      return adapter;
    },

    /**
     * Determine which platforms a user has connected based on settings.
     * @param {Object} userSettings — From KV user-settings
     * @returns {{ connected: Object[], disconnected: Object[], comingSoon: Object[] }}
     */
    getConnectionStatus(userSettings = {}) {
      const connected = [];
      const disconnected = [];
      const comingSoon = [];

      for (const platform of Object.values(PLATFORM_CATALOG)) {
        if (platform.comingSoon) {
          comingSoon.push(platform);
          continue;
        }

        if (platform.included) {
          connected.push({ ...platform, source: 'included' });
          continue;
        }

        const hasCredentials = platform.requiredCredentials.every((k) => Boolean(userSettings[k]));
        if (hasCredentials) {
          connected.push({ ...platform, source: 'user-configured' });
        } else {
          disconnected.push(platform);
        }
      }

      return { connected, disconnected, comingSoon };
    },

    /**
     * Extract data from all connected platforms in parallel.
     * Used after settings save for instant data refresh.
     * @param {Object} env — Worker env bindings
     * @param {Object} userSettings — User's saved credentials
     * @param {Object} [options] — { days, siteUrl }
     * @returns {Promise<Map<string, ExtractionResult>>}
     */
    async extractConnected(env, userSettings = {}, options = {}) {
      const { connected } = this.getConnectionStatus(userSettings);

      // Filter to platforms that have adapters and credentials
      let extractable = connected.filter((p) => !p.included && p.source === 'user-configured');

      // Allow callers to limit extraction to specific platforms
      if (options.platforms?.length) {
        const allowed = new Set(options.platforms);
        extractable = extractable.filter((p) => allowed.has(p.id));
      }

      const results = new Map();

      if (extractable.length === 0) {
        return results;
      }

      const tasks = extractable.map(async (platform) => {
        try {
          const adapter = await this.getAdapter(platform.id);
          const credentials = _resolveCredentials(platform.id, userSettings, env);
          const result = await adapter.extract(credentials, options);
          results.set(platform.id, result);
        } catch (error) {
          results.set(platform.id, {
            success: false,
            platformId: platform.id,
            data: null,
            summary: null,
            errors: [{ message: error.message, code: 'ADAPTER_ERROR' }],
            extractedAt: new Date().toISOString(),
            durationMs: 0,
          });
        }
      });

      await Promise.allSettled(tasks);
      return results;
    },

    /**
     * Validate credentials for a specific platform.
     * Makes a lightweight API call to verify the credentials work.
     * @param {string} platformId
     * @param {Object} credentials
     * @returns {Promise<ValidationResult>}
     */
    async validateCredentials(platformId, credentials) {
      try {
        const adapter = await this.getAdapter(platformId);
        return await adapter.validate(credentials);
      } catch (error) {
        return { valid: false, error: error.message };
      }
    },
  };
}

// ── Internal helpers ─────────────────────────────────────────────────────────

/**
 * Map user settings keys to the credential object expected by each adapter.
 */
function _resolveCredentials(platformId, userSettings, env) {
  const mapping = {
    cloudflare: {
      apiToken: userSettings.cloudflareToken || env?.CLOUDFLARE_API_TOKEN,
      zoneId: userSettings.cloudflareZoneId || env?.CLOUDFLARE_ZONE_ID,
      accountId: env?.CLOUDFLARE_ACCOUNT_ID,
    },
    bing: {
      apiKey: userSettings.bingApiKey,
      siteUrl: env?.SITE_URL,
    },
    pagespeed: {
      apiKey: userSettings.pageSpeedApiKey || env?.PAGESPEED_API_KEY,
    },
    firebase: {
      propertyId: userSettings.ga4PropertyId,
      accessToken: userSettings.ga4AccessToken,
    },
    vercel: {
      apiToken: userSettings.vercelToken,
      projectId: userSettings.vercelProjectId,
    },
    netlify: {
      apiToken: userSettings.netlifyToken,
      siteId: userSettings.netlifySiteId,
    },
  };

  return mapping[platformId] || {};
}

/**
 * Wrap a legacy extractor function (extractBingData, extractPageSpeedData, etc.)
 * into the PlatformAdapter interface.
 */
function _wrapLegacyExtractor(platformId, extractFn) {
  return {
    validate: async () => ({ valid: true }),
    extract: async (credentials, options) => {
      const start = Date.now();
      try {
        const data = await extractFn(credentials);
        return {
          success: Boolean(data),
          platformId,
          data,
          summary: null,
          errors: [],
          extractedAt: new Date().toISOString(),
          durationMs: Date.now() - start,
        };
      } catch (error) {
        return {
          success: false,
          platformId,
          data: null,
          summary: null,
          errors: [{ message: error.message }],
          extractedAt: new Date().toISOString(),
          durationMs: Date.now() - start,
        };
      }
    },
    checkCredentials: () => ({ ready: true, missing: [] }),
  };
}

/**
 * Resolve a platform's user-facing strings via an i18n translator.
 * Falls back to the English defaults baked into PLATFORM_CATALOG.
 *
 * @param {Object} platform — A catalog entry from PLATFORM_CATALOG
 * @param {Function} t — i18n translator: t(key) → string | undefined
 * @returns {Object} — Shallow copy with resolved displayName, description, settingsFields
 */
export function resolveI18nPlatform(platform, t) {
  if (!t || !platform?.i18nPrefix) {
    return platform;
  }

  const prefix = platform.i18nPrefix;
  const resolved = { ...platform };

  resolved.displayName = t(`${prefix}.displayName`) || platform.displayName;
  resolved.description = t(`${prefix}.description`) || platform.description;

  if (platform.settingsFields?.length) {
    resolved.settingsFields = platform.settingsFields.map((field) => {
      const fKey = field.key.replace(/^(cloudflare|bing|vercel|netlify|ga4|pageSpeed)/, '');
      const fieldId = fKey.charAt(0).toLowerCase() + fKey.slice(1) || field.key;
      return {
        ...field,
        label: t(`${prefix}.field.${fieldId}.label`) || field.label,
        help: t(`${prefix}.field.${fieldId}.help`) || field.help,
      };
    });
  }

  return resolved;
}

export { PLATFORM_CATALOG };
