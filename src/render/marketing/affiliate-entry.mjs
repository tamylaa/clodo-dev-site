/**
 * Affiliate Pages — public application form + self-service portal
 *
 * Routes:
 *   GET /affiliate          → public application landing page (apply to become an affiliate)
 *   GET /affiliate/portal   → self-service portal (stats, earnings, payouts)
 *
 * Architecture:
 *   - Brand resolution via `resolveBrand()` for white-label support
 *   - `AFFILIATE_TIERS` / `AFFILIATE_BENEFITS` / `AFFILIATE_STEPS` from constants
 *   - `buildPageTopbar()` for consistent cross-page navigation
 *   - `resolveMarketingUrl(env)` for configurable marketing worker URL
 *   - Shared `affiliateBaseCSS()` eliminates CSS duplication between pages
 *
 * @module workers/affiliate-pages
 */

import { resolveBrand, brandCSSOverrides } from '@internal/cloudflare-wl-platform/brand';
import { APP_BRAND_DEFAULTS as PLATFORM_DEFAULTS } from '../../config/app-brand.mjs';
import {
  AFFILIATE_TIERS,
  AFFILIATE_BENEFITS,
  AFFILIATE_STEPS,
  AFFILIATE_ROUTES,
  AFFILIATE_COOKIE_DAYS,
  AFFILIATE_REVIEW_HOURS,
  MAX_COMMISSION_RATE,
  MIN_COMMISSION_RATE,
  MARKETING_API,
} from '../../config/affiliate-constants.mjs';
import { buildPageTopbar } from '../../config/page-nav.mjs';

// ── Helpers ──────────────────────────────────────────────────────
function esc(s) {
  return (s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Resolve the marketing worker URL.
 * Priority: env.MARKETING_URL > env.MARKETING_BASE_URL > hardcoded fallback.
 *
 * @param {object} [env]
 * @returns {string}
 */
export function resolveMarketingUrl(env = {}) {
  return (
    env.MARKETING_URL ||
    env.MARKETING_BASE_URL ||
    'https://visibility-marketing.wetechfounders.workers.dev'
  );
}

// ── Shared CSS ───────────────────────────────────────────────────
// Single source of truth for the affiliate page theme.
// Injects brand CSS overrides when white-labelled.

function affiliateBaseCSS(brand) {
  return `
    *, *::before, *::after { margin: 0; padding: 0; box-sizing: border-box; }
    :root {
      --bg: #0a0a1a; --surface: #12122a; --card: #1a1a36; --border: #2a2a4a;
      --text: #d0d0e8; --text-primary: #fff; --text-secondary: #64748b;
      --muted: #6a6a8e; --accent: #00cc66; --accent2: #4fc3f7;
      --warn: #ffb74d; --danger: #ff5370; --purple: #c792ea; --radius: 12px;
    }
    ${brandCSSOverrides(brand)}
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, sans-serif; background: var(--bg); color: var(--text); line-height: 1.6; }
    a { color: var(--accent2); text-decoration: none; }
    .topbar { background: var(--surface); border-bottom: 1px solid var(--border); padding: 0.8rem 2rem; display: flex; align-items: center; gap: 1rem; }
    .container { max-width: 960px; margin: 0 auto; padding: 2rem; }
    .page-footer { text-align: center; padding: 2rem 0; border-top: 1px solid var(--border); margin-top: 2rem; font-size: 0.78rem; color: var(--muted); }
  `;
}

// ══════════════════════════════════════════════════════════════════
// APPLICATION PAGE — GET /affiliate
// ══════════════════════════════════════════════════════════════════

/**
 * Render the public affiliate application landing page.
 *
 * @param {Request}  request
 * @param {object}   env      — CF Worker env bindings
 * @param {object}   [tenant] — TenantContext (null for public visitors)
 * @returns {Response}
 */
export function renderAffiliateApplicationPage(request, env, tenant = null) {
  const url = new URL(request.url);
  const workerUrl = url.origin;
  const brand = resolveBrand(env, tenant);
  const marketingUrl = resolveMarketingUrl(env);

  // Build tier cards from constants
  const tierCardsHtml = AFFILIATE_TIERS.map(
    (t) => `
      <div class="tier${t.highlight ? ' highlight' : ''}">
        <div class="name">${esc(t.name)}</div>
        <div class="rate">${(t.rate * 100).toFixed(0)}<span>%</span></div>
        <div class="req">${t.minConversions}+ conversions</div>
      </div>`
  ).join('');

  // Build steps from constants
  const stepsHtml = AFFILIATE_STEPS.map(
    (s) => `
      <div class="step">
        <div class="num">${s.num}</div>
        <h3>${esc(s.title)}</h3>
        <p>${esc(s.description)}</p>
      </div>`
  ).join('');

  // Build benefits from constants
  const benefitsHtml = AFFILIATE_BENEFITS.map(
    (b) => `
      <div class="benefit">
        <span class="icon">${b.icon}</span>
        <div>
          <h4>${esc(b.title)}</h4>
          <p>${esc(b.description)}</p>
        </div>
      </div>`
  ).join('');

  // Topbar — public visitor context
  const topbar = buildPageTopbar({
    brand,
    workerUrl,
    activePath: AFFILIATE_ROUTES.APPLY,
    authenticated: false,
    items: ['demo', 'refer', 'cockpit'],
  });

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Refer &amp; Earn — ${esc(brand.productName)} Affiliate Program</title>
  <meta name="description" content="Earn ${(MIN_COMMISSION_RATE * 100).toFixed(0)}-${(MAX_COMMISSION_RATE * 100).toFixed(0)}% recurring commission by referring customers to ${esc(brand.productName)}. Join our affiliate program today.">
  <style>
    ${affiliateBaseCSS(brand)}

    /* Hero */
    .hero { text-align: center; padding: 3rem 0 2rem; }
    .hero-badge { display: inline-block; padding: 0.3rem 0.9rem; border-radius: 20px; font-size: 0.78rem; font-weight: 600; background: #00cc6622; color: var(--accent); margin-bottom: 1rem; }
    .hero h1 { font-size: 2.2rem; font-weight: 800; color: #fff; margin-bottom: 0.8rem; line-height: 1.2; }
    .hero h1 em { font-style: normal; background: linear-gradient(135deg, var(--accent), var(--accent2)); -webkit-background-clip: text; -webkit-text-fill-color: transparent; }
    .hero .sub { font-size: 1.05rem; color: var(--muted); max-width: 600px; margin: 0 auto; }

    /* Tier Cards */
    .tiers { display: grid; grid-template-columns: repeat(4, 1fr); gap: 1rem; margin: 2.5rem 0; }
    @media (max-width: 700px) { .tiers { grid-template-columns: 1fr 1fr; } }
    .tier { background: var(--card); border: 1px solid var(--border); border-radius: var(--radius); padding: 1.3rem; text-align: center; transition: transform 0.2s, border-color 0.2s; }
    .tier:hover { transform: translateY(-3px); border-color: var(--accent); }
    .tier .name { font-size: 0.85rem; color: var(--muted); font-weight: 600; text-transform: uppercase; letter-spacing: 0.06em; margin-bottom: 0.3rem; }
    .tier .rate { font-size: 2rem; font-weight: 800; color: #fff; }
    .tier .rate span { font-size: 0.9rem; color: var(--muted); }
    .tier .req { font-size: 0.78rem; color: var(--muted); margin-top: 0.3rem; }
    .tier.highlight { border-color: var(--accent); background: linear-gradient(135deg, #1a1a36, #0f2a1a); }

    /* How it works */
    .steps-heading { text-align: center; color: #fff; margin-bottom: 0.3rem; }
    .steps-sub { text-align: center; color: var(--muted); font-size: 0.9rem; margin-bottom: 1.5rem; }
    .steps { display: grid; grid-template-columns: repeat(3, 1fr); gap: 1.5rem; margin: 2rem 0 3rem; }
    @media (max-width: 700px) { .steps { grid-template-columns: 1fr; } }
    .step { text-align: center; }
    .step .num { display: inline-flex; align-items: center; justify-content: center; width: 40px; height: 40px; border-radius: 50%; background: var(--accent); color: #000; font-weight: 800; font-size: 1.1rem; margin-bottom: 0.8rem; }
    .step h3 { font-size: 1rem; color: #fff; margin-bottom: 0.3rem; }
    .step p { font-size: 0.85rem; color: var(--muted); }

    /* Application Form */
    .form-card { background: var(--card); border: 1px solid var(--border); border-radius: var(--radius); padding: 2rem; max-width: 560px; margin: 0 auto 3rem; }
    .form-card h2 { font-size: 1.2rem; color: #fff; margin-bottom: 0.3rem; }
    .form-card .form-sub { font-size: 0.85rem; color: var(--muted); margin-bottom: 1.5rem; }
    .field { margin-bottom: 1rem; }
    .field label { display: block; font-size: 0.82rem; font-weight: 600; color: var(--text); margin-bottom: 0.3rem; }
    .field label .required { color: var(--danger); }
    .field input, .field textarea { width: 100%; padding: 0.65rem 0.9rem; background: var(--bg); border: 1px solid var(--border); border-radius: 8px; color: var(--text); font-size: 0.9rem; font-family: inherit; outline: none; transition: border 0.2s; }
    .field input:focus, .field textarea:focus { border-color: var(--accent); }
    .field textarea { resize: vertical; min-height: 70px; }
    .field .hint { font-size: 0.72rem; color: var(--muted); margin-top: 0.2rem; }
    .submit-btn { width: 100%; padding: 0.8rem; background: var(--accent); color: #000; border: none; border-radius: 8px; font-size: 1rem; font-weight: 700; cursor: pointer; transition: all 0.2s; margin-top: 0.5rem; }
    .submit-btn:hover { filter: brightness(1.1); transform: translateY(-1px); }
    .submit-btn:disabled { opacity: 0.5; cursor: not-allowed; transform: none; }

    /* Result messages */
    .msg { padding: 1rem; border-radius: 8px; font-size: 0.9rem; margin-top: 1rem; display: none; }
    .msg.success { display: block; background: #00cc6615; border: 1px solid #00cc6644; color: var(--accent); }
    .msg.error { display: block; background: #ff537015; border: 1px solid #ff537044; color: var(--danger); }

    /* Benefits */
    .benefits { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; margin: 2rem 0; }
    @media (max-width: 640px) { .benefits { grid-template-columns: 1fr; } }
    .benefit { display: flex; gap: 0.8rem; padding: 1rem; background: var(--card); border: 1px solid var(--border); border-radius: 8px; }
    .benefit .icon { font-size: 1.3rem; flex-shrink: 0; }
    .benefit h4 { font-size: 0.9rem; color: #fff; margin-bottom: 0.2rem; }
    .benefit p { font-size: 0.8rem; color: var(--muted); }

    /* Already affiliate banner */
    .login-banner { text-align: center; padding: 1rem; background: var(--surface); border: 1px solid var(--border); border-radius: 8px; margin-bottom: 2rem; font-size: 0.85rem; }
  </style>
</head>
<body>
  ${topbar}

  <div class="container">
    <!-- Login banner for existing affiliates -->
    <div class="login-banner">
      Already an affiliate? <a href="${workerUrl}${AFFILIATE_ROUTES.PORTAL}">Go to your portal →</a>
    </div>

    <!-- Hero -->
    <div class="hero">
      <span class="hero-badge">🎁 Affiliate Program</span>
      <h1>Refer. Earn. <em>Repeat.</em></h1>
      <p class="sub">Earn up to <strong>${(MAX_COMMISSION_RATE * 100).toFixed(0)}% recurring commission</strong> for every customer you refer to ${esc(brand.productName)}. No cap on earnings — the more you grow, the higher your rate.</p>
    </div>

    <!-- Commission Tiers -->
    <div class="tiers">${tierCardsHtml}
    </div>

    <!-- How It Works -->
    <h2 class="steps-heading">How It Works</h2>
    <p class="steps-sub">Three simple steps to start earning</p>
    <div class="steps">${stepsHtml}
    </div>

    <!-- Benefits -->
    <div class="benefits">${benefitsHtml}
    </div>

    <!-- Application Form -->
    <div class="form-card" id="apply-section">
      <h2>Apply to Join</h2>
      <p class="form-sub">We review every application personally. You'll hear back within ${AFFILIATE_REVIEW_HOURS} hours.</p>
      <form id="affiliate-form" onsubmit="submitApplication(event)">
        <div class="field">
          <label>Full Name <span class="required">*</span></label>
          <input type="text" id="f-name" required maxlength="100" placeholder="Jane Smith">
        </div>
        <div class="field">
          <label>Email <span class="required">*</span></label>
          <input type="email" id="f-email" required maxlength="200" placeholder="jane@example.com">
          <div class="hint">We'll send your approval and affiliate code here</div>
        </div>
        <div class="field">
          <label>Website / Social</label>
          <input type="url" id="f-website" maxlength="300" placeholder="https://yoursite.com">
        </div>
        <div class="field">
          <label>Your Audience</label>
          <textarea id="f-audience" maxlength="500" placeholder="e.g., I run an SEO newsletter with 5,000 subscribers…"></textarea>
          <div class="hint">Help us understand who you'll be sharing with</div>
        </div>
        <div class="field">
          <label>Promotion Plan</label>
          <textarea id="f-plan" maxlength="500" placeholder="e.g., I'll write a review post and include a link in my weekly newsletter…"></textarea>
        </div>
        <button type="submit" class="submit-btn" id="submit-btn">Submit Application</button>
      </form>
      <div id="form-msg"></div>
    </div>
  </div>

  <footer class="page-footer">
    ${esc(brand.productName)} · Affiliate Program · Questions? Reach out at ${esc(brand.supportEmail)}
  </footer>

  <script>
    const MARKETING_URL = '${esc(marketingUrl)}';
    const MARKETING_APPLY_PATH = '${MARKETING_API.APPLY}';

    async function submitApplication(e) {
      e.preventDefault();
      const btn = document.getElementById('submit-btn');
      const msg = document.getElementById('form-msg');
      btn.disabled = true;
      btn.textContent = 'Submitting…';
      msg.className = 'msg';
      msg.style.display = 'none';

      const payload = {
        name: document.getElementById('f-name').value.trim(),
        email: document.getElementById('f-email').value.trim(),
        website: document.getElementById('f-website').value.trim() || undefined,
        audience: document.getElementById('f-audience').value.trim() || undefined,
        promotionPlan: document.getElementById('f-plan').value.trim() || undefined,
      };

      try {
        const res = await fetch(MARKETING_URL + MARKETING_APPLY_PATH, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json();
        if (data.ok) {
          const d = data.data;
          msg.className = 'msg success';
          msg.innerHTML = '<strong>Application received!</strong><br>Your affiliate code is <code style="background:#1a1a36;padding:0.2rem 0.5rem;border-radius:4px;font-family:monospace;">' + escHtml(d.code) + '</code>.<br>We\\'ll review it within ${AFFILIATE_REVIEW_HOURS} hours and send your referral link to <strong>' + escHtml(payload.email) + '</strong>.';
          document.getElementById('affiliate-form').style.display = 'none';
        } else {
          msg.className = 'msg error';
          msg.textContent = data.error || 'Something went wrong. Please try again.';
          btn.disabled = false;
          btn.textContent = 'Submit Application';
        }
      } catch (err) {
        msg.className = 'msg error';
        msg.textContent = 'Network error — please check your connection and try again.';
        btn.disabled = false;
        btn.textContent = 'Submit Application';
      }
    }

    function escHtml(s) {
      const d = document.createElement('div');
      d.textContent = s;
      return d.innerHTML;
    }
  </script>
</body>
</html>`;

  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}

// ══════════════════════════════════════════════════════════════════
// PORTAL PAGE — GET /affiliate/portal
// ══════════════════════════════════════════════════════════════════

/**
 * Render the self-service affiliate portal.
 *
 * @param {Request}  request
 * @param {object}   env      — CF Worker env bindings
 * @param {object}   [tenant] — TenantContext (null for public visitors)
 * @returns {Response}
 */
export function renderAffiliatePortalPage(request, env, tenant = null) {
  const url = new URL(request.url);
  const workerUrl = url.origin;
  const brand = resolveBrand(env, tenant);
  const marketingUrl = resolveMarketingUrl(env);

  // Topbar — portal context (partially authenticated)
  const topbar = buildPageTopbar({
    brand,
    workerUrl,
    activePath: AFFILIATE_ROUTES.PORTAL,
    authenticated: false,
    items: ['cockpit', 'refer'],
  });

  // Serialize tiers to client-side JS from constants (single source of truth)
  const tiersJson = JSON.stringify(
    AFFILIATE_TIERS.map((t) => ({
      name: t.name,
      min: t.minConversions,
      rate: t.rate * 100,
    }))
  );

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Affiliate Portal — ${esc(brand.productName)}</title>
  <style>
    ${affiliateBaseCSS(brand)}

    /* Login Form */
    .login-card { background: var(--card); border: 1px solid var(--border); border-radius: var(--radius); padding: 2rem; max-width: 420px; margin: 4rem auto; text-align: center; }
    .login-card h2 { color: #fff; font-size: 1.3rem; margin-bottom: 0.5rem; }
    .login-card .sub { color: var(--muted); font-size: 0.85rem; margin-bottom: 1.5rem; }
    .login-card .field { text-align: left; margin-bottom: 1rem; }
    .login-card label { display: block; font-size: 0.82rem; font-weight: 600; margin-bottom: 0.3rem; }
    .login-card input { width: 100%; padding: 0.65rem 0.9rem; background: var(--bg); border: 1px solid var(--border); border-radius: 8px; color: var(--text); font-size: 0.9rem; font-family: inherit; outline: none; }
    .login-card input:focus { border-color: var(--accent); }
    .login-btn { width: 100%; padding: 0.7rem; background: var(--accent); color: #000; border: none; border-radius: 8px; font-size: 0.95rem; font-weight: 700; cursor: pointer; margin-top: 0.3rem; }
    .login-btn:hover { filter: brightness(1.1); }
    .login-btn:disabled { opacity: 0.5; cursor: not-allowed; }
    .login-card .err { color: var(--danger); font-size: 0.82rem; margin-top: 0.7rem; display: none; }
    .login-footer { font-size: 0.8rem; color: var(--muted); margin-top: 1rem; }

    /* Dashboard */
    .dashboard { display: none; }

    .kpi-row { display: grid; grid-template-columns: repeat(auto-fill, minmax(170px, 1fr)); gap: 1rem; margin-bottom: 1.5rem; }
    .kpi { background: var(--card); border: 1px solid var(--border); border-radius: var(--radius); padding: 1.1rem 1.2rem; position: relative; overflow: hidden; }
    .kpi::before { content: ''; position: absolute; top: 0; left: 0; width: 4px; height: 100%; }
    .kpi.green::before  { background: var(--accent); }
    .kpi.blue::before   { background: var(--accent2); }
    .kpi.orange::before { background: var(--warn); }
    .kpi.purple::before { background: var(--purple); }
    .kpi .label { font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.08em; color: var(--muted); margin-bottom: 0.3rem; }
    .kpi .value { font-size: 1.6rem; font-weight: 700; color: #fff; }
    .kpi .sub { font-size: 0.75rem; color: var(--muted); margin-top: 0.2rem; }

    .section { margin-bottom: 2rem; }
    .section h3 { font-size: 1rem; color: var(--accent2); margin-bottom: 1rem; font-weight: 600; }

    .card { background: var(--card); border: 1px solid var(--border); border-radius: var(--radius); padding: 1.3rem 1.4rem; margin-bottom: 1.5rem; }

    .ref-link-box { background: var(--bg); border: 1px solid var(--border); border-radius: 8px; padding: 0.7rem 1rem; display: flex; align-items: center; gap: 0.8rem; margin-bottom: 1rem; }
    .ref-link-box code { flex: 1; font-size: 0.85rem; color: var(--accent); word-break: break-all; }
    .ref-link-box button { padding: 0.4rem 0.8rem; background: var(--accent); color: #000; border: none; border-radius: 6px; font-size: 0.8rem; font-weight: 600; cursor: pointer; white-space: nowrap; }
    .ref-link-box button:hover { filter: brightness(1.1); }

    table { width: 100%; border-collapse: collapse; font-size: 0.82rem; }
    th { text-align: left; padding: 0.6rem 0.8rem; color: var(--muted); font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.06em; border-bottom: 1px solid var(--border); }
    td { padding: 0.55rem 0.8rem; border-bottom: 1px solid #1f1f3a; }

    .tier-bar { display: flex; align-items: center; gap: 1rem; padding: 1rem; background: var(--bg); border: 1px solid var(--border); border-radius: 8px; margin-bottom: 1rem; }
    .tier-name { font-size: 1.1rem; font-weight: 700; color: #fff; }
    .tier-rate { font-size: 0.85rem; color: var(--accent); }
    .tier-progress { flex: 1; }
    .tier-track { height: 6px; background: var(--border); border-radius: 3px; overflow: hidden; }
    .tier-fill { height: 100%; border-radius: 3px; background: linear-gradient(90deg, var(--accent), var(--accent2)); transition: width 0.5s; }
    .tier-next { font-size: 0.75rem; color: var(--muted); margin-top: 0.3rem; }

    .empty { text-align: center; padding: 1.5rem; color: var(--muted); font-size: 0.85rem; }
  </style>
</head>
<body>
  ${topbar}

  <!-- ═══ LOGIN ═══ -->
  <div id="login-section">
    <div class="login-card">
      <h2>🔐 Affiliate Portal</h2>
      <p class="sub">Enter your affiliate code and email to access your dashboard</p>
      <form onsubmit="doLogin(event)">
        <div class="field">
          <label>Affiliate Code</label>
          <input type="text" id="l-code" required placeholder="your-code-x4f2">
        </div>
        <div class="field">
          <label>Email</label>
          <input type="email" id="l-email" required placeholder="jane@example.com">
        </div>
        <button type="submit" class="login-btn" id="login-btn">Access Portal</button>
      </form>
      <div class="err" id="login-err"></div>
      <div class="login-footer">
        Don't have an affiliate code? <a href="${workerUrl}${AFFILIATE_ROUTES.APPLY}">Apply here →</a>
      </div>
    </div>
  </div>

  <!-- ═══ DASHBOARD ═══ -->
  <div class="dashboard container" id="dashboard">
    <div style="display:flex;align-items:center;gap:1rem;margin-bottom:1.5rem;">
      <h2 style="color:#fff;flex:1;">Welcome back, <span id="d-name"></span></h2>
      <button onclick="doLogout()" style="background:transparent;border:1px solid var(--border);color:var(--muted);border-radius:6px;padding:0.35rem 0.8rem;cursor:pointer;font-size:0.8rem;">Log Out</button>
    </div>

    <!-- Tier -->
    <div class="tier-bar">
      <div>
        <div class="tier-name" id="d-tier">—</div>
        <div class="tier-rate" id="d-rate">—</div>
      </div>
      <div class="tier-progress">
        <div class="tier-track"><div class="tier-fill" id="d-tier-fill" style="width:0%"></div></div>
        <div class="tier-next" id="d-tier-next"></div>
      </div>
    </div>

    <!-- KPIs -->
    <div class="kpi-row" id="d-kpis"></div>

    <!-- Referral Link -->
    <div class="card">
      <h3 style="margin-bottom:0.8rem;">Your Referral Link</h3>
      <div class="ref-link-box">
        <code id="d-ref-link">—</code>
        <button onclick="copyRefLink()">Copy</button>
      </div>
      <div style="font-size:0.78rem;color:var(--muted);">Share this link — anyone who signs up through it within ${AFFILIATE_COOKIE_DAYS} days earns you commission.</div>
    </div>

    <!-- Campaigns -->
    <div class="section" id="d-campaigns-section" style="display:none;">
      <h3>Your Campaigns</h3>
      <div class="card" id="d-campaigns"></div>
    </div>

    <!-- Recent Conversions -->
    <div class="section">
      <h3>Recent Conversions</h3>
      <div class="card" id="d-conversions"></div>
    </div>

    <!-- Payout History -->
    <div class="section">
      <h3>Payout History</h3>
      <div class="card" id="d-payouts"></div>
    </div>
  </div>

  <footer class="page-footer">
    ${esc(brand.productName)} · Affiliate Portal · <a href="${workerUrl}${AFFILIATE_ROUTES.APPLY}">Program Details</a>
  </footer>

  <script>
    const MARKETING_URL = '${esc(marketingUrl)}';
    const MARKETING_PORTAL_PATH = '${MARKETING_API.PORTAL}';
    const ORIGIN = '${workerUrl}';
    const REF_PATH = '${AFFILIATE_ROUTES.REF}';
    const TIERS = ${tiersJson};
    const COOKIE_DAYS = ${AFFILIATE_COOKIE_DAYS};

    let currentCode = '';
    let currentEmail = '';

    // Check stored session
    (function() {
      const saved = localStorage.getItem('aff_session');
      if (saved) {
        try {
          const { code, email } = JSON.parse(saved);
          if (code && email) {
            currentCode = code;
            currentEmail = email;
            loadPortal();
          }
        } catch {} /* silent: client-side localStorage parse failure */
      }
    })();

    async function doLogin(e) {
      e.preventDefault();
      const btn = document.getElementById('login-btn');
      const err = document.getElementById('login-err');
      btn.disabled = true;
      btn.textContent = 'Loading…';
      err.style.display = 'none';

      currentCode = document.getElementById('l-code').value.trim();
      currentEmail = document.getElementById('l-email').value.trim();

      try {
        const res = await fetch(MARKETING_URL + MARKETING_PORTAL_PATH + '?code=' + encodeURIComponent(currentCode) + '&email=' + encodeURIComponent(currentEmail));
        const data = await res.json();
        if (data.ok) {
          localStorage.setItem('aff_session', JSON.stringify({ code: currentCode, email: currentEmail }));
          loadPortal(data.data);
        } else {
          err.textContent = data.error || 'Invalid code or email. Please check and try again.';
          err.style.display = 'block';
          btn.disabled = false;
          btn.textContent = 'Access Portal';
        }
      } catch (ex) {
        err.textContent = 'Network error — please try again.';
        err.style.display = 'block';
        btn.disabled = false;
        btn.textContent = 'Access Portal';
      }
    }

    function doLogout() {
      localStorage.removeItem('aff_session');
      location.reload();
    }

    async function loadPortal(data) {
      document.getElementById('login-section').style.display = 'none';
      document.getElementById('dashboard').style.display = 'block';

      if (!data) {
        // Fetch fresh
        try {
          const res = await fetch(MARKETING_URL + MARKETING_PORTAL_PATH + '?code=' + encodeURIComponent(currentCode) + '&email=' + encodeURIComponent(currentEmail));
          const json = await res.json();
          if (!json.ok) { doLogout(); return; }
          data = json.data;
        } catch { doLogout(); return; }
      }

      renderPortal(data);
    }

    function renderPortal(d) {
      document.getElementById('d-name').textContent = d.label || d.code;

      // Tier
      const tier = TIERS.find(t => t.name === d.tier) || TIERS[0];
      const nextTier = TIERS[TIERS.indexOf(tier) + 1];
      document.getElementById('d-tier').textContent = tier.name + ' Tier';
      document.getElementById('d-rate').textContent = (d.commissionRate * 100).toFixed(0) + '% commission';

      if (nextTier) {
        const progress = Math.min(100, (d.totalConversions / nextTier.min) * 100);
        document.getElementById('d-tier-fill').style.width = progress + '%';
        document.getElementById('d-tier-next').textContent = d.totalConversions + ' / ' + nextTier.min + ' conversions to ' + nextTier.name;
      } else {
        document.getElementById('d-tier-fill').style.width = '100%';
        document.getElementById('d-tier-next').textContent = 'Maximum tier reached! 🎉';
      }

      // KPIs
      const kpis = [
        { label: 'Total Clicks', value: fmt(d.totalClicks), color: 'blue' },
        { label: 'Conversions', value: fmt(d.totalConversions), color: 'green' },
        { label: 'Total Earned', value: fmtCents(d.totalEarnedCents), color: 'green', sub: 'Lifetime' },
        { label: 'Unpaid Balance', value: fmtCents(d.unpaidEarningsCents), color: 'orange', sub: 'Pending payout' },
      ];
      document.getElementById('d-kpis').innerHTML = kpis.map(k =>
        '<div class="kpi ' + k.color + '"><div class="label">' + k.label + '</div><div class="value">' + k.value + '</div>' + (k.sub ? '<div class="sub">' + k.sub + '</div>' : '') + '</div>'
      ).join('');

      // Ref link
      document.getElementById('d-ref-link').textContent = ORIGIN + REF_PATH + '/' + d.code;

      // Conversions
      const convEl = document.getElementById('d-conversions');
      if (!d.recentConversions || !d.recentConversions.length) {
        convEl.innerHTML = '<div class="empty">No conversions yet. Share your referral link to start earning!</div>';
      } else {
        convEl.innerHTML = '<table><thead><tr><th>Plan</th><th>Sale</th><th>Commission</th><th>Date</th></tr></thead><tbody>' +
          d.recentConversions.map(c =>
            '<tr><td>' + esc(c.plan) + '</td><td>' + fmtCents(c.amountCents) + '</td><td><strong>' + fmtCents(c.commissionCents) + '</strong></td><td>' + fmtDate(c.convertedAt) + '</td></tr>'
          ).join('') + '</tbody></table>';
      }

      // Payouts
      const payEl = document.getElementById('d-payouts');
      if (!d.payoutHistory || !d.payoutHistory.length) {
        payEl.innerHTML = '<div class="empty">No payouts yet. Earnings are paid out monthly.</div>';
      } else {
        payEl.innerHTML = '<table><thead><tr><th>Amount</th><th>Method</th><th>Reference</th><th>Date</th></tr></thead><tbody>' +
          d.payoutHistory.map(p =>
            '<tr><td><strong>' + fmtCents(p.amountCents) + '</strong></td><td>' + esc(p.method) + '</td><td>' + esc(p.reference) + '</td><td>' + fmtDate(p.createdAt) + '</td></tr>'
          ).join('') + '</tbody></table>';
      }
    }

    function fmt(n) { return (n || 0).toLocaleString(); }
    function fmtCents(c) { return '$' + ((c || 0) / 100).toFixed(2); }
    function fmtDate(s) {
      if (!s) return '—';
      try { return new Date(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }); } catch { return '—'; }
    }
    function esc(s) { const d = document.createElement('div'); d.textContent = s || ''; return d.innerHTML; }

    function copyRefLink() {
      const text = document.getElementById('d-ref-link').textContent;
      navigator.clipboard.writeText(text).then(() => {
        const btn = event.target;
        btn.textContent = 'Copied!';
        setTimeout(() => btn.textContent = 'Copy', 1500);
      });
    }
  </script>
</body>
</html>`;

  return new Response(html, {
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}
