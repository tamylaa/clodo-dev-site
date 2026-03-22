/**
 * Platform Adapter Base
 *
 * Defines the contract every analytics platform adapter must fulfill.
 * Each adapter is a self-contained module that can:
 *   1. Validate user-provided credentials
 *   2. Extract analytics data into a standardized shape
 *   3. Report its capabilities for UI rendering
 *
 * Adapters are stateless — env/credentials are passed per call.
 * This makes them trivially extractable to separate Workers if needed.
 */

/**
 * @typedef {Object} PlatformCapability
 * @property {string} id        — e.g. 'visitors', 'pageviews', 'bot_traffic'
 * @property {string} label     — Human-readable name
 * @property {string} category  — 'traffic' | 'performance' | 'engagement' | 'seo'
 */

/**
 * @typedef {Object} PlatformCredentials
 * @property {string} [apiToken]
 * @property {string} [zoneId]
 * @property {string} [accountId]
 * @property {string} [propertyId]
 * @property {string} [accessToken]
 */

/**
 * @typedef {Object} ExtractionResult
 * @property {boolean} success
 * @property {string}  platformId
 * @property {Object}  data        — Platform-specific normalized data
 * @property {Object}  summary     — Quick stats for cockpit KPI cards
 * @property {Array}   errors      — Partial failure details
 * @property {string}  extractedAt — ISO timestamp
 * @property {number}  durationMs  — Extraction wall-clock time
 */

/**
 * @typedef {Object} ValidationResult
 * @property {boolean} valid
 * @property {string}  [error]     — Human-readable validation error
 * @property {Object}  [details]   — e.g. { accountName, plan, zoneCount }
 */

/**
 * Base class for platform adapters.
 * Subclasses MUST implement: validate(), extract(), and set static fields.
 */
export class PlatformAdapter {
  /** @type {string} Unique platform identifier */
  static id = 'base';

  /** @type {string} Human-readable name */
  static displayName = 'Base Platform';

  /** @type {string} Authentication method: 'api-key' | 'oauth' | 'service-account' */
  static authType = 'api-key';

  /** @type {string} Icon/emoji for UI */
  static icon = '📊';

  /** @type {PlatformCapability[]} What this adapter can provide */
  static capabilities = [];

  /** @type {string[]} Required credential keys */
  static requiredCredentials = [];

  /** @type {string[]} Optional credential keys */
  static optionalCredentials = [];

  /**
   * Check if credentials are valid by making a lightweight API call.
   * @param {PlatformCredentials} credentials
   * @returns {Promise<ValidationResult>}
   */
  async validate(credentials) {
    throw new Error(`${this.constructor.id}.validate() not implemented`);
  }

  /**
   * Extract analytics data from the platform.
   * @param {PlatformCredentials} credentials
   * @param {Object} options
   * @param {number} [options.days=30] — Lookback period
   * @param {string} [options.siteUrl]  — Target site  
   * @returns {Promise<ExtractionResult>}
   */
  async extract(credentials, options = {}) {
    throw new Error(`${this.constructor.id}.extract() not implemented`);
  }

  /**
   * Check whether the minimum required credentials are present.
   * Does NOT make API calls — use validate() for that.
   * @param {PlatformCredentials} credentials
   * @returns {{ ready: boolean, missing: string[] }}
   */
  checkCredentials(credentials) {
    const missing = [];
    for (const key of this.constructor.requiredCredentials) {
      if (!credentials?.[key]) {missing.push(key);}
    }
    return { ready: missing.length === 0, missing };
  }

  /**
   * Helper: wrap extraction in timing + error handling.
   * Subclasses call this in their extract() implementation.
   */
  async _wrapExtraction(fn) {
    const start = Date.now();
    try {
      const data = await fn();
      return {
        success: true,
        platformId: this.constructor.id,
        data,
        summary: this._buildSummary(data),
        errors: [],
        extractedAt: new Date().toISOString(),
        durationMs: Date.now() - start,
      };
    } catch (error) {
      return {
        success: false,
        platformId: this.constructor.id,
        data: null,
        summary: null,
        errors: [{ message: error.message, code: error.code || 'EXTRACTION_FAILED' }],
        extractedAt: new Date().toISOString(),
        durationMs: Date.now() - start,
      };
    }
  }

  /**
   * Build a quick summary from extracted data (override per adapter).
   * Used for KPI card rendering without parsing full dataset.
   */
  _buildSummary(data) {
    return {};
  }
}
