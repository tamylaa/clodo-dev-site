/**
 * Page Navigation — Shared topbar and nav-link builder for all HTML pages.
 *
 * Eliminates 6+ duplicate topbar implementations by providing a single
 * source of truth for navigation links, ordering, and styling.
 * All user-facing pages import from here instead of inlining nav HTML.
 *
 * Usage:
 *   import { buildPageNav, NAV_ITEMS } from '../config/page-nav.mjs';
 *   const navHtml = buildPageNav({ brand, workerUrl, activePath: '/my/billing', authenticated: true });
 *
 * @module config/page-nav
 */

import { AFFILIATE_ROUTES } from './affiliate-constants.mjs';
import { SHARE_ROUTES } from '../sharing/share-constants.mjs';

// ── Nav Item Definitions ──────────────────────────────────────────────
// Canonical list of navigation items. Each page picks from these based on context.

export const NAV_ITEMS = Object.freeze({
  cockpit: Object.freeze({ path: '/my', label: 'Cockpit', icon: '◉', publicPath: '/' }),
  settings: Object.freeze({ path: '/my/settings', label: 'Settings', icon: '⚙' }),
  billing: Object.freeze({
    path: '/my/billing',
    label: 'Billing',
    icon: '◈',
    publicPath: '/pricing',
  }),
  shares: Object.freeze({ path: SHARE_ROUTES.API, label: 'Shares', icon: '🔗' }),
  refer: Object.freeze({
    path: AFFILIATE_ROUTES.APPLY,
    label: 'Refer & Earn',
    icon: '🎁',
    accent: true,
  }),
  demo: Object.freeze({ path: '/cockpit', label: 'See Live Demo', icon: '' }),
  logout: Object.freeze({ path: '/my/logout', label: 'Log Out', icon: '' }),
});

/** Default authenticated nav order. */
export const AUTH_NAV_ORDER = Object.freeze(['cockpit', 'settings', 'billing', 'shares', 'refer']);

/** Default public (unauthenticated) nav order. */
export const PUBLIC_NAV_ORDER = Object.freeze(['demo', 'refer', 'cockpit']);

/**
 * Build an array of nav link HTML strings.
 *
 * @param {object}   opts
 * @param {string}   opts.workerUrl     — Origin URL (e.g., 'https://visibility.clodo.dev')
 * @param {string}   [opts.activePath]  — Current page path (will be styled differently)
 * @param {boolean}  [opts.authenticated=true] — If false, uses public nav items
 * @param {string[]} [opts.items]       — Override which NAV_ITEMS keys to render
 * @returns {string[]} Array of `<a>` HTML strings
 */
export function buildNavLinks({
  workerUrl = '',
  activePath = '',
  authenticated = true,
  items,
} = {}) {
  const order = items || (authenticated ? AUTH_NAV_ORDER : PUBLIC_NAV_ORDER);

  return order
    .map((key) => {
      const item = NAV_ITEMS[key];
      if (!item) {
        return '';
      }

      const href = authenticated ? item.path : item.publicPath || item.path;
      const fullHref = workerUrl + href;
      const isActive = activePath === item.path || activePath === href;
      const accentStyle = item.accent ? 'color:var(--accent,#00cc66);' : '';
      const activeStyle = isActive ? 'font-weight:700;color:var(--text-primary,#fff);' : '';
      const display = item.icon ? `${item.icon}\u00A0${item.label}` : item.label;

      return `<a href="${fullHref}" style="font-size:0.85rem;text-decoration:none;color:var(--text-secondary,#64748b);${accentStyle}${activeStyle}">${display}</a>`;
    })
    .filter(Boolean);
}

/**
 * Build the full topbar HTML with logo + nav links.
 *
 * @param {object}    opts
 * @param {object}    opts.brand         — Resolved brand object (needs productName, logoGlyph)
 * @param {string}    opts.workerUrl     — Origin URL
 * @param {string}    [opts.activePath]  — Current page path
 * @param {boolean}   [opts.authenticated=true]
 * @param {string[]}  [opts.items]       — Override nav item keys
 * @param {string}    [opts.extraRight]  — Extra HTML to append in topbar-right (e.g., user email)
 * @returns {string} Full `<header class="topbar">` HTML
 */
export function buildPageTopbar({
  brand,
  workerUrl = '',
  activePath = '',
  authenticated = true,
  items,
  extraRight = '',
} = {}) {
  const links = buildNavLinks({ workerUrl, activePath, authenticated, items });
  const glyph = brand?.logoGlyph || '◉';
  const name = brand?.productName || 'Visibility Engine';

  return `<header class="topbar">
    <a href="${workerUrl}/" style="display:flex;align-items:center;gap:0.5rem;text-decoration:none;">
      <span class="logo" style="color:var(--accent,#3b82f6);font-size:1.3rem;">${glyph}</span>
      <span class="logo-text" style="font-weight:700;font-size:1rem;color:var(--text,#d0d0e8);">${esc(name)}</span>
    </a>
    <div class="topbar-right" style="margin-left:auto;display:flex;gap:1rem;align-items:center;">
      ${links.join('\n      ')}
      ${extraRight}
    </div>
  </header>`;
}

/** Minimal HTML escaping helper. */
function esc(s) {
  return (s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
