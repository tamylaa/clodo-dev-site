/**
 * Auth Gate Landing Page — /my for unauthenticated users.
 *
 * Extracted from index-notification.mjs for:
 *   - Independent styling and scripting
 *   - Easier future customization (A/B tests, localization)
 *   - Cleaner separation of concerns
 *
 * Design language: Uses exact dashboard CSS variables from cockpit-styles.mjs.
 * Positioning: Shows the product in action (live insight example), articulates
 *   the moat (interpretations, not charts) without revealing competitive details.
 */

import {
  PLATFORM_DEFAULTS,
  brandCSSOverrides,
  brandScriptOverrides,
  getBrandFaviconHref,
  getBrandOgImageUrl,
} from '@internal/cloudflare-wl-platform/brand';
import { COMPLIANCE_PATHS, COMPLIANCE_POLICY_VERSION } from '../config/compliance.mjs';
import { resolveLoginBranding } from '../config/auth-runtime.mjs';
import { NAV_ITEMS } from '../config/page-nav.mjs';
import { t } from '../i18n/index.mjs';
import { escapeHtml } from '../utils/sanitize.mjs';

function createCspNonce() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  const chars = [];
  for (const value of bytes) {
    chars.push(String.fromCharCode(value));
  }
  return btoa(chars.join('')).replace(/=+$/g, '');
}

function buildAuthPageCsp(nonce) {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' https://static.cloudflareinsights.com`,
    `style-src 'self' 'nonce-${nonce}'`,
    `style-src-elem 'self' 'nonce-${nonce}'`,
    "style-src-attr 'none'",
    "img-src 'self' data: https:",
    "font-src 'self' data:",
    "connect-src 'self' https://www.googleapis.com https://oauth2.googleapis.com https://static.cloudflareinsights.com",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

function normalizeInlineStyle(styleValue) {
  return styleValue
    .split(';')
    .map((token) => token.trim())
    .filter(Boolean)
    .join('; ');
}

function materializeInlineStylesWithClasses(html) {
  const styleToClassMap = new Map();

  const transformedHtml = html.replace(
    /<([a-zA-Z][a-zA-Z0-9-]*)([^>]*?)\sstyle="([^"]+)"([^>]*)>/g,
    (match, tagName, beforeStyle, styleValue, afterStyle) => {
      const normalizedStyle = normalizeInlineStyle(styleValue);
      let className = styleToClassMap.get(normalizedStyle);
      if (!className) {
        className = `inl-${styleToClassMap.size}`;
        styleToClassMap.set(normalizedStyle, className);
      }

      let attrs = `${beforeStyle}${afterStyle}`;
      if (/\sclass="[^"]*"/.test(attrs)) {
        attrs = attrs.replace(/\sclass="([^"]*)"/, (_full, classList) => {
          const merged = `${classList} ${className}`.trim().replace(/\s+/g, ' ');
          return ` class="${merged}"`;
        });
      } else {
        attrs = `${attrs} class="${className}"`;
      }

      return `<${tagName}${attrs}>`;
    }
  );

  if (styleToClassMap.size === 0) {
    return transformedHtml;
  }

  const generatedStyleRules = [...styleToClassMap.entries()]
    .map(([style, className]) => `.${className} { ${style}; }`)
    .join('\n');

  const styleCloseTag = '</style>';
  const styleCloseIndex = transformedHtml.indexOf(styleCloseTag);
  if (styleCloseIndex === -1) {
    return transformedHtml;
  }

  return (
    transformedHtml.slice(0, styleCloseIndex) +
    `\n/* Extracted from inline style attributes */\n${generatedStyleRules}\n` +
    transformedHtml.slice(styleCloseIndex)
  );
}

function sanitizeExternalHref(value, fallback = '') {
  const raw = String(value || '').trim();
  if (!raw) {
    return fallback;
  }
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return fallback;
  }
  return fallback;
}

function sanitizeMailtoHref(email) {
  const normalized = String(email || '').trim();
  if (!normalized) {
    return '';
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    return '';
  }
  return `mailto:${normalized}`;
}

/**
 * Render the auth gate landing page.
 * @param {Request} request
 * @param {Object} [options]
 * @param {string} [options.errorMessage] — Error to display
 * @param {string} [options.reconnectUrl] — URL for a "Reconnect" button shown alongside the error
 * @param {string} [options.rememberedEmail] — If set, shows streamlined "Welcome back" instead of full marketing page
 * @param {Readonly<Brand>} [options.brand] — Resolved brand object (falls back to PLATFORM_DEFAULTS)
 * @returns {Response}
 */
export function serveAuthGatePage(request, options = {}) {
  const {
    errorMessage = null,
    reconnectUrl = null,
    rememberedEmail = null,
    sessionUser = null,
    brand: optBrand = null,
    authIdentity = {},
    env = {},
    showPartnerAdminPortalLink = false,
  } = options;
  const brand = optBrand || PLATFORM_DEFAULTS;
  const requestUrl = new URL(request.url);
  const workerUrl = requestUrl.origin;
  const brandCss = brandCSSOverrides(brand);
  const brandJs = brandScriptOverrides(brand);
  const faviconHref = getBrandFaviconHref(brand);
  const ogImageUrl = getBrandOgImageUrl(brand, `${workerUrl}/og-image.png`);
  const canonicalPath = requestUrl.pathname === '/' ? '/' : '/my';
  const policyVersion = COMPLIANCE_POLICY_VERSION;
  const cspNonce = createCspNonce();
  const pageCsp = buildAuthPageCsp(cspNonce);
  const loginBranding = resolveLoginBranding({ authIdentity, brand, request, env });
  const enterpriseSsoEnabled = Boolean(loginBranding.ssoEnabled);
  const primaryAuthFlow = enterpriseSsoEnabled ? 'enterprise_sso' : 'google_oauth';
  const primaryButtonLabel = enterpriseSsoEnabled
    ? loginBranding.ssoButtonLabel
    : 'Connect Google Account';
  const primaryStepOneLabel = enterpriseSsoEnabled
    ? 'Continue with your organization sign-in'
    : 'Sign in with your Google account';
  const primaryConsentScope = enterpriseSsoEnabled ? 'enterprise-sso' : 'gsc-oauth';
  const primaryInitiatePath = enterpriseSsoEnabled
    ? '/api/auth/sso/initiate?returnUrl=/my'
    : '/api/oauth/google/initiate?provider=gsc&returnUrl=/my?_just_oauth=1';
  const primaryCtaTitle = enterpriseSsoEnabled ? 'Use enterprise sign-in' : 'Connect your site';
  const primaryCtaDescription = enterpriseSsoEnabled
    ? 'Sign in through your organization identity provider to open your workspace with role-based access.'
    : 'Sign in with Google, pick your site, and your dashboard is ready. Most first connections complete in under a minute.';
  const primarySetupLabel = enterpriseSsoEnabled
    ? 'Setup time - enterprise sign-in to workspace access'
    : 'Setup time - Google sign-in to first insight';
  const primaryDiagnosticsLabel = enterpriseSsoEnabled
    ? 'Diagnostic types - available after enterprise sign-in'
    : 'Diagnostic types - from a single Google sign-in';
  const primaryButtonIcon = enterpriseSsoEnabled
    ? '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2l7 3v6c0 5-3.4 9.6-7 11-3.6-1.4-7-6-7-11V5l7-3zm0 2.1L7 6.3v4.7c0 4.2 2.7 8 5 9.2 2.3-1.2 5-5 5-9.2V6.3l-5-2.2z"/></svg>'
    : '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"/><path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/><path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/><path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/></svg>';
  const loginBrandingScript = JSON.stringify({
    primaryAuthFlow,
    primaryButtonLabel,
    primaryConsentScope,
    primaryInitiatePath,
  }).replace(/</g, '\\u003c');
  const docsHref = sanitizeExternalHref(
    brand.docsUrl,
    `${workerUrl}${COMPLIANCE_PATHS.METHODOLOGY}`
  );
  const helpHref = sanitizeExternalHref(
    brand.helpCenterUrl || brand.supportPortalUrl || brand.docsUrl,
    docsHref
  );
  const supportPortalHref = sanitizeExternalHref(brand.supportPortalUrl, '');
  const supportEmailHref = sanitizeMailtoHref(brand.supportEmail);
  const supportFooterLinks = [
    docsHref
      ? `<a href="${escapeHtml(docsHref)}" target="_blank" rel="noopener">Documentation</a>`
      : '',
    helpHref
      ? `<a href="${escapeHtml(helpHref)}" target="_blank" rel="noopener">Help</a>`
      : '',
    supportPortalHref
      ? `<a href="${escapeHtml(supportPortalHref)}" target="_blank" rel="noopener">Support Portal</a>`
      : '',
    supportEmailHref
      ? `<a href="${escapeHtml(supportEmailHref)}">Support Email</a>`
      : '',
  ].filter(Boolean);

  // ── Authenticated user: redirect to dashboard (no marketing page) ──────
  if (sessionUser && !errorMessage) {
    return serveAuthenticatedReturnPage(workerUrl, sessionUser, brand);
  }

  // ── Returning user: show streamlined re-login page ───────────────
  if (rememberedEmail && !errorMessage && !enterpriseSsoEnabled) {
    return serveWelcomeBackPage(workerUrl, rememberedEmail, brand, loginBranding);
  }

  // Reconnect button uses JS fetch() + redirect instead of <a href> to avoid
  // browser navigating to the JSON initiate endpoint directly (Bug #4).
  // The onclick handler fetches the authUrl from JSON and redirects via JS.
  const reconnectBtn = reconnectUrl
    ? ` <button id="reconnect-oauth-btn" type="button" data-reconnect-url="${escapeHtml(reconnectUrl)}" style="display:inline-block;margin-top:10px;padding:8px 20px;background:var(--accent);color:#fff;border-radius:var(--radius-md);font-size:var(--text-sm);font-weight:600;text-decoration:none;cursor:pointer;border:none;font-family:var(--font);">Reconnect Google Account</button>`
    : '';
  const errorHtml = errorMessage
    ? `<div class="error-msg">${escapeHtml(errorMessage)}${reconnectBtn}</div>`
    : '';

  const html = `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(brand.productName)} \u2014 ${t('auth.gate.pageTitle')}</title>
  <meta name="description" content="${t('auth.gate.metaDescription')}">
  <meta name="color-scheme" content="dark">
  <link rel="icon" href="${escapeHtml(faviconHref)}">
  <meta property="og:type" content="website">
  <meta property="og:title" content="${escapeHtml(brand.productName)} \u2014 ${t('auth.gate.pageTitle')}">
  <meta property="og:description" content="Know what changed. Why it matters. What to do next. A diagnostic engine for hands-on tech founders.">
  <meta property="og:url" content="${workerUrl}${canonicalPath}">
  <meta property="og:image" content="${escapeHtml(ogImageUrl)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(brand.productName)} \u2014 ${t('auth.gate.pageTitle')}">
  <meta name="twitter:description" content="Know what changed. Why it matters. What to do next.">
  <meta name="twitter:image" content="${escapeHtml(ogImageUrl)}">
  <link rel="canonical" href="${workerUrl}${canonicalPath}">
  <style nonce="${cspNonce}">
    ${brandCss}
    /* \u2500\u2500 Design tokens \u2014 same as dashboard \u2500\u2500 */
    :root {
      --space-xs:4px; --space-sm:8px; --space-md:16px; --space-lg:24px; --space-xl:32px; --space-2xl:48px;
      --radius-sm:6px; --radius-md:10px; --radius-lg:16px; --radius-full:999px;
      --max-width:920px;
      --font:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Helvetica Neue',sans-serif;
      --font-mono:'SF Mono','Fira Code','Consolas',monospace;
      --text-hero:2.25rem; --text-lg:1.3rem; --text-base:1.0625rem; --text-sm:0.9375rem; --text-xs:0.8125rem;
      --leading-tight:1.3; --leading-normal:1.55;
    }
    [data-theme="dark"] {
      --bg-body:#0c0f17; --bg-card:#151923; --bg-card-hover:#1c2233; --bg-inset:#1a1f2e; --bg-topbar:#111520;
      --border:#262d3d; --border-focus:#3b82f6;
      --text-primary:#e8ecf4; --text-secondary:#94a3b8; --text-tertiary:#64748b; --text-inverse:#ffffff;
      --shadow-sm:0 1px 2px rgba(0,0,0,0.2); --shadow-md:0 2px 8px rgba(0,0,0,0.25); --shadow-lg:0 8px 24px rgba(0,0,0,0.3);
      --shadow-glow:0 0 0 3px rgba(59,130,246,0.15);
      --accent:#3b82f6; --accent-hover:#2563eb; --accent-bg:rgba(59,130,246,0.08);
      --success:#10b981; --success-bg:rgba(16,185,129,0.08);
      --warning:#f59e0b; --danger:#ef4444; --purple:#8b5cf6;
    }
    * { margin:0; padding:0; box-sizing:border-box; }
    body { font-family:var(--font); background:var(--bg-body); color:var(--text-primary); min-height:100vh; -webkit-font-smoothing:antialiased; }

    /* \u2500\u2500 Topbar \u2014 identical to dashboard \u2500\u2500 */
    .topbar { display:flex; align-items:center; justify-content:space-between; padding:var(--space-sm) var(--space-lg); background:var(--bg-topbar); border-bottom:1px solid var(--border); position:sticky; top:0; z-index:100; height:52px; }
    .topbar-left { display:flex; align-items:center; gap:0.6rem; }
    .logo { font-size:1.25rem; color:var(--accent); }
    .logo-text { font-weight:700; font-size:1rem; }
    .topbar-right { display:flex; gap:1rem; align-items:center; }
    .topbar-right a { color:var(--text-secondary); text-decoration:none; font-size:var(--text-sm); transition:color 0.2s; }
    .topbar-right a:hover { color:var(--text-primary); }

    /* \u2500\u2500 Layout \u2500\u2500 */
    .page { max-width:var(--max-width); margin:0 auto; padding:var(--space-2xl) var(--space-lg) 4rem; }

    /* \u2500\u2500 Hero \u2500\u2500 */
    .hero { margin-bottom:var(--space-2xl); }
    .hero-label { display:inline-flex; align-items:center; gap:6px; padding:4px 14px; border-radius:var(--radius-full); font-size:var(--text-xs); font-weight:600; color:var(--accent); background:var(--accent-bg); border:1px solid rgba(59,130,246,0.15); margin-bottom:var(--space-md); letter-spacing:0.3px; }
    .hero h1 { font-size:var(--text-hero); font-weight:700; line-height:var(--leading-tight); margin-bottom:var(--space-sm); color:var(--text-primary); }
    .hero h1 em { font-style:normal; color:var(--accent); }
    .hero .sub { font-size:var(--text-base); color:var(--text-secondary); line-height:var(--leading-normal); max-width:720px; }
    .hero-positioning { font-size:var(--text-xs); font-weight:600; color:var(--text-tertiary); text-transform:uppercase; letter-spacing:1.5px; margin-bottom:var(--space-md); }
    .hero-demo-bar { display:flex; align-items:center; gap:var(--space-md); margin-top:var(--space-lg); flex-wrap:wrap; }
    .hero-demo-btn { display:inline-flex; align-items:center; gap:8px; padding:12px 24px; background:var(--accent); color:#fff; border-radius:var(--radius-md); font-size:var(--text-sm); font-weight:600; text-decoration:none; transition:all 0.2s; }
    .hero-demo-btn:hover { background:var(--accent-hover); transform:translateY(-1px); box-shadow:0 4px 16px rgba(59,130,246,0.25); }
    .hero-demo-btn .arrow { transition:transform 0.2s; }
    .hero-demo-btn:hover .arrow { transform:translateX(3px); }
    .hero-demo-hint { font-size:var(--text-xs); color:var(--text-tertiary); }
    .demo-link { color:var(--accent) !important; font-weight:600 !important; transition:opacity 0.2s; }
    .demo-link:hover { opacity:0.8; }

    /* ── Trust and proof signals ── */
    .proof-section { margin-bottom:var(--space-2xl); }
    .proof-section h2 { font-size:var(--text-base); font-weight:700; margin-bottom:var(--space-sm); }
    .proof-section .sub { font-size:var(--text-sm); color:var(--text-secondary); line-height:var(--leading-normal); margin-bottom:var(--space-md); }
    .proof-grid { display:grid; grid-template-columns:1fr 1fr; gap:var(--space-sm); }
    @media(max-width:640px) { .proof-grid { grid-template-columns:1fr; } }
    .proof-card { display:block; background:var(--bg-card); border:1px solid var(--border); border-radius:var(--radius-md); padding:var(--space-md); text-decoration:none; transition:border-color 0.2s, transform 0.2s; }
    .proof-card:hover { border-color:var(--accent); transform:translateY(-1px); }
    .proof-card .title { font-size:var(--text-sm); font-weight:600; color:var(--text-primary); margin-bottom:3px; }
    .proof-card .desc { font-size:var(--text-xs); color:var(--text-tertiary); line-height:var(--leading-normal); }

    .consent-panel { margin-top:var(--space-sm); padding:var(--space-sm); background:var(--bg-inset); border:1px solid var(--border); border-radius:var(--radius-sm); }
    .consent-check { display:flex; align-items:flex-start; gap:8px; font-size:var(--text-xs); color:var(--text-secondary); line-height:var(--leading-normal); }
    .consent-check input { margin-top:2px; accent-color:var(--accent); }
    .consent-check a { color:var(--accent); text-decoration:none; }
    .consent-check a:hover { text-decoration:underline; }
    .consent-note { margin-top:6px; font-size:11px; color:var(--text-tertiary); }

    /* \u2500\u2500 Insight preview \u2500\u2500 */
    .insight-preview { background:var(--bg-card); border:1px solid var(--border); border-radius:var(--radius-lg); padding:var(--space-lg); margin-bottom:var(--space-xl); position:relative; overflow:hidden; }
    .insight-preview::before { content:'LIVE EXAMPLE'; position:absolute; top:var(--space-sm); right:var(--space-md); font-size:var(--text-xs); font-weight:600; color:var(--success); letter-spacing:0.5px; opacity:0.7; }
    .insight-headline { font-size:var(--text-lg); font-weight:700; line-height:var(--leading-tight); margin-bottom:var(--space-sm); }
    .insight-body { font-size:var(--text-sm); color:var(--text-secondary); line-height:var(--leading-normal); margin-bottom:var(--space-md); }
    .insight-kpis { display:grid; grid-template-columns:repeat(3,1fr); gap:var(--space-sm); }
    .insight-kpi { background:var(--bg-inset); border-radius:var(--radius-sm); padding:var(--space-sm) var(--space-md); }
    .insight-kpi .val { font-size:var(--text-lg); font-weight:700; color:var(--text-primary); }
    .insight-kpi .lbl { font-size:var(--text-xs); color:var(--text-tertiary); }
    .insight-kpi .delta { font-size:var(--text-xs); font-weight:600; }
    .insight-kpi .delta.up { color:var(--success); }
    .insight-kpi .delta.down { color:var(--danger); }
    .insight-so-what { font-size:var(--text-sm); color:var(--text-secondary); line-height:var(--leading-normal); padding-top:var(--space-md); border-top:1px solid var(--border); margin-top:var(--space-md); }
    .insight-so-what strong { color:var(--text-primary); }

    /* \u2500\u2500 CTA section \u2500\u2500 */
    .cta-section { display:grid; grid-template-columns:1fr 1fr; gap:var(--space-md); margin-bottom:var(--space-2xl); }
    @media(max-width:640px) { .cta-section { grid-template-columns:1fr; } }
    .cta-card { background:var(--bg-card); border:1px solid var(--border); border-radius:var(--radius-lg); padding:var(--space-lg); transition:all 0.2s; }
    .cta-card:hover { border-color:var(--accent); box-shadow:var(--shadow-glow); }
    .cta-card.primary { border-color:var(--accent); }
    .cta-badge { display:inline-flex; padding:3px 10px; border-radius:12px; font-size:var(--text-xs); font-weight:600; margin-bottom:var(--space-md); }
    .cta-badge.trial { background:var(--accent-bg); color:var(--accent); }
    .cta-badge.enterprise { background:rgba(139,92,246,0.1); color:var(--purple); }
    .cta-title { font-size:var(--text-base); font-weight:700; margin-bottom:var(--space-xs); }
    .cta-desc { font-size:var(--text-sm); color:var(--text-secondary); line-height:var(--leading-normal); margin-bottom:var(--space-md); }
    .cta-steps { list-style:none; margin-bottom:var(--space-lg); }
    .cta-steps li { font-size:var(--text-sm); color:var(--text-secondary); padding:4px 0; display:flex; gap:8px; align-items:baseline; }
    .cta-steps li .num { flex-shrink:0; width:20px; height:20px; border-radius:50%; background:var(--accent-bg); color:var(--accent); font-size:var(--text-xs); font-weight:700; display:flex; align-items:center; justify-content:center; }

    /* \u2500\u2500 Buttons \u2500\u2500 */
    .btn { display:inline-flex; align-items:center; justify-content:center; gap:8px; padding:10px 20px; border-radius:var(--radius-md); font-size:var(--text-sm); font-weight:600; cursor:pointer; transition:all 0.2s; border:none; text-decoration:none; width:100%; font-family:var(--font); }
    .btn:disabled { opacity:0.5; cursor:not-allowed; }
    .btn-primary { background:var(--accent); color:#fff; }
    .btn-primary:hover:not(:disabled) { background:var(--accent-hover); transform:translateY(-1px); box-shadow:0 4px 16px rgba(59,130,246,0.25); }
    .btn-outline { background:transparent; color:var(--purple); border:1px solid var(--border); }
    .btn-outline:hover { border-color:var(--purple); background:rgba(139,92,246,0.05); }
    .btn svg { width:16px; height:16px; flex-shrink:0; }

    /* \u2500\u2500 What makes this different \u2500\u2500 */
    .diff-section { margin-bottom:var(--space-2xl); }
    .diff-section h2 { font-size:var(--text-base); font-weight:700; margin-bottom:var(--space-md); }
    .diff-grid { display:grid; grid-template-columns:1fr 1fr; gap:var(--space-sm); }
    @media(max-width:640px) { .diff-grid { grid-template-columns:1fr; } }
    .alt-connect-grid { display:grid; grid-template-columns:1fr 1fr 1fr; gap:var(--space-sm); }
    @media(max-width:768px) { .alt-connect-grid { grid-template-columns:1fr 1fr; } }
    @media(max-width:480px) { .alt-connect-grid { grid-template-columns:1fr; } }
    .diff-item { background:var(--bg-card); border:1px solid var(--border); border-radius:var(--radius-md); padding:var(--space-md); }
    .diff-item .icon { font-size:1.25rem; margin-bottom:var(--space-xs); display:block; }
    .diff-item .title { font-size:var(--text-sm); font-weight:600; margin-bottom:4px; }
    .diff-item .desc { font-size:var(--text-xs); color:var(--text-tertiary); line-height:var(--leading-normal); }
    .diff-item .instead { font-size:var(--text-xs); color:var(--text-tertiary); margin-top:6px; padding-top:6px; border-top:1px solid var(--border); font-style:italic; }

    /* \u2500\u2500 What you get \u2500\u2500 */
    .layers { margin-bottom:var(--space-2xl); }
    .layers h2 { font-size:var(--text-base); font-weight:700; margin-bottom:var(--space-md); }
    .layer-card { background:var(--bg-card); border:1px solid var(--border); border-radius:var(--radius-md); padding:var(--space-md); margin-bottom:var(--space-sm); display:flex; gap:var(--space-md); align-items:flex-start; }
    .layer-icon { flex-shrink:0; width:36px; height:36px; border-radius:var(--radius-sm); display:flex; align-items:center; justify-content:center; font-size:1.1rem; }
    .layer-icon.pulse { background:var(--accent-bg); }
    .layer-icon.action { background:var(--success-bg); }
    .layer-icon.explore { background:rgba(139,92,246,0.08); }
    .layer-icon.ai { background:rgba(249,115,22,0.08); }
    .layer-content { flex:1; }
    .layer-title { font-size:var(--text-sm); font-weight:600; margin-bottom:2px; }
    .layer-desc { font-size:var(--text-xs); color:var(--text-tertiary); line-height:var(--leading-normal); }
    .layer-tag { display:inline-flex; padding:2px 8px; border-radius:var(--radius-full); font-size:9px; font-weight:600; margin-left:6px; letter-spacing:0.3px; }
    .layer-tag.free { background:var(--success-bg); color:var(--success); }
    .layer-tag.credits { background:rgba(249,115,22,0.08); color:#f97316; }

    /* \u2500\u2500 Data sources \u2500\u2500 */
    .sources-note { background:var(--bg-card); border:1px solid var(--border); border-radius:var(--radius-md); padding:var(--space-md); margin-bottom:var(--space-2xl); }
    .sources-note .label { font-size:var(--text-xs); font-weight:600; color:var(--text-tertiary); text-transform:uppercase; letter-spacing:0.5px; margin-bottom:var(--space-sm); }
    .sources-list { display:flex; flex-wrap:wrap; gap:6px; }
    .source-pill { display:inline-flex; align-items:center; gap:4px; padding:4px 10px; border-radius:var(--radius-full); font-size:var(--text-xs); font-weight:500; }
    .source-pill.included { background:var(--success-bg); color:var(--success); }
    .source-pill.credentials { background:rgba(245,158,11,0.08); color:var(--warning); border:1px solid rgba(245,158,11,0.2); }
    .source-pill.addon { background:var(--bg-inset); color:var(--text-tertiary); border:1px solid var(--border); }

    /* \u2500\u2500 Enterprise form \u2500\u2500 */
    .ent-form { display:none; margin-top:var(--space-md); }
    .ent-form.show { display:block; }
    #api-key-form { display:none; }
    #api-key-form.show { display:block; }
    #cf-form, #ga4-form { display:none; }
    #cf-form.show, #ga4-form.show { display:block; }
    #api-key-status { display:none; }
    #api-key-status.show { display:block; }
    #api-key-status.state-accent { color:var(--accent); }
    #api-key-status.state-success { color:var(--success); }
    #api-key-status.state-danger { color:var(--danger); }
    .form-grid { display:grid; grid-template-columns:1fr 1fr; gap:var(--space-sm); }
    @media(max-width:480px) { .form-grid { grid-template-columns:1fr; } }
    .field { display:flex; flex-direction:column; gap:4px; }
    .field.full { grid-column:1/-1; }
    .field label { font-size:var(--text-xs); font-weight:500; color:var(--text-secondary); }
    .field input, .field select { padding:8px 12px; background:var(--bg-body); border:1px solid var(--border); border-radius:var(--radius-sm); color:var(--text-primary); font-size:var(--text-sm); font-family:var(--font); outline:none; transition:border 0.2s; }
    .field input:focus, .field select:focus { border-color:var(--border-focus); }
    .field input::placeholder { color:var(--text-tertiary); }
    .form-success { display:none; text-align:center; padding:var(--space-xl) var(--space-md); }
    .form-success.show { display:block; }


    /* \u2500\u2500 Sharing & Collaboration \u2500\u2500 */
    .collab-section { margin-bottom:var(--space-2xl); }
    .collab-section h2 { font-size:var(--text-base); font-weight:700; margin-bottom:var(--space-sm); }
    .collab-section .sub { font-size:var(--text-sm); color:var(--text-secondary); line-height:var(--leading-normal); margin-bottom:var(--space-md); }
    .collab-grid { display:grid; grid-template-columns:1fr 1fr; gap:var(--space-sm); }
    @media(max-width:640px) { .collab-grid { grid-template-columns:1fr; } }
    .collab-card { background:var(--bg-card); border:1px solid var(--border); border-radius:var(--radius-md); padding:var(--space-md); }
    .collab-card .icon { font-size:1.25rem; margin-bottom:var(--space-xs); display:block; }
    .collab-card .title { font-size:var(--text-sm); font-weight:600; margin-bottom:4px; }
    .collab-card .desc { font-size:var(--text-xs); color:var(--text-tertiary); line-height:var(--leading-normal); }

    /* \u2500\u2500 AI Workflow \u2500\u2500 */
    .ai-workflow { margin-bottom:var(--space-2xl); }
    .ai-workflow h2 { font-size:var(--text-base); font-weight:700; margin-bottom:var(--space-sm); }
    .ai-workflow .sub { font-size:var(--text-sm); color:var(--text-secondary); line-height:var(--leading-normal); margin-bottom:var(--space-md); }
    .ai-flow-steps { display:grid; grid-template-columns:repeat(3, 1fr); gap:var(--space-sm); }
    @media(max-width:640px) { .ai-flow-steps { grid-template-columns:1fr; } }
    .ai-flow-step { background:var(--bg-card); border:1px solid var(--border); border-radius:var(--radius-md); padding:var(--space-md); text-align:center; position:relative; }
    .ai-flow-step .step-num { display:inline-flex; width:24px; height:24px; border-radius:50%; background:rgba(249,115,22,0.1); color:#f97316; font-size:var(--text-xs); font-weight:700; align-items:center; justify-content:center; margin-bottom:var(--space-sm); }
    .ai-flow-step .step-title { font-size:var(--text-sm); font-weight:600; margin-bottom:4px; }
    .ai-flow-step .step-desc { font-size:var(--text-xs); color:var(--text-tertiary); line-height:var(--leading-normal); }

    /* \u2500\u2500 Product Stats \u2500\u2500 */
    .stats-section { margin-bottom:var(--space-2xl); }
    .stats-section h2 { font-size:var(--text-base); font-weight:700; margin-bottom:var(--space-md); text-align:center; }
    .stats-grid { display:grid; grid-template-columns:repeat(3, 1fr); gap:var(--space-md); }
    @media(max-width:640px) { .stats-grid { grid-template-columns:1fr; } }
    .stat-item { text-align:center; }
    .stat-item .val { font-size:1.75rem; font-weight:700; color:var(--accent); }
    .stat-item .lbl { font-size:var(--text-xs); color:var(--text-tertiary); margin-top:2px; }

    /* \u2500\u2500 Focus & Accessibility \u2500\u2500 */
    :focus-visible { outline:2px solid var(--accent); outline-offset:2px; }
    a:focus-visible { outline:2px solid var(--accent); outline-offset:2px; border-radius:var(--radius-sm); }

    /* \u2500\u2500 Mobile Responsive \u2500\u2500 */
    @media(max-width:768px) {
      .page { padding:var(--space-xl) var(--space-md) 3rem; }
      .hero h1 { font-size:1.75rem; }
      .hero .sub { max-width:100%; }
      .hero-demo-bar { flex-direction:column; align-items:flex-start; }
      .topbar-right { gap:0.5rem; }
      .topbar-right a { font-size:var(--text-xs); }
      .insight-kpis { grid-template-columns:1fr; gap:var(--space-xs); }
      .insight-kpi { display:flex; align-items:center; gap:var(--space-sm); padding:var(--space-xs) var(--space-md); }
      .insight-kpi .val { font-size:var(--text-base); }
      .layer-card { flex-direction:column; gap:var(--space-sm); }
      .cta-section { gap:var(--space-sm); }
      .sources-list { gap:4px; }
    }
    @media(max-width:480px) {
      .page { padding:var(--space-lg) var(--space-sm) 2rem; }
      .hero h1 { font-size:1.5rem; }
      .hero-positioning { font-size:0.65rem; letter-spacing:1px; }
      .hero-label { font-size:0.7rem; padding:3px 10px; }
      .topbar { padding:var(--space-xs) var(--space-sm); height:44px; }
      .topbar-right a:not(.demo-link) { display:none; }
      .logo-text { font-size:var(--text-sm); }
      .stat-item .val { font-size:1.4rem; }
      .cta-card { padding:var(--space-md); }
      .diff-item { padding:var(--space-sm); }
      .collab-card { padding:var(--space-sm); }
    }

    /* \u2500\u2500 Error \u2500\u2500 */
    .error-msg { color:var(--danger); padding:var(--space-md); background:rgba(239,68,68,0.06); border:1px solid rgba(239,68,68,0.15); border-radius:var(--radius-md); font-size:var(--text-sm); margin-bottom:var(--space-lg); text-align:center; }

    /* \u2500\u2500 Footer \u2500\u2500 */
    .page-footer { text-align:center; padding:var(--space-lg) 0; border-top:1px solid var(--border); margin-top:var(--space-2xl); font-size:var(--text-xs); color:var(--text-tertiary); }
    .page-footer a { color:var(--text-secondary); text-decoration:none; }
    .footer-links { display:flex; flex-wrap:wrap; gap:10px; justify-content:center; margin-top:8px; }

    /* \u2500\u2500 Animations \u2500\u2500 */
    @keyframes fadeIn { from { opacity:0; transform:translateY(8px); } to { opacity:1; transform:translateY(0); } }
    .page > * { animation:fadeIn 0.4s ease both; }
    .page > *:nth-child(2) { animation-delay:0.05s; }
    .page > *:nth-child(3) { animation-delay:0.1s; }
    .page > *:nth-child(4) { animation-delay:0.15s; }
    .page > *:nth-child(5) { animation-delay:0.2s; }
    .page > *:nth-child(6) { animation-delay:0.25s; }
    .page > *:nth-child(7) { animation-delay:0.3s; }
    .page > *:nth-child(8) { animation-delay:0.35s; }
    .page > *:nth-child(9) { animation-delay:0.4s; }
    .page > *:nth-child(10) { animation-delay:0.45s; }

    /* ── Inline Audit Section ── */
    .audit-inline { margin-bottom:var(--space-2xl); }
    .audit-inline-divider { text-align:center; color:var(--text-tertiary); font-size:var(--text-xs); margin-bottom:var(--space-md); display:flex; align-items:center; gap:12px; }
    .audit-inline-divider::before, .audit-inline-divider::after { content:''; flex:1; height:1px; background:var(--border); }
    .audit-inline-card { background:var(--bg-card); border:1px solid var(--border); border-radius:var(--radius-lg); padding:var(--space-lg); transition:border-color 0.2s; }
    .audit-inline-card:hover { border-color:var(--accent); box-shadow:var(--shadow-glow); }
    .audit-inline-header { display:flex; align-items:center; gap:var(--space-sm); margin-bottom:var(--space-xs); }
    .audit-inline-icon { font-size:1.3rem; }
    .audit-inline-title { font-size:var(--text-base); font-weight:700; }
    .audit-inline-desc { font-size:var(--text-sm); color:var(--text-secondary); line-height:var(--leading-normal); margin-bottom:var(--space-md); }
    .audit-inline-form { display:flex; gap:var(--space-sm); }
    .audit-inline-form input { flex:1; padding:10px 14px; background:var(--bg-body); border:1px solid var(--border); border-radius:var(--radius-md); color:var(--text-primary); font-size:var(--text-sm); font-family:var(--font); outline:none; transition:border 0.2s; }
    .audit-inline-form input:focus { border-color:var(--border-focus); }
    .audit-inline-form input::placeholder { color:var(--text-tertiary); }
    .audit-inline-form button { white-space:nowrap; width:auto; }
    .audit-result-inline { display:none; margin-top:var(--space-md); }
    .audit-result-inline.show { display:block; }
    .audit-mini-score { display:inline-flex; align-items:center; gap:var(--space-sm); padding:var(--space-sm) var(--space-md); background:var(--bg-inset); border-radius:var(--radius-md); font-size:var(--text-sm); }
    .audit-mini-score .score-val { font-size:1.1rem; font-weight:700; }
    @media(max-width:480px) { .audit-inline-form { flex-direction:column; } .audit-inline-form button { width:100%; } }
  </style>
</head>
<body>
  <a href="#main-content" class="skip-link" style="position:absolute;top:-40px;left:16px;background:var(--accent);color:#fff;padding:8px 16px;border-radius:0 0 var(--radius-sm) var(--radius-sm);z-index:1000;font-size:var(--text-sm);font-weight:600;text-decoration:none;transition:top 0.2s;">Skip to main content</a>
  <style nonce="${cspNonce}">.skip-link:focus{top:0;}</style>
  <header class="topbar">
    <div class="topbar-left">
      <span class="logo">\u25C9</span>
      <span class="logo-text">${escapeHtml(brand.productName)}</span>
    </div>
    <div class="topbar-right">
      <a href="${workerUrl}/cockpit" class="demo-link">See Live Demo →</a>
      <a href="${workerUrl}${COMPLIANCE_PATHS.TRUST}" style="color:var(--text-secondary);font-size:0.85rem;">Trust Center</a>
      ${helpHref ? `<a href="${escapeHtml(helpHref)}" target="_blank" rel="noopener" style="color:var(--text-secondary);font-size:0.85rem;">Help</a>` : ''}
      <a href="https://shopify-seo.clodo.dev/landing" style="color:var(--text-secondary);font-size:0.85rem;" title="For Shopify merchants">🛍️ Shopify App</a>
      <a href="${workerUrl}${NAV_ITEMS.refer.path}" style="color:var(--text-secondary);font-size:0.85rem;">${NAV_ITEMS.refer.icon}\u00A0${NAV_ITEMS.refer.label}</a>
      ${showPartnerAdminPortalLink ? `<a href="${workerUrl}/partner/admin" style="color:var(--text-secondary);font-size:0.85rem;">Partner Admin</a>` : ''}
      ${sessionUser ? `<a href="${workerUrl}/my" style="color:var(--accent);font-weight:600;">My Dashboard →</a>` : ''}
    </div>
  </header>

  <div class="page" id="main-content">
    ${errorHtml}

    <!-- \u2550\u2550\u2550 HERO \u2550\u2550\u2550 -->
    <div class="hero">
      <div class="hero-positioning">Visibility Engine for Hands-On Tech Founders</div>
      <span class="hero-label">\u25C9 ${t('auth.gate.heroLabel')}</span>
      <h1>Know what changed.<br>Why it matters.<br><em>What to do next.</em></h1>
      <p class="sub">Drive high-performance marketing campaigns with an engine that diagnoses what’s happening in your search data, prescribes the single highest-impact action, and measures whether it worked — so the next recommendation is even better.</p>
      <div class="hero-demo-bar">
        <a href="${workerUrl}/cockpit" class="hero-demo-btn">
          \u25C9 Explore the live demo <span class="arrow">\u2192</span>
        </a>
        <span class="hero-demo-hint">No sign-up required \u00B7 real data \u00B7 all four views</span>
      </div>
    </div>

    <!-- \u2550\u2550\u2550 PROOF OF EXECUTION \u2550\u2550\u2550 -->
    <div class="proof-section">
      <h2>Proof this is live today</h2>
      <p class="sub">Public links you can verify before connecting any OAuth data, including reliability and methodology surfaces.</p>
      <div class="proof-grid">
        <a class="proof-card" href="${workerUrl}/cockpit">
          <div class="title">Live demo cockpit</div>
          <div class="desc">Read-only product surface with current diagnostic views.</div>
        </a>
        <a class="proof-card" href="${workerUrl}/health">
          <div class="title">Platform health endpoint</div>
          <div class="desc">Machine-readable runtime health for the production worker.</div>
        </a>
        <a class="proof-card" href="${workerUrl}/api/ai/status">
          <div class="title">AI status endpoint</div>
          <div class="desc">Current AI connectivity and capability state.</div>
        </a>
        <a class="proof-card" href="${workerUrl}${COMPLIANCE_PATHS.TRUST}">
          <div class="title">Trust and compliance center</div>
          <div class="desc">Privacy, security, data practices, and consent records.</div>
        </a>
        <a class="proof-card" href="${workerUrl}${COMPLIANCE_PATHS.STATUS}">
          <div class="title">Reliability status</div>
          <div class="desc">SLO targets, incident summary, and status endpoint references.</div>
        </a>
        <a class="proof-card" href="${workerUrl}${COMPLIANCE_PATHS.METHODOLOGY}">
          <div class="title">AI methodology</div>
          <div class="desc">Pipeline steps, prompt surfaces, and output evidence model.</div>
        </a>
      </div>
    </div>

    <!-- \u2550\u2550\u2550 INSIGHT PREVIEW \u2550\u2550\u2550 -->
    <div class="insight-preview">
      <div class="insight-headline">Impressions grew 36% but clicks didn\u2019t follow \u2014 snippet gap</div>
      <div class="insight-body">More people are seeing your site in search results but aren\u2019t choosing to click. Your titles and meta descriptions need to be more compelling, or you\u2019re ranking too low for searchers to notice you.</div>
      <div class="insight-kpis">
        <div class="insight-kpi">
          <div class="val">255</div>
          <div class="lbl">People who saw you</div>
          <div class="delta up">\u2191 36%</div>
        </div>
        <div class="insight-kpi">
          <div class="val">0</div>
          <div class="lbl">People who chose you</div>
          <div class="delta">\u2014</div>
        </div>
        <div class="insight-kpi">
          <div class="val">23.4</div>
          <div class="lbl">Avg position</div>
          <div class="delta up">\u2191 18%</div>
        </div>
      </div>
      <div class="insight-so-what"><strong>The interpretation:</strong> This is a real headline from a ${escapeHtml(brand.productName)} user. Not a chart. Not a number. A sentence that tells you what happened and why — so you know what to do without being an SEO expert.</div>
    </div>
    <!-- \u2550\u2550\u2550 INLINE AUDIT \u2014 try before you connect \u2550\u2550\u2550 -->
    <div class="audit-inline">
      <div class="audit-inline-divider">or try a free diagnostic first</div>
      <div class="audit-inline-card">
        <div class="audit-inline-header">
          <span class="audit-inline-icon">\uD83D\uDD0D</span>
          <span class="audit-inline-title">Instant Visibility Diagnostic</span>
        </div>
        <div class="audit-inline-desc">Enter any URL to get an instant SEO score, topic analysis, SERP preview, and visibility estimate \u2014 no sign-in required.</div>
        <form class="audit-inline-form" id="inlineAuditForm">
          <input type="text" name="url" placeholder="https://your-website.com" required autocomplete="url" inputmode="url" autocapitalize="off" spellcheck="false">
          <button type="submit" class="btn btn-primary" id="inlineAuditBtn">Audit now</button>
        </form>
        <div class="audit-result-inline" id="auditResultInline"></div>
      </div>
    </div>
    <!-- \u2550\u2550\u2550 CTA \u2014 two paths \u2550\u2550\u2550 -->
    <div class="cta-section">
      <div class="cta-card primary">
        <span class="cta-badge trial">\u26A1 GUIDED SETUP</span>
        <div class="cta-title">${escapeHtml(primaryCtaTitle)}</div>
        <div class="cta-desc">${escapeHtml(primaryCtaDescription)}</div>
        <ol class="cta-steps">
          <li><span class="num">1</span>${escapeHtml(primaryStepOneLabel)}</li>
          <li><span class="num">2</span>Pick which site to analyze</li>
          <li><span class="num">3</span>Read this week\u2019s headline \u2014 done</li>
        </ol>
        <button class="btn btn-primary" id="connect-btn" type="button">
          ${primaryButtonIcon}
          ${escapeHtml(primaryButtonLabel)}
        </button>
        <div class="consent-panel">
          <label class="consent-check" for="consent-check">
            <input type="checkbox" id="consent-check">
            <span>
              I have reviewed and accept the
              <a href="${workerUrl}${COMPLIANCE_PATHS.PRIVACY}" target="_blank" rel="noopener">Privacy Policy</a>,
              <a href="${workerUrl}${COMPLIANCE_PATHS.SECURITY}" target="_blank" rel="noopener">Security Overview</a>,
              <a href="${workerUrl}${COMPLIANCE_PATHS.DATA_PRACTICES}" target="_blank" rel="noopener">Data Practices</a>, and
              <a href="${workerUrl}${COMPLIANCE_PATHS.CONSENT}" target="_blank" rel="noopener">Consent Recording</a>.
            </span>
          </label>
          <div class="consent-note">Policy version ${escapeHtml(policyVersion)}. A consent event is logged before authentication starts.</div>
        </div>
      </div>

      <div class="cta-card" id="enterprise-card">
        <span class="cta-badge enterprise">ENTERPRISE</span>
        <div class="cta-title">Self-hosted deployment</div>
        <div class="cta-desc">Run the engine on your own Cloudflare account. Full data sovereignty, custom domain, white-label branding.</div>
        <ol class="cta-steps">
          <li><span class="num">\u2713</span>Your Cloudflare account, your data</li>
          <li><span class="num">\u2713</span>Custom domain & branding</li>
          <li><span class="num">\u2713</span>Multi-site management</li>
        </ol>
        <button class="btn btn-outline" id="toggle-ent-btn" type="button">Request a call back</button>

        <div class="ent-form" id="ent-form">
          <div class="form-grid">
            <div class="field"><label>Name *</label><input id="ent-name" placeholder="Jane Smith"></div>
            <div class="field"><label>Company</label><input id="ent-company" placeholder="Acme Corp"></div>
            <div class="field full"><label>Email *</label><input type="email" id="ent-email" placeholder="jane@acme.com"></div>
            <div class="field">
              <label>Country Code</label>
              <select id="ent-country">
                <option value="+91">\uD83C\uDDEE\uD83C\uDDF3 +91</option>
                <option value="+1">\uD83C\uDDFA\uD83C\uDDF8 +1</option>
                <option value="+44">\uD83C\uDDEC\uD83C\uDDE7 +44</option>
                <option value="+49">\uD83C\uDDE9\uD83C\uDDEA +49</option>
                <option value="+61">\uD83C\uDDE6\uD83C\uDDFA +61</option>
                <option value="+971">\uD83C\uDDE6\uD83C\uDDEA +971</option>
                <option value="+65">\uD83C\uDDF8\uD83C\uDDEC +65</option>
                <option value="+81">\uD83C\uDDEF\uD83C\uDDF5 +81</option>
                <option value="+33">\uD83C\uDDEB\uD83C\uDDF7 +33</option>
                <option value="+55">\uD83C\uDDE7\uD83C\uDDF7 +55</option>
              </select>
            </div>
            <div class="field"><label>Phone *</label><input type="tel" id="ent-phone" placeholder="555-123-4567"></div>
            <div class="field full" style="margin-top:var(--space-xs);"><button class="btn btn-primary" id="ent-submit" type="button">Submit inquiry</button></div>
          </div>
        </div>
        <div class="form-success" id="ent-success">
          <span style="font-size:2rem;display:block;margin-bottom:var(--space-sm);">\u2705</span>
          <div style="font-weight:600;margin-bottom:4px;">Thank you</div>
          <div style="font-size:var(--text-sm);color:var(--text-secondary);">We\u2019ll get back to you within 24 hours.</div>
        </div>
      </div>
    </div>

    <!-- ══════ ALTERNATIVE CONNECTIONS (non-GSC entry paths) ══════ -->
    <div class="alt-connect" style="margin-bottom:var(--space-2xl);">
      <div style="text-align:center;color:var(--text-tertiary);font-size:var(--text-xs);margin-bottom:var(--space-md);display:flex;align-items:center;gap:12px;">
        <span style="flex:1;height:1px;background:var(--border);"></span>
        Other platforms & tools
        <span style="flex:1;height:1px;background:var(--border);"></span>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:var(--space-sm);" class="alt-connect-grid">
        <a href="https://shopify-seo.clodo.dev/landing" class="btn btn-outline" style="border-color:var(--border);flex-direction:column;align-items:center;gap:0;">
          <span style="font-size:1.25rem;margin-bottom:4px;">🛍️</span>
          <span>Shopify SEO App</span>
          <span style="font-size:var(--text-xs);color:var(--text-tertiary);margin-top:4px;">For Shopify stores</span>
        </a>
        <button class="btn btn-outline" type="button" data-platform="cloudflare" style="border-color:var(--border);flex-direction:column;align-items:center;gap:0;">
          <span style="font-size:1.25rem;margin-bottom:4px;">☁️</span>
          <span>Cloudflare</span>
          <span style="font-size:var(--text-xs);color:var(--text-tertiary);margin-top:4px;">Analytics only</span>
        </button>
        <button class="btn btn-outline" type="button" data-platform="firebase" style="border-color:var(--border);flex-direction:column;align-items:center;gap:0;">
          <span style="font-size:1.25rem;margin-bottom:4px;">🔥</span>
          <span>Firebase / GA4</span>
          <span style="font-size:var(--text-xs);color:var(--text-tertiary);margin-top:4px;">Analytics only</span>
        </button>
      </div>
      <div id="api-key-form" style="display:none;margin-top:var(--space-md);background:var(--bg-card);border:1px solid var(--border);border-radius:var(--radius-lg);padding:var(--space-lg);">
        <div id="cf-form" style="display:none;">
          <div style="font-weight:600;margin-bottom:var(--space-sm);">\u2601\uFE0F Cloudflare Analytics</div>
          <div class="field" style="margin-bottom:var(--space-sm);"><label style="font-size:var(--text-xs);color:var(--text-secondary);display:block;margin-bottom:4px;">API Token</label><input id="cf-token" placeholder="Your Cloudflare API Token" style="width:100%;padding:8px 12px;background:var(--bg-body);border:1px solid var(--border);border-radius:var(--radius-sm);color:var(--text-primary);font-size:var(--text-sm);font-family:var(--font);"></div>
          <div class="field" style="margin-bottom:var(--space-md);"><label style="font-size:var(--text-xs);color:var(--text-secondary);display:block;margin-bottom:4px;">Zone ID</label><input id="cf-zone" placeholder="Found on your domain overview page" style="width:100%;padding:8px 12px;background:var(--bg-body);border:1px solid var(--border);border-radius:var(--radius-sm);color:var(--text-primary);font-size:var(--text-sm);font-family:var(--font);"></div>
          <button class="btn btn-primary" id="connect-cloudflare-btn" type="button">Connect &amp; view your dashboard</button>
        </div>
        <div id="ga4-form" style="display:none;">
          <div style="font-weight:600;margin-bottom:var(--space-sm);">\uD83D\uDD25 Firebase / GA4</div>
          <div style="font-size:var(--text-xs);color:var(--text-secondary);margin-bottom:var(--space-sm);line-height:var(--leading-normal);">
            GA4 uses the same Google sign-in as Search Console. We\u2019ll request analytics read-only access instead.
          </div>
          <div class="field" style="margin-bottom:var(--space-md);"><label style="font-size:var(--text-xs);color:var(--text-secondary);display:block;margin-bottom:4px;">GA4 Property ID</label><input id="ga4-prop" placeholder="properties/123456789" style="width:100%;padding:8px 12px;background:var(--bg-body);border:1px solid var(--border);border-radius:var(--radius-sm);color:var(--text-primary);font-size:var(--text-sm);font-family:var(--font);"></div>
          <button class="btn btn-primary" id="connect-ga4-btn" type="button">Sign in with Google (Analytics)</button>
        </div>
      </div>
      <div id="api-key-status" style="display:none;margin-top:var(--space-sm);font-size:var(--text-xs);text-align:center;"></div>
    </div>

    <!-- \u2550\u2550\u2550 WHAT MAKES THIS DIFFERENT \u2550\u2550\u2550 -->
    <div class="diff-section">
      <h2>This isn\u2019t another SEO dashboard</h2>
      <div class="diff-grid">
        <div class="diff-item">
          <span class="icon">\uD83E\uDE7A</span>
          <div class="title">Diagnoses, not dashboards</div>
          <div class="desc">A causal diagnostic engine reads your data and tells you <strong>why</strong> impressions went up but clicks didn\u2019t. Not a chart \u2014 a diagnosis with a next step.</div>
          <div class="instead">Other tools: \u201CHere\u2019s a graph. You figure it out.\u201D</div>
        </div>
        <div class="diff-item">
          <span class="icon">\uD83D\uDD04</span>
          <div class="title">It learns from your actions</div>
          <div class="desc">Complete a task, and the system measures the impact. Did clicks increase? Did rankings improve? That feedback sharpens every future recommendation.</div>
          <div class="instead">Other tools: give the same advice whether you follow it or not.</div>
        </div>
        <div class="diff-item">
          <span class="icon">\u26A0\uFE0F</span>
          <div class="title">Spots contradictions</div>
          <div class="desc">Detects when your metrics don\u2019t add up \u2014 like impressions growing while clicks flatline, or position improving but CTR dropping. Surfaces the real problem, not just the symptom.</div>
          <div class="instead">Other tools: show each metric in isolation.</div>
        </div>
        <div class="diff-item">
          <span class="icon">\uD83C\uDFAF</span>
          <div class="title">One action at a time</div>
          <div class="desc">Today\u2019s single most impactful task, with step-by-step instructions. Three tasks per week. Changes are measured automatically.</div>
          <div class="instead">Other tools: \u201CWe found 847 issues. Fix them all.\u201D</div>
        </div>
      </div>
    </div>

    <!-- \u2550\u2550\u2550 SHARING & COLLABORATION \u2550\u2550\u2550 -->
    <div class="collab-section">
      <h2>\uD83D\uDD17 Share tasks with your team or freelancer</h2>
      <p class="sub">Delegate SEO work with one-click share links. Recipients get a scoped view with full task context \u2014 no account needed, no data leakage.</p>
      <div class="collab-grid">
        <div class="collab-card">
          <span class="icon">\uD83D\uDCE4</span>
          <div class="title">5 channels</div>
          <div class="desc">Copy link, email, WhatsApp, Slack, or download as structured JSON for AI agents. Share via whatever tool your collaborator already uses.</div>
        </div>
        <div class="collab-card">
          <span class="icon">\uD83D\uDD12</span>
          <div class="title">Scoped access</div>
          <div class="desc">Share a single task, a view, or a full report. Recipients see only what you allow. Links expire automatically.</div>
        </div>
        <div class="collab-card">
          <span class="icon">\u2705</span>
          <div class="title">Mark done remotely</div>
          <div class="desc">Collaborators can mark tasks complete from the shared view. Progress writes back to your dashboard in real time.</div>
        </div>
        <div class="collab-card">
          <span class="icon">\uD83C\uDFF7\uFE0F</span>
          <div class="title">White-label ready</div>
          <div class="desc">On Growth and Pro plans, shared views carry your brand colors, logo, and domain. Your clients see your brand, not ours.</div>
        </div>
      </div>
    </div>
    <!-- \u2550\u2550\u2550 WHAT YOU GET \u2550\u2550\u2550 -->
    <div class="layers">
      <h2>Four views, one dashboard</h2>
      <div class="layer-card">
        <div class="layer-icon pulse">\u25C9</div>
        <div class="layer-content">
          <div class="layer-title">Pulse <span class="layer-tag free">INCLUDED</span></div>
          <div class="layer-desc">5-second glance. What happened this week, summarized in a headline. KPI strip with human-readable labels (\u201CPeople who chose you\u201D not \u201CClicks\u201D). Traffic trend. Weekly mission card.</div>
        </div>
      </div>
      <div class="layer-card">
        <div class="layer-icon action">\u25B6</div>
        <div class="layer-content">
          <div class="layer-title">Action <span class="layer-tag free">INCLUDED</span></div>
          <div class="layer-desc">Today\u2019s work. Three prioritized tasks with step-by-step guides, quick wins grouped by page, progress tracking. Complete one, get the next.</div>
        </div>
      </div>
      <div class="layer-card">
        <div class="layer-icon explore">\u25C7</div>
        <div class="layer-content">
          <div class="layer-title">Explore <span class="layer-tag free">INCLUDED</span></div>
          <div class="layer-desc">Deep dive when you want it. Keyword rankings, geographic reach, search intent mapping, health diagnostics, competitor leaderboard. 15+ data cards, each with a \u201CSo what?\u201D summary.</div>
        </div>
      </div>
      <div class="layer-card">
        <div class="layer-icon ai">\u2B21</div>
        <div class="layer-content">
          <div class="layer-title">AI <span class="layer-tag credits">AI CREDITS</span></div>
          <div class="layer-desc">Ask your data anything. Content rewrites with reasoning. SEO forecasts. Schema markup generator. Uses AI credits \u2014 you control exactly how much you spend.</div>
        </div>
      </div>
    </div>

    <!-- ══════ DATA SOURCES ══════ -->
    <div class="sources-note">
      <div class="label">${t('auth.gate.sources.label')}</div>
      <div class="sources-list">
        <span class="source-pill included">\u2713 Google Search Console</span>
        <span class="source-pill included">\u2713 PageSpeed Insights</span>
        <span class="source-pill credentials">\u26A1 Firebase / GA4</span>
        <span class="source-pill credentials">\u26A1 Cloudflare Analytics</span>
        <span class="source-pill addon">+ Bing Webmaster</span>
        <span class="source-pill addon">+ Vercel Analytics</span>
        <span class="source-pill addon">+ Netlify Analytics</span>
        <span class="source-pill addon">+ Backlink API</span>
        <span class="source-pill addon">+ AI Engine</span>
      </div>
      <div style="font-size:var(--text-xs);color:var(--text-tertiary);margin-top:var(--space-sm);line-height:var(--leading-normal);">
        <span style="color:var(--success);">\u2713</span> = included with Google sign-in &nbsp; <span style="color:var(--warning, #856404);">\u26A1</span> = bring your own credentials &nbsp; <strong>+</strong> = add-on integration<br/>
        Start with whichever source you have. Google Search Console shows search rankings. Firebase/GA4 shows user sessions and conversions. Cloudflare shows edge traffic and bot visits. Add more sources anytime from Settings \u2014 each one deepens the picture.
      </div>
    </div>



    <!-- \u2550\u2550\u2550 AI WORKFLOW \u2550\u2550\u2550 -->
    <div class="ai-workflow">
      <h2>\u2B21 AI that works with your data, not around it</h2>
      <p class="sub">The AI engine doesn\u2019t just chat \u2014 it reads your performance data, diagnoses patterns, and generates actionable output you can apply immediately.</p>
      <div class="ai-flow-steps">
        <div class="ai-flow-step">
          <span class="step-num">1</span>
          <div class="step-title">Ask</div>
          <div class="step-desc">\u201CWhy did my traffic drop?\u201D or \u201CRewrite my meta title for this keyword.\u201D Natural language, no prompting tricks needed.</div>
        </div>
        <div class="ai-flow-step">
          <span class="step-num">2</span>
          <div class="step-title">Analyze</div>
          <div class="step-desc">The engine cross-references your GSC data, page content, SERP analysis, and keyword intent to build a grounded answer.</div>
        </div>
        <div class="ai-flow-step">
          <span class="step-num">3</span>
          <div class="step-title">Act</div>
          <div class="step-desc">Get a specific rewrite, a schema markup snippet, or a forecast with confidence scores. Copy, apply, and the system measures the result.</div>
        </div>
      </div>
    </div>
    <!-- \u2550\u2550\u2550 PRODUCT STATS \u2550\u2550\u2550 -->
    <div class="stats-section">
      <h2>Built for founders who ship</h2>
      <div class="stats-grid">
        <div class="stat-item">
          <div class="val">30s</div>
          <div class="lbl">${escapeHtml(primarySetupLabel)}</div>
        </div>
        <div class="stat-item">
          <div class="val">3</div>
          <div class="lbl">Tasks per week \u2014 focused, not overwhelming</div>
        </div>
        <div class="stat-item">
          <div class="val">17</div>
          <div class="lbl">${escapeHtml(primaryDiagnosticsLabel)}</div>
        </div>
      </div>
    </div>
    <!-- \u2550\u2550\u2550 Footer \u2550\u2550\u2550 -->
    <div class="page-footer">
      <p>${escapeHtml(brand.productName)} \u00B7 Built on Cloudflare Workers \u00B7 <a href="${workerUrl}/cockpit" class="demo-link">Explore Demo \u2192</a></p>
      <div class="footer-links">
        ${docsHref ? `<a href="${escapeHtml(docsHref)}" target="_blank" rel="noopener">Documentation</a>` : ''}
        <a href="${workerUrl}${COMPLIANCE_PATHS.TRUST}">Trust Center</a>
        <a href="${workerUrl}${COMPLIANCE_PATHS.STATUS}">Status</a>
        <a href="${workerUrl}${COMPLIANCE_PATHS.CHANGELOG}">Changelog</a>
        <a href="${workerUrl}${COMPLIANCE_PATHS.METHODOLOGY}">Methodology</a>
        <a href="${workerUrl}${COMPLIANCE_PATHS.EVIDENCE}">Evidence</a>
        <a href="${workerUrl}${COMPLIANCE_PATHS.PRIVACY}">Privacy</a>
        <a href="${workerUrl}${COMPLIANCE_PATHS.SECURITY}">Security</a>
        <a href="${workerUrl}${COMPLIANCE_PATHS.DATA_PRACTICES}">Data Practices</a>
        <a href="${workerUrl}${COMPLIANCE_PATHS.CONSENT}">Consent</a>
        ${supportFooterLinks.join('')}
      </div>
    </div>
  </div>

  <script nonce="${cspNonce}">
    var LOGIN_BRANDING = ${loginBrandingScript};

    function resolvePartnerOrigin() {
      var fromMeta = document.querySelector('meta[name="x-partner-origin"]')?.content || '';
      var candidate = (fromMeta || '').trim();
      if (!candidate) {
        return '${workerUrl}';
      }
      try {
        return new URL(candidate).origin;
      } catch (_) {
        return '${workerUrl}';
      }
    }

    var PARTNER_ORIGIN = resolvePartnerOrigin();

    function partnerUrl(path) {
      var normalizedPath = String(path || '');
      if (!normalizedPath.startsWith('/')) {
        normalizedPath = '/' + normalizedPath;
      }
      return PARTNER_ORIGIN + normalizedPath;
    }

    async function reconnectOAuth(btn) {
      btn.disabled = true;
      btn.textContent = 'Reconnecting…';
      try {
        var resp = await fetch(btn.dataset.reconnectUrl);
        if (!resp.ok) throw new Error('Failed to start reconnect');
        var data = await resp.json();
        if (data.authUrl) {
          window.location.href = data.authUrl;
        } else {
          throw new Error('No auth URL received');
        }
      } catch (e) {
        // Fallback: try popup-based OAuth
        try {
          startOAuth();
        } catch (e2) {
          alert('Reconnect failed: ' + e.message + '. Please refresh the page and try again.');
          btn.disabled = false;
          btn.textContent = 'Reconnect account';
        }
      }
    }

    function toggleEntForm() {
      document.getElementById('ent-form').classList.toggle('show');
    }

    async function submitEnterprise() {
      var btn = document.getElementById('ent-submit');
      var name = document.getElementById('ent-name').value.trim();
      var email = document.getElementById('ent-email').value.trim();
      var phone = document.getElementById('ent-phone').value.trim();
      if (!name || !email || !phone) { alert('Please fill in all required fields.'); return; }
      btn.disabled = true; btn.textContent = 'Submitting...';
      try {
        var resp = await fetch(partnerUrl('/my/enterprise'), {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: name, email: email, phone: phone, company: document.getElementById('ent-company').value.trim(), countryCode: document.getElementById('ent-country').value })
        });
        if (!resp.ok) throw new Error('Submission failed');
        document.getElementById('ent-form').classList.remove('show');
        document.getElementById('ent-success').classList.add('show');
      } catch (e) { alert(e.message); btn.disabled = false; btn.textContent = 'Submit inquiry'; }
    }

    var CONSENT_POLICY_VERSION = '${escapeHtml(policyVersion)}';

    async function ensureConsent(scope) {
      var consentCheck = document.getElementById('consent-check');
      if (!consentCheck || !consentCheck.checked) {
        alert('Please review and accept the privacy and security disclosures before connecting data.');
        if (consentCheck) consentCheck.focus();
        return false;
      }

      try {
        var resp = await fetch(partnerUrl('/api/compliance/consent'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            disclosuresAccepted: true,
            scope: scope,
            policyVersion: CONSENT_POLICY_VERSION,
            page: window.location.pathname,
          }),
        });
        if (!resp.ok) {
          var err = await resp.json().catch(function() { return {}; });
          throw new Error(err.error || 'Consent recording failed');
        }
      } catch (e) {
        alert('Unable to record consent right now: ' + e.message);
        return false;
      }

      return true;
    }

    async function startOAuth() {
      var btn = document.getElementById('connect-btn');
      var primaryLabel = LOGIN_BRANDING.primaryButtonLabel || 'Continue';
      btn.disabled = true;
      btn.textContent = LOGIN_BRANDING.primaryAuthFlow === 'enterprise_sso'
        ? 'Redirecting to organization sign-in\u2026'
        : 'Opening Google Sign-in\u2026';
      try {
        var consentOk = await ensureConsent(LOGIN_BRANDING.primaryConsentScope || 'gsc-oauth');
        if (!consentOk) {
          btn.disabled = false;
          btn.textContent = primaryLabel;
          return;
        }

        if (LOGIN_BRANDING.primaryAuthFlow === 'enterprise_sso') {
          window.location.href = partnerUrl(LOGIN_BRANDING.primaryInitiatePath);
          return;
        }

        var resp = await fetch(partnerUrl(LOGIN_BRANDING.primaryInitiatePath));
        if (!resp.ok) throw new Error('Failed to start OAuth');
        var d = await resp.json();
        var popup = window.open(d.authUrl, 'oauth', 'width=600,height=700');
        if (!popup) { window.location.href = d.authUrl; return; }
        // The popup success page sends postMessage({type:'oauth-success'}) as soon
        // as the token is written. We listen for it and wait 1.5 s before navigating
        // — this gives Cloudflare KV time to propagate the token to this edge PoP.
        // The popup.closed poll below is a fallback in case postMessage is missed.
        var navigated = false;
        function oauthMsgHandler(e) {
          if (e.origin !== window.location.origin) return;
          if (e.data && e.data.type === 'oauth-success') {
            navigated = true;
            clearInterval(interval);
            window.removeEventListener('message', oauthMsgHandler);
            // Use ?_just_oauth=1 so /my can run its post-OAuth KV retry logic
            // if this browser lands on an edge PoP before token propagation.
            window.location.href = partnerUrl('/my?_just_oauth=1');
          }
        }
        window.addEventListener('message', oauthMsgHandler);
        var interval = setInterval(function() {
          if (popup.closed && !navigated) {
            navigated = true;
            clearInterval(interval);
            window.removeEventListener('message', oauthMsgHandler);
            // popup.closed fallback: KV write happened before the success page
            // rendered, so by the time the user closes it, propagation is done.
            // ?_just_oauth=1 triggers the server retry loop for the rare cold-PoP case.
            window.location.href = partnerUrl('/my?_just_oauth=1');
          }
        }, 1000);
        setTimeout(function() { clearInterval(interval); window.removeEventListener('message', oauthMsgHandler); if (!popup.closed) popup.close(); }, 300000);
      } catch (e) {
        alert(e.message);
        btn.disabled = false;
        btn.textContent = primaryLabel;
      }
    }

    function normalizeAuditUrlInput(raw) {
      var value = (raw || '').trim();
      if (!value) return '';
      if (value.indexOf('//') === 0) {
        value = 'https:' + value;
      }
      if (!new RegExp('^[a-zA-Z][a-zA-Z0-9+.-]*://').test(value)) {
        value = 'https://' + value;
      }
      return value;
    }

    function runInlineAudit(e) {
      e.preventDefault();
      var btn = document.getElementById('inlineAuditBtn');
      var input = document.querySelector('#inlineAuditForm input');
      var url = normalizeAuditUrlInput(input.value);
      if (!url) return;
      input.value = url;
      btn.disabled = true;
      btn.textContent = 'Analyzing\u2026';
      // Navigate to the audit results page
      window.location.href = '/audit?url=' + encodeURIComponent(url);
    }

    function showApiKeyForm(platform) {
      var form = document.getElementById('api-key-form');
      var cloudflareForm = document.getElementById('cf-form');
      var ga4Form = document.getElementById('ga4-form');
      form.classList.add('show');
      cloudflareForm.classList.toggle('show', platform === 'cloudflare');
      ga4Form.classList.toggle('show', platform === 'firebase');
      form.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }

    async function connectCloudflare() {
      var token = document.getElementById('cf-token').value.trim();
      var zone = document.getElementById('cf-zone').value.trim();
      if (!token || !zone) { alert('Please enter both API Token and Zone ID.'); return; }
      var consentOk = await ensureConsent('cloudflare-apikey');
      if (!consentOk) return;
      var status = document.getElementById('api-key-status');
      status.classList.add('show', 'state-accent');
      status.classList.remove('state-success', 'state-danger');
      status.textContent = 'Validating credentials\u2026';
      try {
        // First initiate a minimal OAuth session (auto-creates session for API-key-only users)
        var resp = await fetch(partnerUrl('/api/oauth/apikey-connect'), {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ platform: 'cloudflare', credentials: { cloudflareToken: token, cloudflareZoneId: zone } })
        });
        if (!resp.ok) { var err = await resp.json().catch(function() { return {}; }); throw new Error(err.error || 'Connection failed'); }
        status.classList.add('state-success');
        status.classList.remove('state-accent', 'state-danger');
        status.textContent = '\u2713 Connected! Redirecting to your dashboard\u2026';
        setTimeout(function() { window.location.href = partnerUrl('/my'); }, 1000);
      } catch (e) {
        status.classList.add('state-danger');
        status.classList.remove('state-accent', 'state-success');
        status.textContent = '\u2717 ' + e.message;
      }
    }

    async function connectGA4() {
      var propId = document.getElementById('ga4-prop').value.trim();
      if (!propId) { alert('Please enter your GA4 Property ID (e.g. properties/123456789).'); return; }
      var consentOk = await ensureConsent('ga4-oauth');
      if (!consentOk) return;
      // Store the property ID in localStorage, then kick off Google OAuth with analytics scope
      try {
        localStorage.setItem('_vis_ga4_prop', propId);
      } catch (e) { /* localStorage may be unavailable */ }
      try {
        var resp = await fetch(partnerUrl('/api/oauth/google/initiate?provider=ga4&returnUrl=${encodeURIComponent('/my?_just_oauth=1')}&ga4PropertyId=' + encodeURIComponent(propId));
        if (!resp.ok) throw new Error('Failed to start OAuth');
        var d = await resp.json();
        var popup = window.open(d.authUrl, 'oauth', 'width=600,height=700');
        if (!popup) { window.location.href = d.authUrl; return; }
        var navigated = false;
        function ga4MsgHandler(e) {
          if (e.origin !== window.location.origin) return;
          if (e.data && e.data.type === 'oauth-success') {
            navigated = true; clearInterval(interval);
            window.removeEventListener('message', ga4MsgHandler);
            window.location.href = partnerUrl('/my?_just_oauth=1');
          }
        }
        window.addEventListener('message', ga4MsgHandler);
        var interval = setInterval(function() {
          if (popup.closed && !navigated) { navigated = true; clearInterval(interval); window.removeEventListener('message', ga4MsgHandler); window.location.href = partnerUrl('/my?_just_oauth=1'); }
        }, 1000);
        setTimeout(function() { clearInterval(interval); if (!popup.closed) popup.close(); }, 300000);
      } catch (e) { alert(e.message); }
    }

    function bindAuthGateHandlers() {
      var reconnectBtn = document.getElementById('reconnect-oauth-btn');
      if (reconnectBtn) {
        reconnectBtn.addEventListener('click', function() {
          reconnectOAuth(reconnectBtn);
        });
      }

      var connectBtn = document.getElementById('connect-btn');
      if (connectBtn) {
        connectBtn.addEventListener('click', startOAuth);
      }

      var toggleEntBtn = document.getElementById('toggle-ent-btn');
      if (toggleEntBtn) {
        toggleEntBtn.addEventListener('click', toggleEntForm);
      }

      var entSubmitBtn = document.getElementById('ent-submit');
      if (entSubmitBtn) {
        entSubmitBtn.addEventListener('click', submitEnterprise);
      }

      var inlineAuditForm = document.getElementById('inlineAuditForm');
      if (inlineAuditForm) {
        inlineAuditForm.addEventListener('submit', runInlineAudit);
      }

      var platformButtons = document.querySelectorAll('[data-platform]');
      for (var i = 0; i < platformButtons.length; i += 1) {
        var btn = platformButtons[i];
        btn.addEventListener('click', function(event) {
          showApiKeyForm(event.currentTarget.dataset.platform);
        });
      }

      var cloudflareBtn = document.getElementById('connect-cloudflare-btn');
      if (cloudflareBtn) {
        cloudflareBtn.addEventListener('click', connectCloudflare);
      }

      var ga4Btn = document.getElementById('connect-ga4-btn');
      if (ga4Btn) {
        ga4Btn.addEventListener('click', connectGA4);
      }
    }

    bindAuthGateHandlers();
  </script>
  ${brandJs ? `<script nonce="${cspNonce}">${brandJs}</script>` : ''}
</body>
</html>`;
  const renderedHtml = materializeInlineStylesWithClasses(html);
  return new Response(renderedHtml, {
    headers: {
      'Content-Type': 'text/html',
      'Cache-Control': 'no-cache',
      'Content-Security-Policy': pageCsp,
    },
  });
}

// ── Returning User: Streamlined "Welcome Back" Page ────────────────────────

// ── Authenticated Returning User: Direct to Dashboard ──────────────────────

/**
 * Streamlined page for users with an active session.
 * Auto-redirects to dashboard; no marketing content shown.
 */
function serveAuthenticatedReturnPage(workerUrl, sessionUser, brand = PLATFORM_DEFAULTS) {
  const displayName = sessionUser.name || sessionUser.email || 'there';
  const cspNonce = createCspNonce();
  const pageCsp = buildAuthPageCsp(cspNonce);
  const html = `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Redirecting \u2014 ${escapeHtml(brand.productName)}</title>
  <meta http-equiv="refresh" content="2;url=${workerUrl}/my">
  <style nonce="${cspNonce}">
    :root {
      --bg-body:#0c0f17; --bg-card:#151923; --border:#262d3d;
      --text-primary:#e8ecf4; --text-secondary:#94a3b8;
      --accent:#3b82f6; --accent-hover:#2563eb; --accent-bg:rgba(59,130,246,0.08);
      --success:#10b981; --radius-md:10px; --radius-lg:16px;
      --font:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;
      --text-sm:0.9375rem; --text-xs:0.8125rem;
    }
    * { margin:0; padding:0; box-sizing:border-box; }
    body { font-family:var(--font); background:var(--bg-body); color:var(--text-primary);
           min-height:100vh; display:flex; align-items:center; justify-content:center;
           -webkit-font-smoothing:antialiased; }
    .card { background:var(--bg-card); border:1px solid var(--border); border-radius:var(--radius-lg);
            padding:48px 40px; max-width:420px; width:100%; text-align:center;
            animation:fadeIn 0.3s ease; }
    @keyframes fadeIn { from { opacity:0; transform:translateY(12px); } to { opacity:1; transform:translateY(0); } }
    .avatar { width:64px; height:64px; border-radius:50%; background:var(--accent-bg);
              border:2px solid var(--accent); display:flex; align-items:center; justify-content:center;
              font-size:1.5rem; margin:0 auto 20px; }
    h1 { font-size:1.5rem; font-weight:700; margin-bottom:6px; }
    .sub { color:var(--text-secondary); font-size:var(--text-sm); margin-bottom:28px; }
    .btn { display:block; width:100%; padding:14px 20px; border-radius:var(--radius-md);
           font-size:var(--text-sm); font-weight:600; cursor:pointer; border:none;
           font-family:var(--font); transition:all 0.2s; text-decoration:none;
           background:var(--accent); color:#fff; }
    .btn:hover { background:var(--accent-hover); transform:translateY(-1px); }
    .spinner { display:inline-block; width:16px; height:16px; border:2px solid rgba(255,255,255,0.3);
               border-top-color:#fff; border-radius:50%; animation:spin 0.6s linear infinite; margin-right:8px; vertical-align:middle; }
    @keyframes spin { to { transform:rotate(360deg); } }
  </style>
</head>
<body>
  <div class="card">
    <div class="avatar">\u25C9</div>
    <h1>Welcome back${displayName !== 'there' ? ', ' + escapeHtml(displayName.split(' ')[0]) : ''}</h1>
    <p class="sub">Taking you to your dashboard\u2026</p>
    <a href="${workerUrl}/my" class="btn"><span class="spinner"></span>Open My Dashboard</a>
  </div>
  <script nonce="${cspNonce}">
    (function() {
      var metaOrigin = document.querySelector('meta[name="x-partner-origin"]')?.content || '';
      var targetOrigin = '${workerUrl}';
      if (metaOrigin) {
        try {
          targetOrigin = new URL(metaOrigin).origin;
        } catch (_) {
          targetOrigin = '${workerUrl}';
        }
      }
      setTimeout(function() { window.location.href = targetOrigin + '/my'; }, 1500);
    })();
  </script>
</body>
</html>`;
  const renderedHtml = materializeInlineStylesWithClasses(html);

  return new Response(renderedHtml, {
    headers: {
      'Content-Type': 'text/html',
      'Cache-Control': 'no-cache, no-store',
      'Content-Security-Policy': pageCsp,
    },
  });
}

/**
 * Lightweight re-login page for users we remember.
 * One-click reconnect (reuses existing tokens if valid) + option to use full page.
 */
function serveWelcomeBackPage(workerUrl, email, brand = PLATFORM_DEFAULTS) {
  const maskedEmail = maskEmail(email);
  const cspNonce = createCspNonce();
  const pageCsp = buildAuthPageCsp(cspNonce);

  const html = `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Welcome back \u2014 ${escapeHtml(brand.productName)}</title>
  <style nonce="${cspNonce}">
    :root {
      --bg-body:#0c0f17; --bg-card:#151923; --border:#262d3d; --border-focus:#3b82f6;
      --text-primary:#e8ecf4; --text-secondary:#94a3b8; --text-tertiary:#64748b;
      --accent:#3b82f6; --accent-hover:#2563eb; --accent-bg:rgba(59,130,246,0.08);
      --success:#10b981; --radius-md:10px; --radius-lg:16px;
      --font:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;
      --text-sm:0.9375rem; --text-xs:0.8125rem;
    }
    * { margin:0; padding:0; box-sizing:border-box; }
    body { font-family:var(--font); background:var(--bg-body); color:var(--text-primary);
           min-height:100vh; display:flex; align-items:center; justify-content:center;
           -webkit-font-smoothing:antialiased; }
    .card { background:var(--bg-card); border:1px solid var(--border); border-radius:var(--radius-lg);
            padding:48px 40px; max-width:420px; width:100%; text-align:center;
            animation:fadeIn 0.3s ease; }
    @keyframes fadeIn { from { opacity:0; transform:translateY(12px); } to { opacity:1; transform:translateY(0); } }
    .avatar { width:64px; height:64px; border-radius:50%; background:var(--accent-bg);
              border:2px solid var(--accent); display:flex; align-items:center; justify-content:center;
              font-size:1.5rem; margin:0 auto 20px; }
    h1 { font-size:1.5rem; font-weight:700; margin-bottom:6px; }
    .email { color:var(--text-secondary); font-size:var(--text-sm); margin-bottom:28px; }
    .btn { display:block; width:100%; padding:14px 20px; border-radius:var(--radius-md);
           font-size:var(--text-sm); font-weight:600; cursor:pointer; border:none;
           font-family:var(--font); transition:all 0.2s; text-decoration:none; margin-bottom:12px; }
    .btn-primary { background:var(--accent); color:#fff; }
    .btn-primary:hover { background:var(--accent-hover); transform:translateY(-1px);
                         box-shadow:0 4px 16px rgba(59,130,246,0.25); }
    .btn-secondary { background:transparent; color:var(--text-secondary); border:1px solid var(--border); }
    .btn-secondary:hover { border-color:var(--text-secondary); color:var(--text-primary); }
    .btn:disabled { opacity:0.5; cursor:not-allowed; transform:none !important; }
    .divider { color:var(--text-tertiary); font-size:var(--text-xs); margin:20px 0 16px;
               display:flex; align-items:center; gap:12px; }
    .divider::before, .divider::after { content:''; flex:1; height:1px; background:var(--border); }
    .new-account { color:var(--text-tertiary); font-size:var(--text-xs); }
    .new-account a { color:var(--accent); text-decoration:none; }
    .status { margin-top:12px; font-size:var(--text-xs); color:var(--success); display:none; }
    .status.show { display:block; }
  </style>
</head>
<body>
  <div class="card">
    <div class="avatar">\u25C9</div>
    <h1>Welcome back</h1>
    <p class="email">${escapeHtml(maskedEmail)}</p>
    <button class="btn btn-primary" id="reconnect-btn" type="button">
      Continue to your dashboard
    </button>
    <p id="status" class="status">Reconnecting\u2026</p>
    <div class="divider">or</div>
    <button class="btn btn-secondary" id="fresh-oauth-btn" type="button">
      Sign in with a different Google account
    </button>
    <p class="new-account">Not ${escapeHtml(maskedEmail)}? <a href="${workerUrl}/my/forget">Use a different account</a></p>
  </div>

  <script nonce="${cspNonce}">
    function resolvePartnerOrigin() {
      var fromMeta = document.querySelector('meta[name="x-partner-origin"]')?.content || '';
      var candidate = (fromMeta || '').trim();
      if (!candidate) {
        return '${workerUrl}';
      }
      try {
        return new URL(candidate).origin;
      } catch (_) {
        return '${workerUrl}';
      }
    }

    var PARTNER_ORIGIN = resolvePartnerOrigin();

    function partnerUrl(path) {
      var normalizedPath = String(path || '');
      if (!normalizedPath.startsWith('/')) {
        normalizedPath = '/' + normalizedPath;
      }
      return PARTNER_ORIGIN + normalizedPath;
    }

    async function quickReconnect() {
      var btn = document.getElementById('reconnect-btn');
      var status = document.getElementById('status');
      btn.disabled = true; btn.textContent = 'Reconnecting\u2026';
      status.classList.add('show');
      try {
        var resp = await fetch(partnerUrl('/my/quick-login'), { method: 'POST', credentials: 'same-origin' });
        if (resp.ok) {
          var data = await resp.json();
          if (data.success) { window.location.href = partnerUrl('/my'); return; }
        }
        // Tokens expired — fall back to OAuth
        status.textContent = 'Session expired \u2014 redirecting to Google\u2026';
        startFreshOAuth();
      } catch (e) {
        status.textContent = 'Connection error \u2014 trying Google sign-in\u2026';
        startFreshOAuth();
      }
    }

    async function startFreshOAuth() {
      try {
        var resp = await fetch(partnerUrl('/api/oauth/google/initiate?provider=gsc&returnUrl=${encodeURIComponent('/my?_just_oauth=1')}'));
        if (!resp.ok) throw new Error('Failed to start OAuth');
        var d = await resp.json();
        var popup = window.open(d.authUrl, 'oauth', 'width=600,height=700');
        if (!popup) { window.location.href = d.authUrl; return; }
        var navigated = false;
        function reconnectMsgHandler(e) {
          if (e.origin !== window.location.origin) return;
          if (e.data && e.data.type === 'oauth-success') {
            navigated = true; clearInterval(interval);
            window.removeEventListener('message', reconnectMsgHandler);
            window.location.href = partnerUrl('/my?_just_oauth=1');
          }
        }
        window.addEventListener('message', reconnectMsgHandler);
        var interval = setInterval(function() {
          if (popup.closed && !navigated) { navigated = true; clearInterval(interval); window.removeEventListener('message', reconnectMsgHandler); window.location.href = partnerUrl('/my?_just_oauth=1'); }
        }, 1000);
        setTimeout(function() { clearInterval(interval); window.removeEventListener('message', reconnectMsgHandler); if (!popup.closed) popup.close(); }, 300000);
      } catch (e) { alert(e.message); }
    }

    var reconnectBtn = document.getElementById('reconnect-btn');
    if (reconnectBtn) {
      reconnectBtn.addEventListener('click', quickReconnect);
    }

    var freshOauthBtn = document.getElementById('fresh-oauth-btn');
    if (freshOauthBtn) {
      freshOauthBtn.addEventListener('click', startFreshOAuth);
    }
  </script>
</body>
</html>`;
  const renderedHtml = materializeInlineStylesWithClasses(html);

  return new Response(renderedHtml, {
    headers: {
      'Content-Type': 'text/html',
      'Cache-Control': 'no-cache, no-store',
      'Content-Security-Policy': pageCsp,
    },
  });
}

/**
 * Mask an email for display: j***@gmail.com
 */
function maskEmail(email) {
  const [local, domain] = email.split('@');
  if (!domain) {
    return email;
  }
  if (local.length <= 2) {
    return local[0] + '***@' + domain;
  }
  return local[0] + '***@' + domain;
}
