/**
 * Outbound Capability Catalog
 *
 * A centralized, trigger-driven catalog of tool capabilities that the
 * cold-outreach pipeline can surface to each prospect — one capability
 * per email, tailored to their specific stack, topic, industry, or
 * audit findings. The email body uses `{{capabilityHook.headline}}` and
 * `{{capabilityHook.oneLiner}}` merge fields to educate the recipient
 * about a *single* relevant value prop beyond the audit findings.
 *
 * Design principles (system-engineering discipline):
 *   - Constants-only. No magic strings scattered in handler code.
 *   - i18n-friendly wording. Short, plain, white-label-safe. No product
 *     names hard-coded; copy refers to "our platform" or similar.
 *   - Deterministic selection. Given the same prospect payload, the
 *     picker always returns the same capability (reproducibility for
 *     A/B analysis and attribution reporting).
 *   - Priority-ordered triggers. Highest-specificity signals (tech
 *     migration, critical audit issues) beat generic ones (industry,
 *     low score).
 *   - Fail-safe. If nothing matches, a generic fallback hook is
 *     returned rather than an empty field.
 *
 * A capability definition:
 *   {
 *     id:        stable slug used in attribution keys and templates
 *     priority:  integer; higher wins when multiple triggers match
 *     match:     (prospect) => boolean — pure function, side-effect-free
 *     headline:  5-10 word hook  (becomes subject-line ingredient)
 *     oneLiner:  single sentence (becomes body merge field)
 *     cta:       optional short action word for button/link copy
 *   }
 *
 * @module src/outbound/capability-catalog
 */

/**
 * @typedef {Object} CapabilityHook
 * @property {string} id
 * @property {string} headline
 * @property {string} oneLiner
 * @property {string} [cta]
 */

/**
 * @typedef {Object} ProspectSignals
 * @property {number|null} [score]
 * @property {number|null} [auditScore]
 * @property {string|null} [auditGrade]
 * @property {number|null} [issueCount]
 * @property {number|null} [passCount]
 * @property {string[]}    [techStack]
 * @property {string[]}    [prevTechStack]
 * @property {string|null} [primaryTopic]
 * @property {string|null} [industry]
 * @property {Array<{type:string, hook:string, detail:string}>} [angles]
 * @property {number|null} [wordCount]
 * @property {Object}      [socialHandles]
 * @property {string|null} [employeeRange]
 */

const LOWER = (value) => (typeof value === 'string' ? value.toLowerCase() : '');

const hasTech = (prospect, keyword) => {
  const stack = Array.isArray(prospect?.techStack) ? prospect.techStack : [];
  const needle = LOWER(keyword);
  return stack.some((item) => LOWER(item).includes(needle));
};

const hasAngleType = (prospect, type) => {
  const angles = Array.isArray(prospect?.angles) ? prospect.angles : [];
  return angles.some((a) => a?.type === type);
};

const topicMatches = (prospect, terms) => {
  const topic = LOWER(prospect?.primaryTopic);
  if (!topic) return false;
  return terms.some((t) => topic.includes(LOWER(t)));
};

const industryMatches = (prospect, terms) => {
  const industry = LOWER(prospect?.industry);
  if (!industry) return false;
  return terms.some((t) => industry.includes(LOWER(t)));
};

/**
 * The catalog. Order within the array does not matter; `priority` resolves
 * ties. Keep all copy under ~180 chars for email safety and add ids that
 * are stable (do NOT rename — they are persisted for attribution).
 */
export const CAPABILITY_CATALOG = Object.freeze([
  // ───── Tier 1: Stack-specific triggers (highest priority) ─────
  {
    id: 'stack-shopify-revenue-attribution',
    priority: 100,
    match: (p) => hasTech(p, 'shopify'),
    headline: 'Tie every Shopify order back to the search query that sold it',
    oneLiner:
      'Our platform stitches Shopify checkout events to the original keyword, so you see which SEO terms actually drive revenue — not just traffic.',
    cta: 'See revenue attribution',
  },
  {
    id: 'stack-wordpress-core-web-vitals',
    priority: 95,
    match: (p) => hasTech(p, 'wordpress'),
    headline: 'WordPress sites lose 14% of traffic to Core Web Vitals — we auto-detect the top 3',
    oneLiner:
      'We pinpoint the exact plugins, themes, and render-blocking assets dragging your LCP above Google thresholds — with a one-click fix plan.',
    cta: 'Run a CWV scan',
  },
  {
    id: 'stack-webflow-schema',
    priority: 95,
    match: (p) => hasTech(p, 'webflow'),
    headline: 'Webflow hides structured data under the hood — we make it visible',
    oneLiner:
      'Webflow sites commonly publish without JSON-LD schema; our platform generates and validates it per-page so you qualify for rich results.',
  },
  {
    id: 'stack-nextjs-rendering-audit',
    priority: 90,
    match: (p) => hasTech(p, 'next.js') || hasTech(p, 'nextjs'),
    headline: 'Next.js apps sometimes render SEO metadata client-side only',
    oneLiner:
      'We crawl your site the way Googlebot does and flag any route where critical metadata loads after JavaScript — common on hybrid Next.js builds.',
  },
  {
    id: 'stack-react-spa-crawlability',
    priority: 85,
    match: (p) =>
      (hasTech(p, 'react') || hasTech(p, 'vue') || hasTech(p, 'angular')) &&
      !hasTech(p, 'next.js') &&
      !hasTech(p, 'nuxt'),
    headline: 'Single-page apps silently break 40% of crawler journeys',
    oneLiner:
      'We simulate headless-crawler behavior on SPA routes and report which pages Google actually indexes versus just sees a loading skeleton.',
  },
  {
    id: 'stack-hubspot-deal-attribution',
    priority: 85,
    match: (p) => hasTech(p, 'hubspot'),
    headline: 'Link every HubSpot deal back to its first organic search',
    oneLiner:
      'We stream qualified-lead events into your HubSpot timeline with the originating keyword and landing page, closing the loop on SEO ROI.',
  },
  {
    id: 'stack-salesforce-lead-source',
    priority: 85,
    match: (p) => hasTech(p, 'salesforce'),
    headline: 'Give Salesforce a real `LeadSource` value, not just "Web"',
    oneLiner:
      'We enrich new leads with the exact SERP query, rank position, and landing page that brought them in — no more "Unknown Web" source.',
  },
  {
    id: 'stack-wix-platform-lift',
    priority: 80,
    match: (p) => hasTech(p, 'wix'),
    headline: 'Get past the Wix SEO ceiling without leaving the platform',
    oneLiner:
      'We profile Wix-specific technical constraints (canonical tags, 301s, meta dynamics) and show exactly what can — and cannot — be fixed on-platform.',
  },
  {
    id: 'stack-squarespace-visibility',
    priority: 80,
    match: (p) => hasTech(p, 'squarespace'),
    headline: 'Squarespace sites typically leave 30% of schema opportunities on the table',
    oneLiner:
      'We show you the exact blocks where structured data is missing and provide copy-paste JSON-LD blocks tuned for Squarespace code injection.',
  },

  // ───── Tier 2: Audit-finding triggers ─────
  {
    id: 'audit-schema-rich-results',
    priority: 70,
    match: (p) => hasAngleType(p, 'missing_schema'),
    headline: 'Unlock rich snippets — reviews, FAQs, pricing right in Google',
    oneLiner:
      'We auto-generate the JSON-LD blocks your site is missing, so product, FAQ, and breadcrumb rich results can appear within a single crawl cycle.',
  },
  {
    id: 'audit-social-og-preview',
    priority: 65,
    match: (p) => hasAngleType(p, 'social_visibility'),
    headline: 'Make LinkedIn and X shares look like real branded previews',
    oneLiner:
      'We monitor Open Graph and Twitter Card coverage across every public page and alert you the moment a launch post ships without them.',
  },
  {
    id: 'audit-thin-content-gaps',
    priority: 65,
    match: (p) => hasAngleType(p, 'content_gaps') || hasAngleType(p, 'thin_content'),
    headline: 'Discover the exact topics competitors rank for and you don\u2019t',
    oneLiner:
      'Our topical-authority engine surfaces the keyword clusters your three closest competitors cover, so you know where to publish next — not guess.',
  },
  {
    id: 'audit-critical-issue-alerts',
    priority: 60,
    match: (p) => hasAngleType(p, 'critical_seo_issue') || (p?.issueCount ?? 0) >= 5,
    headline: 'Get paged the moment your homepage goes noindex',
    oneLiner:
      'We monitor every deploy for critical SEO regressions — noindex tags, broken canonicals, sudden robots.txt changes — and alert you in minutes.',
  },

  // ───── Tier 3: Topic / content triggers ─────
  {
    id: 'topic-ecommerce-product-visibility',
    priority: 55,
    match: (p) =>
      topicMatches(p, ['ecommerce', 'e-commerce', 'shop', 'store', 'retail']) ||
      industryMatches(p, ['retail', 'ecommerce']) ||
      hasTech(p, 'shopify') ||
      hasTech(p, 'bigcommerce') ||
      hasTech(p, 'magento'),
    headline: 'See which product pages are losing to Amazon and why',
    oneLiner:
      'We benchmark your PDPs against Amazon, Google Shopping, and top specialty retailers on schema, content depth, and review signals — weekly.',
  },
  {
    id: 'topic-saas-funnel-visibility',
    priority: 55,
    match: (p) =>
      topicMatches(p, ['saas', 'software', 'platform', 'api', 'developer']) ||
      industryMatches(p, ['software', 'saas', 'technology']),
    headline: 'Map every pricing-page visitor back to their first search query',
    oneLiner:
      'We trace the full SEO \u2192 pricing \u2192 signup funnel and show which landing pages convert demo-intent visitors at 3\u20134x your site average.',
  },
  {
    id: 'topic-agency-white-label-reporting',
    priority: 55,
    match: (p) =>
      topicMatches(p, ['agency', 'marketing agency', 'consulting']) ||
      industryMatches(p, ['marketing', 'agency', 'consulting']),
    headline: 'White-label visibility reports you can send clients weekly — automated',
    oneLiner:
      'Our platform runs on your domain, with your branding, and generates client-ready visibility reports every Monday without you lifting a finger.',
  },
  {
    id: 'topic-local-business-maps',
    priority: 50,
    match: (p) =>
      topicMatches(p, ['local', 'restaurant', 'clinic', 'dental', 'legal', 'law', 'real estate']),
    headline: 'Dominate the Map Pack in your city with zero manual citation work',
    oneLiner:
      'We audit NAP consistency across 40+ local directories and generate the schema + GBP signals search engines use to rank the Map Pack.',
  },
  {
    id: 'topic-media-publisher-discover',
    priority: 50,
    match: (p) =>
      topicMatches(p, ['news', 'media', 'publisher', 'blog', 'magazine']) ||
      industryMatches(p, ['media', 'publishing']),
    headline: 'Qualify for Google Discover traffic — most publishers don\u2019t',
    oneLiner:
      'We check every article against Discover\u2019s known eligibility signals (image resolution, freshness, E-E-A-T, schema) and tell you exactly what to fix.',
  },

  // ───── Tier 4: Score / growth framing ─────
  {
    id: 'growth-ai-answer-boxes',
    priority: 40,
    match: (p) => (p?.auditScore ?? 0) >= 60,
    headline: 'Get cited by ChatGPT and Perplexity, not just Google',
    oneLiner:
      'We track how often your site shows up in AI-answer citations and tune your content\u2019s structure, entity coverage, and quotability to keep climbing.',
  },
  {
    id: 'growth-ranking-trendlines',
    priority: 35,
    match: (p) => (p?.score ?? 0) >= 70,
    headline: 'See every ranking move, with the root cause attached',
    oneLiner:
      'Our trendline view correlates ranking swings with your deploys, competitor changes, and SERP-feature shifts — so you know *why*, not just *what*.',
  },
  {
    id: 'growth-sitemap-orphan-detection',
    priority: 30,
    match: () => true, // safety net: fires only if nothing else did
    headline: 'Find the pages Google can\u2019t reach — and the ones it shouldn\u2019t index',
    oneLiner:
      'We diff your sitemap, internal links, and live crawl to surface orphan pages, thin-content indexers, and crawl-budget waste in one view.',
  },
]);

/**
 * Fallback hook if the catalog is empty or nothing matched (should not
 * happen given the safety-net entry above, but kept for resilience).
 */
const FALLBACK_HOOK = Object.freeze({
  id: 'generic-visibility-platform',
  headline: 'Turn your SEO data into weekly decisions, not quarterly decks',
  oneLiner:
    'Our platform distills traffic, rankings, and technical signals into one priority list — what to fix this week and what it\u2019s worth.',
});

/**
 * Pick the single highest-priority capability hook for a prospect.
 *
 * Deterministic: same input → same output. No randomness. Use the returned
 * `id` as the A/B attribution key in downstream analytics.
 *
 * @param {ProspectSignals} prospect
 * @returns {CapabilityHook}
 */
export function pickCapabilityHook(prospect) {
  if (!prospect || typeof prospect !== 'object') {
    return { ...FALLBACK_HOOK };
  }

  let best = null;
  for (const entry of CAPABILITY_CATALOG) {
    try {
      if (!entry.match(prospect)) continue;
    } catch {
      continue; // defensive: a buggy matcher must not break the pipeline
    }
    if (!best || entry.priority > best.priority) {
      best = entry;
    }
  }

  if (!best) return { ...FALLBACK_HOOK };

  return {
    id: best.id,
    headline: best.headline,
    oneLiner: best.oneLiner,
    ...(best.cta ? { cta: best.cta } : {}),
  };
}

/**
 * Expose the full catalog count for observability endpoints.
 * @returns {number}
 */
export function getCapabilityCatalogSize() {
  return CAPABILITY_CATALOG.length;
}
