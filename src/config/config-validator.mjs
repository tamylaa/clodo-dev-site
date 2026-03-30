/**
 * Customer Configuration Validator
 *
 * Validates a customer config object against the schema.
 * Returns structured errors with field paths and human-readable messages.
 *
 * Design:
 *   - Validates AFTER merge with defaults (so only explicitly set values are checked for type)
 *   - Required fields must be non-empty strings
 *   - Enum fields must match allowed values
 *   - Numeric fields must be within sane ranges
 *   - Warns (but doesn't fail) on suspicious values
 *
 * Usage:
 *   import { validateConfig } from './config-validator.mjs';
 *   const { valid, errors, warnings } = validateConfig(config);
 */

import { REQUIRED_FIELDS } from './customer-config.schema.mjs';

// ─── Field-Level Validators ─────────────────────────────────────────────────

const VALID_PLATFORMS = ['shopify', 'wordpress', 'webflow', 'wix', 'custom'];
const VALID_AUTH_METHODS = ['service_account', 'oauth'];
const VALID_THEMES = ['light', 'dark'];
const VALID_EMAIL_PROVIDERS = ['brevo', 'sendgrid', 'mailgun', 'resend'];
const VALID_FREQUENCIES = ['daily', 'weekly', 'none'];
const VALID_PAGESPEED_STRATEGIES = ['mobile', 'desktop', 'both'];
const VALID_SHOPIFY_TIERS = ['starter', 'growth', 'pro'];
const VALID_LANGUAGES = /^[a-z]{2}(-[A-Z]{2})?$/;
const VALID_COUNTRIES = /^[A-Z]{2}$/;

// ─── Helpers ─────────────────────────────────────────────────────────────────

/**
 * Resolve a dot-path on an object: getPath(obj, 'site.domain') → obj.site.domain
 */
function getPath(obj, path) {
  return path.split('.').reduce((acc, key) => acc?.[key], obj);
}

/**
 * Check if a value is a non-empty string.
 */
function isNonEmptyString(val) {
  return typeof val === 'string' && val.trim().length > 0;
}

// ─── Main Validator ──────────────────────────────────────────────────────────

/**
 * Validate a complete (post-merge) customer config.
 *
 * @param {Object} config - Complete config (after mergeWithDefaults)
 * @returns {{ valid: boolean, errors: Array<{field: string, message: string}>, warnings: Array<{field: string, message: string}> }}
 */
export function validateConfig(config) {
  const errors = [];
  const warnings = [];

  if (!config || typeof config !== 'object') {
    return {
      valid: false,
      errors: [{ field: '', message: 'Config must be a non-null object' }],
      warnings: [],
    };
  }

  // ── Required fields ─────────────────────────────────────────────
  for (const path of REQUIRED_FIELDS) {
    const val = getPath(config, path);
    if (!isNonEmptyString(val)) {
      errors.push({ field: path, message: `Required field '${path}' is missing or empty` });
    }
  }

  // ── site.siteUrl format ─────────────────────────────────────────
  if (config.site?.siteUrl) {
    const url = config.site.siteUrl;
    if (
      !url.startsWith('sc-domain:') &&
      !url.startsWith('http://') &&
      !url.startsWith('https://')
    ) {
      errors.push({
        field: 'site.siteUrl',
        message: `siteUrl must start with 'sc-domain:', 'http://', or 'https://' — got '${url}'`,
      });
    }
  }

  // ── site.domain format ──────────────────────────────────────────
  if (config.site?.domain) {
    const d = config.site.domain;
    if (d.includes('://') || d.includes('/')) {
      errors.push({
        field: 'site.domain',
        message: `domain should be bare (e.g. 'example.com'), not a URL — got '${d}'`,
      });
    }
  }

  // ── Enum validations ────────────────────────────────────────────
  const enumChecks = [
    { field: 'site.platform', value: config.site?.platform, allowed: VALID_PLATFORMS },
    {
      field: 'credentials.gscAuthMethod',
      value: config.credentials?.gscAuthMethod,
      allowed: VALID_AUTH_METHODS,
    },
    { field: 'branding.theme', value: config.branding?.theme, allowed: VALID_THEMES },
    { field: 'email.provider', value: config.email?.provider, allowed: VALID_EMAIL_PROVIDERS },
    {
      field: 'notifications.frequency',
      value: config.notifications?.frequency,
      allowed: VALID_FREQUENCIES,
    },
    {
      field: 'pipeline.pagespeedStrategy',
      value: config.pipeline?.pagespeedStrategy,
      allowed: VALID_PAGESPEED_STRATEGIES,
    },
  ];

  // Shopify tier only matters when platform is Shopify
  if (config.site?.platform === 'shopify' && config.shopify?.planTier) {
    enumChecks.push({
      field: 'shopify.planTier',
      value: config.shopify.planTier,
      allowed: VALID_SHOPIFY_TIERS,
    });
  }

  for (const { field, value, allowed } of enumChecks) {
    if (value !== undefined && value !== '' && !allowed.includes(value)) {
      errors.push({
        field,
        message: `Invalid value '${value}' for ${field}. Allowed: ${allowed.join(', ')}`,
      });
    }
  }

  // ── Language / Country format ────────────────────────────────────
  if (config.site?.language && !VALID_LANGUAGES.test(config.site.language)) {
    warnings.push({
      field: 'site.language',
      message: `Language '${config.site.language}' doesn't look like ISO 639-1 (e.g. 'en', 'de', 'fr-CA')`,
    });
  }
  if (config.site?.country && !VALID_COUNTRIES.test(config.site.country)) {
    warnings.push({
      field: 'site.country',
      message: `Country '${config.site.country}' doesn't look like ISO 3166-1 alpha-2 (e.g. 'US', 'DE', 'GB')`,
    });
  }

  // ── Numeric range validations ───────────────────────────────────
  const numericChecks = [
    {
      field: 'thresholds.minImpressions',
      value: config.thresholds?.minImpressions,
      min: 0,
      max: 100000,
    },
    { field: 'thresholds.minClicks', value: config.thresholds?.minClicks, min: 0, max: 10000 },
    { field: 'thresholds.ctrThreshold', value: config.thresholds?.ctrThreshold, min: 0, max: 1 },
    {
      field: 'thresholds.positionThreshold',
      value: config.thresholds?.positionThreshold,
      min: 1,
      max: 100,
    },
    {
      field: 'thresholds.anomalyPositionDrop',
      value: config.thresholds?.anomalyPositionDrop,
      min: 1,
      max: 50,
    },
    {
      field: 'thresholds.anomalyTrafficSurge',
      value: config.thresholds?.anomalyTrafficSurge,
      min: 1.1,
      max: 100,
    },
    {
      field: 'thresholds.anomalyCtrCollapse',
      value: config.thresholds?.anomalyCtrCollapse,
      min: 0.01,
      max: 1,
    },
    { field: 'pipeline.retentionDays', value: config.pipeline?.retentionDays, min: 7, max: 3650 },
    {
      field: 'pipeline.cacheTtlSeconds',
      value: config.pipeline?.cacheTtlSeconds,
      min: 0,
      max: 86400,
    },
    {
      field: 'pipeline.extractionTimeout',
      value: config.pipeline?.extractionTimeout,
      min: 1000,
      max: 300000,
    },
    {
      field: 'pipeline.urlInspectionBudget',
      value: config.pipeline?.urlInspectionBudget,
      min: 1,
      max: 2000,
    },
    {
      field: 'pipeline.contentAuditMaxPages',
      value: config.pipeline?.contentAuditMaxPages,
      min: 1,
      max: 100,
    },
    {
      field: 'pipeline.contentAuditRefreshDays',
      value: config.pipeline?.contentAuditRefreshDays,
      min: 1,
      max: 30,
    },
    {
      field: 'pipeline.pagespeedConcurrency',
      value: config.pipeline?.pagespeedConcurrency,
      min: 1,
      max: 10,
    },
  ];

  for (const { field, value, min, max } of numericChecks) {
    if (value !== undefined && value !== null) {
      if (typeof value !== 'number' || Number.isNaN(value)) {
        errors.push({ field, message: `${field} must be a number — got ${typeof value}` });
      } else if (value < min || value > max) {
        warnings.push({
          field,
          message: `${field} = ${value} is outside recommended range [${min}, ${max}]`,
        });
      }
    }
  }

  // ── Scoring weights ─────────────────────────────────────────────
  if (config.scoring) {
    const weights = [
      config.scoring.positionWeight,
      config.scoring.ctrWeight,
      config.scoring.impressionsWeight,
      config.scoring.trendWeight,
      config.scoring.contentQualityWeight,
    ].filter((w) => typeof w === 'number');

    const sum = weights.reduce((a, b) => a + b, 0);
    if (weights.length > 0 && (sum < 0.5 || sum > 1.5)) {
      warnings.push({
        field: 'scoring',
        message: `Scoring weights sum to ${sum.toFixed(2)} — expected ~1.0. Results may be skewed.`,
      });
    }

    for (const w of weights) {
      if (w < 0 || w > 1) {
        errors.push({
          field: 'scoring',
          message: `Individual scoring weight must be 0-1, got ${w}`,
        });
      }
    }
  }

  // ── Email format (basic) ────────────────────────────────────────
  if (config.email?.fromAddress && !config.email.fromAddress.includes('@')) {
    errors.push({
      field: 'email.fromAddress',
      message: `fromAddress doesn't look like an email: '${config.email.fromAddress}'`,
    });
  }
  if (config.notifications?.channels?.email?.recipient) {
    const r = config.notifications.channels.email.recipient;
    if (r && !r.includes('@')) {
      errors.push({
        field: 'notifications.channels.email.recipient',
        message: `Email recipient doesn't look like an email: '${r}'`,
      });
    }
  }

  // ── Shopify cross-validation ────────────────────────────────────
  if (config.site?.platform === 'shopify') {
    if (!config.shopify?.shopDomain) {
      warnings.push({
        field: 'shopify.shopDomain',
        message: 'Platform is Shopify but shopify.shopDomain is not set',
      });
    }
    if (!config.dataSources?.shopify) {
      warnings.push({
        field: 'dataSources.shopify',
        message: 'Platform is Shopify but dataSources.shopify is not enabled',
      });
    }
  }

  // ── CSS color format (basic) ────────────────────────────────────
  const colorFields = [
    'branding.primaryColor',
    'branding.accentHoverColor',
    'branding.accentBgColor',
    'branding.successColor',
  ];
  for (const field of colorFields) {
    const val = getPath(config, field);
    if (
      val &&
      typeof val === 'string' &&
      val.length > 0 &&
      !val.startsWith('#') &&
      !val.startsWith('rgb') &&
      !val.startsWith('hsl')
    ) {
      warnings.push({
        field,
        message: `Color '${val}' doesn't look like a CSS color (expected #hex, rgb(), or hsl())`,
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

// ─── Quick Helpers ───────────────────────────────────────────────────────────

/**
 * Validate and throw if config is invalid.
 * Use in startup paths where invalid config should crash.
 *
 * @param {Object} config
 * @throws {Error} If config has validation errors
 */
export function assertValidConfig(config) {
  const result = validateConfig(config);
  if (!result.valid) {
    const errorMessages = result.errors.map((e) => `  - ${e.field}: ${e.message}`).join('\n');
    throw new Error(`Invalid customer configuration:\n${errorMessages}`);
  }
  if (result.warnings.length > 0) {
    for (const w of result.warnings) {
      console.warn(`[Config Warning] ${w.field}: ${w.message}`);
    }
  }
  return config;
}
