/**
 * i18n Entry Point — Auto-registers the English locale and provides
 * a ready-to-use translator factory for edge SSR.
 *
 * Status: Active — English locale registered and in use.
 * The `t()` function can be used directly for string lookups.
 * Use `getTranslator(request)` for locale-aware translations when
 * multilingual support is added in the future.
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
