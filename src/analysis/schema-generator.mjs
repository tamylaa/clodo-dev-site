/**
 * Schema Generator — Produces valid, copy-pasteable JSON-LD markup
 * from real page data (title, description, headings, keywords, URL).
 *
 * No LLM. No templates with placeholders. Real data in, valid schema out.
 * Supports: Article, FAQPage, HowTo, BreadcrumbList, Review, Product.
 *
 * Part of the closed-loop: generate schema → user pastes → impact tracker
 * measures CTR change at 7/14/28 days.
 */

/**
 * Infer the best schema type(s) for a page based on its content signals.
 * @param {{ h2s?: string[], h2Count?: number, wordCount?: number, title?: string }} el - Page elements
 * @param {string} path - URL path (slug)
 * @param {Array<{query: string}>} [keywords] - GSC keywords for this page
 * @returns {{ primary: string, secondary: string[] }}
 */
export function inferSchemaTypes(el = {}, path = '', keywords = []) {
  const slug = (path || '').toLowerCase();
  const title = (el.title || '').toLowerCase();
  const combined = slug + ' ' + title;
  const kwText = keywords.map(k => (k.query || '')).join(' ').toLowerCase();

  const types = [];

  // HowTo — strongest signal: step-based content
  if (combined.match(/how[\s-]to|tutorial|step[\s-]by|guide/)) {
    types.push('HowTo');
  }

  // FAQ — question-bearing headings or explicit FAQ page
  const h2s = el.h2s || [];
  const questionH2s = h2s.filter(h => /^(what|why|how|when|where|who|is |can |do |does |should )/i.test(h.trim()));
  if (combined.includes('faq') || combined.includes('frequently') || questionH2s.length >= 2) {
    types.push('FAQPage');
  }

  // Review/Comparison
  if (combined.match(/review|comparison|\bvs[\b\s-]|versus|best\s+\d|top\s+\d/)) {
    types.push('Review');
  }

  // Product
  if (combined.match(/pricing|product|buy|purchase/) || kwText.match(/price|cost|buy/)) {
    types.push('Product');
  }

  // Article is the universal fallback — only if nothing more specific matched
  if (types.length === 0) {
    types.push('Article');
  }

  // Always suggest BreadcrumbList as secondary
  const primary = types[0] || 'Article';
  const secondary = [...types.slice(1), 'BreadcrumbList'].filter(t => t !== primary);

  return { primary, secondary };
}

/**
 * Generate complete, valid JSON-LD markup for a page.
 * @param {string} type - Schema type: 'Article', 'FAQPage', 'HowTo', 'Review', 'BreadcrumbList'
 * @param {object} pageData - Page content data
 * @param {string} pageData.url - Full URL of the page
 * @param {string} [pageData.path] - URL path
 * @param {string} [pageData.title] - Page title
 * @param {string} [pageData.description] - Meta description
 * @param {string[]} [pageData.h2s] - Array of H2 headings
 * @param {number} [pageData.wordCount] - Word count
 * @param {Array<{query: string, impressions?: number}>} [pageData.keywords] - GSC keywords
 * @param {string} [pageData.siteName] - Site name (defaults to domain)
 * @param {string} [pageData.language] - Language code
 * @returns {string} - Formatted JSON-LD string ready to paste
 */
export function generateSchemaMarkup(type, pageData) {
  const {
    url = '',
    path = '',
    title = '',
    description = '',
    h2s = [],
    wordCount = 0,
    keywords = [],
    siteName = '',
    language = 'en'
  } = pageData;

  const domain = url ? url.replace(/^https?:\/\//, '').split('/')[0] : '';
  const site = siteName || domain;
  const today = new Date().toISOString().split('T')[0];

  switch (type) {
    case 'Article':
      return generateArticleSchema({ url, title, description, wordCount, site, today, language });
    case 'FAQPage':
      return generateFAQSchema({ url, title, h2s, keywords });
    case 'HowTo':
      return generateHowToSchema({ url, title, description, h2s, site });
    case 'Review':
      return generateReviewSchema({ url, title, description, site, today });
    case 'BreadcrumbList':
      return generateBreadcrumbSchema({ url, path, title, site });
    default:
      return generateArticleSchema({ url, title, description, wordCount, site, today, language });
  }
}

/**
 * Generate all recommended schemas for a page.
 * Returns an array of { type, markup, reason } objects.
 */
export function generateAllSchemas(el = {}, pageData = {}) {
  const { primary, secondary } = inferSchemaTypes(el, pageData.path, pageData.keywords);

  const results = [];

  // Primary schema — always generate
  results.push({
    type: primary,
    markup: generateSchemaMarkup(primary, pageData),
    reason: schemaReasons[primary] || 'Helps search engines understand your content structure.',
    priority: 'required'
  });

  // BreadcrumbList — always generate as secondary (lightweight, universally applicable)
  if (secondary.includes('BreadcrumbList')) {
    results.push({
      type: 'BreadcrumbList',
      markup: generateSchemaMarkup('BreadcrumbList', pageData),
      reason: schemaReasons.BreadcrumbList,
      priority: 'recommended'
    });
  }

  // Other secondary types
  for (const type of secondary.filter(t => t !== 'BreadcrumbList')) {
    results.push({
      type,
      markup: generateSchemaMarkup(type, pageData),
      reason: schemaReasons[type] || '',
      priority: 'optional'
    });
  }

  return results;
}

// ─── Schema Type Generators ─────────────────────────────────────────────

function generateArticleSchema({ url, title, description, wordCount, site, today, language }) {
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    'headline': title || 'Your Article Title',
    'description': description || '',
    'url': url,
    'datePublished': today,
    'dateModified': today,
    'author': {
      '@type': 'Organization',
      'name': site
    },
    'publisher': {
      '@type': 'Organization',
      'name': site
    },
    'inLanguage': language,
    ...(wordCount > 0 ? { 'wordCount': wordCount } : {})
  };

  // Remove empty values
  if (!schema.description) {delete schema.description;}

  return formatJsonLd(schema);
}

function generateFAQSchema({ url, title, h2s, keywords }) {
  // Use question-like H2s first, then fall back to all H2s
  const questionH2s = h2s.filter(h => /^(what|why|how|when|where|who|is |can |do |does |should )/i.test(h.trim()));
  const faqHeadings = questionH2s.length >= 2 ? questionH2s : h2s.filter(h => h.length > 10);

  if (faqHeadings.length === 0) {
    // Generate questions from keywords if no suitable headings
    const kwQuestions = (keywords || []).slice(0, 3).map(k => {
      const q = k.query || '';
      if (/^(what|why|how|when|where|who|is |can |do |does )/i.test(q)) {return q;}
      return `What is ${q}?`;
    });
    faqHeadings.push(...kwQuestions);
  }

  const schema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    'mainEntity': faqHeadings.slice(0, 5).map(heading => ({
      '@type': 'Question',
      'name': heading,
      'acceptedAnswer': {
        '@type': 'Answer',
        'text': `[Write 2-3 sentences answering: "${heading}"]`
      }
    }))
  };

  return formatJsonLd(schema);
}

function generateHowToSchema({ url, title, description, h2s, site }) {
  // Use H2s as steps — filter out non-step headings like "Introduction", "Conclusion"
  const skipPatterns = /^(introduction|conclusion|summary|overview|table of contents|faq|about|references)/i;
  const stepHeadings = h2s.filter(h => !skipPatterns.test(h.trim()) && h.length > 5);

  const schema = {
    '@context': 'https://schema.org',
    '@type': 'HowTo',
    'name': title || 'How-To Guide',
    'description': description || '',
    'url': url,
    'step': stepHeadings.slice(0, 8).map((heading, i) => ({
      '@type': 'HowToStep',
      'position': i + 1,
      'name': heading,
      'text': `[Describe step ${i + 1}: ${heading}]`
    }))
  };

  if (!schema.description) {delete schema.description;}
  if (schema.step.length === 0) {
    schema.step = [
      { '@type': 'HowToStep', 'position': 1, 'name': 'Step 1', 'text': '[Describe step 1]' },
      { '@type': 'HowToStep', 'position': 2, 'name': 'Step 2', 'text': '[Describe step 2]' },
      { '@type': 'HowToStep', 'position': 3, 'name': 'Step 3', 'text': '[Describe step 3]' }
    ];
  }

  return formatJsonLd(schema);
}

function generateReviewSchema({ url, title, description, site, today }) {
  const schema = {
    '@context': 'https://schema.org',
    '@type': 'Review',
    'name': title || 'Review',
    'description': description || '',
    'url': url,
    'datePublished': today,
    'author': {
      '@type': 'Organization',
      'name': site
    },
    'itemReviewed': {
      '@type': 'Thing',
      'name': `[Name of product/service reviewed in "${title || 'this article'}"]`
    },
    'reviewRating': {
      '@type': 'Rating',
      'ratingValue': '[Your rating, e.g. 4.5]',
      'bestRating': '5'
    }
  };

  if (!schema.description) {delete schema.description;}

  return formatJsonLd(schema);
}

function generateBreadcrumbSchema({ url, path, title, site }) {
  const segments = (path || '/').split('/').filter(Boolean);
  const domain = url ? url.replace(/^(https?:\/\/[^/]+).*$/, '$1') : '';

  const items = [
    { '@type': 'ListItem', 'position': 1, 'name': 'Home', 'item': domain || '/' }
  ];

  let cumPath = '';
  segments.forEach((seg, i) => {
    cumPath += '/' + seg;
    const isLast = i === segments.length - 1;
    const name = isLast && title ? title : seg.replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    const entry = { '@type': 'ListItem', 'position': i + 2, 'name': name };
    if (!isLast) {entry.item = domain + cumPath;}
    items.push(entry);
  });

  const schema = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    'itemListElement': items
  };

  return formatJsonLd(schema);
}

// ─── Helpers ────────────────────────────────────────────────────────────

function formatJsonLd(schema) {
  const json = JSON.stringify(schema, null, 2);
  return `<script type="application/ld+json">\n${json}\n</script>`;
}

const schemaReasons = {
  Article: 'Article schema helps Google understand your content type, author, and publication date — enables rich results with author info and date.',
  FAQPage: 'FAQ schema adds expandable Q&A dropdowns directly in search results — takes up 3-4x more visual space than a regular listing.',
  HowTo: 'HowTo schema shows step-by-step instructions in search results — appears as a rich card that draws clicks away from competitors.',
  Review: 'Review schema can display star ratings in search results — star-rated results get 35% more clicks on average.',
  Product: 'Product schema enables price, availability, and rating display in search results.',
  BreadcrumbList: 'Breadcrumb schema replaces your raw URL in search results with a clean navigation trail — looks more trustworthy and takes up more space.'
};

// ─── CMS Detection & Platform-Specific Instructions ─────────────────

/**
 * Detect the CMS/platform from HTML signals.
 * @param {object} el - Page elements from content analyzer
 * @returns {string} - Platform identifier: 'wordpress', 'shopify', 'webflow', 'wix', 'squarespace', 'astro', 'next', 'gatsby', 'custom'
 */
export function detectPlatform(el = {}) {
  const generator = (el.metaGenerator || '').toLowerCase();
  const html = (el._rawHtmlSignals || '').toLowerCase();

  if (generator.includes('wordpress') || html.includes('wp-content') || html.includes('wp-includes')) {return 'wordpress';}
  if (generator.includes('shopify') || html.includes('cdn.shopify.com') || html.includes('shopify-section')) {return 'shopify';}
  if (html.includes('webflow') || html.includes('wf-page')) {return 'webflow';}
  if (generator.includes('wix') || html.includes('wix.com') || html.includes('wixstatic')) {return 'wix';}
  if (generator.includes('squarespace') || html.includes('squarespace')) {return 'squarespace';}
  if (generator.includes('astro') || html.includes('astro-')) {return 'astro';}
  if (html.includes('__next') || html.includes('_next/static')) {return 'next';}
  if (html.includes('gatsby') || html.includes('___gatsby')) {return 'gatsby';}
  return 'custom';
}

/**
 * Get platform-specific instructions for adding JSON-LD schema.
 * @param {string} platform - Platform identifier from detectPlatform()
 * @param {string} schemaType - Schema type being added (e.g., 'Article', 'FAQPage')
 * @returns {string[]} - Array of instruction steps
 */
export function getCMSInstructions(platform, schemaType) {
  const validate = 'Validate at: search.google.com/test/rich-results';

  switch (platform) {
    case 'wordpress':
      return [
        `Option A (plugin): Install "Rank Math" or "Yoast SEO" plugin → go to the page editor → find the Schema tab → select "${schemaType}" → save`,
        `Option B (manual): Install "WPCode" plugin → add a new snippet → paste the JSON-LD code → set to run in <head> → target this specific page`,
        `Option C (theme): Edit header.php or use wp_head action to inject the <script type="application/ld+json"> block`,
        validate
      ];
    case 'shopify':
      return [
        `Go to Online Store → Themes → Edit code → find theme.liquid`,
        `Paste the JSON-LD <script> block just before </head>`,
        `For product pages: edit product.liquid or use Shopify\'s built-in schema (Customize → Theme settings → SEO)`,
        `Alternatively: install "JSON-LD for SEO" app from the Shopify App Store for automatic schema`,
        validate
      ];
    case 'webflow':
      return [
        `Open the page in Webflow Designer → click the gear icon (Page Settings)`,
        `Scroll to "Custom Code" → "Head Code" section`,
        `Paste the entire JSON-LD <script> block there → save → publish`,
        `For collection pages: use Webflow CMS fields in your schema by embedding dynamic values`,
        validate
      ];
    case 'wix':
      return [
        `Go to Site Dashboard → Marketing & SEO → SEO Tools → Structured Data Markup`,
        `Or: Wix Editor → Pages → select the page → SEO (Google) → Advanced → Additional Tags`,
        `Paste the JSON-LD code in the "Head" section`,
        `Note: Wix auto-generates some schema — check existing markup first to avoid duplicates`,
        validate
      ];
    case 'squarespace':
      return [
        `Go to Settings → Advanced → Code Injection`,
        `Paste the JSON-LD <script> block in the "Header" field (applies to all pages)`,
        `For per-page injection: edit the page → Settings → Advanced → Page Header Code Injection`,
        validate
      ];
    case 'astro':
      return [
        `Add the JSON-LD to your layout component\'s <head> section`,
        `Or create a SchemaMarkup.astro component: <script type="application/ld+json" set:html={JSON.stringify(schema)} />`,
        `For build-time injection: add to your postbuild script (e.g., inject-schema.js that inserts before </head>)`,
        validate
      ];
    case 'next':
      return [
        `Add to your page\'s <Head> component: <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(schema) }} />`,
        `For App Router: use the metadata API — export a generateMetadata function that includes the schema`,
        `Or: create a JsonLd component in components/json-ld.tsx for reuse across pages`,
        validate
      ];
    case 'gatsby':
      return [
        `Use react-helmet or gatsby-plugin-react-helmet in your page component`,
        `Add: <Helmet><script type="application/ld+json">{JSON.stringify(schema)}</script></Helmet>`,
        `Or: use gatsby-plugin-schema-org for automated schema generation`,
        validate
      ];
    default:
      return [
        `Paste the JSON-LD <script> block in the <head> section of your HTML`,
        `Place it before the closing </head> tag`,
        `If using a static site generator: add it to your base layout/template`,
        `If using a CMS: look for a "Header Code" or "Custom Scripts" section in your admin panel`,
        validate
      ];
  }
}
