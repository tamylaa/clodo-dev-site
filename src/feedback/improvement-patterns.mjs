/**
 * Improvement Pattern Detection — WS3.4
 *
 * Analyzes historical improvement records to detect recurring patterns:
 * - Which types of content changes consistently improve/harm SEO metrics
 * - What modification fields (title, content, images) have the most impact
 * - What entity types (product, collection, page) respond best to changes
 *
 * Outputs feed into:
 * 1. learning-context.mjs → AI prompts get smarter recommendations
 * 2. Dashboard → users see what types of changes work
 * 3. recommendation-engine → auto-suggest proven change types
 */

// ── Public API ──────────────────────────────────────────────────────────

/**
 * Detect improvement patterns from historical impact summaries.
 *
 * @param {Array} impactSummaries - Array of improvement-impact:{id} records
 * @returns {{ patterns: Array, topInsight: string|null, stats: Object }}
 */
export function detectImprovementPatterns(impactSummaries) {
  if (!impactSummaries?.length) {
    return { patterns: [], topInsight: null, stats: { totalRecords: 0, withVerdict: 0 } };
  }

  // Filter to records that have a verdict (fully measured)
  const measured = impactSummaries.filter((s) => s.verdict && s.verdict !== 'inconclusive');

  const stats = {
    totalRecords: impactSummaries.length,
    withVerdict: measured.length,
    positiveCount: measured.filter(
      (s) => s.verdict === 'positive' || s.verdict === 'likely-positive'
    ).length,
    negativeCount: measured.filter(
      (s) => s.verdict === 'negative' || s.verdict === 'likely-negative'
    ).length,
  };

  if (measured.length < 3) {
    return {
      patterns: [],
      topInsight:
        measured.length > 0
          ? `Only ${measured.length} changes measured so far — need at least 3 for pattern detection.`
          : null,
      stats,
    };
  }

  const patterns = [];

  // Pattern 1: By entity type (product vs collection vs page vs article)
  patterns.push(...detectEntityTypePatterns(measured));

  // Pattern 2: By modification field (title, content, images, tags, status)
  patterns.push(...detectModificationFieldPatterns(measured));

  // Pattern 3: By change type (added vs modified vs deleted)
  patterns.push(...detectChangeTypePatterns(measured));

  // Pattern 4: By severity level
  patterns.push(...detectSeverityPatterns(measured));

  // Pattern 5: Combined patterns (e.g., "title changes on products")
  patterns.push(...detectCombinedPatterns(measured));

  // Sort by confidence * sampleSize (most reliable first)
  patterns.sort((a, b) => b.confidence * b.sampleSize - a.confidence * a.sampleSize);

  // Generate top insight
  const topInsight = generateTopInsight(patterns, stats);

  return { patterns, topInsight, stats };
}

/**
 * Find URLs where a successful pattern could be applied.
 * Given a pattern and a Shopify snapshot, identifies pages that would benefit.
 *
 * @param {Object} pattern - A single pattern from detectImprovementPatterns()
 * @param {Object} shopifyData - Current Shopify extraction data
 * @param {Object} consolidatedData - Current consolidated analytics data
 * @returns {Array} Applicable URLs with expected impact estimates
 */
export function findApplicableUrls(pattern, shopifyData, consolidatedData) {
  if (!pattern || !shopifyData) {
    return [];
  }

  const applicableUrls = [];
  const gscPages = consolidatedData?.gsc?.pages || consolidatedData?.pages || [];

  // Build set of pages with GSC data for lookup
  const pageMetrics = new Map();
  for (const p of gscPages) {
    const norm = normalizeUrl(p.page);
    pageMetrics.set(norm, p);
  }

  // Determine which entity types to check
  const entityTypes = pattern.entityType
    ? [pattern.entityType]
    : ['product', 'collection', 'page', 'article'];

  for (const entityType of entityTypes) {
    const items = getItemsByType(shopifyData, entityType);

    for (const item of items) {
      if (!item.url) {
        continue;
      }
      const norm = normalizeUrl(item.url);
      const metrics = pageMetrics.get(norm);

      // Only suggest for pages with GSC visibility (enough data to measure)
      if (!metrics || metrics.impressions < 10) {
        continue;
      }

      // Check if the pattern's modification would be applicable
      const applicable = isPatternApplicable(pattern, item, entityType);
      if (!applicable) {
        continue;
      }

      applicableUrls.push({
        url: item.url,
        entityType,
        handle: item.handle,
        title: item.title,
        currentMetrics: {
          impressions: metrics.impressions || 0,
          clicks: metrics.clicks || 0,
          position: metrics.position || 0,
          ctr: metrics.ctr || 0,
        },
        expectedImpact: pattern.avgImpact || null,
        reason: applicable.reason,
      });
    }
  }

  // Sort by impressions (highest visibility first — most impactful to optimize)
  return applicableUrls.sort((a, b) => b.currentMetrics.impressions - a.currentMetrics.impressions);
}

/**
 * Build a prompt section for the AI system based on detected patterns.
 * Injects into learning-context.mjs's enrichment pipeline.
 *
 * @param {Object} patternsResult - Output of detectImprovementPatterns()
 * @returns {{ heading: string, content: string }}
 */
export function buildPatternPromptSection(patternsResult) {
  if (!patternsResult?.patterns?.length) {
    return {
      heading: 'Content Change Impact Patterns',
      content: 'Insufficient data to identify content change impact patterns yet.',
    };
  }

  const lines = [];
  const { patterns, stats } = patternsResult;

  lines.push(
    `Based on ${stats.withVerdict} measured content changes (${stats.positiveCount} positive, ${stats.negativeCount} negative):`
  );
  lines.push('');

  // Top 5 most reliable patterns
  const top = patterns.filter((p) => p.sampleSize >= 3).slice(0, 5);

  if (top.length > 0) {
    lines.push('Proven content change patterns:');
    for (const p of top) {
      const direction =
        p.successRate >= 60 ? '✓ EFFECTIVE' : p.successRate <= 30 ? '✗ INEFFECTIVE' : '~ MIXED';
      lines.push(`• ${direction}: ${p.description} (${p.successRate}% success, n=${p.sampleSize})`);
      if (p.avgImpact) {
        const impactParts = [];
        if (p.avgImpact.positionGain) {
          impactParts.push(`avg +${p.avgImpact.positionGain.toFixed(1)} positions`);
        }
        if (p.avgImpact.clicksGain) {
          impactParts.push(`avg +${p.avgImpact.clicksGain.toFixed(0)} clicks`);
        }
        if (p.avgImpact.ctrGain) {
          impactParts.push(`avg +${(p.avgImpact.ctrGain * 100).toFixed(1)}% CTR`);
        }
        if (impactParts.length) {
          lines.push(`  Impact: ${impactParts.join(', ')}`);
        }
      }
    }
    lines.push('');
  }

  // Actionable recommendations based on patterns
  const effective = patterns.filter((p) => p.successRate >= 60 && p.sampleSize >= 3);
  if (effective.length > 0) {
    lines.push(
      'RECOMMENDATION: Prioritize suggesting these change types — they have historically worked:'
    );
    for (const p of effective.slice(0, 3)) {
      lines.push(`• ${p.description}`);
    }
  }

  const ineffective = patterns.filter((p) => p.successRate <= 30 && p.sampleSize >= 3);
  if (ineffective.length > 0) {
    lines.push('');
    lines.push('CAUTION: These change types have NOT shown positive results:');
    for (const p of ineffective.slice(0, 3)) {
      lines.push(`• ${p.description}`);
    }
  }

  if (patternsResult.topInsight) {
    lines.push('');
    lines.push(`KEY INSIGHT: ${patternsResult.topInsight}`);
  }

  return {
    heading: 'Content Change Impact Patterns (Measured)',
    content: lines.join('\n'),
  };
}

/**
 * Load all improvement impact summaries from KV for pattern analysis.
 *
 * @param {Object} env - Worker env
 * @param {Object} options - { days?: number }
 * @returns {Array} Array of impact summaries
 */
export async function loadImpactSummaries(env, options = {}) {
  if (!env?.KV_HISTORY) {
    return [];
  }

  const days = options.days || 90;
  const cutoff = new Date();
  cutoff.setDate(cutoff.getDate() - days);

  const summaries = [];
  try {
    const list = await env.KV_HISTORY.list({ prefix: 'improvement-impact:', limit: 200 });
    for (const key of list.keys) {
      const summary = await env.KV_HISTORY.get(key.name, 'json');
      if (summary && (!summary.storedAt || new Date(summary.storedAt) >= cutoff)) {
        summaries.push(summary);
      }
    }
  } catch (err) {
    console.warn('[ImprovementPatterns] Failed to load impact summaries:', err.message);
  }

  return summaries;
}

// ── Pattern Detection Helpers ───────────────────────────────────────────

function detectEntityTypePatterns(measured) {
  const groups = groupBy(measured, (s) => s.entityType);
  const patterns = [];

  for (const [entityType, records] of Object.entries(groups)) {
    if (records.length < 2) {
      continue;
    }

    const successCount = records.filter((r) => isPositive(r)).length;
    const successRate = Math.round((successCount / records.length) * 100);
    const avgImpact = computeAverageImpact(records.filter((r) => isPositive(r)));

    patterns.push({
      type: 'entity-type',
      entityType,
      description: `${formatEntityType(entityType)} changes`,
      sampleSize: records.length,
      successRate,
      confidence: computeConfidence(records.length, successRate),
      avgImpact,
    });
  }

  return patterns;
}

function detectModificationFieldPatterns(measured) {
  // Flatten: each record may have multiple modification fields
  const fieldRecords = new Map(); // field → [{record, ...}]

  for (const record of measured) {
    const fields = record.modifications || [];
    for (const field of fields) {
      if (!fieldRecords.has(field)) {
        fieldRecords.set(field, []);
      }
      fieldRecords.get(field).push(record);
    }
  }

  const patterns = [];
  for (const [field, records] of fieldRecords) {
    if (records.length < 2) {
      continue;
    }

    const successCount = records.filter((r) => isPositive(r)).length;
    const successRate = Math.round((successCount / records.length) * 100);
    const avgImpact = computeAverageImpact(records.filter((r) => isPositive(r)));

    patterns.push({
      type: 'modification-field',
      field,
      description: `${formatField(field)} modifications`,
      sampleSize: records.length,
      successRate,
      confidence: computeConfidence(records.length, successRate),
      avgImpact,
    });
  }

  return patterns;
}

function detectChangeTypePatterns(measured) {
  const groups = groupBy(measured, (s) => s.changeType);
  const patterns = [];

  for (const [changeType, records] of Object.entries(groups)) {
    if (records.length < 2) {
      continue;
    }

    const successCount = records.filter((r) => isPositive(r)).length;
    const successRate = Math.round((successCount / records.length) * 100);
    const avgImpact = computeAverageImpact(records.filter((r) => isPositive(r)));

    patterns.push({
      type: 'change-type',
      changeType,
      description: `${formatChangeType(changeType)} content`,
      sampleSize: records.length,
      successRate,
      confidence: computeConfidence(records.length, successRate),
      avgImpact,
    });
  }

  return patterns;
}

function detectSeverityPatterns(measured) {
  const groups = groupBy(measured, (s) => s.severity);
  const patterns = [];

  for (const [severity, records] of Object.entries(groups)) {
    if (records.length < 2) {
      continue;
    }

    const successCount = records.filter((r) => isPositive(r)).length;
    const successRate = Math.round((successCount / records.length) * 100);

    patterns.push({
      type: 'severity',
      severity,
      description: `${severity}-severity changes`,
      sampleSize: records.length,
      successRate,
      confidence: computeConfidence(records.length, successRate),
      avgImpact: computeAverageImpact(records.filter((r) => isPositive(r))),
    });
  }

  return patterns;
}

function detectCombinedPatterns(measured) {
  // Cross: entityType × modification field
  const combos = new Map();

  for (const record of measured) {
    const fields = record.modifications || [];
    for (const field of fields) {
      const key = `${record.entityType}:${field}`;
      if (!combos.has(key)) {
        combos.set(key, []);
      }
      combos.get(key).push(record);
    }
  }

  const patterns = [];
  for (const [key, records] of combos) {
    if (records.length < 2) {
      continue;
    }

    const [entityType, field] = key.split(':');
    const successCount = records.filter((r) => isPositive(r)).length;
    const successRate = Math.round((successCount / records.length) * 100);

    patterns.push({
      type: 'combined',
      entityType,
      field,
      description: `${formatField(field)} changes on ${formatEntityType(entityType)}s`,
      sampleSize: records.length,
      successRate,
      confidence: computeConfidence(records.length, successRate),
      avgImpact: computeAverageImpact(records.filter((r) => isPositive(r))),
    });
  }

  return patterns;
}

// ── Utility Helpers ─────────────────────────────────────────────────────

function isPositive(record) {
  return record.verdict === 'positive' || record.verdict === 'likely-positive';
}

function groupBy(items, keyFn) {
  const groups = {};
  for (const item of items) {
    const key = keyFn(item) || 'unknown';
    if (!groups[key]) {
      groups[key] = [];
    }
    groups[key].push(item);
  }
  return groups;
}

function computeConfidence(sampleSize, successRate) {
  // Higher sample size + decisive success rate → higher confidence
  const sizeScore = Math.min(1, sampleSize / 10); // Saturates at 10 samples
  const decisiveness = Math.abs(successRate - 50) / 50; // 0 at 50%, 1 at 0% or 100%
  return Math.round(sizeScore * decisiveness * 100) / 100;
}

function computeAverageImpact(positiveRecords) {
  if (!positiveRecords.length) {
    return null;
  }

  let totalPositionGain = 0;
  let totalClicksGain = 0;
  let totalCtrGain = 0;
  let count = 0;

  for (const record of positiveRecords) {
    const impact = record.finalImpact;
    if (!impact?.deltas) {
      continue;
    }
    count++;
    totalPositionGain += impact.deltas.position || 0;
    totalClicksGain += impact.deltas.clicks || 0;
    totalCtrGain += impact.deltas.ctr || 0;
  }

  if (count === 0) {
    return null;
  }

  return {
    positionGain: totalPositionGain / count,
    clicksGain: totalClicksGain / count,
    ctrGain: totalCtrGain / count,
  };
}

function generateTopInsight(patterns, stats) {
  if (!patterns.length) {
    return null;
  }

  const successRate =
    stats.withVerdict > 0 ? Math.round((stats.positiveCount / stats.withVerdict) * 100) : 0;

  // Find the most impactful effective pattern
  const effective = patterns.filter((p) => p.successRate >= 60 && p.sampleSize >= 3);
  if (effective.length > 0) {
    const best = effective[0];
    return (
      `${best.description} have ${best.successRate}% success rate ` +
      `(n=${best.sampleSize}). Overall, ${successRate}% of tracked content changes had positive SEO impact.`
    );
  }

  return `${successRate}% of ${stats.withVerdict} tracked content changes showed positive SEO impact.`;
}

function getItemsByType(shopifyData, entityType) {
  switch (entityType) {
    case 'product':
      return shopifyData.products || [];
    case 'collection':
      return shopifyData.collections || [];
    case 'page':
      return shopifyData.pages || [];
    case 'article':
      return shopifyData.blogPosts || [];
    default:
      return [];
  }
}

function isPatternApplicable(pattern, item, entityType) {
  if (pattern.entityType && pattern.entityType !== entityType) {
    return null;
  }

  // For title patterns: check if title is weak (short/generic)
  if (
    pattern.field === 'title' ||
    (pattern.type === 'modification-field' && pattern.field === 'title')
  ) {
    if (item.title && item.title.length < 30) {
      return {
        reason: `Short title (${item.title.length} chars) — title optimization has ${pattern.successRate}% success rate`,
      };
    }
  }

  // For content patterns: check if content is thin
  if (pattern.field === 'content') {
    if (item.wordCount != null && item.wordCount < 100) {
      return {
        reason: `Thin content (${item.wordCount} words) — content improvements have ${pattern.successRate}% success rate`,
      };
    }
  }

  // For image patterns: check if missing alt text
  if (pattern.field === 'imageCount' || pattern.field === 'imagesWithoutAlt') {
    if (item.imagesWithoutAlt > 0) {
      return {
        reason: `${item.imagesWithoutAlt} images without alt text — image fixes have ${pattern.successRate}% success rate`,
      };
    }
  }

  // Generic applicability for entity-type patterns
  if (pattern.type === 'entity-type' && pattern.entityType === entityType) {
    return {
      reason: `${formatEntityType(entityType)} changes have ${pattern.successRate}% success rate`,
    };
  }

  return null;
}

function normalizeUrl(url) {
  if (!url || typeof url !== 'string') {
    return '';
  }
  return url
    .replace(/^https?:\/\/(www\.)?/, '')
    .replace(/\/$/, '')
    .toLowerCase();
}

function formatEntityType(type) {
  const map = { product: 'Product', collection: 'Collection', page: 'Page', article: 'Blog post' };
  return map[type] || type;
}

function formatField(field) {
  const map = {
    title: 'Title',
    content: 'Content/body',
    imageCount: 'Image',
    imagesWithoutAlt: 'Image alt text',
    tags: 'Tag',
    status: 'Status',
    productsCount: 'Products count',
  };
  return map[field] || field;
}

function formatChangeType(type) {
  const map = { added: 'Newly added', modified: 'Modified', deleted: 'Deleted' };
  return map[type] || type;
}
