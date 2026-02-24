/**
 * i18n Entry Point — Auto-registers the English locale and provides
 * a ready-to-use translator factory for edge SSR.
 *
 * Usage:
 *   import { t, getTranslator } from '../i18n/index.mjs';
 *
 *   // Default English translator (immediate use, no request needed)
 *   t('pulse.healthScore');  // "Health Score"
 *   t('common.days', { count: 3 });  // "3 days"
 *
 *   // Request-aware translator (detects locale from Accept-Language / CF headers)
 *   const t = getTranslator(request);
 *   t('billing.currentPlan');
 *
 * @module i18n/index
 */

import { registerLocale, createTranslator, detectLocale } from './i18n.mjs';
import en from './locales/en.mjs';

// ── Auto-register English as the default locale ────────────────────────
registerLocale('en', en);

// ── Default translator (always available, no request needed) ───────────

/** Default English translator — use when no request context is available. */
export const t = createTranslator('en');

/**
 * Create a locale-aware translator from a Cloudflare Worker request.
 * Detects locale from user settings, CF-IPCountry, or Accept-Language header.
 *
 * @param {Request} request — The incoming HTTP request
 * @param {object} [options]
 * @param {string} [options.userLocale] — Explicit user locale preference
 * @returns {TranslatorFunction}
 */
export function getTranslator(request, options = {}) {
  const locale = detectLocale(request, options);
  return createTranslator(locale);
}

// Re-export core i18n utilities for advanced use cases
export { registerLocale, createTranslator, detectLocale, en };
