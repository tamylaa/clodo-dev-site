/**
 * Cockpit CSS - Base Styles
 * Design tokens, reset, base layout, top bar, views
 */
export function getBaseCSS() {
  return `
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* DESIGN TOKENS                                                   */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

:root {
  /* Layout */
  --space-xs: 4px;
  --space-sm: 8px;
  --space-md: 16px;
  --space-lg: 24px;
  --space-xl: 32px;
  --space-2xl: 48px;
  --space-3xl: 64px;
  --radius-sm: 6px;
  --radius-md: 10px;
  --radius-lg: 16px;
  --radius-full: 999px;
  --radius: var(--radius-md);
  --radius-xl: var(--radius-lg);
  --header-height: 56px;
  --app-shell-max-width: 1320px;
  --view-shell-max-width: 1040px;
  --view-shell-gutter: clamp(14px, 2vw, 24px);
  --view-shell-y: clamp(18px, 3vh, 34px);
  --max-width: 780px;

  /* Typography */
  --font: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', sans-serif;
  --font-mono: 'SF Mono', 'Fira Code', 'Consolas', monospace;
  --font-sans: var(--font);
  --text-hero: 1.75rem;
  --text-2xl: 2.25rem;
  --text-xl: 1.375rem;
  --text-lg: 1.125rem;
  --text-base: 0.9375rem;
  --text-sm: 0.8125rem;
  --text-xs: 0.6875rem;
  --text-xsm: 0.625rem;
  --leading-tight: 1.3;
  --leading-normal: 1.55;
  --leading-snug: 1.4;

  /* Light theme */
  --bg-body: #f8f9fb;
  --bg-card: #ffffff;
  --bg-card-hover: #f1f5f9;
  --bg-inset: #f1f3f6;
  --bg-topbar: #ffffff;
  --bg: var(--bg-card);
  --bg-surface: var(--bg-card);
  --bg-input: var(--bg-inset);
  --bg-code: #1e1e2e;
  /* Semantic aliases used across secondary components */
  --bg-primary: var(--bg-body);
  --bg-secondary: var(--bg-inset);
  --bg-tertiary: var(--bg-card-hover);
  --bg-hover: var(--bg-card-hover);
  --surface-1: var(--bg-card);
  --surface-2: var(--bg-inset);
  --border: #e2e8f0;
  --border-subtle: var(--border);
  --border-light: color-mix(in srgb, var(--border) 50%, transparent);
  --border-hover: color-mix(in srgb, var(--border) 75%, var(--accent) 25%);
  --border-focus: #3b82f6;
  /* Text — WCAG AA compliant: #6b7280 = 4.6:1 on white */
  --text-primary: #0f172a;
  --text-secondary: #475569;
  --text-tertiary: #6b7280;
  --text-muted: var(--text-tertiary);
  --text-inverse: #ffffff;
  --fg: var(--text-primary);
  --fg-muted: var(--text-secondary);
  --text-code: #cdd6f4;
  --shadow-sm: 0 1px 2px rgba(0,0,0,0.04);
  --shadow-md: 0 2px 8px rgba(0,0,0,0.06);
  --shadow-lg: 0 8px 24px rgba(0,0,0,0.08);
  --shadow-xl: 0 12px 28px rgba(0,0,0,0.12);
  --shadow-color: #000000;
  --shadow-glow: 0 0 0 3px rgba(59,130,246,0.15);

  /* Severity palette */
  --sev-critical: #ef4444;
  --sev-critical-bg: #fef2f2;
  --sev-high: #f97316;
  --sev-high-bg: #fff7ed;
  --sev-medium: #eab308;
  --sev-medium-bg: #fefce8;
  --sev-low: #22c55e;
  --sev-low-bg: #f0fdf4;
  --severity-alert: var(--sev-critical);
  --severity-watch: var(--sev-high);
  --severity-ok: var(--sev-low);
  --severity-good: var(--sev-low);

  /* Accent */
  --accent: #3b82f6;
  --accent-hover: #2563eb;
  --accent-bg: #eff6ff;
  --accent-rgb: 59, 130, 246;
  --accent-light: var(--accent-bg);
  --accent-dark: var(--accent-hover);
  --primary: var(--accent);
  --primary-hover: var(--accent-hover);
  --blue: var(--accent);
  --success: #10b981;
  --success-bg: #ecfdf5;
  --green: var(--success);
  --warning: var(--sev-high);
  --info: var(--accent);
  --red: var(--sev-critical);
  --score: 0;
  --stage-pct: 0;
  --confidence: 0;
  --cd-score-color: var(--accent);
  --surface: var(--bg-card);
  --danger: var(--sev-critical);
  /* Severity — badge/bg tokens kept as-is; text uses --sev-*-text */
  --sev-medium-text: #b45309; /* 7.1:1 on white — WCAG AA for small text */

  /* Health ring colors */
  --ring-good: #22c55e;
  --ring-ok: #eab308;
  --ring-warn: #f97316;
  --ring-bad: #ef4444;
}

[data-theme="dark"] {
  --bg-body: #0c0f17;
  --bg-card: #151923;
  --bg-card-hover: #1c2233;
  --bg-inset: #1a1f2e;
  --bg-topbar: #111520;
  --border: #262d3d;
  --border-focus: #60a5fa;
  --text-primary: #e8ecf4;
  --text-secondary: #94a3b8;
  --text-tertiary: #64748b;
  --text-inverse: #0f172a;
  --bg: var(--bg-card);
  --bg-surface: var(--bg-card);
  --bg-input: var(--bg-inset);
  --bg-code: #0f172a;
  --fg: var(--text-primary);
  --fg-muted: var(--text-secondary);
  --text-code: #cbd5e1;
  --shadow-sm: 0 1px 2px rgba(0,0,0,0.2);
  --shadow-md: 0 2px 8px rgba(0,0,0,0.3);
  --shadow-lg: 0 8px 24px rgba(0,0,0,0.4);
  --shadow-xl: 0 14px 30px rgba(0,0,0,0.55);
  --shadow-color: #000000;
  --shadow-glow: 0 0 0 3px rgba(96,165,250,0.2);
  --sev-critical-bg: #2a1215;
  --sev-high-bg: #2a1a0e;
  --sev-medium-bg: #2a2510;
  --sev-low-bg: #0f2a1a;
  --accent-bg: #162032;
  --success-bg: #0f2a1f;
}


/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* RESET & BASE                                                    */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }

body {
  font-family: var(--font);
  font-size: var(--text-base);
  line-height: var(--leading-normal);
  color: var(--text-primary);
  background: var(--bg-body);
  -webkit-font-smoothing: antialiased;
  transition: background 0.3s ease, color 0.3s ease;
  min-height: 100vh;
}

.is-hidden { display: none !important; }
.is-block { display: block !important; }
.u-opacity-40 { opacity: 0.4; }
.u-opacity-50 { opacity: 0.5; }

.noscript-warning {
  padding: 1rem;
  background: #fef3c7;
  color: #92400e;
  border-bottom: 1px solid #f59e0b;
  text-align: center;
  font-family: system-ui, sans-serif;
}

h1, h2, h3 { line-height: var(--leading-tight); }
h1 { font-weight: 700; }
h2 { font-weight: 600; }
h3 { font-weight: 500; }

.data-lag-warning { color: var(--sev-high); }


/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* TOP BAR                                                         */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

.topbar {
  padding: 0 var(--view-shell-gutter);
  background: var(--bg-topbar);
  border-bottom: 1px solid var(--border);
  position: sticky;
  top: 0;
  z-index: 100;
  height: var(--header-height);
}

.topbar-inner {
  width: 100%;
  max-width: var(--app-shell-max-width);
  margin: 0 auto;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-sm);
}

.topbar-left {
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  min-width: 0;
}
.logo { font-size: 1.25rem; color: var(--accent); }
.logo-text { font-weight: 600; font-size: var(--text-sm); color: var(--text-secondary); letter-spacing: 0.02em; }

.topbar-nav {
  display: flex;
  gap: var(--space-xs);
  align-items: center;
  overflow-x: auto;
  scrollbar-width: none;
}
.topbar-nav::-webkit-scrollbar { display: none; }

/* Mobile-only footer nav (hidden by default on desktop) */
.footer-nav { display: none; }
.nav-tab {
  display: flex; align-items: center; gap: 6px;
  padding: 6px 14px;
  border: none; border-radius: var(--radius-full);
  background: transparent;
  color: var(--text-secondary);
  font-size: var(--text-sm); font-weight: 500;
  cursor: pointer;
  transition: all 0.2s ease;
  position: relative; /* For notification dot positioning */
}
.nav-tab:hover { background: var(--bg-inset); color: var(--text-primary); }
.nav-tab.active { background: var(--accent-bg); color: var(--accent); font-weight: 600; }
.nav-icon { font-size: 0.75rem; }
.nav-label { font-weight: inherit; }
.nav-subtitle {
  display: block;
  font-size: 0.65rem;
  color: var(--text-muted);
  line-height: 1;
  margin-top: 1px;
  font-weight: 400;
}
.nav-notification-dot {
  position: absolute;
  top: 4px;
  right: 6px;
  width: 6px;
  height: 6px;
  background: var(--danger);
  border-radius: 50%;
  border: 1px solid var(--bg-card);
  box-shadow: 0 1px 2px rgba(0,0,0,0.2);
}

.nav-notification-dot-footer {
  top: 6px;
  right: 10px;
}

.mysite-footer-tab {
  text-decoration: none;
  border-radius: 8px;
}

.mysite-footer-tab-auth {
  background: var(--bg-card);
  color: var(--text-secondary);
  border: 1px solid var(--border);
}

.mysite-footer-tab-signup {
  background: linear-gradient(135deg, var(--accent), #8b5cf6);
  color: #fff;
}

.topbar-right {
  display: flex;
  gap: var(--space-xs);
  align-items: center;
  min-width: 0;
}
.icon-btn {
  display: inline-flex; align-items: center; justify-content: center;
  min-width: 34px; height: 34px;
  padding: 0 8px;
  border: 1px solid var(--border); border-radius: var(--radius-sm);
  background: var(--bg-card);
  color: var(--text-secondary);
  font-size: 1rem;
  cursor: pointer;
  text-decoration: none;
  transition: all 0.2s ease;
  white-space: nowrap;
}
.icon-btn:hover { border-color: var(--border-focus); color: var(--accent); box-shadow: var(--shadow-glow); }

.icon-btn.mysite-btn-primary {
  background: linear-gradient(135deg, var(--accent), #8b5cf6);
  color: #fff;
  border-color: transparent;
}

/* ── Overflow menu ── */
.topbar-overflow { position: relative; }
.overflow-menu {
  position: absolute; top: 100%; right: 0; margin-top: 4px;
  min-width: 180px; background: var(--bg-card); border: 1px solid var(--border);
  border-radius: var(--radius-md); box-shadow: var(--shadow-lg);
  z-index: 200; padding: 4px 0;
}
.overflow-item {
  display: flex; align-items: center; gap: 8px; width: 100%;
  padding: 8px 14px; background: none; border: none; color: var(--text-secondary);
  font-size: 0.85rem; cursor: pointer; text-decoration: none; font-family: var(--font);
  transition: background 0.15s, color 0.15s;
}
.overflow-item:hover { background: var(--bg-card-hover); color: var(--text-primary); }


/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* VIEWS                                                           */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

.view {
  display: none;
  max-width: none;
  margin: 0 auto;
  padding: var(--view-shell-y) var(--view-shell-gutter);
  animation: fadeIn 0.15s ease;
  animation-fill-mode: backwards;
}
.view.active { display: block; }

/* ── Lazy-view placeholder (shown while on-demand partial loads) ─── */
.lazy-view-placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 360px;
  padding: var(--space-xl) var(--view-shell-gutter);
  animation: fadeIn 0.2s ease;
}
.lazy-view-placeholder .empty-state-card {
  max-width: 480px;
  width: 100%;
}
.lazy-view-placeholder h2 {
  font-size: var(--text-lg);
  font-weight: 600;
  color: var(--text-primary);
  margin: 0 0 var(--space-sm);
}
.lazy-view-placeholder p {
  font-size: var(--text-sm);
  color: var(--text-secondary);
  margin: 0;
  line-height: var(--leading-normal);
}

.view-shell {
  width: 100%;
  max-width: var(--view-shell-max-width);
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-lg);
}

.view-shell > :first-child {
  margin-top: 0;
}

/* ── Shared view header pattern ─────────────────────────────────── */
.view-header {
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  margin-bottom: var(--space-md);
}
.view-header-title {
  font-size: var(--text-hero);
  font-weight: 700;
  color: var(--text-primary);
  line-height: var(--leading-tight);
  margin: 0;
}
.view-header-sub {
  font-size: var(--text-sm);
  color: var(--text-secondary);
  margin: 0;
}

@keyframes fadeIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }

/* ── Touch targets on coarse pointer (mobile) ───────────────────── */
@media (pointer: coarse) {
  .icon-btn {
    min-height: 44px;
    min-width: 44px;
    padding-top: 0;
    padding-bottom: 0;
  }
}

/* ── Topbar-nav overflow fade mask (desktop 900–1200px) ─────────── */
.topbar-nav {
  position: relative;
}
.topbar-nav::after {
  content: '';
  position: absolute;
  right: 0;
  top: 0;
  bottom: 0;
  width: 40px;
  background: linear-gradient(to right, transparent, var(--bg-topbar));
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.2s;
}
.topbar-nav.overflowing::after {
  opacity: 1;
}

/* ── Reduced-motion: suppress all animations ────────────────────── */
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
}

`;
}
