/**
 * i18n Entry Point — Auto-registers the English locale and provides
 * a ready-to-use translator factory for edge SSR.
 *
 * ⚠️  DEPRECATION NOTICE (2026-02-25):
 * This module is currently UNUSED in production. Zero production files
 * import from it. The framework is well-built but the product is
 * English-only with ~7,345 hardcoded strings across 200 source files.
 * Full i18n adoption would require 40-60hrs of tedious string extraction
 * with high regression risk and near-zero ROI for an English-market product.
 *
 * Recommendation: Do not invest in i18n until multilingual becomes a
 * real user request. If needed, this module can be re-activated in ~2hrs.
 *
 * @module i18n/index
 * @deprecated Not actively used — English-only product for now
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
