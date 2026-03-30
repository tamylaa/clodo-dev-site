/**
 * Thin Content Cluster Detector
 *
 * Identifies groups of thin pages that share similar URL patterns,
 * flagging potential pSEO spam risk (e.g., /state/city/ landing pages
 * with minimal unique content).
 *
 * Why this matters:
 *   - Google's Helpful Content Update (2023+) explicitly targets
 *     "sites with lots of thin, low-quality pages created at scale."
 *   - Programmatic SEO pages that are nearly identical hurt site-wide
 *     quality signals, suppressing ALL rankings — not just the thin pages.
 *   - Early detection prevents the entire domain from being demoted.
 *
 * Algorithm:
 *   1. From content audit, collect all pages with <THIN_WORD_THRESHOLD words
 *   2. Group by URL pattern (extract the static segments, ignore dynamic parts)
 *   3. Flag clusters where ≥MIN_CLUSTER_SIZE pages share a pattern
 *   4. Cross-reference with GSC data: if thin pages have impressions but
 *      low/no clicks, the risk is higher (Google is testing and rejecting them)
 *
 * Data requirements:
 *   - options.contentAudit (from content-analyzer.mjs) — provides word counts
 *   - consolidatedData.gsc.pages (optional) — enriches with search performance
 *
 * @module insights/thin-content-detector
 */

// ── Thresholds ───────────────────────────────────────────────────────────

/** Pages below this word count are considered "thin" */
const THIN_WORD_THRESHOLD = 300;

/** Minimum cluster size to flag as a group pattern (not random one-offs) */
const MIN_CLUSTER_SIZE = 3;

/** Maximum URL path depth segments to use for pattern extraction */
const MAX_PATTERN_DEPTH = 3;

/** Minimum pages in the content audit to run (avoid false positives on small sites) */
const MIN_PAGES_SCANNED = 5;

/**
 * Detect thin content clusters from content audit data.
 *
 * @param {Object} consolidatedData - Output of consolidateData()
 * @param {Object} [options]
 * @param {Object} [options.contentAudit] - Output of analyzePages() from content-analyzer
 * @returns {import('./insights-engine.mjs').InsightResult[]}
 */
export function detectThinContentClusters(consolidatedData, options = {}) {
  const contentAudit = options.contentAudit;
  if (!contentAudit?.pages?.length) {
    return [];
  }

  const scannedPages = contentAudit.pages.filter((p) => p.elements && !p.error);
  const eligiblePages = scannedPages.filter(_isConfidenceEligible);
  const excludedLowConfidence = scannedPages.length - eligiblePages.length;
  if (eligiblePages.length < MIN_PAGES_SCANNED) {
    if (excludedLowConfidence > 0) {
      return [
        {
          type: 'thin-content',
          severity: 'info',
          title: 'Thin-content scan deferred due to low crawl confidence',
          description: `${excludedLowConfidence} page${excludedLowConfidence !== 1 ? 's were' : ' was'} excluded because content extraction confidence is low. Thin-content findings are suppressed until crawl quality improves.`,
          data: {
            scannedPages: scannedPages.length,
            eligiblePages: eligiblePages.length,
            excludedLowConfidence,
          },
          suggestedAction:
            'Re-run content crawl with improved rendering coverage. Then rerun thin-content analysis.',
          projectedImpact: 0,
        },
      ];
    }
    return [];
  }

  // ── 1. Collect thin pages with their URL patterns ─────────────────
  const thinPages = [];
  for (const page of eligiblePages) {
    const wordCount = page.elements?.wordCount || 0;
    if (wordCount >= THIN_WORD_THRESHOLD) {
      continue;
    }

    thinPages.push({
      url: page.url,
      wordCount,
      title: page.elements?.title || '',
      pattern: _extractUrlPattern(page.url),
    });
  }

  if (thinPages.length === 0) {
    return [];
  }

  // ── 2. Group by URL pattern ───────────────────────────────────────
  const clusters = new Map();
  for (const page of thinPages) {
    if (!page.pattern) {
      continue;
    }
    if (!clusters.has(page.pattern)) {
      clusters.set(page.pattern, []);
    }
    clusters.get(page.pattern).push(page);
  }

  // ── 3. Build GSC performance lookup for enrichment ────────────────
  const gscPageMap = new Map();
  for (const page of consolidatedData?.gsc?.pages || []) {
    try {
      const path = new URL(page.page).pathname;
      gscPageMap.set(path, page);
    } catch {
      /* skip malformed */
    }
  }

  // ── 4. Generate insights for qualifying clusters ──────────────────
  /** @type {import('./insights-engine.mjs').InsightResult[]} */
  const insights = [];
  const qualifiedClusters = [];

  for (const [pattern, pages] of clusters) {
    if (pages.length < MIN_CLUSTER_SIZE) {
      continue;
    }

    // Enrich with GSC data
    let totalImpressions = 0;
    let totalClicks = 0;
    for (const page of pages) {
      try {
        const path = new URL(page.url).pathname;
        const gsc = gscPageMap.get(path);
        if (gsc) {
          totalImpressions += gsc.impressions || 0;
          totalClicks += gsc.clicks || 0;
        }
      } catch {
        /* skip */
      }
    }

    const avgWordCount = Math.round(pages.reduce((s, p) => s + p.wordCount, 0) / pages.length);

    qualifiedClusters.push({
      pattern,
      count: pages.length,
      avgWordCount,
      totalImpressions,
      totalClicks,
      ctr: totalImpressions > 0 ? totalClicks / totalImpressions : 0,
      pages: pages.slice(0, 5), // Keep top 5 for the card
    });
  }

  if (qualifiedClusters.length === 0) {
    // No clusters, but still many thin pages = ungrouped thin content
    if (thinPages.length >= 5) {
      insights.push(
        _buildUngroupedThinInsight(thinPages, eligiblePages.length, excludedLowConfidence)
      );
    }
    return insights;
  }

  // Sort by cluster size (biggest clusters = biggest risk)
  qualifiedClusters.sort((a, b) => b.count - a.count);

  // Per-cluster insights (top 3)
  for (const cluster of qualifiedClusters.slice(0, 3)) {
    const hasImpressions = cluster.totalImpressions > 50;
    const lowCtr = cluster.ctr < 0.01;

    // High impressions + low CTR on thin pages = Google is testing and rejecting them
    const severity = hasImpressions && lowCtr ? 'high' : cluster.count >= 10 ? 'high' : 'medium';

    const gscContext = hasImpressions
      ? ` These pages have ${cluster.totalImpressions.toLocaleString()} impressions but only ${cluster.totalClicks} clicks (${(cluster.ctr * 100).toFixed(1)}% CTR) — Google is showing them but users aren't clicking.`
      : '';

    insights.push({
      type: 'thin-content',
      severity,
      title: `${cluster.count} thin pages matching "${cluster.pattern}" pattern`,
      description: `${cluster.count} pages with URL pattern "${cluster.pattern}" average just ${cluster.avgWordCount} words.${gscContext} This pattern is characteristic of programmatic SEO that search engines increasingly penalize.`,
      data: {
        pattern: cluster.pattern,
        pageCount: cluster.count,
        avgWordCount: cluster.avgWordCount,
        totalImpressions: cluster.totalImpressions,
        totalClicks: cluster.totalClicks,
        ctr: cluster.ctr,
        pages: cluster.pages.map((p) => ({
          url: p.url,
          wordCount: p.wordCount,
          title: p.title,
        })),
      },
      suggestedAction:
        cluster.avgWordCount < 100
          ? `These pages have almost no content. Either remove them (noindex + redirect to a hub page) or expand each with unique, detailed content (target 800+ words with original data per location/variant).`
          : `Expand each page with unique content specific to its variant: local data, testimonials, case studies, or FAQs. Generic templates hurt all pages. Target 800+ words with at least 40% unique content per page.`,
      projectedImpact: Math.max(cluster.totalClicks, cluster.count * 3),
      agentAction: `content_refresh_brief:${cluster.pages[0]?.url || ''}`,
    });
  }

  // Summary insight if multiple clusters found
  if (qualifiedClusters.length >= 2) {
    const totalPages = qualifiedClusters.reduce((s, c) => s + c.count, 0);
    const sitePct = Math.round((totalPages / eligiblePages.length) * 100);

    insights.unshift({
      type: 'thin-content',
      severity: sitePct >= 30 ? 'critical' : 'high',
      title: `${totalPages} thin pages across ${qualifiedClusters.length} URL patterns — site quality at risk`,
      description: `${sitePct}% of high-confidence scanned pages (${totalPages}/${eligiblePages.length}) have fewer than ${THIN_WORD_THRESHOLD} words and follow templated URL patterns. Google's Helpful Content system evaluates site-wide quality — a high proportion of thin pages suppresses rankings for ALL your content, not just the thin pages.`,
      data: {
        totalThinPages: totalPages,
        scannedPages: eligiblePages.length,
        excludedLowConfidence,
        sitePct,
        clusterCount: qualifiedClusters.length,
        clusters: qualifiedClusters.slice(0, 5).map((c) => ({
          pattern: c.pattern,
          count: c.count,
          avgWordCount: c.avgWordCount,
        })),
      },
      suggestedAction: `Audit all thin page clusters. For each: either (a) consolidate into a single comprehensive page, (b) expand with unique content per variant, or (c) noindex and redirect to quality pages. Prioritize the largest cluster first.`,
      projectedImpact: Math.round(totalPages * 3),
    });
  }

  return insights;
}

// ── Helpers ──────────────────────────────────────────────────────────────

/**
 * Extract a URL pattern by replacing dynamic segments with placeholders.
 * "/services/plumber/new-york" → "/services/plumber/{*}"
 * "/blog/2024/01/my-post"     → "/blog/{date}/{*}"
 *
 * @param {string} url
 * @returns {string|null}
 */
function _extractUrlPattern(url) {
  try {
    const pathname = new URL(url).pathname;
    const segments = pathname.split('/').filter(Boolean);
    if (segments.length === 0) {
      return null;
    }
    if (segments.length > MAX_PATTERN_DEPTH + 2) {
      return null;
    } // Too deep, probably unique

    // Common dynamic segment patterns
    const datePattern = /^\d{4}$/;
    const monthPattern = /^\d{1,2}$/;
    const multiWordSlug = /^[a-z0-9]+-[a-z0-9]+(-[a-z0-9]+)*$/; // multi-word-slug

    const bounded = segments.slice(0, MAX_PATTERN_DEPTH);
    const patternParts = [];
    let hasStatic = false;

    for (let idx = 0; idx < bounded.length; idx++) {
      const seg = bounded[idx];
      const isLast = idx === bounded.length - 1;
      if (datePattern.test(seg)) {
        patternParts.push('{date}');
      } else if (monthPattern.test(seg) && patternParts[patternParts.length - 1] === '{date}') {
        patternParts.push('{month}');
      } else if (hasStatic && isLast) {
        // Leaf segment after a static parent ⇒ likely a dynamic slug
        patternParts.push('{*}');
      } else if (multiWordSlug.test(seg) && hasStatic) {
        patternParts.push('{*}');
      } else {
        patternParts.push(seg);
        hasStatic = true;
      }
    }

    // Need at least one static segment to form a meaningful pattern
    if (!hasStatic) {
      return null;
    }

    return '/' + patternParts.join('/');
  } catch {
    return null;
  }
}

/**
 * Build insight for ungrouped thin pages (no URL pattern cluster found).
 * @param {Array} thinPages
 * @param {number} scannedCount
 * @returns {import('./insights-engine.mjs').InsightResult}
 */
function _buildUngroupedThinInsight(thinPages, scannedCount, excludedLowConfidence = 0) {
  const pct = Math.round((thinPages.length / scannedCount) * 100);
  return {
    type: 'thin-content',
    severity: pct >= 40 ? 'high' : 'medium',
    title: `${thinPages.length} pages with thin content (< ${THIN_WORD_THRESHOLD} words)`,
    description: `${pct}% of scanned pages have thin content. While they don't share a common URL template, a high proportion of thin pages still affects site-wide quality signals under Google's Helpful Content system.`,
    data: {
      totalThinPages: thinPages.length,
      scannedPages: scannedCount,
      excludedLowConfidence,
      sitePct: pct,
      pages: thinPages.slice(0, 5).map((p) => ({
        url: p.url,
        wordCount: p.wordCount,
        title: p.title,
      })),
    },
    suggestedAction: `Review each thin page: either expand with substantive content (target 800+ words) or consolidate/redirect pages that don't serve a clear user need.`,
    projectedImpact: Math.round(thinPages.length * 2),
  };
}

/**
 * Use medium/high extraction confidence only; missing confidence defaults to eligible
 * for backward compatibility with older cached audit payloads.
 * @param {Object} page
 * @returns {boolean}
 */
function _isConfidenceEligible(page) {
  const confidence = page?.extractionConfidence || page?.elements?.extractionConfidence;
  return !confidence || confidence === 'high' || confidence === 'medium';
}

// Export helpers for testing
export { _extractUrlPattern };
