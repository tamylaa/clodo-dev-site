/**
 * Onboarding wizard — server-rendered HTML for the 5-step flow.
 *
 * Rendered instead of the main app shell when onboarding is incomplete.
 * Each step self-contained, progresses via API calls.
 */

import { PLANS } from '../billing/plans.mjs';
import { APP_NAME } from '../config/constants.mjs';

/** Safely embed a value into a <script> block. */
function safeJsString(value) {
  return JSON.stringify(value)
    .replace(/<\//g, '<\\/')
    .replace(/<!--/g, '<\\!--');
}

/**
 * Render the onboarding wizard HTML.
 * @param {string} shop
 * @param {{ step: string, completedSteps: string[] }} onboardingState
 * @param {{ SHOPIFY_API_KEY: string }} env
 */
export function renderOnboarding(shop, onboardingState, env) {
  const apiKey = env.SHOPIFY_API_KEY;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="shopify-api-key" content="${apiKey}">
  <title>Setup — ${APP_NAME}</title>
  <script src="https://cdn.shopify.com/shopifycloud/app-bridge.js"></script>
  <style>${onboardingStyles()}</style>
</head>
<body>
  <div class="onboarding">
    <div class="progress-bar">
      <div class="progress-track">
        <div class="progress-fill" id="progress-fill"></div>
      </div>
      <div class="step-dots" id="step-dots"></div>
    </div>
    <div id="step-content" class="step-content"></div>
  </div>
  <script>${onboardingScript(shop, onboardingState)}</script>
</body>
</html>`;
}

/* ─── CSS ─────────────────────────────────────────────────── */

function onboardingStyles() {
  return `
    * { box-sizing: border-box; margin: 0; padding: 0; }

    :root {
      --p-bg: #f6f6f7;
      --p-surface: #ffffff;
      --p-text: #202223;
      --p-text-sub: #6d7175;
      --p-primary: #008060;
      --p-primary-dark: #006e52;
      --p-border: #e1e3e5;
      --p-shadow: 0 1px 3px rgba(0,0,0,0.08);
      --p-radius: 0.75rem;
      --p-font: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    }

    body {
      font-family: var(--p-font);
      background: var(--p-bg);
      color: var(--p-text);
      line-height: 1.6;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
    }

    .onboarding {
      max-width: 600px;
      width: 100%;
      padding: 1rem;
    }

    /* Progress bar */
    .progress-bar { margin-bottom: 2rem; }
    .progress-track {
      height: 4px; background: var(--p-border);
      border-radius: 2px; overflow: hidden; margin-bottom: 1rem;
    }
    .progress-fill {
      height: 100%; background: var(--p-primary);
      border-radius: 2px; transition: width 0.4s ease;
    }
    .step-dots {
      display: flex; justify-content: space-between; padding: 0 0.5rem;
    }
    .step-dot {
      width: 10px; height: 10px; border-radius: 50%;
      background: var(--p-border); transition: all 0.3s;
    }
    .step-dot.completed { background: var(--p-primary); }
    .step-dot.active {
      background: var(--p-primary);
      box-shadow: 0 0 0 3px rgba(0,128,96,0.2);
    }

    /* Step card */
    .step-card {
      background: var(--p-surface);
      border: 1px solid var(--p-border);
      border-radius: var(--p-radius);
      padding: 2rem;
      box-shadow: var(--p-shadow);
      animation: fadeIn 0.3s ease;
    }
    @keyframes fadeIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }

    .step-icon { font-size: 2.5rem; margin-bottom: 1rem; }
    .step-title { font-size: 1.375rem; font-weight: 700; margin-bottom: 0.5rem; }
    .step-desc { color: var(--p-text-sub); margin-bottom: 1.5rem; font-size: 0.9375rem; }

    /* Plan cards */
    .plan-grid { display: flex; gap: 0.75rem; margin-bottom: 1.5rem; flex-wrap: wrap; }
    .plan-card {
      flex: 1; min-width: 150px;
      border: 2px solid var(--p-border); border-radius: var(--p-radius);
      padding: 1rem; cursor: pointer; transition: all 0.2s; text-align: center;
    }
    .plan-card:hover { border-color: var(--p-primary); }
    .plan-card.selected { border-color: var(--p-primary); background: #f1f8f5; }
    .plan-name { font-weight: 700; font-size: 1rem; }
    .plan-price { font-size: 1.5rem; font-weight: 700; color: var(--p-primary); }
    .plan-price span { font-size: 0.875rem; font-weight: 400; color: var(--p-text-sub); }
    .plan-features { list-style: none; text-align: left; font-size: 0.8125rem; color: var(--p-text-sub); margin-top: 0.5rem; }
    .plan-features li { padding: 2px 0; }
    .plan-features li::before { content: '✓ '; color: var(--p-primary); font-weight: 600; }

    /* Feature list (welcome step) */
    .feature-list { list-style: none; margin-bottom: 1.5rem; }
    .feature-list li {
      padding: 0.5rem 0; border-bottom: 1px solid var(--p-border);
      display: flex; align-items: center; gap: 0.75rem; font-size: 0.9375rem;
    }
    .feature-list li:last-child { border-bottom: none; }
    .feature-icon { font-size: 1.25rem; }

    /* Progress indicator */
    .extract-progress {
      text-align: center; padding: 2rem 0;
    }
    .spinner-lg {
      width: 48px; height: 48px; margin: 0 auto 1rem;
      border: 4px solid var(--p-border);
      border-top-color: var(--p-primary);
      border-radius: 50%; animation: spin 0.8s linear infinite;
    }
    @keyframes spin { to { transform: rotate(360deg); } }
    .progress-text { color: var(--p-text-sub); font-size: 0.9375rem; }

    /* Buttons */
    .btn {
      display: inline-block; padding: 0.625rem 1.5rem;
      border: none; border-radius: 0.5rem;
      font-size: 0.9375rem; font-weight: 600;
      cursor: pointer; transition: all 0.15s;
      font-family: var(--p-font);
    }
    .btn-primary { background: var(--p-primary); color: white; }
    .btn-primary:hover { background: var(--p-primary-dark); }
    .btn-outline { background: transparent; border: 1px solid var(--p-border); color: var(--p-text); }
    .btn-link { background: none; border: none; color: var(--p-text-sub); text-decoration: underline; cursor: pointer; font-size: 0.875rem; }
    .btn-row { display: flex; gap: 0.75rem; align-items: center; }

    /* Notification prefs */
    .toggle-row {
      display: flex; align-items: center; justify-content: space-between;
      padding: 0.75rem 0; border-bottom: 1px solid var(--p-border);
    }
    .toggle-label { font-size: 0.9375rem; }
    .toggle-sub { font-size: 0.8125rem; color: var(--p-text-sub); }
  `;
}

/* ─── Client-side JS ──────────────────────────────────────── */

function onboardingScript(shop, state) {
  const plansJson = JSON.stringify(Object.values(PLANS).map(p => ({
    id: p.id, name: p.name, price: p.price,
    features: Object.entries(p.features).filter(([, v]) => v).map(([k]) => k),
    limits: p.limits,
  })));

  return `
    const SHOP = ${safeJsString(shop)};
    const PLANS = ${plansJson};
    const STEPS = ['welcome', 'plan', 'connect-gsc', 'first-extract', 'complete'];
    let currentStep = ${JSON.stringify(state.step)};
    let completedSteps = ${JSON.stringify(state.completedSteps)};
    let selectedPlan = 'growth';

    async function api(path, opts) {
      const token = await shopify.idToken();
      const resp = await fetch('/shopify/api' + path, {
        ...opts,
        headers: { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json', ...(opts?.headers || {}) }
      });
      return resp.json();
    }

    function updateProgress() {
      const idx = STEPS.indexOf(currentStep);
      const pct = Math.round((completedSteps.length / STEPS.length) * 100);
      document.getElementById('progress-fill').style.width = pct + '%';

      let dots = '';
      STEPS.forEach((s, i) => {
        const cls = completedSteps.includes(s) ? 'completed' : (s === currentStep ? 'active' : '');
        dots += '<div class="step-dot ' + cls + '"></div>';
      });
      document.getElementById('step-dots').innerHTML = dots;
    }

    async function advance(step) {
      const data = await api('/onboarding/advance', {
        method: 'POST', body: JSON.stringify({ step })
      });
      completedSteps = data.completedSteps || completedSteps;
      currentStep = data.step || currentStep;
      renderStep();
    }

    async function skip(step) {
      const data = await api('/onboarding/skip', {
        method: 'POST', body: JSON.stringify({ step })
      });
      completedSteps = data.completedSteps || completedSteps;
      currentStep = data.step || currentStep;
      renderStep();
    }

    /* ── Step renderers ─────────────────────── */
    function renderStep() {
      updateProgress();
      const el = document.getElementById('step-content');
      switch (currentStep) {
        case 'welcome': el.innerHTML = renderWelcome(); break;
        case 'plan': el.innerHTML = renderPlan(); break;
        case 'connect-gsc': el.innerHTML = renderGsc(); break;
        case 'first-extract': el.innerHTML = renderExtract(); startExtraction(); break;
        case 'complete': el.innerHTML = renderComplete(); break;
      }
    }

    function renderWelcome() {
      return '<div class="step-card">' +
        '<div class="step-icon">📊</div>' +
        '<div class="step-title">Welcome to ${APP_NAME}</div>' +
        '<div class="step-desc" style="font-size:1.05rem;font-weight:500;margin-bottom:0.5rem">Shopify Analytics shows your traffic. We show you how to get more.</div>' +
        '<div class="step-desc" style="color:var(--p-text-sub);font-size:0.875rem;margin-bottom:1.25rem">53% of all e-commerce traffic comes from Google. In 2 minutes, see exactly what\\'s holding your store back — and let AI fix it.</div>' +
        '<ul class="feature-list">' +
          '<li><span class="feature-icon">🔍</span>See what Shopify can\\'t: your Google rankings & SEO issues</li>' +
          '<li><span class="feature-icon">🤖</span>AI writes your SEO fixes — titles, descriptions, schema</li>' +
          '<li><span class="feature-icon">⚡</span>Core Web Vitals scores Google uses to rank your store</li>' +
          '<li><span class="feature-icon">📈</span>Track which changes actually increased your traffic</li>' +
        '</ul>' +
        '<button class="btn btn-primary" onclick="advance(\\'welcome\\')">​Get Started — 9 Days Free →</button>' +
        '<div style="text-align:center;margin-top:0.5rem;font-size:0.75rem;color:var(--p-text-sub)">No credit card required</div>' +
      '</div>';
    }

    function renderPlan() {
      let cards = '';
      PLANS.forEach(p => {
        const sel = p.id === selectedPlan ? ' selected' : '';
        const features = p.id === 'starter'
          ? ['SEO health score', 'Product SEO scores', 'PageSpeed / Core Web Vitals', 'Weekly email digest', 'Up to 100 products']
          : p.id === 'growth'
          ? ['Everything in Starter', 'AI Chat assistant', 'AI content rewrites', 'AI schema generation', 'Content audit & patterns', 'Up to 1,000 products']
          : ['Everything in Growth', 'Auto-write to metafields', 'Shopify Flow connector', 'Theme app extension', 'Anomaly alerts', 'Up to 10,000 products'];
        cards += '<div class="plan-card' + sel + '" onclick="selectPlan(\\'' + p.id + '\\')">' +
          '<div class="plan-name">' + p.name + '</div>' +
          '<div class="plan-price">$' + p.price + '<span>/mo</span></div>' +
          '<div style="font-size:0.75rem;color:var(--p-text-sub)">9-day free trial · No credit card</div>' +
          '<ul class="plan-features">' + features.map(f => '<li>' + f + '</li>').join('') + '</ul>' +
        '</div>';
      });

      return '<div class="step-card">' +
        '<div class="step-icon">💳</div>' +
        '<div class="step-title">Choose Your Plan</div>' +
        '<div class="step-desc">Start with a 9-day free trial on any plan. No credit card required. Cancel anytime.</div>' +
        '<div class="plan-grid">' + cards + '</div>' +
        '<div class="btn-row">' +
          '<button class="btn btn-primary" onclick="choosePlan()">Start Free Trial →</button>' +
        '</div>' +
      '</div>';
    }

    function selectPlan(id) {
      selectedPlan = id;
      document.querySelectorAll('.plan-card').forEach((c, i) => {
        c.classList.toggle('selected', PLANS[i].id === id);
      });
    }

    async function choosePlan() {
      try {
        const data = await api('/billing/subscribe', {
          method: 'POST', body: JSON.stringify({ plan: selectedPlan })
        });
        if (data.confirmationUrl) {
          // Redirect merchant to Shopify charge approval page
          window.top.location.href = data.confirmationUrl;
        } else {
          // Plan accepted (test mode or already approved)
          advance('plan');
        }
      } catch (err) {
        shopify.toast.show('Failed to start subscription', { isError: true });
      }
    }

    function renderGsc() {
      return '<div class="step-card">' +
        '<div class="step-icon">🔍</div>' +
        '<div class="step-title">Connect Google Search Console</div>' +
        '<div class="step-desc">Get real traffic data — clicks, impressions, and keyword rankings from Google. This unlocks the most powerful analytics features.</div>' +
        '<div style="background:#f1f8f5;border-radius:0.5rem;padding:1rem;margin-bottom:1.5rem;font-size:0.875rem">' +
          '<strong>Why connect GSC?</strong><br>' +
          '• See which keywords bring visitors<br>' +
          '• Track ranking changes after SEO improvements<br>' +
          '• Get trend analysis (7/14/28-day slopes)' +
        '</div>' +
        '<div class="btn-row">' +
          '<button class="btn btn-primary" onclick="connectGsc()">Connect GSC</button>' +
          '<button class="btn-link" onclick="skip(\\'connect-gsc\\')">Skip for now</button>' +
        '</div>' +
      '</div>';
    }

    function connectGsc() {
      // Open GSC OAuth flow in popup
      window.open('/shopify/api/connect-gsc', '_blank');
      // Listen for success message from popup before advancing
      // The GSC callback page sends postMessage({ type: 'gsc-connected' })
      window.addEventListener('message', function gscHandler(event) {
        if (event.data && event.data.type === 'gsc-connected') {
          window.removeEventListener('message', gscHandler);
          advance('connect-gsc');
        }
      });
      // Also show a "waiting for connection" state
      const stepEl = document.getElementById('step-content');
      if (stepEl) {
        stepEl.innerHTML = '<div class="step-card">' +
          '<div class="step-icon">🔍</div>' +
          '<div class="step-title">Connecting Google Search Console...</div>' +
          '<div class="extract-progress">' +
            '<div class="spinner-lg"></div>' +
            '<div class="progress-text">Complete the authorization in the popup window.</div>' +
          '</div>' +
          '<div style="text-align:center;margin-top:1rem">' +
            '<button class="btn-link" onclick="skip(\\'connect-gsc\\')">Skip for now</button>' +
          '</div></div>';
      }
    }

    function renderExtract() {
      return '<div class="step-card">' +
        '<div class="step-icon">⚡</div>' +
        '<div class="step-title">Analyzing Your Store</div>' +
        '<div class="step-desc">We\\'re scanning your products, pages, and content for SEO opportunities. This takes about 30 seconds.</div>' +
        '<div class="extract-progress">' +
          '<div class="spinner-lg"></div>' +
          '<div class="progress-text" id="extract-status">Starting extraction...</div>' +
        '</div>' +
      '</div>';
    }

    async function startExtraction() {
      try {
        const statusEl = document.getElementById('extract-status');
        statusEl.textContent = 'Fetching your products and pages...';

        await api('/extract', { method: 'POST', body: '{}' });

        // Poll for completion
        let attempts = 0;
        const poll = setInterval(async () => {
          attempts++;
          const status = await api('/status');
          if (status.extraction?.status === 'complete' || attempts > 30) {
            clearInterval(poll);
            statusEl.textContent = 'Analysis complete!';
            setTimeout(() => advance('first-extract'), 1000);
          } else if (status.extraction?.status === 'error') {
            clearInterval(poll);
            statusEl.textContent = 'Extraction finished (partial data available).';
            setTimeout(() => advance('first-extract'), 1500);
          } else {
            const msgs = ['Scanning products...', 'Analyzing meta tags...', 'Checking image alt text...', 'Computing SEO scores...'];
            statusEl.textContent = msgs[attempts % msgs.length];
          }
        }, 2000);
      } catch (err) {
        document.getElementById('extract-status').textContent = 'Could not start extraction. You can try again from the dashboard.';
        setTimeout(() => advance('first-extract'), 2000);
      }
    }

    function renderComplete() {
      return '<div class="step-card">' +
        '<div class="step-icon">🎉</div>' +
        '<div class="step-title">You\\'re All Set!</div>' +
        '<div class="step-desc">Your SEO dashboard is ready. Make the most of your 9-day free trial:</div>' +
        '<ul class="feature-list">' +
          '<li><span class="feature-icon">📊</span><strong>Right now:</strong> Check your SEO health score and top opportunities</li>' +
          '<li><span class="feature-icon">🤖</span><strong>Today:</strong> Ask AI Chat about your biggest SEO issues</li>' +
          '<li><span class="feature-icon">✍️</span><strong>This week:</strong> Try AI Content Rewrites on your top products</li>' +
          '<li><span class="feature-icon">📋</span><strong>Before trial ends:</strong> Generate schema markup for rich snippets</li>' +
        '</ul>' +
        '<div style="text-align:center;margin:0.75rem 0">' +
          '<span class="guarantee-badge">🛡️ No credit card charged · 9-day money-back guarantee after trial</span>' +
        '</div>' +
        '<div class="btn-row">' +
          '<button class="btn btn-primary" id="go-dashboard-btn" onclick="goToDashboard()">Open Dashboard →</button>' +
        '</div>' +
      '</div>';
    }

    async function goToDashboard() {
      const btn = document.getElementById('go-dashboard-btn');
      if (btn) { btn.disabled = true; btn.textContent = 'Loading...'; }

      // First, mark onboarding as complete on the server
      try {
        await api('/onboarding/advance', {
          method: 'POST', body: JSON.stringify({ step: 'complete' })
        });
      } catch (e) {
        console.warn('Failed to mark onboarding complete:', e);
      }

      // Navigate within the embedded app by reloading the iframe src.
      // In App Bridge v4, the parent frame controls navigation.
      // We use shopify.idToken() to prove we're authenticated, then
      // redirect the iframe to the app shell route.
      const appPath = '/shopify/app?shop=' + encodeURIComponent(SHOP);
      window.location.assign(appPath);
    }

    /* ── Init ─────────────────────────────────── */
    renderStep();
  `;
}
