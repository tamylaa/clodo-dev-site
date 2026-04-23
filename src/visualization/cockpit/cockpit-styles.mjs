/**
 * Cockpit CSS Design System — Orchestrator
 *
 * Concatenates all CSS partials into a single stylesheet string.
 * The partials are split by logical concern for maintainability:
 *
 *   base       — Design tokens, reset, base layout, top bar, views
 *   pulse      — Pulse view, KPI cards, sparklines, period toggle, lede, trend charts
 *   views      — Priority cards, quick wins, progress, action/explore views, modals, enrichment
 *   components — Filters, responsive, AI engine, progressive disclosure, user journey
 *   advanced   — Action components, skeleton loaders, schema, content depth, status badges
 *
 * Principles:
 *   - Generous whitespace (8px base unit)
 *   - Limited palette (slate + severity accents)
 *   - Working dark mode via CSS custom properties
 *   - Mobile-first responsive
 *   - Subtle animations that feel alive, not flashy
 *   - Maximum 3 font sizes per view
 *
 * @module visualization/cockpit/cockpit-styles
 */

import { getBaseCSS } from './styles/cockpit-styles-base.mjs';
import { getPulseCSS } from './styles/cockpit-styles-pulse.mjs';
import { getViewsCSS } from './styles/cockpit-styles-views.mjs';
import { getComponentsCSS } from './styles/cockpit-styles-components.mjs';
import { getAdvancedCSS } from './styles/cockpit-styles-advanced.mjs';
import { getGrowthCSS } from './styles/cockpit-styles-growth.mjs';

let _cached = null;

/**
 * Get the full cockpit CSS stylesheet.
 * Concatenates all CSS partials and caches the result.
 *
 * @returns {string} Complete CSS string
 */
export function getCockpitCSS() {
  if (!_cached) {
    _cached =
      getBaseCSS() +
      getPulseCSS() +
      getViewsCSS() +
      getComponentsCSS() +
      getAdvancedCSS() +
      getGrowthCSS();
  }
  return _cached;
}
