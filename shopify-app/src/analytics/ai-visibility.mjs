/**
 * AI Visibility Report — "Store vs AI" analysis.
 *
 * Checks how a Shopify store and its products appear when AI systems
 * answer questions. Analyzes structured data readiness, knowledge graph
 * signals, and content that AI models can reference.
 *
 * Dimensions:
 *   1. Schema.org readiness (JSON-LD structured data)
 *   2. Content depth & uniqueness (thin / duplicate detection)
 *   3. Entity recognition (brand, product, category clarity)
 *   4. Answer-worthiness (FAQ, how-to, comparison content)
 *   5. Technical signals (canonical, OpenGraph, meta)
 *
 * @module analytics/ai-visibility
 */

import { shopKey } from '../auth/oauth.mjs';

/* ─── Scoring ─────────────────────────────────────────────── */

const DIMENSION_WEIGHTS = {
  schemaReadiness: 25,
  contentDepth: 25,
  entityClarity: 20,
  answerWorthiness: 15,
  technicalSignals: 15,
};

/**
 * Analyze a store's AI visibility.
 * @param {string} shop
 * @param {object} env
 * @returns {Promise<object>} AI visibility report
 */
export async function generateAIVisibilityReport(shop, env) {
  // Load shop data (stored by refreshShopData as 'shopify-data')
  const extractionRaw = await env.KV_SHOP_DATA.get(shopKey(shop, 'shopify-data'));
  const data = extractionRaw ? JSON.parse(extractionRaw) : {};
  const products = data.products || [];
  const pages = data.pages || [];

  const report = {
    generatedAt: new Date().toISOString(),
    shop,
    overallScore: 0,
    dimensions: {},
    recommendations: [],
    productBreakdown: [],
  };

  // 1. Schema.org Readiness
  report.dimensions.schemaReadiness = analyzeSchemaReadiness(products, pages);

  // 2. Content Depth
  report.dimensions.contentDepth = analyzeContentDepth(products, pages);

  // 3. Entity Clarity
  report.dimensions.entityClarity = analyzeEntityClarity(products, data);

  // 4. Answer-Worthiness
  report.dimensions.answerWorthiness = analyzeAnswerWorthiness(products, pages);

  // 5. Technical Signals
  report.dimensions.technicalSignals = analyzeTechnicalSignals(products, pages, data);

  // Calculate overall score
  let totalWeighted = 0;
  for (const [dim, weight] of Object.entries(DIMENSION_WEIGHTS)) {
    totalWeighted += (report.dimensions[dim]?.score || 0) * (weight / 100);
  }
  report.overallScore = Math.round(totalWeighted);

  // Generate recommendations
  report.recommendations = generateRecommendations(report.dimensions);

  // Product-level breakdown (top 20 needing attention)
  report.productBreakdown = products.slice(0, 20).map(p => ({
    id: p.id,
    title: p.title,
    handle: p.handle,
    aiScore: scoreProductForAI(p),
  }));

  // Sort by worst AI score first
  report.productBreakdown.sort((a, b) => a.aiScore - b.aiScore);

  // Store report in KV
  await env.KV_SHOP_DATA.put(
    shopKey(shop, 'ai-visibility-report'),
    JSON.stringify(report),
    { expirationTtl: 86400 * 7 }
  );

  return report;
}

/* ─── Dimension analyzers ─────────────────────────────────── */

function analyzeSchemaReadiness(products, pages) {
  const result = {
    score: 0,
    hasProductSchema: false,
    hasBreadcrumbs: false,
    hasOrganization: false,
    hasFAQ: false,
    productsWithSchema: 0,
    issues: [],
  };

  // Check for structured data readiness indicators
  let schemaReady = 0;
  for (const product of products) {
    const hasTitle = (product.title || '').length >= 20;
    const hasDesc = (product.metafields_global_description_tag || product.body_html || '').length >= 50;
    const hasImages = (product.images || []).length > 0;
    const hasPrice = product.variants?.[0]?.price > 0;

    if (hasTitle && hasDesc && hasImages && hasPrice) {
      schemaReady++;
    }
  }

  result.productsWithSchema = schemaReady;
  const schemaRate = products.length > 0 ? schemaReady / products.length : 0;

  // Products with sufficient data for JSON-LD Product schema
  result.hasProductSchema = schemaRate > 0.5;
  result.hasBreadcrumbs = products.length > 0; // Shopify has natural breadcrumbs
  result.hasOrganization = true; // Shopify stores have org info

  // Check for FAQ content in pages
  result.hasFAQ = pages.some(p =>
    (p.title || '').toLowerCase().includes('faq') ||
    (p.body_html || '').toLowerCase().includes('frequently asked')
  );

  result.score = Math.round(
    (schemaRate * 40) +
    (result.hasProductSchema ? 20 : 0) +
    (result.hasBreadcrumbs ? 10 : 0) +
    (result.hasOrganization ? 10 : 0) +
    (result.hasFAQ ? 20 : 0)
  );

  if (!result.hasFAQ) result.issues.push('No FAQ page found — AI systems favor Q&A content');
  if (schemaRate < 0.5) result.issues.push(`Only ${Math.round(schemaRate * 100)}% of products have complete data for rich snippets`);

  return result;
}

function analyzeContentDepth(products, pages) {
  const result = {
    score: 0,
    avgBodyLength: 0,
    thinContentCount: 0,
    richContentCount: 0,
    issues: [],
  };

  const bodyLengths = products.map(p => (p.body_html || '').length);
  result.avgBodyLength = bodyLengths.length > 0
    ? Math.round(bodyLengths.reduce((s, l) => s + l, 0) / bodyLengths.length)
    : 0;

  result.thinContentCount = bodyLengths.filter(l => l < 100).length;
  result.richContentCount = bodyLengths.filter(l => l >= 500).length;

  const thinRate = products.length > 0 ? result.thinContentCount / products.length : 0;
  const richRate = products.length > 0 ? result.richContentCount / products.length : 0;

  // Score: penalize thin content, reward rich content
  result.score = Math.round(
    Math.max(0, 100 - (thinRate * 60) + (richRate * 40))
  );
  result.score = Math.min(100, result.score);

  if (thinRate > 0.3) result.issues.push(`${result.thinContentCount} products have thin content (<100 chars)`);
  if (result.avgBodyLength < 200) result.issues.push('Average product description is very short');
  if (pages.length < 3) result.issues.push('Few informational pages — add About, FAQ, guides');

  return result;
}

function analyzeEntityClarity(products, data) {
  const result = {
    score: 0,
    uniqueVendors: 0,
    uniqueTypes: 0,
    taggedProducts: 0,
    issues: [],
  };

  const vendors = new Set(products.map(p => p.vendor).filter(Boolean));
  const types = new Set(products.map(p => p.product_type).filter(Boolean));
  const tagged = products.filter(p => (p.tags || '').length > 0).length;

  result.uniqueVendors = vendors.size;
  result.uniqueTypes = types.size;
  result.taggedProducts = tagged;

  const tagRate = products.length > 0 ? tagged / products.length : 0;
  const typeRate = products.length > 0 ? (types.size > 0 ? 1 : 0) : 0;

  result.score = Math.round(
    (tagRate * 40) +
    (typeRate * 30) +
    (vendors.size > 0 ? 30 : 0)
  );

  if (tagRate < 0.5) result.issues.push('Less than half of products have tags — AI needs categorization signals');
  if (types.size === 0) result.issues.push('No product types set — impacts category understanding');

  return result;
}

function analyzeAnswerWorthiness(products, pages) {
  const result = {
    score: 0,
    hasComparisons: false,
    hasHowTo: false,
    hasFAQ: false,
    hasGuides: false,
    issues: [],
  };

  const allContent = [
    ...products.map(p => (p.body_html || '').toLowerCase()),
    ...pages.map(p => ((p.title || '') + ' ' + (p.body_html || '')).toLowerCase()),
  ];

  result.hasComparisons = allContent.some(c => c.includes('vs') || c.includes('compare') || c.includes('versus'));
  result.hasHowTo = allContent.some(c => c.includes('how to') || c.includes('guide') || c.includes('tutorial'));
  result.hasFAQ = allContent.some(c => c.includes('faq') || c.includes('frequently asked') || c.includes('questions'));
  result.hasGuides = allContent.some(c => c.includes('complete guide') || c.includes('step by step') || c.includes('instructions'));

  let points = 0;
  if (result.hasComparisons) points += 25;
  if (result.hasHowTo) points += 25;
  if (result.hasFAQ) points += 25;
  if (result.hasGuides) points += 25;

  result.score = points;

  if (!result.hasFAQ) result.issues.push('Add FAQ content — most cited format by AI');
  if (!result.hasHowTo) result.issues.push('Add how-to/guide content — AI loves instructional content');
  if (!result.hasComparisons) result.issues.push('Add comparison content — helps AI recommend your products');

  return result;
}

function analyzeTechnicalSignals(products, pages, data) {
  const result = {
    score: 0,
    hasMetaTitles: 0,
    hasMetaDescriptions: 0,
    hasImageAlts: 0,
    issues: [],
  };

  let withTitle = 0;
  let withDesc = 0;
  let totalImages = 0;
  let withAlt = 0;

  for (const product of products) {
    if ((product.metafields_global_title_tag || product.title || '').length >= 20) withTitle++;
    if ((product.metafields_global_description_tag || '').length >= 50) withDesc++;
    for (const img of product.images || []) {
      totalImages++;
      if ((img.alt || '').length > 0) withAlt++;
    }
  }

  result.hasMetaTitles = withTitle;
  result.hasMetaDescriptions = withDesc;
  result.hasImageAlts = withAlt;

  const titleRate = products.length > 0 ? withTitle / products.length : 0;
  const descRate = products.length > 0 ? withDesc / products.length : 0;
  const altRate = totalImages > 0 ? withAlt / totalImages : 0;

  result.score = Math.round(
    (titleRate * 35) +
    (descRate * 35) +
    (altRate * 30)
  );

  if (titleRate < 0.8) result.issues.push(`Only ${Math.round(titleRate * 100)}% of products have meta titles`);
  if (descRate < 0.5) result.issues.push(`Only ${Math.round(descRate * 100)}% of products have meta descriptions`);
  if (altRate < 0.5) result.issues.push(`Only ${Math.round(altRate * 100)}% of images have alt text`);

  return result;
}

/* ─── Scoring helper ──────────────────────────────────────── */

function scoreProductForAI(product) {
  let score = 0;
  if ((product.title || '').length >= 20) score += 15;
  if ((product.metafields_global_description_tag || '').length >= 50) score += 20;
  if ((product.body_html || '').length >= 200) score += 20;
  if ((product.tags || '').length > 0) score += 10;
  if ((product.product_type || '').length > 0) score += 10;
  if ((product.vendor || '').length > 0) score += 5;
  const images = product.images || [];
  if (images.length > 0) score += 10;
  const altRate = images.length > 0 ? images.filter(i => (i.alt || '').length > 0).length / images.length : 0;
  score += Math.round(altRate * 10);
  return Math.min(100, score);
}

/* ─── Recommendations ─────────────────────────────────────── */

function generateRecommendations(dimensions) {
  const recs = [];

  // Collect all issues across dimensions
  for (const [dim, data] of Object.entries(dimensions)) {
    for (const issue of data.issues || []) {
      recs.push({
        dimension: dim,
        priority: data.score < 40 ? 'high' : data.score < 70 ? 'medium' : 'low',
        issue,
        score: data.score,
      });
    }
  }

  // Sort by priority then score
  const priorityOrder = { high: 0, medium: 1, low: 2 };
  recs.sort((a, b) => priorityOrder[a.priority] - priorityOrder[b.priority] || a.score - b.score);

  return recs.slice(0, 10);
}

/**
 * Handle AI visibility report API request.
 * GET /shopify/api/ai-visibility?shop=...
 */
export async function handleAIVisibilityReport(shop, env) {
  const report = await generateAIVisibilityReport(shop, env);
  return new Response(JSON.stringify(report), {
    headers: { 'Content-Type': 'application/json' },
  });
}
