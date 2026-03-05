/**
 * Public landing page for shopify-seo.clodo.dev/landing
 *
 * SEO-optimized, conversion-focused page that communicates the app's
 * unique value proposition. Targets merchants searching for:
 * "shopify seo app", "shopify seo tool", "ai seo shopify"
 *
 * Design: Polaris-inspired, no framework. Fast. Mobile-first.
 */

import { APP_NAME, TRIAL_DAYS } from '../config/constants.mjs';
import { PLANS } from '../billing/plans.mjs';

/**
 * Render the public landing page HTML.
 * @param {string} appUrl – e.g. "https://shopify-seo.clodo.dev"
 * @returns {string} Full HTML document
 */
export function renderLandingPage(appUrl) {
  const shopifyAppStoreUrl = 'https://apps.shopify.com/shopifi-seo';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${APP_NAME} — See What Shopify Analytics Can't: Your Google Rankings, Speed Scores & AI Fixes</title>
  <meta name="description" content="Shopify shows your traffic. ${APP_NAME} shows you how to get more from Google. AI-powered SEO audit, content rewrites, schema markup & Core Web Vitals — all inside your Shopify admin. ${TRIAL_DAYS}-day free trial.">
  <meta name="keywords" content="shopify seo app, shopify seo tool, ai seo shopify, shopify google ranking, shopify page speed, shopify schema markup, shopify seo audit, shopify meta tags, shopify core web vitals">
  <link rel="canonical" href="${appUrl}/landing">

  <!-- Open Graph -->
  <meta property="og:title" content="${APP_NAME} — AI-Powered SEO for Shopify">
  <meta property="og:description" content="See what Shopify Analytics can't show: your Google rankings, page speed scores, SEO issues & AI fixes. ${TRIAL_DAYS}-day free trial.">
  <meta property="og:type" content="website">
  <meta property="og:url" content="${appUrl}/landing">

  <!-- Twitter -->
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${APP_NAME} — AI-Powered SEO for Shopify">
  <meta name="twitter:description" content="See what Shopify Analytics can't show you. AI audit, rewrites & schema — inside your Shopify admin.">

  <style>${landingStyles()}</style>
</head>
<body>

  <!-- ═══ Header ═══ -->
  <header class="header">
    <div class="container header-inner">
      <div class="logo">${APP_NAME}</div>
      <a href="https://apps.shopify.com/shopifi-seo" class="btn btn-primary btn-sm">Install Free</a>
    </div>
  </header>

  <!-- ═══ Hero ═══ -->
  <section class="hero">
    <div class="container">
      <p class="hero-eyebrow">🎯 Available on Shopify App Store | Shopify SEO, Solved</p>
      <h1 class="hero-title">Shopify shows your traffic.<br>We show you how to <em>get more</em> from Google.</h1>
      <p class="hero-sub"><strong>Install in 60 seconds. No setup. No credit card.</strong> Your Shopify dashboard says "1,200 sessions from search." But it can't tell you <strong>why that isn't 3,000</strong> — which products Google can't find, whether your pages load fast enough to rank, or how to write titles that actually get clicks. ${APP_NAME} fills that gap. AI-powered. Inside your admin.</p>
      <div class="hero-cta">
        <a href="https://apps.shopify.com/shopifi-seo" class="btn btn-primary btn-lg">Install from Shopify App Store</a>
        <a href="#features" class="btn btn-secondary btn-lg">Learn More</a>
        <span class="hero-note">Free ${TRIAL_DAYS}-day trial &middot; No credit card required &middot; 5-day money-back guarantee</span>
      </div>
    </div>
  </section>

  <!-- ═══ Problem / Solution ═══ -->
  <section class="section section-alt">
    <div class="container">
      <h2 class="section-title">53% of web traffic comes from organic search.<br>Are you capturing yours?</h2>
      <p class="section-sub">Shopify Analytics shows sessions and revenue. ${APP_NAME} shows you the <strong>invisible layer underneath</strong> — your actual Google rankings, the SEO issues holding you back, and AI-written fixes you can apply in one click.</p>

      <div class="grid-3">
        <div class="problem-card">
          <div class="problem-icon">🔍</div>
          <h3>Shopify Analytics</h3>
          <p class="text-muted">"You got 1,200 organic sessions"</p>
          <p class="text-small">No keywords. No rankings. No page-level breakdown. No idea what's working or broken.</p>
        </div>
        <div class="problem-card">
          <div class="problem-icon">⚠️</div>
          <h3>Other SEO Apps</h3>
          <p class="text-muted">"Your title tag is too short"</p>
          <p class="text-small">Basic metadata checks. No page crawling. No AI. No before/after tracking. Lists problems without fixing them.</p>
        </div>
        <div class="problem-card highlight-card">
          <div class="problem-icon">✅</div>
          <h3>${APP_NAME}</h3>
          <p class="text-muted">"Your 'handmade candles' product gained 3 positions this week. Here's the rewritten description that drove it."</p>
          <p class="text-small">Crawls your live pages like Google does. AI diagnoses issues and writes the fixes. Tracks which changes actually improved your rankings.</p>
        </div>
      </div>
    </div>
  </section>

  <!-- ═══ Feature Blocks ═══ -->
  <section class="section" id="features">
    <div class="container">
      <h2 class="section-title">Everything you need to rank higher on Google — built into Shopify</h2>

      <div class="feature-grid">

        <div class="feature-block">
          <div class="feature-badge">Core</div>
          <h3>SEO Health Score & Dashboard</h3>
          <p>One number that tells you how well-optimized your store is for Google. Letter-graded (A–F) with a breakdown of exactly what's pulling your score down. Track it over time and watch it improve as you fix issues.</p>
        </div>

        <div class="feature-block">
          <div class="feature-badge">Deep Analysis</div>
          <h3>Live Page Crawl Audit</h3>
          <p>Other apps check your admin fields. We actually <strong>render your live storefront pages</strong> — exactly like Googlebot does — and analyze 30+ ranking factors: H1 tags, content depth, schema markup, readability, internal links, Open Graph, image alt text, and more.</p>
        </div>

        <div class="feature-block">
          <div class="feature-badge">AI</div>
          <h3>AI SEO Assistant</h3>
          <p>Ask questions in plain English: "Why is my homepage SEO score low?" "Which products need the most work?" The AI knows your actual store data and gives specific, actionable advice — not generic tips from a blog post.</p>
        </div>

        <div class="feature-block">
          <div class="feature-badge">AI</div>
          <h3>One-Click Content Rewrites</h3>
          <p>Stop staring at a blank text field. AI generates improved product titles and meta descriptions with reasoning. See a clear before/after comparison, then approve or reject with one click. Better copy in seconds, not hours.</p>
        </div>

        <div class="feature-block">
          <div class="feature-badge">Technical</div>
          <h3>Core Web Vitals & PageSpeed</h3>
          <p>Google uses Core Web Vitals (LCP, CLS, INP) as ranking factors. Test your pages on both mobile and desktop, see exactly what's slow, and prioritize fixes by impact. Color-coded so you know what matters most.</p>
        </div>

        <div class="feature-block">
          <div class="feature-badge">Technical</div>
          <h3>JSON-LD Schema Generator</h3>
          <p>Structured data = rich snippets in Google (price, availability, reviews, stars). AI generates Product schema markup tailored to your items. Copy, paste into your theme, done. Rich results within days.</p>
        </div>

        <div class="feature-block">
          <div class="feature-badge">Tracking</div>
          <h3>Google Search Console Integration</h3>
          <p>Connect GSC in one click and see the data Shopify can't show: your actual keyword rankings, click-through rates, impressions, and position trends. Know exactly which search terms bring customers to your store.</p>
        </div>

        <div class="feature-block">
          <div class="feature-badge">Tracking</div>
          <h3>Improvement Records</h3>
          <p>Don't just get recommendations — track them. When you change a product description, we snapshot your rankings before and after, then show you whether it actually helped. <strong>The first SEO tool that measures its own advice.</strong></p>
        </div>

      </div>
    </div>
  </section>

  <!-- ═══ Coming Soon — Roadmap ═══ -->
  <section class="section section-alt">
    <div class="container">
      <h2 class="section-title">What's coming next</h2>
      <p class="section-sub">We're building the future of Shopify SEO — not more dashboard tabs, but <strong>autonomous agent behaviors</strong> that do the work for you.</p>

      <div class="roadmap-grid">
        <div class="roadmap-item">
          <div class="roadmap-badge soon">Coming Soon</div>
          <h4>Weekly SEO Digest Email</h4>
          <p>A summary of your store's visibility changes, delivered to your inbox every Monday. What moved up, what dropped, and one AI-recommended action — no dashboard visit required.</p>
        </div>
        <div class="roadmap-item">
          <div class="roadmap-badge soon">Coming Soon</div>
          <h4>"Your Store vs AI" Report</h4>
          <p>How does your store appear when someone asks ChatGPT or Perplexity about your product category? We'll show you — and tell you how to get cited in AI answers.</p>
        </div>
        <div class="roadmap-item">
          <div class="roadmap-badge soon">Coming Soon</div>
          <h4>Auto-Apply SEO Fixes</h4>
          <p>Theme app extension that injects AI-optimized meta titles, descriptions, and JSON-LD schema directly into your theme. The AI does the work; you just approve.</p>
        </div>
        <div class="roadmap-item">
          <div class="roadmap-badge planned">Planned</div>
          <h4>Shopify Flow Connector</h4>
          <p>Trigger automated actions when rankings drop: discount the product, boost in ads, send a Slack notification. Your SEO data, wired into your existing workflows.</p>
        </div>
        <div class="roadmap-item">
          <div class="roadmap-badge planned">Planned</div>
          <h4>New Product Launch Agent</h4>
          <p>Add a product → AI auto-generates meta description, suggests internal links, recommends keyword targets, tracks first-week indexing → reports results. Zero human work.</p>
        </div>
        <div class="roadmap-item">
          <div class="roadmap-badge planned">Planned</div>
          <h4>Revenue Attribution</h4>
          <p>Correlate Shopify sales data with organic traffic. See "This keyword drove $1,247 in revenue this month." Transform from an SEO tool into an ROI tool.</p>
        </div>
      </div>
    </div>
  </section>

  <!-- ═══ Social Proof / Differentiation ═══ -->
  <section class="section">
    <div class="container">
      <h2 class="section-title">Why merchants switch to ${APP_NAME}</h2>
      <div class="grid-3">
        <div class="diff-card">
          <div class="diff-number">30+</div>
          <p>SEO ranking factors analyzed on every page — not just title length</p>
        </div>
        <div class="diff-card">
          <div class="diff-number">60s</div>
          <p>Time to first insight after install — automatic analysis, zero config</p>
        </div>
        <div class="diff-card">
          <div class="diff-number">0</div>
          <p>Lines of code you need to write — AI generates schema, rewrites, and fixes</p>
        </div>
      </div>
    </div>
  </section>

  <!-- ═══ Pricing ═══ -->
  <section class="section section-alt" id="pricing">
    <div class="container">
      <h2 class="section-title">Simple, transparent pricing</h2>
      <p class="section-sub">All plans include a ${TRIAL_DAYS}-day free trial (no credit card) and a 5-day money-back guarantee.</p>

      <div class="pricing-grid">
        ${renderPricingCard('starter', shopifyAppStoreUrl)}
        ${renderPricingCard('growth', shopifyAppStoreUrl, true)}
        ${renderPricingCard('pro', shopifyAppStoreUrl)}
      </div>
    </div>
  </section>

  <!-- ═══ FAQ ═══ -->
  <section class="section">
    <div class="container faq-container">
      <h2 class="section-title">Frequently asked questions</h2>

      <div class="faq-item">
        <h4>I already have Shopify Analytics. Why do I need this?</h4>
        <p>Different jobs. Shopify Analytics shows you <em>what happened</em> — sessions, revenue, conversion rate. ${APP_NAME} shows you <em>how to get more traffic from Google</em> — keyword rankings, page speed scores, missing schema, content issues, and AI-written fixes. They're complementary.</p>
      </div>

      <div class="faq-item">
        <h4>How is this different from Booster SEO or Avada SEO?</h4>
        <p>Those apps check your admin metadata fields. ${APP_NAME} actually <strong>renders your live storefront pages</strong> — exactly like Google does — and analyzes content depth, heading structure, schema, readability, internal links, and more. Plus, our AI doesn't just list problems — it writes the fixes.</p>
      </div>

      <div class="faq-item">
        <h4>Will this slow down my store?</h4>
        <p>No. ${APP_NAME} runs entirely in the Shopify admin. It never injects code, scripts, or theme changes into your live storefront. Zero impact on your customers.</p>
      </div>

      <div class="faq-item">
        <h4>Do I need to know SEO?</h4>
        <p>No. The AI assistant answers plain-English questions about your store's SEO. Just ask "what should I fix first?" and follow the recommendations.</p>
      </div>

      <div class="faq-item">
        <h4>Does this work with Google Search Console?</h4>
        <p>Yes — connect GSC in one click during onboarding and ${APP_NAME} pulls in real keyword rankings, impressions, clicks, and position trends. It combines GSC data with page-level analysis to give you actionable recommendations.</p>
      </div>

      <div class="faq-item">
        <h4>What happens after the free trial?</h4>
        <p>Your chosen plan starts billing through Shopify — no credit card entry needed during trial. All plans include a <strong>5-day money-back guarantee</strong> on your first paid cycle.</p>
      </div>

      <div class="faq-item">
        <h4>Can my VA or SEO freelancer access this?</h4>
        <p>Yes. Share a read-only link to your SEO cockpit with anyone — they can see your data without needing Shopify admin access.</p>
      </div>
    </div>
  </section>

  <!-- ═══ Final CTA ═══ -->
  <section class="section section-cta">
    <div class="container" style="text-align:center">
      <h2 class="cta-title">Stop guessing. Start ranking.</h2>
      <p class="cta-sub">Install ${APP_NAME} and see what Shopify Analytics can't show you — in 60 seconds.</p>
      <a href="${shopifyAppStoreUrl}" class="btn btn-primary btn-lg">Install from Shopify App Store</a>
      <p class="hero-note" style="margin-top:0.75rem">Free ${TRIAL_DAYS}-day trial &middot; No credit card required &middot; 5-day money-back guarantee</p>
    </div>
  </section>

  <!-- ═══ Footer ═══ -->
  <footer class="footer">
    <div class="container footer-inner">
      <div class="footer-brand">${APP_NAME}</div>
      <div class="footer-links">
        <a href="${appUrl}/privacy">Privacy Policy</a>
        <a href="${appUrl}/terms">Terms of Service</a>
      </div>
      <div class="footer-copy">&copy; ${new Date().getFullYear()} Clodo. All rights reserved.</div>
    </div>
  </footer>

  <script>
    // Smooth scroll for anchor links
    document.querySelectorAll('a[href^="#"]').forEach(a => {
      a.addEventListener('click', e => {
        e.preventDefault();
        document.querySelector(a.getAttribute('href'))?.scrollIntoView({ behavior: 'smooth' });
      });
    });
  </script>
</body>
</html>`;
}

/* ─── Pricing card renderer ──────────────────────────────── */

function renderPricingCard(planId, installUrl, recommended = false) {
  const plan = PLANS[planId];
  if (!plan) return '';

  const features = {
    starter: [
      'SEO Health Score & Grade',
      'Product SEO Scores',
      'Basic Opportunities',
      'PageSpeed / Core Web Vitals (1/day)',
      'Change Log',
      'Up to 100 products',
    ],
    growth: [
      'Everything in Starter, plus:',
      'Deep Page Crawl SEO Audit',
      'AI SEO Assistant (Chat)',
      'AI Content Rewrites',
      'AI Schema Generation',
      'AI Recommendations',
      'Pattern Detection',
      'Improvement History',
      'PageSpeed (5/day)',
      'Up to 1,000 products',
    ],
    pro: [
      'Everything in Growth, plus:',
      'Impact Measurement',
      'Recommendation Lifecycle',
      'Anomaly Alerts',
      'Predictive Templates',
      'PageSpeed (20/day)',
      'Up to 10,000 products',
    ],
  };

  const cardClass = recommended ? 'pricing-card recommended' : 'pricing-card';
  const badge = recommended ? '<div class="recommended-badge">Most Popular</div>' : '';
  const btnClass = recommended ? 'btn btn-primary' : 'btn btn-outline';

  let html = `<div class="${cardClass}">`;
  html += badge;
  html += `<h3 class="plan-name">${plan.name}</h3>`;
  html += `<div class="plan-price"><span class="price-amount">$${plan.price}</span><span class="price-period">/month</span></div>`;
  html += `<p class="plan-trial">${TRIAL_DAYS}-day free trial</p>`;
  html += '<ul class="plan-features">';
  for (const feat of (features[planId] || [])) {
    html += `<li>${feat}</li>`;
  }
  html += '</ul>';
  html += `<a href="${installUrl}" class="${btnClass}" style="width:100%;text-align:center">Install from Shopify App Storepify App Store</a>`;
  html += '</div>';
  return html;
}

/* ─── Styles ─────────────────────────────────────────────── */

function landingStyles() {
  return `
    * { box-sizing: border-box; margin: 0; padding: 0; }

    :root {
      --color-bg: #ffffff;
      --color-bg-alt: #f8fafb;
      --color-text: #1a1a2e;
      --color-text-muted: #5f6980;
      --color-primary: #008060;
      --color-primary-dark: #006e52;
      --color-primary-light: #e6f5f0;
      --color-border: #e5e8eb;
      --color-accent: #ffd700;
      --font: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', sans-serif;
      --radius: 12px;
      --radius-sm: 8px;
      --shadow: 0 1px 3px rgba(0,0,0,0.06), 0 1px 2px rgba(0,0,0,0.04);
      --shadow-lg: 0 4px 16px rgba(0,0,0,0.08);
    }

    body {
      font-family: var(--font);
      color: var(--color-text);
      background: var(--color-bg);
      line-height: 1.6;
      -webkit-font-smoothing: antialiased;
    }

    .container {
      max-width: 1120px;
      margin: 0 auto;
      padding: 0 1.5rem;
    }

    /* ── Header ── */
    .header {
      position: sticky;
      top: 0;
      background: rgba(255,255,255,0.95);
      backdrop-filter: blur(8px);
      border-bottom: 1px solid var(--color-border);
      z-index: 100;
      padding: 0.75rem 0;
    }
    .header-inner {
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .logo {
      font-size: 1.25rem;
      font-weight: 800;
      color: var(--color-primary);
      letter-spacing: -0.02em;
    }

    /* ── Buttons ── */
    .btn {
      display: inline-block;
      padding: 0.75rem 1.5rem;
      border-radius: var(--radius-sm);
      font-size: 1rem;
      font-weight: 600;
      text-decoration: none;
      cursor: pointer;
      border: 2px solid transparent;
      transition: all 0.15s ease;
    }
    .btn-primary {
      background: var(--color-primary);
      color: #fff;
      border-color: var(--color-primary);
    }
    .btn-primary:hover {
      background: var(--color-primary-dark);
      border-color: var(--color-primary-dark);
    }
    .btn-outline {
      background: transparent;
      color: var(--color-primary);
      border-color: var(--color-primary);
    }
    .btn-outline:hover {
      background: var(--color-primary-light);
    }
    .btn-secondary {
      background: var(--color-bg-alt);
      color: var(--color-primary);
      border-color: var(--color-border);
    }
    .btn-secondary:hover {
      background: var(--color-border);
      border-color: var(--color-primary);
    }
    .btn-sm { padding: 0.5rem 1rem; font-size: 0.875rem; }
    .btn-lg { padding: 1rem 2.5rem; font-size: 1.125rem; }

    /* ── Hero ── */
    .hero {
      padding: 5rem 0 4rem;
      text-align: center;
    }
    .hero-eyebrow {
      text-transform: uppercase;
      letter-spacing: 0.12em;
      font-size: 0.8125rem;
      font-weight: 700;
      color: var(--color-primary);
      margin-bottom: 1rem;
    }
    .hero-title {
      font-size: clamp(2rem, 5vw, 3.25rem);
      font-weight: 800;
      line-height: 1.15;
      letter-spacing: -0.02em;
      margin-bottom: 1.5rem;
    }
    .hero-title em {
      font-style: normal;
      color: var(--color-primary);
    }
    .hero-sub {
      font-size: 1.125rem;
      color: var(--color-text-muted);
      max-width: 700px;
      margin: 0 auto 2rem;
      line-height: 1.7;
    }
    .hero-cta {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      align-items: center;
      gap: 1rem;
      margin-bottom: 1.25rem;
    }
    .hero-note {
      font-size: 0.8125rem;
      color: var(--color-text-muted);
      width: 100%;
    }

    /* ── Sections ── */
    .section {
      padding: 5rem 0;
    }
    .section-alt {
      background: var(--color-bg-alt);
    }
    .section-title {
      font-size: clamp(1.5rem, 3.5vw, 2.25rem);
      font-weight: 800;
      text-align: center;
      line-height: 1.2;
      letter-spacing: -0.01em;
      margin-bottom: 1rem;
    }
    .section-sub {
      font-size: 1.0625rem;
      color: var(--color-text-muted);
      text-align: center;
      max-width: 680px;
      margin: 0 auto 3rem;
      line-height: 1.6;
    }

    /* ── Grids ── */
    .grid-3 {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      gap: 1.5rem;
    }

    /* ── Problem/Solution Cards ── */
    .problem-card {
      background: var(--color-bg);
      border: 1px solid var(--color-border);
      border-radius: var(--radius);
      padding: 2rem 1.5rem;
      text-align: center;
    }
    .problem-card.highlight-card {
      border-color: var(--color-primary);
      box-shadow: 0 0 0 1px var(--color-primary), var(--shadow-lg);
    }
    .problem-icon {
      font-size: 2rem;
      margin-bottom: 0.75rem;
    }
    .problem-card h3 {
      font-size: 1.125rem;
      margin-bottom: 0.5rem;
    }
    .text-muted {
      color: var(--color-text-muted);
      font-size: 0.9375rem;
      font-style: italic;
      margin-bottom: 0.5rem;
    }
    .text-small {
      font-size: 0.875rem;
      color: var(--color-text-muted);
      line-height: 1.5;
    }

    /* ── Feature Grid ── */
    .feature-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
      gap: 1.5rem;
    }
    .feature-block {
      background: var(--color-bg-alt);
      border: 1px solid var(--color-border);
      border-radius: var(--radius);
      padding: 1.75rem;
    }
    .feature-block h3 {
      font-size: 1.0625rem;
      margin-bottom: 0.5rem;
    }
    .feature-block p {
      font-size: 0.9375rem;
      color: var(--color-text-muted);
      line-height: 1.55;
    }
    .feature-badge {
      display: inline-block;
      background: var(--color-primary-light);
      color: var(--color-primary);
      padding: 0.2rem 0.6rem;
      border-radius: 4px;
      font-size: 0.6875rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      margin-bottom: 0.75rem;
    }

    /* ── Roadmap ── */
    .roadmap-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
      gap: 1.25rem;
    }
    .roadmap-item {
      background: var(--color-bg);
      border: 1px solid var(--color-border);
      border-radius: var(--radius);
      padding: 1.5rem;
    }
    .roadmap-item h4 {
      font-size: 1rem;
      margin-bottom: 0.375rem;
    }
    .roadmap-item p {
      font-size: 0.875rem;
      color: var(--color-text-muted);
      line-height: 1.5;
    }
    .roadmap-badge {
      display: inline-block;
      padding: 0.15rem 0.5rem;
      border-radius: 4px;
      font-size: 0.6875rem;
      font-weight: 700;
      text-transform: uppercase;
      margin-bottom: 0.625rem;
    }
    .roadmap-badge.soon {
      background: #e6f5f0;
      color: #006e52;
    }
    .roadmap-badge.planned {
      background: #fef3c7;
      color: #92400e;
    }

    /* ── Diff cards ── */
    .diff-card {
      text-align: center;
      padding: 2rem 1rem;
    }
    .diff-number {
      font-size: 3rem;
      font-weight: 800;
      color: var(--color-primary);
      line-height: 1;
      margin-bottom: 0.5rem;
    }
    .diff-card p {
      font-size: 0.9375rem;
      color: var(--color-text-muted);
    }

    /* ── Pricing ── */
    .pricing-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
      gap: 1.5rem;
      max-width: 960px;
      margin: 0 auto;
    }
    .pricing-card {
      background: var(--color-bg);
      border: 1px solid var(--color-border);
      border-radius: var(--radius);
      padding: 2rem 1.5rem;
      display: flex;
      flex-direction: column;
      position: relative;
    }
    .pricing-card.recommended {
      border-color: var(--color-primary);
      box-shadow: 0 0 0 1px var(--color-primary), var(--shadow-lg);
    }
    .recommended-badge {
      position: absolute;
      top: -12px;
      left: 50%;
      transform: translateX(-50%);
      background: var(--color-primary);
      color: #fff;
      padding: 0.25rem 1rem;
      border-radius: 20px;
      font-size: 0.75rem;
      font-weight: 700;
    }
    .plan-name {
      font-size: 1.25rem;
      font-weight: 700;
      margin-bottom: 0.25rem;
    }
    .plan-price {
      margin-bottom: 0.25rem;
    }
    .price-amount {
      font-size: 2.5rem;
      font-weight: 800;
      color: var(--color-text);
    }
    .price-period {
      font-size: 1rem;
      color: var(--color-text-muted);
    }
    .plan-trial {
      font-size: 0.8125rem;
      color: var(--color-primary);
      font-weight: 600;
      margin-bottom: 1.5rem;
    }
    .plan-features {
      list-style: none;
      margin-bottom: 1.5rem;
      flex: 1;
    }
    .plan-features li {
      padding: 0.375rem 0;
      font-size: 0.875rem;
      color: var(--color-text-muted);
      display: flex;
      align-items: flex-start;
      gap: 0.5rem;
    }
    .plan-features li::before {
      content: '✓';
      color: var(--color-primary);
      font-weight: 700;
      flex-shrink: 0;
    }

    /* ── FAQ ── */
    .faq-container {
      max-width: 720px;
    }
    .faq-item {
      border-bottom: 1px solid var(--color-border);
      padding: 1.5rem 0;
    }
    .faq-item:last-child { border-bottom: none; }
    .faq-item h4 {
      font-size: 1.0625rem;
      margin-bottom: 0.5rem;
    }
    .faq-item p {
      font-size: 0.9375rem;
      color: var(--color-text-muted);
      line-height: 1.6;
    }

    /* ── CTA Section ── */
    .section-cta {
      background: linear-gradient(135deg, #006e52 0%, #008060 50%, #00a67c 100%);
      color: #fff;
      padding: 5rem 0;
    }
    .cta-title {
      font-size: clamp(1.75rem, 4vw, 2.5rem);
      font-weight: 800;
      margin-bottom: 0.75rem;
    }
    .cta-sub {
      font-size: 1.125rem;
      opacity: 0.9;
      margin-bottom: 2rem;
    }
    .section-cta .btn-primary {
      background: #fff;
      color: var(--color-primary-dark);
      border-color: #fff;
    }
    .section-cta .btn-primary:hover {
      background: #f0f0f0;
      border-color: #f0f0f0;
    }
    .section-cta .hero-note {
      color: rgba(255,255,255,0.8);
    }

    /* ── Footer ── */
    .footer {
      background: var(--color-text);
      color: rgba(255,255,255,0.7);
      padding: 2rem 0;
      font-size: 0.875rem;
    }
    .footer-inner {
      display: flex;
      justify-content: space-between;
      align-items: center;
      flex-wrap: wrap;
      gap: 1rem;
    }
    .footer-brand {
      font-weight: 700;
      color: #fff;
    }
    .footer-links {
      display: flex;
      gap: 1.5rem;
    }
    .footer-links a {
      color: rgba(255,255,255,0.7);
      text-decoration: none;
    }
    .footer-links a:hover { color: #fff; }

    /* ── Responsive ── */
    @media (max-width: 768px) {
      .hero { padding: 3rem 0 2.5rem; }
      .section { padding: 3rem 0; }
      .feature-grid, .roadmap-grid {
        grid-template-columns: 1fr;
      }
      .pricing-grid {
        grid-template-columns: 1fr;
        max-width: 400px;
      }
      .hero-cta {
        flex-direction: column;
        width: 100%;
      }
      .hero-cta .btn {
        width: 100%;
      }
      .footer-inner {
        flex-direction: column;
        text-align: center;
      }
    }
  `;
}
