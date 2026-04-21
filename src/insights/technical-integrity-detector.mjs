/**
 * Technical Integrity Detector
 *
 * Detects canonical conflicts, redirect hygiene issues, and duplicate-content
 * clusters from content-audit + indexing-adjacent signals.
 */

import {
  TECHNICAL_INTEGRITY_THRESHOLDS,
  TECHNICAL_INTEGRITY_SEVERITY,
  TECHNICAL_INTEGRITY_LIMITS,
} from '../config/analysis-constants.mjs';

/**
 * @param {Object} consolidatedData
 * @param {Object} [options]
 * @param {Object} [options.contentAudit]
 * @returns {import('./insights-engine.mjs').InsightResult[]}
 */
export function detectTechnicalIntegrity(consolidatedData, options = {}) {
  const contentAudit = options.contentAudit;
  if (!contentAudit?.pages?.length) {
    return [];
  }

  const eligiblePages = contentAudit.pages.filter(_isConfidenceEligible);
  if (eligiblePages.length === 0) {
    return [];
  }

  const gscImpressions = _buildPageImpressionLookup(consolidatedData);
  const insights = [];

  const canonical = _detectCanonicalIssues(eligiblePages, gscImpressions);
  if (canonical) {
    insights.push(canonical);
  }

  const redirects = _detectRedirectIssues(eligiblePages, gscImpressions);
  if (redirects) {
    insights.push(redirects);
  }

  const pagination = _detectPaginationDepth(contentAudit.pages, gscImpressions);
  if (pagination) {
    insights.push(pagination);
  }

  const duplicates = _detectDuplicateClusters(eligiblePages, gscImpressions);
  insights.push(...duplicates);

  const pageLevel = _detectPageLevelIssues(eligiblePages, gscImpressions);
  insights.push(...pageLevel);

  // All pages (before confidence filter) for CSR/E-E-A-T/schema checks
  const allPages = contentAudit.pages;

  const csr = _detectCSRPages(allPages, gscImpressions);
  if (csr) {
    insights.push(csr);
  }

  const eeat = _detectEEATSignals(eligiblePages, gscImpressions);
  insights.push(...eeat);

  const eeatClassScore = _detectPageClassEEAT(eligiblePages, gscImpressions);
  if (eeatClassScore) {
    insights.push(eeatClassScore);
  }

  const schemaConsistency = _detectSchemaConsistency(eligiblePages);
  if (schemaConsistency) {
    insights.push(schemaConsistency);
  }

  return insights;
}

function _detectCanonicalIssues(pages, gscImpressions) {
  const missing = [];
  const conflicts = [];

  for (const page of pages) {
    const el = page.elements || {};
    const currentUrl = page.finalUrl || page.url;
    const currentPath = _normPath(currentUrl);
    const canonical = el.canonical;

    if (!canonical) {
      missing.push({
        url: page.url,
        path: currentPath,
        impressions: gscImpressions[currentPath] || 0,
      });
      continue;
    }

    const canonicalPath = _normPath(canonical, currentUrl);
    const canonicalHost = _host(canonical, currentUrl);
    const currentHost = _host(currentUrl);

    if (canonicalPath && currentPath && canonicalPath !== currentPath) {
      conflicts.push({
        url: page.url,
        path: currentPath,
        canonical,
        canonicalPath,
        impressions: gscImpressions[currentPath] || 0,
      });
    } else if (canonicalHost && currentHost && canonicalHost !== currentHost) {
      conflicts.push({
        url: page.url,
        path: currentPath,
        canonical,
        canonicalPath,
        impressions: gscImpressions[currentPath] || 0,
        crossDomain: true,
      });
    }
  }

  if (missing.length === 0 && conflicts.length === 0) {
    return null;
  }

  const totalImpressions = [...missing, ...conflicts].reduce((s, p) => s + (p.impressions || 0), 0);
  const severity =
    conflicts.length > 0
      ? TECHNICAL_INTEGRITY_SEVERITY.CANONICAL_CONFLICT
      : TECHNICAL_INTEGRITY_SEVERITY.MISSING_CANONICAL;

  const examples = conflicts.length > 0 ? conflicts : missing;

  return {
    type: 'technical-integrity',
    severity,
    title: `${missing.length + conflicts.length} canonical integrity issue${missing.length + conflicts.length !== 1 ? 's' : ''}`,
    description:
      conflicts.length > 0
        ? `${conflicts.length} page${conflicts.length !== 1 ? 's have' : ' has'} canonical targets that conflict with crawled URLs. This can split ranking signals and create duplicate-index confusion.`
        : `${missing.length} page${missing.length !== 1 ? 's are' : ' is'} missing canonical tags, increasing duplicate URL risk (slash/parameter variants).`,
    data: {
      missingCanonicalCount: missing.length,
      canonicalConflictCount: conflicts.length,
      totalAffectedImpressions: totalImpressions,
      examples: examples.slice(0, TECHNICAL_INTEGRITY_LIMITS.MAX_CANONICAL_ISSUES),
    },
    suggestedAction:
      conflicts.length > 0
        ? 'Align canonical tags with the preferred live URL for each page. Use one canonical destination per content item and avoid cross-domain canonicals unless intentional syndication.'
        : 'Add self-referencing canonical tags to all indexable pages, then verify with URL Inspection for your highest-impression pages first.',
    projectedImpact: Math.round(totalImpressions * 0.02),
  };
}

function _detectRedirectIssues(pages, gscImpressions) {
  const LONG_CHAIN_MIN_DEPTH = 3;
  const redirectedPages = [];
  const redirectMap = new Map();
  const chainAnalyses = [];

  for (const page of pages) {
    const fromPath = _normPath(page.url);
    const trace = _extractRedirectTracePaths(page);
    const toPath = _normPath(page.finalUrl) || trace[trace.length - 1] || null;

    if (!fromPath || !toPath) {
      continue;
    }
    const chain = _buildRedirectChain(trace, fromPath, toPath);
    const analysis = _analyzeRedirectChain(chain);

    if (!analysis.hasRedirectEvent) {
      continue;
    }

    if (fromPath !== toPath) {
      redirectMap.set(fromPath, toPath);
    }

    chainAnalyses.push({
      url: page.url,
      finalUrl: page.finalUrl || null,
      impressions: gscImpressions[fromPath] || gscImpressions[toPath] || 0,
      chainDepth: analysis.chainDepth,
      trace: chain,
      hasLoop: analysis.hasLoop,
      loopAt: analysis.loopAt,
    });

    if (fromPath === toPath && !analysis.hasLoop) {
      continue;
    }
    redirectedPages.push({
      from: fromPath,
      to: toPath,
      url: page.url,
      finalUrl: page.finalUrl,
      chainDepth: analysis.chainDepth,
      trace: chain,
      impressions: gscImpressions[fromPath] || gscImpressions[toPath] || 0,
    });
  }

  if (chainAnalyses.length === 0) {
    return null;
  }

  const staleInternalLinks = [];
  for (const page of pages) {
    const linkUrls = page.internalLinkUrls || page.elements?.internalLinkUrls || [];
    if (!Array.isArray(linkUrls) || linkUrls.length === 0) {
      continue;
    }

    for (const href of linkUrls) {
      const linkPath = _normPath(href, page.url);
      if (!linkPath || !redirectMap.has(linkPath)) {
        continue;
      }
      staleInternalLinks.push({
        page: _normPath(page.url),
        href: linkPath,
        target: redirectMap.get(linkPath),
      });
    }
  }

  const loopedChains = chainAnalyses
    .filter((item) => item.hasLoop)
    .map((item) => ({
      url: item.url,
      trace: item.trace,
      loopAt: item.loopAt,
    }));

  const longChains = chainAnalyses
    .filter((item) => item.chainDepth >= LONG_CHAIN_MIN_DEPTH)
    .sort((a, b) => {
      if (b.chainDepth !== a.chainDepth) {
        return b.chainDepth - a.chainDepth;
      }
      return (b.impressions || 0) - (a.impressions || 0);
    })
    .map((item) => ({
      url: item.url,
      finalUrl: item.finalUrl,
      chainDepth: item.chainDepth,
      trace: item.trace,
      impressions: item.impressions,
    }));

  const maxChainDepth = chainAnalyses.reduce((max, item) => Math.max(max, item.chainDepth), 0);
  const avgChainDepth = chainAnalyses.length
    ? Number(
        (
          chainAnalyses.reduce((sum, item) => sum + item.chainDepth, 0) / chainAnalyses.length
        ).toFixed(2)
      )
    : 0;

  const hasStaleLinkRisk =
    staleInternalLinks.length >= TECHNICAL_INTEGRITY_THRESHOLDS.REDIRECTED_INTERNAL_LINK_WARN;
  const hasChainRisk = loopedChains.length > 0 || longChains.length > 0;

  if (!hasStaleLinkRisk && !hasChainRisk) {
    return null;
  }

  const totalImpressions = redirectedPages.reduce((s, p) => s + (p.impressions || 0), 0);

  let severity = TECHNICAL_INTEGRITY_SEVERITY.REDIRECTED_INTERNAL_LINKS;
  if (loopedChains.length > 0 || maxChainDepth >= 4) {
    severity = 'high';
  } else if (hasChainRisk) {
    severity = TECHNICAL_INTEGRITY_SEVERITY.REDIRECT_CHAIN_RISK;
  }

  const title = hasStaleLinkRisk
    ? `${staleInternalLinks.length} internal links point to redirected URLs`
    : `${longChains.length + loopedChains.length} redirect chain integrity issue${longChains.length + loopedChains.length !== 1 ? 's' : ''}`;

  const description = hasStaleLinkRisk
    ? `${redirectedPages.length} redirected URL${redirectedPages.length !== 1 ? 's are' : ' is'} still used in internal linking. This wastes crawl budget and weakens internal equity flow.`
    : loopedChains.length > 0
      ? `${loopedChains.length} redirect loop${loopedChains.length !== 1 ? 's were' : ' was'} detected. Loops can block crawlers and prevent stable canonical consolidation.`
      : `${longChains.length} URL${longChains.length !== 1 ? 's use' : ' uses'} multi-hop redirects. Long chains dilute crawl efficiency and add latency.`;

  return {
    type: 'technical-integrity',
    severity,
    title,
    description,
    data: {
      redirectedPageCount: chainAnalyses.length,
      staleInternalLinkCount: staleInternalLinks.length,
      maxChainDepth,
      avgChainDepth,
      longChains: longChains.slice(0, TECHNICAL_INTEGRITY_LIMITS.MAX_REDIRECT_ISSUES),
      loops: loopedChains.slice(0, TECHNICAL_INTEGRITY_LIMITS.MAX_REDIRECT_ISSUES),
      redirectedPages: redirectedPages.slice(0, TECHNICAL_INTEGRITY_LIMITS.MAX_REDIRECT_ISSUES),
      staleLinkExamples: staleInternalLinks.slice(
        0,
        TECHNICAL_INTEGRITY_LIMITS.MAX_REDIRECT_ISSUES
      ),
      totalAffectedImpressions: totalImpressions,
    },
    suggestedAction: hasStaleLinkRisk
      ? 'Update internal links to point directly to final destination URLs (avoid redirect hops). Prioritize pages with search impressions first.'
      : 'Collapse multi-hop redirects into single-hop rules and remove loops. Keep one stable destination URL per retired page.',
    projectedImpact:
      Math.round(totalImpressions * 0.01) + longChains.length * 3 + loopedChains.length * 8,
  };
}

function _detectDuplicateClusters(pages, gscImpressions) {
  const bySignature = new Map();
  const byTitle = new Map();

  for (const page of pages) {
    const el = page.elements || {};
    const path = _normPath(page.finalUrl || page.url);
    const title = _normText(el.title || '');
    const description = _normText(el.metaDescription || '');
    if (!path || !title) {
      continue;
    }

    const entry = {
      url: page.url,
      path,
      title: el.title || '',
      metaDescription: el.metaDescription || '',
      impressions: gscImpressions[path] || 0,
    };

    if (title.length >= TECHNICAL_INTEGRITY_THRESHOLDS.MIN_TITLE_LEN_FOR_DUP_CHECK && description) {
      const signature = `${title}|||${description}`;
      if (!bySignature.has(signature)) {
        bySignature.set(signature, []);
      }
      bySignature.get(signature).push(entry);
    }

    if (title.length >= TECHNICAL_INTEGRITY_THRESHOLDS.MIN_TITLE_LEN_FOR_DUP_CHECK) {
      if (!byTitle.has(title)) {
        byTitle.set(title, []);
      }
      byTitle.get(title).push(entry);
    }
  }

  const clusters = [];
  const seenPaths = new Set();

  for (const [, group] of bySignature) {
    if (group.length < TECHNICAL_INTEGRITY_THRESHOLDS.MIN_DUPLICATE_CLUSTER_SIZE) {
      continue;
    }
    const key = group
      .map((g) => g.path)
      .sort()
      .join('|');
    if (seenPaths.has(key)) {
      continue;
    }
    seenPaths.add(key);
    clusters.push({ mode: 'title+description', pages: group });
  }

  for (const [, group] of byTitle) {
    if (group.length < TECHNICAL_INTEGRITY_THRESHOLDS.MIN_DUPLICATE_CLUSTER_SIZE) {
      continue;
    }
    const key = group
      .map((g) => g.path)
      .sort()
      .join('|');
    if (seenPaths.has(key)) {
      continue;
    }
    seenPaths.add(key);
    clusters.push({ mode: 'title-only', pages: group });
  }

  if (clusters.length === 0) {
    return [];
  }

  clusters.sort((a, b) => _clusterImpressions(b) - _clusterImpressions(a));

  return clusters.slice(0, TECHNICAL_INTEGRITY_LIMITS.MAX_DUPLICATE_CLUSTERS).map((cluster) => {
    const impressions = _clusterImpressions(cluster);
    const severity =
      impressions >= 200
        ? TECHNICAL_INTEGRITY_SEVERITY.DUPLICATE_CLUSTER
        : TECHNICAL_INTEGRITY_SEVERITY.DUPLICATE_CLUSTER_LOW_TRAFFIC;

    return {
      type: 'technical-integrity',
      severity,
      title: `${cluster.pages.length} pages share duplicate ${cluster.mode === 'title+description' ? 'title + meta description' : 'titles'}`,
      description: `These pages likely compete for similar queries and can dilute relevance signals. Duplicate snippet metadata is also a CTR risk.`,
      data: {
        duplicateMode: cluster.mode,
        pageCount: cluster.pages.length,
        totalAffectedImpressions: impressions,
        pages: cluster.pages,
      },
      suggestedAction:
        cluster.mode === 'title+description'
          ? 'Differentiate each page by unique search intent and rewrite one title/meta pair per page. Consider consolidating near-duplicate pages when content overlap is high.'
          : 'Rewrite duplicate titles to reflect distinct page intent. For truly overlapping pages, consolidate and canonicalize to one primary URL.',
      projectedImpact: Math.round(impressions * 0.015),
    };
  });
}

function _clusterImpressions(cluster) {
  return cluster.pages.reduce((s, p) => s + (p.impressions || 0), 0);
}

function _buildPageImpressionLookup(consolidatedData) {
  const lookup = {};
  const qpm = consolidatedData?.gsc?.queryPageMap || [];
  for (const row of qpm) {
    const path = _normPath(row.page);
    if (!path) {
      continue;
    }
    lookup[path] = (lookup[path] || 0) + (row.impressions || 0);
  }
  return lookup;
}

function _normText(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function _host(url, base) {
  try {
    return new URL(url, base).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function _normPath(url, base) {
  if (!url) {
    return null;
  }
  try {
    const parsed = new URL(url, base);
    const path = parsed.pathname.replace(/\/+$/, '');
    return path || '/';
  } catch {
    const raw = String(url).split('?')[0].split('#')[0].replace(/\/+$/, '');
    return raw || '/';
  }
}

function _extractRedirectTracePaths(page) {
  const rawTrace = page?.redirectTrace || page?.elements?.redirectTrace;
  if (!Array.isArray(rawTrace)) {
    return [];
  }

  return rawTrace
    .map((step) => {
      if (typeof step === 'string') {
        return _normPath(step, page.url);
      }
      if (step && typeof step === 'object') {
        return _normPath(step.url || step.location || step.target || step.to, page.url);
      }
      return null;
    })
    .filter(Boolean);
}

function _buildRedirectChain(tracePaths, fromPath, toPath) {
  const chain = [];

  if (Array.isArray(tracePaths) && tracePaths.length > 0) {
    for (const path of tracePaths) {
      if (!path) {
        continue;
      }
      if (chain.length === 0 || chain[chain.length - 1] !== path) {
        chain.push(path);
      }
    }
  }

  if (chain.length === 0 || chain[0] !== fromPath) {
    chain.unshift(fromPath);
  }
  if (chain.length === 1 && fromPath !== toPath) {
    chain.push(toPath);
  }
  if (chain[chain.length - 1] !== toPath && !chain.includes(toPath)) {
    chain.push(toPath);
  }

  return chain;
}

function _analyzeRedirectChain(chain) {
  if (!Array.isArray(chain) || chain.length === 0) {
    return { hasRedirectEvent: false, chainDepth: 0, hasLoop: false, loopAt: null };
  }

  const chainDepth = Math.max(0, chain.length - 1);
  const seen = new Set();
  let hasLoop = false;
  let loopAt = null;

  for (const path of chain) {
    if (seen.has(path)) {
      hasLoop = true;
      loopAt = path;
      break;
    }
    seen.add(path);
  }

  return {
    hasRedirectEvent: chainDepth > 0 || hasLoop,
    chainDepth,
    hasLoop,
    loopAt,
  };
}

function _isConfidenceEligible(page) {
  const confidence = page?.extractionConfidence || page?.elements?.extractionConfidence;
  return !confidence || confidence === 'high' || confidence === 'medium';
}

/**
 * Surface issue types emitted by content-analyzer.detectSEOIssues() that have
 * no other detector consuming them:
 *   - canonical_points_to_redirect  (critical)
 *   - missing_gsc_verification      (warning)
 *   - hreflang_missing_x_default    (warning)
 */
function _detectPageLevelIssues(pages, gscImpressions) {
  const canonicalRedirects = [];
  const missingGSVPages = [];
  const hreflangNoXDefault = [];

  for (const page of pages) {
    const issues = Array.isArray(page.issues) ? page.issues : [];
    const path = _normPath(page.finalUrl || page.url);
    const impr = gscImpressions[path] || 0;

    for (const issue of issues) {
      if (issue.type === 'canonical_points_to_redirect') {
        canonicalRedirects.push({
          url: page.url,
          path,
          canonical: issue.canonical,
          redirectedTo: issue.redirectedTo,
          impressions: impr,
        });
      } else if (issue.type === 'missing_gsc_verification') {
        missingGSVPages.push({ url: page.url, path, impressions: impr });
      } else if (issue.type === 'hreflang_missing_x_default') {
        hreflangNoXDefault.push({
          url: page.url,
          path,
          hreflangLangs: issue.langs || [],
          impressions: impr,
        });
      }
    }
  }

  const results = [];

  if (canonicalRedirects.length > 0) {
    const totalImpr = canonicalRedirects.reduce((s, p) => s + p.impressions, 0);
    results.push({
      type: 'technical-integrity',
      severity: 'critical',
      title: `${canonicalRedirects.length} canonical tag${canonicalRedirects.length !== 1 ? 's' : ''} point to redirecting URLs`,
      description:
        'These pages have canonical tags that reference a URL which performs a redirect. ' +
        'Google will follow the redirect chain and may not consolidate signals to the intended canonical. ' +
        'Update each canonical href to the final 200-serving URL.',
      data: {
        count: canonicalRedirects.length,
        totalAffectedImpressions: totalImpr,
        examples: canonicalRedirects.slice(0, 8),
      },
      suggestedAction:
        'For each listed page, update the <link rel="canonical"> href to the final destination URL (the URL that returns HTTP 200 without redirecting).',
      projectedImpact: Math.round(totalImpr * 0.04) + canonicalRedirects.length * 5,
    });
  }

  if (missingGSVPages.length > 0) {
    results.push({
      type: 'technical-integrity',
      severity: 'high',
      title: 'Google Search Console ownership not verified on site homepage',
      description:
        'The homepage does not contain a <meta name="google-site-verification"> tag. ' +
        'Without site ownership verified in GSC, Google Search Console cannot collect impression or click data for this property. ' +
        'This blocks all ranking and indexing visibility.',
      data: {
        count: missingGSVPages.length,
        pages: missingGSVPages.slice(0, 4),
      },
      suggestedAction:
        'In Google Search Console, select your property and use the HTML tag verification method. Add the provided <meta name="google-site-verification" content="..."> to your homepage <head>. Re-verify once deployed.',
      projectedImpact: 0,
    });
  }

  if (hreflangNoXDefault.length > 0) {
    const totalImpr = hreflangNoXDefault.reduce((s, p) => s + p.impressions, 0);
    results.push({
      type: 'technical-integrity',
      severity: 'medium',
      title: `${hreflangNoXDefault.length} page${hreflangNoXDefault.length !== 1 ? 's have' : ' has'} hreflang without x-default`,
      description:
        'These pages declare hreflang alternate links for specific locales but are missing the required x-default fallback. ' +
        'Without x-default, Googlebot has no instruction on which locale to serve to users whose language does not match any declared variant — this suppresses international rankings.',
      data: {
        count: hreflangNoXDefault.length,
        totalAffectedImpressions: totalImpr,
        examples: hreflangNoXDefault.slice(0, 8),
      },
      suggestedAction:
        'Add <link rel="alternate" hreflang="x-default" href="..."> pointing to your primary/default-language URL. Typically this is the same as your English or main-audience page.',
      projectedImpact: Math.round(totalImpr * 0.012) + hreflangNoXDefault.length * 3,
    });
  }

  return results;
}

/**
 * Detect pagination discoverability issues:
 *   - deep paginated pages with no inbound internal links
 *   - missing page-1 anchor in a paginated series
 *   - gaps in page numbering that break crawl flow
 */
function _detectPaginationDepth(pages, gscImpressions) {
  const paginated = [];
  const pathSet = new Set();
  const inboundCount = new Map();

  for (const page of pages) {
    const pagePath = _normPath(page.finalUrl || page.url);
    if (pagePath) {
      pathSet.add(pagePath);
    }

    const links = page.internalLinkUrls || page.elements?.internalLinkUrls || [];
    if (Array.isArray(links)) {
      for (const href of links) {
        const linkedPath = _normPath(href, page.url);
        if (!linkedPath) {
          continue;
        }
        inboundCount.set(linkedPath, (inboundCount.get(linkedPath) || 0) + 1);
      }
    }

    // Also try raw URL for query-based pagination (?page=N) because _normPath strips query strings
    const rawUrl = page.finalUrl || page.url || '';
    const meta =
      _extractPaginationMeta(pagePath) ||
      (rawUrl !== pagePath ? _extractPaginationMeta(rawUrl) : null);
    if (meta) {
      paginated.push({
        url: page.url,
        path: pagePath,
        basePath: meta.basePath,
        pageNumber: meta.pageNumber,
        impressions: gscImpressions[pagePath] || 0,
      });
    }
  }

  if (paginated.length === 0) {
    return null;
  }

  const series = new Map();
  for (const p of paginated) {
    if (!series.has(p.basePath)) {
      series.set(p.basePath, []);
    }
    series.get(p.basePath).push(p);
  }

  const orphanedPages = [];
  const missingFirstPages = [];
  const numberingGaps = [];

  for (const [basePath, members] of series.entries()) {
    members.sort((a, b) => a.pageNumber - b.pageNumber);
    const hasFirst = pathSet.has(basePath) || members.some((m) => m.pageNumber === 1);
    if (!hasFirst) {
      missingFirstPages.push({
        basePath,
        pagesFound: members.map((m) => m.pageNumber),
      });
    }

    const seenNums = new Set(members.map((m) => m.pageNumber));
    const maxPage = members[members.length - 1]?.pageNumber || 1;
    const missingNums = [];
    for (let i = 1; i <= maxPage; i++) {
      if (!seenNums.has(i)) {
        missingNums.push(i);
      }
    }
    if (missingNums.length > 0) {
      numberingGaps.push({
        basePath,
        missingPages: missingNums.slice(0, 8),
      });
    }

    for (const m of members) {
      if (m.pageNumber <= 1) {
        continue;
      }
      const inbound = inboundCount.get(m.path) || 0;
      if (inbound === 0) {
        orphanedPages.push({
          url: m.url,
          path: m.path,
          basePath,
          pageNumber: m.pageNumber,
          impressions: m.impressions,
        });
      }
    }
  }

  if (orphanedPages.length === 0 && missingFirstPages.length === 0 && numberingGaps.length === 0) {
    return null;
  }

  const totalImpr = orphanedPages.reduce((sum, p) => sum + (p.impressions || 0), 0);
  const severity = orphanedPages.length > 0 ? (totalImpr > 0 ? 'high' : 'medium') : 'medium';

  return {
    type: 'technical-integrity',
    severity,
    title: `${orphanedPages.length + missingFirstPages.length + numberingGaps.length} pagination crawlability issue${orphanedPages.length + missingFirstPages.length + numberingGaps.length !== 1 ? 's' : ''}`,
    description:
      'Paginated series were detected with crawl-discovery risks: deep pages with no inbound links, missing page-1 anchors, or numbering gaps. ' +
      'When pagination flow is broken, Googlebot may stop crawling before it reaches deeper pages.',
    data: {
      seriesCount: series.size,
      orphanedDeepPages: orphanedPages.length,
      missingFirstPageSeries: missingFirstPages.length,
      numberingGapSeries: numberingGaps.length,
      totalAffectedImpressions: totalImpr,
      orphanExamples: orphanedPages.slice(0, 8),
      missingFirstExamples: missingFirstPages.slice(0, 6),
      numberingGapExamples: numberingGaps.slice(0, 6),
    },
    suggestedAction:
      'Ensure each paginated page has at least one crawlable internal link from page N-1, N+1, category hubs, or XML sitemap. ' +
      'Keep numbering contiguous and make sure page 1 exists at the base URL.',
    projectedImpact: Math.round(totalImpr * 0.02) + orphanedPages.length * 4,
  };
}

function _extractPaginationMeta(path) {
  if (!path || path === '/') {
    return null;
  }

  // /category/page/3
  const slashMatch = path.match(/^(.*)\/page\/(\d+)\/?$/i);
  if (slashMatch) {
    return {
      basePath: slashMatch[1] || '/',
      pageNumber: Number(slashMatch[2]),
    };
  }

  // /category?page=3
  const queryMatch = String(path).match(/^(.*)\?page=(\d+)$/i);
  if (queryMatch) {
    return {
      basePath: queryMatch[1] || '/',
      pageNumber: Number(queryMatch[2]),
    };
  }

  return null;
}

/**
 * Detect pages likely served as a client-side-rendered shell to Googlebot.
 * Signals: low extraction confidence + JS framework markers + near-zero word count.
 * CSR pages may rank poorly because Googlebot sees blank HTML until JS executes.
 */
function _detectCSRPages(pages, gscImpressions) {
  const csrPages = [];

  for (const page of pages) {
    const el = page.elements || {};
    const confidence = el.extractionConfidence || page.extractionConfidence;
    const signals = (el._rawHtmlSignals || '').toLowerCase();
    const wordCount = el.wordCount || 0;

    // Strong CSR indicator: framework root marker + very low word count
    const hasFrameworkMarker =
      signals.includes('next') ||
      signals.includes('gatsby') ||
      signals.includes('astro') ||
      /id=["']__next|id=["']app|data-reactroot|ng-app|ng-version|enable javascript/i.test(
        page.rawHtml || ''
      );

    const likelyCSR = confidence === 'low' && hasFrameworkMarker && wordCount < 100;

    if (likelyCSR) {
      const path = _normPath(page.finalUrl || page.url);
      csrPages.push({
        url: page.url,
        path,
        framework: signals.split(' ').find((s) => s) || 'unknown',
        wordCount,
        impressions: gscImpressions[path] || 0,
      });
    }
  }

  if (csrPages.length === 0) {
    return null;
  }

  const totalImpr = csrPages.reduce((s, p) => s + p.impressions, 0);
  return {
    type: 'technical-integrity',
    severity: 'critical',
    title: `${csrPages.length} page${csrPages.length !== 1 ? 's appear' : ' appears'} client-side rendered — Googlebot may see blank HTML`,
    description:
      'These pages use a JavaScript framework and return near-empty HTML before JavaScript runs. ' +
      'Googlebot crawls the raw HTML first; if the page content is injected by JS, Google may ' +
      'index a blank page, suppress rankings, or fail to discover internal links. ' +
      'Use server-side rendering (SSR) or static generation (SSG) for all indexable pages.',
    data: {
      count: csrPages.length,
      totalAffectedImpressions: totalImpr,
      examples: csrPages.slice(0, 8),
    },
    suggestedAction:
      'Enable SSR or SSG for all public-facing pages. For Next.js: use getServerSideProps or getStaticProps. ' +
      'For other frameworks, enable prerendering or use a service like Prerender.io. ' +
      'Verify using "View page source" (not DevTools) — if you see blank <body>, Googlebot sees the same.',
    projectedImpact: Math.round(totalImpr * 0.12) + csrPages.length * 10,
  };
}

/**
 * Detect E-E-A-T gaps: missing author markup and stale/missing date signals
 * on article-like pages (ogType=article, or content-heavy pages with schema).
 */
function _detectEEATSignals(pages, gscImpressions) {
  const noAuthorPages = [];
  const staleDatePages = [];
  const noDatePages = [];
  const nowMs = Date.now();
  const STALE_THRESHOLD_MS = 18 * 30 * 24 * 60 * 60 * 1000; // ~18 months

  for (const page of pages) {
    const el = page.elements || {};
    const path = _normPath(page.finalUrl || page.url);
    const impr = gscImpressions[path] || 0;

    // Determine if this is an article-like page
    const isArticleLike =
      el.ogType === 'article' ||
      (el.wordCount && el.wordCount > 500 && el.h1Count > 0) ||
      el.schemas?.some((s) =>
        ['Article', 'BlogPosting', 'NewsArticle', 'TechArticle'].includes(s.type)
      );

    if (!isArticleLike) {
      continue;
    }

    // Author check
    if (!el.hasAuthorMarkup) {
      noAuthorPages.push({ url: page.url, path, impressions: impr });
    }

    // Date freshness check
    const dateStr = el.dateModified || el.datePublished;
    if (!dateStr) {
      noDatePages.push({ url: page.url, path, impressions: impr });
    } else {
      try {
        const pageDate = new Date(dateStr).getTime();
        if (!isNaN(pageDate) && nowMs - pageDate > STALE_THRESHOLD_MS) {
          staleDatePages.push({
            url: page.url,
            path,
            dateModified: el.dateModified,
            datePublished: el.datePublished,
            monthsAgo: Math.round((nowMs - pageDate) / (30 * 24 * 60 * 60 * 1000)),
            impressions: impr,
          });
        }
      } catch {
        // unparseable date — treat as missing
        noDatePages.push({ url: page.url, path, impressions: impr });
      }
    }
  }

  const results = [];

  if (noAuthorPages.length > 0) {
    const totalImpr = noAuthorPages.reduce((s, p) => s + p.impressions, 0);
    results.push({
      type: 'technical-integrity',
      severity: 'high',
      title: `${noAuthorPages.length} article-like page${noAuthorPages.length !== 1 ? 's are' : ' is'} missing author markup (E-E-A-T gap)`,
      description:
        "Google's Quality Rater Guidelines treat author attribution as a key E-E-A-T (Experience, Expertise, " +
        'Authoritativeness, Trustworthiness) signal, especially for content that can influence decisions. ' +
        'Pages with no author markup signal anonymity, which lowers quality scores for YMYL-adjacent content. ' +
        'Add <meta name="author">, itemprop="author", or JSON-LD Article schema with an "author" field.',
      data: {
        count: noAuthorPages.length,
        totalAffectedImpressions: totalImpr,
        examples: noAuthorPages.slice(0, 8),
      },
      suggestedAction:
        'For each article page, add JSON-LD Article schema with "author": {"@type": "Person", "name": "..."} ' +
        'or <meta name="author" content="Author Name"> in the <head>. ' +
        'If the site represents an organization, use "author": {"@type": "Organization", "name": "..."}.',
      projectedImpact: Math.round(totalImpr * 0.025) + noAuthorPages.length * 3,
    });
  }

  if (staleDatePages.length > 0) {
    const totalImpr = staleDatePages.reduce((s, p) => s + p.impressions, 0);
    const oldestMonths = Math.max(...staleDatePages.map((p) => p.monthsAgo));
    results.push({
      type: 'technical-integrity',
      severity: 'medium',
      title: `${staleDatePages.length} article${staleDatePages.length !== 1 ? 's have' : ' has'} stale dateModified (oldest: ${oldestMonths} months ago)`,
      description:
        'These pages declare a dateModified or datePublished that is 18+ months in the past. ' +
        'Google uses content freshness as a ranking signal for topics where recency matters. ' +
        'Review and update the content, then update the dateModified timestamp — Google will recrawl and ' +
        'may improve rankings for time-sensitive queries.',
      data: {
        count: staleDatePages.length,
        totalAffectedImpressions: totalImpr,
        examples: staleDatePages.slice(0, 8),
      },
      suggestedAction:
        "Update the article content and set dateModified to today's ISO date in the JSON-LD schema: " +
        '"dateModified": "' +
        new Date().toISOString().split('T')[0] +
        '". ' +
        'Only update the timestamp if the content was genuinely reviewed/improved — Google penalizes fake freshness signals.',
      projectedImpact: Math.round(totalImpr * 0.015) + staleDatePages.length * 2,
    });
  }

  if (noDatePages.length > 0) {
    const totalImpr = noDatePages.reduce((s, p) => s + p.impressions, 0);
    results.push({
      type: 'technical-integrity',
      severity: 'medium',
      title: `${noDatePages.length} article-like page${noDatePages.length !== 1 ? 's are' : ' is'} missing publish/modified date markup`,
      description:
        'These content pages have no datePublished or dateModified declared in JSON-LD or Open Graph meta tags. ' +
        'Without explicit date markup, Google cannot assess content freshness and may infer an older date ' +
        'from crawl history, suppressing rankings for queries where recency is a factor.',
      data: {
        count: noDatePages.length,
        totalAffectedImpressions: totalImpr,
        examples: noDatePages.slice(0, 8),
      },
      suggestedAction:
        'Add datePublished and dateModified to Article/BlogPosting JSON-LD schema on each content page. ' +
        'Example: "datePublished": "2024-06-01", "dateModified": "' +
        new Date().toISOString().split('T')[0] +
        '".',
      projectedImpact: Math.round(totalImpr * 0.01) + noDatePages.length * 2,
    });
  }

  return results;
}

/**
 * Detect inter-page schema inconsistencies for Organization, Person, and Product entities.
 * Flags when the same named entity appears with conflicting schema types or missing required fields
 * across multiple pages — a signal of poor structured data hygiene.
 */
function _detectSchemaConsistency(pages) {
  // Collect all Organization/Person/Product schema names across pages
  const entityMap = new Map(); // name → { types: Set, pages: [] }

  for (const page of pages) {
    const el = page.elements || {};
    const schemas = Array.isArray(el.schemas) ? el.schemas : [];
    const path = _normPath(page.finalUrl || page.url);

    for (const schema of schemas) {
      const type = schema.type || '';
      const isTargetType =
        type === 'Organization' || type === 'Person' || type === 'Product' || type === 'WebSite';

      if (!isTargetType) {
        continue;
      }

      // Extract name from summary string (format: "Type: name — ...")
      const nameMatch = schema.summary?.match(/^[^:]+:\s*([^—\n]+)/);
      const name = nameMatch?.[1]?.trim();
      if (!name || name === 'Unknown' || name.length < 2) {
        continue;
      }

      const normName = name.toLowerCase();
      if (!entityMap.has(normName)) {
        entityMap.set(normName, { name, types: new Set(), pages: [] });
      }
      const entry = entityMap.get(normName);
      entry.types.add(type);
      if (!entry.pages.some((p) => p.path === path)) {
        entry.pages.push({ url: page.url, path, schemaType: type });
      }
    }
  }

  // Find entities that appear with conflicting schema types across pages
  const conflicts = [];
  for (const [, entry] of entityMap) {
    if (entry.types.size > 1 && entry.pages.length > 1) {
      conflicts.push({
        name: entry.name,
        types: [...entry.types],
        pages: entry.pages.slice(0, 6),
      });
    }
  }

  if (conflicts.length === 0) {
    return null;
  }

  return {
    type: 'technical-integrity',
    severity: 'medium',
    title: `${conflicts.length} named entit${conflicts.length !== 1 ? 'ies appear' : 'y appears'} with conflicting schema types across pages`,
    description:
      'The same entity name is declared with different Schema.org @type values on different pages. ' +
      'For example, the same organization appears as both "Organization" and "Person". ' +
      "Google's Knowledge Graph uses schema consistency to build entity profiles — conflicting types " +
      'reduce confidence in your structured data and may prevent Knowledge Panel generation.',
    data: {
      count: conflicts.length,
      conflicts: conflicts.slice(0, 5),
    },
    suggestedAction:
      'Standardize the Schema.org @type for each named entity across all pages. ' +
      'Organizations should always use @type: "Organization"; individuals should use @type: "Person". ' +
      'Use a shared JSON-LD template or CMS field to ensure consistency site-wide.',
    projectedImpact: conflicts.length * 4,
  };
}

/**
 * Score E-E-A-T signal completeness by page class.
 * Class rules:
 *   - article-like pages require author + date markup
 *   - product-like pages require schema
 */
function _detectPageClassEEAT(pages, gscImpressions) {
  const classes = {
    article: { total: 0, missing: 0, impactedImpressions: 0 },
    product: { total: 0, missing: 0, impactedImpressions: 0 },
  };

  const examples = [];

  for (const page of pages) {
    const el = page.elements || {};
    const path = _normPath(page.finalUrl || page.url);
    const impressions = gscImpressions[path] || 0;
    const url = (page.url || '').toLowerCase();

    const isArticleLike =
      el.ogType === 'article' ||
      url.includes('/blog/') ||
      url.includes('/article/') ||
      (el.wordCount || 0) > 600;

    const isProductLike =
      url.includes('/product') ||
      url.includes('/pricing') ||
      el.schemas?.some((s) => ['Product', 'Offer'].includes(s.type));

    if (isArticleLike) {
      classes.article.total += 1;
      const missingAuthor = !el.hasAuthorMarkup;
      const missingDate = !el.hasDateMarkup;
      if (missingAuthor || missingDate) {
        classes.article.missing += 1;
        classes.article.impactedImpressions += impressions;
        examples.push({
          url: page.url,
          path,
          class: 'article',
          missing: [missingAuthor ? 'author' : null, missingDate ? 'date' : null].filter(Boolean),
          impressions,
        });
      }
    }

    if (isProductLike) {
      classes.product.total += 1;
      const missingSchema = !el.hasSchema;
      if (missingSchema) {
        classes.product.missing += 1;
        classes.product.impactedImpressions += impressions;
        examples.push({
          url: page.url,
          path,
          class: 'product',
          missing: ['schema'],
          impressions,
        });
      }
    }
  }

  const articleRiskRatio =
    classes.article.total > 0 ? classes.article.missing / classes.article.total : 0;
  const productRiskRatio =
    classes.product.total > 0 ? classes.product.missing / classes.product.total : 0;

  if (articleRiskRatio === 0 && productRiskRatio === 0) {
    return null;
  }

  const totalImpactedImpressions =
    classes.article.impactedImpressions + classes.product.impactedImpressions;

  const severity = articleRiskRatio >= 0.5 || productRiskRatio >= 0.5 ? 'high' : 'medium';

  return {
    type: 'technical-integrity',
    severity,
    title: 'Page-class E-E-A-T coverage gaps detected',
    description:
      'E-E-A-T signal coverage is inconsistent by page class. Article-like pages should expose author/date markup, and product-like pages should expose structured schema. ' +
      'Missing these class-specific trust signals can suppress rankings and reduce AI citation confidence.',
    data: {
      articlePages: classes.article.total,
      articleMissingSignals: classes.article.missing,
      productPages: classes.product.total,
      productMissingSignals: classes.product.missing,
      articleRiskRatio: Number(articleRiskRatio.toFixed(2)),
      productRiskRatio: Number(productRiskRatio.toFixed(2)),
      totalAffectedImpressions: totalImpactedImpressions,
      examples: examples.slice(0, 10),
    },
    suggestedAction:
      'Create page templates that enforce required trust fields by class: article templates must include author/date metadata; product templates must include Product/Offer schema. ' +
      'Treat these fields as required in CMS validation.',
    projectedImpact: Math.round(totalImpactedImpressions * 0.015) + examples.length * 2,
  };
}
