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
  --max-width: 780px;

  /* Typography */
  --font: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', sans-serif;
  --font-mono: 'SF Mono', 'Fira Code', 'Consolas', monospace;
  --text-hero: 1.75rem;
  --text-2xl: 2.25rem;
  --text-lg: 1.125rem;
  --text-base: 0.9375rem;
  --text-sm: 0.8125rem;
  --text-xs: 0.6875rem;
  --leading-tight: 1.3;
  --leading-normal: 1.55;

  /* Light theme */
  --bg-body: #f8f9fb;
  --bg-card: #ffffff;
  --bg-card-hover: #f1f5f9;
  --bg-inset: #f1f3f6;
  --bg-topbar: #ffffff;
  --surface-1: var(--bg-card);
  --surface-2: var(--bg-inset);
  --border: #e2e8f0;
  --border-subtle: var(--border);
  --border-focus: #3b82f6;
  --text-primary: #0f172a;
  --text-secondary: #475569;
  --text-tertiary: #94a3b8;
  --text-muted: var(--text-tertiary);
  --text-inverse: #ffffff;
  --shadow-sm: 0 1px 2px rgba(0,0,0,0.04);
  --shadow-md: 0 2px 8px rgba(0,0,0,0.06);
  --shadow-lg: 0 8px 24px rgba(0,0,0,0.08);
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

  /* Accent */
  --accent: #3b82f6;
  --accent-hover: #2563eb;
  --accent-bg: #eff6ff;
  --success: #10b981;
  --success-bg: #ecfdf5;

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
  --shadow-sm: 0 1px 2px rgba(0,0,0,0.2);
  --shadow-md: 0 2px 8px rgba(0,0,0,0.3);
  --shadow-lg: 0 8px 24px rgba(0,0,0,0.4);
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
}

h1, h2, h3 { line-height: var(--leading-tight); font-weight: 600; }


/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */
/* TOP BAR                                                         */
/* â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â• */

.topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: var(--space-sm) var(--space-lg);
  background: var(--bg-topbar);
  border-bottom: 1px solid var(--border);
  position: sticky;
  top: 0;
  z-index: 100;
  height: 52px;
}

.topbar-left { display: flex; align-items: center; gap: var(--space-sm); }
.logo { font-size: 1.25rem; color: var(--accent); }
.logo-text { font-weight: 600; font-size: var(--text-sm); color: var(--text-secondary); letter-spacing: 0.02em; }

.topbar-nav { display: flex; gap: var(--space-xs); }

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

.topbar-right { display: flex; gap: var(--space-xs); align-items: center; }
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
  max-width: var(--max-width);
  margin: 0 auto;
  padding: var(--space-xl) var(--space-lg);
  animation: fadeIn 0.3s ease;
}
.view.active { display: block; }

@keyframes fadeIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }

`;
}
