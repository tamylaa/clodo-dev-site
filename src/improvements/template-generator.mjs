/**
 * Predictive Templates Generator
 *
 * Analyzes historical improvement records to generate per-page-type checklists
 * that tell store owners what to do BEFORE they publish, based on what actually
 * worked in THEIR store.
 *
 * Pro plan feature ($149/mo).
 *
 * Flow:
 *   loadImpactSummaries(env) → detectImprovementPatterns() → generateTemplates()
 *   → per-entity-type checklists with benchmarks from top-performing pages.
 *
 * Storage:
 *   KV key: `templates:{shop}` → { templates, generatedAt, nextUpdate }
 *   Updates weekly after new measurements.
 *
 * @module improvements/template-generator
 */

import { loadImpactSummaries, detectImprovementPatterns } from '../feedback/improvement-patterns.mjs';
import { TTL, TTL_MS } from '../config/ttl.mjs';

const MIN_RECORDS_FOR_TEMPLATES = 5;
const TEMPLATE_UPDATE_INTERVAL_MS = TTL_MS.ONE_WEEK;
const TEMPLATE_LOOKBACK_DAYS = 365;
const TEMPLATE_CACHE_TTL = TTL.ACTIONS; // 30 days

/** Default benchmarks when no store data is available. */
const DEFAULT_BENCHMARKS = Object.freeze({
  titleLength: 55,
  descriptionLength: 140,
  bodyWordCount: 300,
  imageCount: 3,
});

/* ─── Public API ──────────────────────────────────────────── */

/**
 * Generate predictive templates from a shop's improvement history.
 *
 * @param {object} env — Worker env with KV bindings
 * @param {object} options
 * @param {object} options.shopifyData — Current shop data (products, pages, collections)
 * @param {string} [options.shop] — Shop domain (for KV key)
 * @param {boolean} [options.force=false] — Regenerate even if cached templates are fresh
 * @returns {{ templates: Template[], stats: object, generatedAt: string } | null}
 */
export async function generateTemplates(env, options = {}) {
  const { shopifyData, shop, force = false } = options;

  // Check cache first (unless forced)
  if (shop && !force) {
    const cached = await loadCachedTemplates(env, shop);
    if (cached && Date.now() - new Date(cached.generatedAt).getTime() < TEMPLATE_UPDATE_INTERVAL_MS) {
      return cached;
    }
  }

  // Load improvement data
  const summaries = await loadImpactSummaries(env, { days: TEMPLATE_LOOKBACK_DAYS });
  if (!summaries || summaries.length < MIN_RECORDS_FOR_TEMPLATES) {
    return {
      templates: [],
      stats: {
        totalRecords: summaries?.length || 0,
        minimumRequired: MIN_RECORDS_FOR_TEMPLATES,
        ready: false,
      },
      generatedAt: new Date().toISOString(),
    };
  }

  // Detect patterns
  const patternsResult = detectImprovementPatterns(summaries);

  // Build benchmarks from shopify data
  const benchmarks = shopifyData ? computeBenchmarks(shopifyData) : null;

  // Generate templates per entity type
  const templates = buildTemplates(patternsResult, benchmarks, summaries);

  const result = {
    templates,
    stats: {
      totalRecords: summaries.length,
      patternsFound: patternsResult.patterns.length,
      topInsight: patternsResult.topInsight,
      ready: true,
      ...patternsResult.stats,
    },
    generatedAt: new Date().toISOString(),
  };

  // Cache the result
  if (shop && env.KV_SHOP_DATA) {
    await env.KV_SHOP_DATA.put(
      `templates:${shop}`,
      JSON.stringify(result),
      { expirationTtl: TEMPLATE_CACHE_TTL }
    );
  }

  return result;
}

/**
 * Evaluate a single page/product against the predictive template.
 * Returns a checklist with met/unmet items + evidence from store data.
 *
 * @param {object} template — A single template from generateTemplates()
 * @param {object} content — The page/product content to evaluate
 * @returns {{ score: number, items: ChecklistItem[], summary: string }}
 */
export function evaluateContent(template, content) {
  if (!template?.items?.length) {
    return { score: 0, items: [], summary: 'No template available.' };
  }

  const evaluated = template.items.map(item => {
    const met = evaluateChecklistItem(item, content);
    return { ...item, met, evidence: buildEvidence(item, content, met) };
  });

  const metCount = evaluated.filter(i => i.met).length;
  const score = Math.round((metCount / evaluated.length) * 100);

  const unmet = evaluated.filter(i => !i.met);
  const summary = unmet.length === 0
    ? 'All checklist items met. Content is well-optimized based on your store\'s data.'
    : `${unmet.length} of ${evaluated.length} items need attention: ${unmet.map(i => i.label).join(', ')}.`;

  return { score, items: evaluated, summary };
}

/**
 * Get the pre-publish checklist for a given entity type.
 *
 * @param {object} env
 * @param {string} shop
 * @param {string} entityType — 'product' | 'page' | 'collection' | 'blog_post'
 * @param {object} [content] — Optional current content to evaluate
 * @returns {{ template: Template | null, evaluation: object | null }}
 */
export async function getChecklist(env, shop, entityType, content = null) {
  const cached = await loadCachedTemplates(env, shop);
  if (!cached?.templates?.length) {
    return { template: null, evaluation: null };
  }

  const template = cached.templates.find(t => t.entityType === entityType);
  if (!template) {
    return { template: null, evaluation: null };
  }

  const evaluation = content ? evaluateContent(template, content) : null;
  return { template, evaluation };
}

/* ─── Benchmark computation ───────────────────────────────── */

/**
 * Compute benchmarks from top-performing shopify data.
 * "Top performing" = pages/products with the best SEO completeness indicators.
 */
function computeBenchmarks(shopifyData) {
  const benchmarks = {
    product: computeEntityBenchmarks(shopifyData.products || [], 'product'),
    page: computeEntityBenchmarks(shopifyData.pages || [], 'page'),
    collection: computeEntityBenchmarks(shopifyData.collections || [], 'collection'),
  };
  return benchmarks;
}

function computeEntityBenchmarks(items, entityType) {
  if (items.length === 0) {return null;}

  const scored = items.map(item => ({
    item,
    score: quickScore(item, entityType),
  }));

  scored.sort((a, b) => b.score - a.score);
  const topPerformers = scored.slice(0, Math.max(3, Math.ceil(items.length * 0.2)));

  // Compute benchmarks from top performers
  const titleLengths = topPerformers
    .map(p => (getBestTitle(p.item) || '').length)
    .filter(l => l > 0);

  const descLengths = topPerformers
    .map(p => (getBestDescription(p.item) || '').length)
    .filter(l => l > 0);

  const bodyWordCounts = topPerformers
    .map(p => countWords(p.item.body_html || p.item.content || ''))
    .filter(w => w > 0);

  const imageCounts = topPerformers
    .map(p => (p.item.images || []).length)
    .filter(c => c > 0);

  return {
    titleLength: median(titleLengths) || DEFAULT_BENCHMARKS.titleLength,
    descriptionLength: median(descLengths) || DEFAULT_BENCHMARKS.descriptionLength,
    bodyWordCount: median(bodyWordCounts) || DEFAULT_BENCHMARKS.bodyWordCount,
    imageCount: median(imageCounts) || DEFAULT_BENCHMARKS.imageCount,
    sampleSize: topPerformers.length,
    totalItems: items.length,
  };
}

/* ─── Template building ───────────────────────────────────── */

function buildTemplates(patternsResult, benchmarks, summaries) {
  const entityTypes = ['product', 'page', 'collection'];
  const templates = [];

  for (const entityType of entityTypes) {
    const entityBench = benchmarks?.[entityType];
    const entityPatterns = patternsResult.patterns.filter(
      p => !p.entityType || p.entityType === entityType
    );

    // Calculate entity-specific success insights from summaries
    const entitySummaries = summaries.filter(s => s.entityType === entityType);
    const positiveChanges = entitySummaries.filter(s => s.verdict === 'positive' || s.verdict === 'likely-positive');

    const template = {
      entityType,
      label: entityTypeLabel(entityType),
      items: buildChecklistItems(entityType, entityBench, entityPatterns, positiveChanges),
      insights: buildInsights(entityPatterns, positiveChanges),
      benchmarks: entityBench,
      confidence: calculateTemplateConfidence(entitySummaries),
      updatedAt: new Date().toISOString(),
    };

    // Only include if we have at least 2 checklist items
    if (template.items.length >= 2) {
      templates.push(template);
    }
  }

  return templates;
}

function buildChecklistItems(entityType, benchmarks, patterns, positiveChanges) {
  const items = [];

  // ── Standard SEO checklist items (always present) ──

  const titleLen = benchmarks?.titleLength || 55;
  items.push({
    id: 'seo-title',
    category: 'meta',
    label: 'SEO Title',
    description: `Add an SEO title between 50-60 characters. Your best ${entityTypeLabel(entityType)}s average ${titleLen} characters.`,
    check: 'titleLength',
    threshold: { min: 30, ideal: titleLen, max: 70 },
    priority: 'high',
    source: 'benchmark',
  });

  const descLen = benchmarks?.descriptionLength || 140;
  items.push({
    id: 'meta-description',
    category: 'meta',
    label: 'Meta Description',
    description: `Write a meta description of 120-160 characters. Your top performers average ${descLen} characters.`,
    check: 'descriptionLength',
    threshold: { min: 80, ideal: descLen, max: 170 },
    priority: 'high',
    source: 'benchmark',
  });

  const wordCount = benchmarks?.bodyWordCount || 300;
  items.push({
    id: 'content-length',
    category: 'content',
    label: 'Content Length',
    description: `Aim for ${wordCount}+ words. Your best-performing content averages ${wordCount} words.`,
    check: 'bodyWordCount',
    threshold: { min: Math.round(wordCount * 0.6) },
    priority: 'medium',
    source: 'benchmark',
  });

  // Image items (product-specific emphasis)
  if (entityType === 'product') {
    const imgCount = benchmarks?.imageCount || 3;
    items.push({
      id: 'image-count',
      category: 'media',
      label: 'Product Images',
      description: `Include at least ${imgCount} product images. Your top products have ${imgCount}+ images.`,
      check: 'imageCount',
      threshold: { min: Math.max(1, imgCount - 1) },
      priority: 'medium',
      source: 'benchmark',
    });
  }

  items.push({
    id: 'image-alt',
    category: 'media',
    label: 'Image Alt Text',
    description: 'Every image should have descriptive alt text for accessibility and SEO.',
    check: 'imageAltsComplete',
    threshold: null,
    priority: 'high',
    source: 'best-practice',
  });

  // ── Pattern-driven checklist items ──
  // Add items based on detected improvement patterns
  const titlePatterns = patterns.filter(p =>
    p.field === 'title' || p.type === 'modification-field' && p.field === 'title'
  );
  if (titlePatterns.length > 0 && titlePatterns[0].successRate > 60) {
    items.push({
      id: 'pattern-title',
      category: 'pattern',
      label: 'Title Optimization (Data-Driven)',
      description: `In your store, title changes have a ${Math.round(titlePatterns[0].successRate)}% success rate across ${titlePatterns[0].sampleSize} changes.`,
      check: 'titleOptimized',
      threshold: null,
      priority: 'high',
      source: 'pattern',
      patternData: {
        successRate: titlePatterns[0].successRate,
        sampleSize: titlePatterns[0].sampleSize,
        avgImpact: titlePatterns[0].avgImpact,
      },
    });
  }

  const contentPatterns = patterns.filter(p =>
    p.field === 'content' || p.field === 'body_html' ||
    (p.type === 'modification-field' && (p.field === 'content' || p.field === 'body_html'))
  );
  if (contentPatterns.length > 0 && contentPatterns[0].successRate > 60) {
    items.push({
      id: 'pattern-content',
      category: 'pattern',
      label: 'Content Optimization (Data-Driven)',
      description: `Content changes have a ${Math.round(contentPatterns[0].successRate)}% success rate in your store. Focus on comprehensive, keyword-rich descriptions.`,
      check: 'contentOptimized',
      threshold: null,
      priority: 'high',
      source: 'pattern',
      patternData: {
        successRate: contentPatterns[0].successRate,
        sampleSize: contentPatterns[0].sampleSize,
        avgImpact: contentPatterns[0].avgImpact,
      },
    });
  }

  // Schema markup (if applicable)
  if (entityType === 'product') {
    items.push({
      id: 'schema-markup',
      category: 'technical',
      label: 'Product Schema',
      description: 'Ensure Product structured data (JSON-LD) is present with price, availability, and reviews.',
      check: 'hasSchema',
      threshold: null,
      priority: 'medium',
      source: 'best-practice',
    });
  }

  // URL handle
  items.push({
    id: 'url-handle',
    category: 'technical',
    label: 'URL Handle',
    description: 'Use a descriptive, keyword-rich URL handle. Avoid auto-generated or numeric handles.',
    check: 'handleOptimized',
    threshold: { minLength: 3, maxLength: 80 },
    priority: 'low',
    source: 'best-practice',
  });

  return items;
}

function buildInsights(patterns, positiveChanges) {
  const insights = [];

  // Top patterns with high confidence
  const topPatterns = patterns
    .filter(p => p.confidence >= 0.5 && p.successRate >= 50)
    .sort((a, b) => b.confidence - a.confidence)
    .slice(0, 3);

  for (const p of topPatterns) {
    insights.push({
      text: p.description,
      confidence: p.confidence,
      successRate: p.successRate,
      sampleSize: p.sampleSize,
    });
  }

  // Aggregate insight from positive changes
  if (positiveChanges.length > 0) {
    const modFields = positiveChanges.flatMap(c => c.modifications || []);
    const fieldCounts = {};
    for (const f of modFields) {
      fieldCounts[f] = (fieldCounts[f] || 0) + 1;
    }
    const topField = Object.entries(fieldCounts)
      .sort(([, a], [, b]) => b - a)[0];
    if (topField) {
      insights.push({
        text: `Your most impactful change type is "${topField[0]}" — ${topField[1]} successful modifications.`,
        confidence: 0.7,
        successRate: (positiveChanges.length / Math.max(1, positiveChanges.length + 1)) * 100,
        sampleSize: positiveChanges.length,
      });
    }
  }

  return insights;
}

/* ─── Evaluation helpers ──────────────────────────────────── */

function evaluateChecklistItem(item, content) {
  switch (item.check) {
    case 'titleLength': {
      const len = (content.seoTitle || content.metafields_global_title_tag || content.title || '').length;
      return len >= (item.threshold?.min || 30);
    }
    case 'descriptionLength': {
      const len = (content.seoDescription || content.metafields_global_description_tag || content.description || '').length;
      return len >= (item.threshold?.min || 80);
    }
    case 'bodyWordCount': {
      const words = countWords(content.body_html || content.content || '');
      return words >= (item.threshold?.min || 100);
    }
    case 'imageCount': {
      const count = (content.images || []).length;
      return count >= (item.threshold?.min || 1);
    }
    case 'imageAltsComplete': {
      const images = content.images || [];
      if (images.length === 0) {return true;}
      return images.every(i => i.alt && i.alt.length > 0);
    }
    case 'handleOptimized': {
      const handle = content.handle || '';
      return handle.length >= 3 && handle.length <= 80 && !/^\d+$/.test(handle);
    }
    case 'titleOptimized':
    case 'contentOptimized':
      // Pattern-based items — check exists and has reasonable length
      if (item.check === 'titleOptimized') {
        return (content.seoTitle || content.metafields_global_title_tag || '').length >= 30;
      }
      return countWords(content.body_html || content.content || '') >= 150;
    case 'hasSchema':
      // Check for Product schema in body HTML (basic check)
      return (content.body_html || '').includes('Product') && (content.body_html || '').includes('schema.org');
    default:
      return false;
  }
}

function buildEvidence(item, content, met) {
  switch (item.check) {
    case 'titleLength': {
      const title = content.seoTitle || content.metafields_global_title_tag || content.title || '';
      return `Current: ${title.length} characters${title ? ` ("${title.substring(0, 40)}...")` : ''}.`;
    }
    case 'descriptionLength': {
      const desc = content.seoDescription || content.metafields_global_description_tag || content.description || '';
      return `Current: ${desc.length} characters.`;
    }
    case 'bodyWordCount': {
      const words = countWords(content.body_html || content.content || '');
      return `Current: ${words} words.`;
    }
    case 'imageCount':
      return `Current: ${(content.images || []).length} images.`;
    case 'imageAltsComplete': {
      const images = content.images || [];
      const missing = images.filter(i => !i.alt || i.alt.length === 0).length;
      return missing > 0 ? `${missing} of ${images.length} images missing alt text.` : 'All images have alt text.';
    }
    case 'handleOptimized':
      return `Current handle: "${content.handle || '(none)'}".`;
    default:
      return met ? 'Requirement met.' : 'Needs attention.';
  }
}

/* ─── Utility functions ───────────────────────────────────── */

function quickScore(item, entityType) {
  let score = 0;
  const title = getBestTitle(item);
  const desc = getBestDescription(item);

  if (title && title.length >= 20) {score += 25;}
  if (desc && desc.length >= 50) {score += 25;}

  const body = item.body_html || item.content || '';
  if (countWords(body) >= 100) {score += 20;}

  if (entityType === 'product' && item.images?.length > 0) {
    score += 15;
    const altsOk = item.images.every(i => i.alt && i.alt.length > 0);
    if (altsOk) {score += 15;}
  } else {
    score += 30;
  }

  return score;
}

function getBestTitle(item) {
  return item.metafields_global_title_tag || item.title || '';
}

function getBestDescription(item) {
  return item.metafields_global_description_tag || item.description || '';
}

function countWords(html) {
  if (!html) {return 0;}
  const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  return text ? text.split(' ').length : 0;
}

function median(arr) {
  if (arr.length === 0) {return 0;}
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

function entityTypeLabel(type) {
  const labels = { product: 'Product', page: 'Page', collection: 'Collection', blog_post: 'Blog Post' };
  return labels[type] || type;
}

function calculateTemplateConfidence(summaries) {
  if (summaries.length === 0) {return 0;}
  if (summaries.length < MIN_RECORDS_FOR_TEMPLATES) {return 0.1;}
  const withVerdict = summaries.filter(s => s.verdict && s.verdict !== 'inconclusive').length;
  const ratio = withVerdict / summaries.length;
  return Math.min(1, ratio * Math.min(1, summaries.length / 20));
}

/* ─── KV Cache ────────────────────────────────────────────── */

async function loadCachedTemplates(env, shop) {
  if (!env?.KV_SHOP_DATA) {return null;}
  const raw = await env.KV_SHOP_DATA.get(`templates:${shop}`);
  if (!raw) {return null;}
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export { computeBenchmarks, buildTemplates, MIN_RECORDS_FOR_TEMPLATES, TEMPLATE_UPDATE_INTERVAL_MS, TEMPLATE_LOOKBACK_DAYS, TEMPLATE_CACHE_TTL, DEFAULT_BENCHMARKS };
