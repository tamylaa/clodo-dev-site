/**
 * i18n — Lightweight internationalization framework for edge SSR.
 *
 * Designed for Cloudflare Workers where bundle size matters —
 * no heavy dependency, just a thin translation resolver with:
 *   - Namespace-based message catalogs (`pulse.greeting`, `action.start`)
 *   - ICU-style interpolation with `{variable}` placeholders
 *   - Simple plural support via `{count, plural, one {# item} other {# items}}`
 *   - Fallback chain: requested locale → base locale → key itself
 *   - Lazy-loadable locale bundles
 *
 * Usage:
 *   import { createTranslator, registerLocale } from '../i18n/i18n.mjs';
 *   registerLocale('en', enMessages);
 *   const t = createTranslator('en');
 *   t('pulse.greeting', { name: 'Alice' }); // "Good morning, Alice"
 *
 * @module i18n/i18n
 */

// ── Locale Registry ─────────────────────────────────────────────────────

const _locales = new Map();

/**
 * Register a message catalog for a locale.
 * Messages are flat key-value objects with dot-separated namespaces.
 *
 * @param {string} locale   — BCP 47 locale tag (e.g. 'en', 'hi', 'es')
 * @param {Record<string, string>} messages — Flat key→message map
 */
export function registerLocale(locale, messages) {
  const normalized = locale.toLowerCase().replace('_', '-');
  const existing = _locales.get(normalized) || {};
  _locales.set(normalized, { ...existing, ...messages });
}

/**
 * Check if a locale is registered.
 * @param {string} locale
 * @returns {boolean}
 */
export function hasLocale(locale) {
  return _locales.has(locale.toLowerCase().replace('_', '-'));
}

/**
 * Get all registered locale codes.
 * @returns {string[]}
 */
export function getRegisteredLocales() {
  return [..._locales.keys()];
}

// ── Translator Factory ─────────────────────────────────────────────────

/**
 * Create a translator function for a specific locale.
 *
 * @param {string} locale        — Target locale
 * @param {string} [fallbackLocale='en'] — Fallback if key missing in target
 * @returns {TranslatorFunction}
 */
export function createTranslator(locale, fallbackLocale = 'en') {
  const normalized = locale.toLowerCase().replace('_', '-');
  const fallbackNorm = fallbackLocale.toLowerCase().replace('_', '-');

  /**
   * Translate a message key with optional interpolation.
   *
   * @param {string} key     — Dot-separated key (e.g. 'pulse.greeting')
   * @param {Record<string, string|number>} [params] — Interpolation variables
   * @returns {string}
   */
  function t(key, params) {
    // Try target locale first, then fallback, then return key
    const messages = _locales.get(normalized);
    const fallbackMessages = normalized !== fallbackNorm ? _locales.get(fallbackNorm) : null;

    const template = messages?.[key] ?? fallbackMessages?.[key] ?? key;

    if (!params) {return template;}
    return interpolate(template, params);
  }

  /** Check if a key exists in the current locale chain */
  t.has = (key) => {
    const messages = _locales.get(normalized);
    const fallbackMessages = _locales.get(fallbackNorm);
    return Boolean(messages?.[key] || fallbackMessages?.[key]);
  };

  /** Get current locale */
  t.locale = normalized;

  return t;
}

// ── Interpolation Engine ───────────────────────────────────────────────

/**
 * Interpolate `{variable}` placeholders and simple plural forms.
 *
 * Supports:
 *   - Simple: "Hello, {name}" → "Hello, Alice"
 *   - Plural: "{count, plural, one {# item} other {# items}}" → "3 items"
 *   - Nested: "You have {count, plural, one {# new message} other {# new messages}}"
 *
 * @param {string} template
 * @param {Record<string, string|number>} params
 * @returns {string}
 */
export function interpolate(template, params) {
  // Handle plural expressions first
  let result = template.replace(
    /\{(\w+),\s*plural,\s*one\s*\{([^}]*)\}\s*other\s*\{([^}]*)\}\}/g,
    (_match, varName, one, other) => {
      const val = params[varName];
      const num = Number(val) || 0;
      const chosen = num === 1 ? one : other;
      return chosen.replace(/#/g, String(num));
    }
  );

  // Handle simple {variable} substitutions
  result = result.replace(/\{(\w+)\}/g, (_match, varName) => {
    return params[varName] !== undefined ? String(params[varName]) : `{${varName}}`;
  });

  return result;
}

// ── Locale Detection ───────────────────────────────────────────────────

/**
 * Detect the best locale from a Cloudflare Worker request.
 * Checks: user preference (cookie/settings) → CF country → Accept-Language → default.
 *
 * @param {Request} request
 * @param {object} [options]
 * @param {string} [options.userLocale]    — Explicit user preference from settings
 * @param {string} [options.defaultLocale='en']
 * @returns {string} Best matching locale code
 */
export function detectLocale(request, { userLocale, defaultLocale = 'en' } = {}) {
  // Priority 1: Explicit user preference
  if (userLocale && hasLocale(userLocale)) {return userLocale;}

  // Priority 2: Cloudflare CF-IPCountry → mapped locale
  const cfCountry = request?.cf?.country || request?.headers?.get('CF-IPCountry');
  if (cfCountry) {
    const mapped = COUNTRY_LOCALE_MAP[cfCountry];
    if (mapped && hasLocale(mapped)) {return mapped;}
  }

  // Priority 3: Accept-Language header
  const acceptLang = request?.headers?.get('Accept-Language');
  if (acceptLang) {
    const preferred = parseAcceptLanguage(acceptLang);
    for (const lang of preferred) {
      if (hasLocale(lang)) {return lang;}
      // Try base language (e.g., 'en' from 'en-US')
      const base = lang.split('-')[0];
      if (hasLocale(base)) {return base;}
    }
  }

  return defaultLocale;
}

/**
 * Parse Accept-Language header into sorted list of language codes.
 * @param {string} header — e.g. "en-US,en;q=0.9,hi;q=0.8"
 * @returns {string[]}
 */
function parseAcceptLanguage(header) {
  return header
    .split(',')
    .map(part => {
      const [lang, q] = part.trim().split(';q=');
      return { lang: lang.trim().toLowerCase(), quality: q ? parseFloat(q) : 1.0 };
    })
    .sort((a, b) => b.quality - a.quality)
    .map(({ lang }) => lang);
}

/** Country code → default locale mapping for common markets */
const COUNTRY_LOCALE_MAP = Object.freeze({
  US: 'en', GB: 'en', CA: 'en', AU: 'en', NZ: 'en',
  IN: 'en',  // India: English as default (Hindi optional)
  PK: 'en',  // Pakistan: English/Urdu
  ES: 'es', MX: 'es', AR: 'es', CO: 'es', CL: 'es',
  BR: 'pt', PT: 'pt',
  FR: 'fr', BE: 'fr',
  DE: 'de', AT: 'de', CH: 'de',
  JP: 'ja',
  KR: 'ko',
  CN: 'zh', TW: 'zh',
  RU: 'ru',
  SA: 'ar', AE: 'ar', EG: 'ar',
  TR: 'tr',
  ID: 'id',
  TH: 'th',
  VN: 'vi',
  NL: 'nl',
  PL: 'pl',
  IT: 'it',
});
