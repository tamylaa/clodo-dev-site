/**
 * Content & enrichment workflow helpers for AnalyticsOrchestrator.
 *
 * Each function receives a `ctx` object produced by `AnalyticsOrchestrator._ctx()`:
 *   { env, siteUrl, tenant, customerConfig, kvGet, kvPut, historyGet, historyPut, historyList, getAiEngineClient }
 *
 * @module orchestrator-content
 */

import { TTL } from '../config/ttl.mjs';

/** Extract a plain string from an AI field that may be a nested object */
function _rwStr(v) {
  if (v == null) {
    return '';
  }
  if (typeof v === 'string') {
    return v;
  }
  if (typeof v === 'object') {
    return v.suggested || v.rewrite || v.new || v.text || v.value || v.content || '';
  }
  return String(v);
}

/**
 * AI Engine: Generate content rewrites for audited pages.
 * Uses AI Engine to produce AI-powered title, description, and H2 improvements
 * for top pages, stored to KV for dashboard display.
 */
export async function runContentRewrites(ctx, consolidatedData) {
  try {
    const aiEngine = await ctx.getAiEngineClient();
    if (!aiEngine.enabled) {
      console.log('[Orchestrator] Content rewrites skipped — AI Engine not available');
      return null;
    }

    // Load content audit
    const contentAudit = await ctx.kvGet('latest-content-audit', 'json');
    if (!contentAudit?.pages?.length) {
      console.log('[Orchestrator] Content rewrites skipped — no content audit data');
      return null;
    }

    const gsc = consolidatedData.gsc || consolidatedData.gscData || {};
    const qpMap = gsc.queryPageMap || gsc.queryPages || [];

    // Build page payloads for the top pages (by GSC data volume)
    const pages = contentAudit.pages
      .map((p) => {
        const url = p.url || '';
        const matchingQueries = qpMap
          .filter((r) => r.page === url)
          .sort((a, b) => b.impressions - a.impressions);
        const score = matchingQueries.reduce(
          (s, r) => s + (r.impressions || 0) + (r.clicks || 0) * 10,
          0
        );
        return {
          url,
          title: p.elements?.title || p.title || '',
          description: p.elements?.metaDescription || p.description || '',
          h1: p.elements?.h1s?.[0] || p.h1 || '',
          wordCount: p.elements?.wordCount || 0,
          h2s: (p.elements?.h2s || []).slice(0, 5),
          targetKeywords: matchingQueries.slice(0, 5).map((q) => q.query),
          score,
        };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 15); // Top 15 pages

    if (pages.length === 0) {
      console.log('[Orchestrator] Content rewrites skipped — no pages with enough data');
      return null;
    }

    const result = await aiEngine.rewriteContent(pages, {
      siteUrl: ctx.siteUrl || '',
      mode: 'production',
    });

    if (result) {
      // Normalize rewrite fields to plain strings BEFORE storing to KV
      // AI Engine may return { suggested: "...", reasoning: "..." } objects
      const rawRewrites = result.rewrites || result.pages || (Array.isArray(result) ? result : []);

      // CRITICAL FIX: Pair each rewrite with original page data by INDEX
      // AI Engine should return rewrites in same order as pages sent
      const normalizedRewrites = Array.isArray(rawRewrites)
        ? rawRewrites.map((rw, idx) => {
            const originalPage = pages[idx]; // Get page by same index

            return {
              ...rw,
              // ALWAYS use original page title/description (most reliable)
              originalTitle:
                originalPage?.title || _rwStr(rw.originalTitle) || _rwStr(rw.currentTitle) || '',
              currentTitle:
                originalPage?.title || _rwStr(rw.currentTitle) || _rwStr(rw.originalTitle) || '',
              originalDescription:
                originalPage?.description ||
                _rwStr(rw.originalDescription) ||
                _rwStr(rw.currentDescription) ||
                '',
              currentDescription:
                originalPage?.description ||
                _rwStr(rw.currentDescription) ||
                _rwStr(rw.originalDescription) ||
                '',
              title: _rwStr(rw.title) || _rwStr(rw.suggested) || _rwStr(rw.rewrite),
              description:
                _rwStr(rw.description) ||
                _rwStr(rw.suggestedDescription) ||
                _rwStr(rw.suggestedMeta) ||
                '',
              reasoning: _rwStr(rw.reasoning) || _rwStr(rw.reason) || '',
              url: rw.url || originalPage?.url || '',
            };
          })
        : [];

      // Store pages reference for fallback
      const simplifiedPages = pages.map((p) => ({
        url: p.url,
        title: p.title,
        description: p.description,
      }));

      // Store rewrites for dashboard
      await ctx.kvPut(
        'latest-content-rewrites',
        JSON.stringify({
          rewrites: normalizedRewrites,
          pages: simplifiedPages,
          generatedAt: new Date().toISOString(),
          pagesProcessed: pages.length,
          aiEnhanced: true,
        }),
        { expirationTtl: TTL.AI_RECOMMENDATIONS }
      );

      console.log(
        `[Orchestrator] ✓ AI content rewrites: ${normalizedRewrites.length} pages enhanced`
      );
    }

    return result;
  } catch (error) {
    console.warn('[Orchestrator] Content rewrites failed:', error.message);
    return null;
  }
}

/**
 * Run PageSpeed Insights audit for top pages.
 * Uses Google's free PSI API to get Core Web Vitals + performance scores.
 *
 * @param {Object} ctx - Orchestrator context
 * @param {Object} consolidatedData - Consolidated analytics data
 * @param {Function} appendHistoryFn - Static appendHistory function for PSI history
 */
export async function runPageSpeedAudit(ctx, consolidatedData, appendHistoryFn) {
  let result;
  let shouldPersistLatest = true;
  let shouldAppendHistory = true;
  try {
    const { runPageSpeedAudit: runPSI } = await import('../extractors/pagespeed.mjs');

    // Pick top pages by clicks OR impressions (pages that appear in search need optimization too)
    const pages = consolidatedData?.gsc?.pages || [];
    let topUrls = pages
      .filter((p) => p.page && (p.clicks || 0) > 0)
      .sort((a, b) => (b.clicks || 0) - (a.clicks || 0))
      .slice(0, 5)
      .map((p) => p.page);

    // If no clicked pages, include pages with impressions (they still need optimization)
    if (topUrls.length === 0) {
      topUrls = pages
        .filter((p) => p.page && (p.impressions || 0) > 0)
        .sort((a, b) => (b.impressions || 0) - (a.impressions || 0))
        .slice(0, 5)
        .map((p) => p.page);
    }

    if (topUrls.length === 0) {
      // No pages with clicks or impressions — try cached data
      const cached = await ctx.kvGet('latest-consolidated', 'json');
      const cachedPages = cached?.gsc?.pages || cached?.gscData?.pages || cached?.pages || [];
      if (cachedPages.length > 0) {
        topUrls = cachedPages
          .filter((p) => p.page && (p.impressions || 0) > 0)
          .sort((a, b) => (b.impressions || 0) - (a.impressions || 0))
          .slice(0, 5)
          .map((p) => p.page || p.url);
        console.log(`[Orchestrator] PageSpeed: using ${topUrls.length} pages from cached data`);
      }
    }

    if (topUrls.length === 0) {
      // No pages with clicks or impressions — fall back to site URL homepage
      let siteUrl = ctx.siteUrl || '';
      // Convert GSC property identifiers to real URLs
      // sc-domain:example.com → https://example.com
      if (siteUrl.startsWith('sc-domain:')) {
        siteUrl = 'https://' + siteUrl.replace('sc-domain:', '');
      }
      if (siteUrl && siteUrl.startsWith('http')) {
        console.log(
          `[Orchestrator] PageSpeed: no pages with clicks/impressions — auditing site homepage: ${siteUrl}`
        );
        topUrls.push(siteUrl);
      }
    }

    if (topUrls.length === 0) {
      // No target URLs available. Reuse last-known-good data when possible instead of
      // overwriting `latest-pagespeed` with an empty payload that blanks the dashboard.
      const cached = await ctx.kvGet('latest-pagespeed', 'json').catch(() => null);
      if (cached?.pages?.length) {
        console.warn(
          '[Orchestrator] PageSpeed: no target URLs available — reusing cached PageSpeed snapshot.'
        );
        result = {
          ...cached,
          stale: true,
          staleReason: 'no_target_urls',
          lastAuditAttemptedAt: new Date().toISOString(),
        };
        shouldPersistLatest = false;
        shouldAppendHistory = false;
      } else {
        console.warn(
          '[Orchestrator] PageSpeed: no SITE_URL available and no cached snapshot. Returning skipped result.'
        );
        result = {
          pages: [],
          errors: [{ url: 'system', error: 'No target URLs available for PageSpeed audit' }],
          summary: { avgPerformanceScore: 0, cwvPassing: 0, cwvFailing: 0, topIssues: [] },
          auditedAt: new Date().toISOString(),
          strategy: 'mobile',
          totalPages: 0,
          successfulPages: 0,
          failedPages: 1,
          skipped: true,
          skipReason: 'no_target_urls',
        };
      }
    } else {
      result = await runPSI(topUrls, {
        apiKey: ctx.env.PAGESPEED_API_KEY || null,
        strategy: 'mobile',
        concurrency: 2,
        timeout: 30000,
      });

      if (result.successfulPages > 0) {
        console.log(
          `[Orchestrator] ✓ PageSpeed audit: ${result.successfulPages} pages — avg score ${result.summary.avgPerformanceScore}/100, CWV: ${result.summary.cwvPassing} pass / ${result.summary.cwvFailing} fail`
        );
      } else {
        console.warn(
          `[Orchestrator] PageSpeed audit returned 0 successful pages. Errors: ${JSON.stringify(result.errors)}`
        );

        const cached = await ctx.kvGet('latest-pagespeed', 'json').catch(() => null);
        if (cached?.pages?.length) {
          console.warn(
            '[Orchestrator] PageSpeed: preserving previous successful snapshot after failed audit.'
          );
          result = {
            ...cached,
            stale: true,
            staleReason: 'latest_audit_failed',
            lastAuditAttemptedAt: new Date().toISOString(),
            lastAuditErrors: result.errors || [],
          };
          shouldPersistLatest = false;
          shouldAppendHistory = false;
        }
      }
    }
  } catch (error) {
    console.warn('[Orchestrator] PageSpeed audit failed:', error.message);
    // Return error result instead of null so the system knows the audit was attempted
    result = {
      pages: [],
      errors: [{ url: 'system', error: error.message }],
      summary: { avgPerformanceScore: 0, cwvPassing: 0, cwvFailing: 0, topIssues: [] },
      auditedAt: new Date().toISOString(),
      strategy: 'mobile',
      totalPages: 0,
      successfulPages: 0,
      failedPages: 1,
      apiError: error.message,
    };
  }

  // Always store the result, whether success or error.
  // Use CONSOLIDATED_DATA (7d) instead of CONTENT_AUDIT (3d) for PageSpeed
  // to survive missed cron cycles without dashboard blanking.
  try {
    if (shouldPersistLatest) {
      await ctx.kvPut('latest-pagespeed', JSON.stringify(result), {
        expirationTtl: TTL.CONSOLIDATED_DATA, // Always use 7d TTL — don't let failed runs expire good data faster
      });
    }
  } catch (kvErr) {
    console.error('[Orchestrator] PageSpeed KV write failed:', kvErr.message);
  }

  // Append slim snapshot to rolling history (30 entries, 90-day TTL)
  if (shouldAppendHistory && result.successfulPages > 0) {
    try {
      await appendHistoryFn(ctx.env, result, ctx.tenant);
    } catch (histErr) {
      console.warn('[Orchestrator] PageSpeed history append failed:', histErr.message);
    }
  }

  return result;
}

/**
 * Run backlink/authority analysis.
 * Uses Ahrefs/Moz if configured, otherwise estimates from GSC data.
 * Also detects backlink changes (gained/lost domains) for the virtuous cycle.
 */
export async function runBacklinkAnalysis(ctx, consolidatedData) {
  try {
    const { analyzeBacklinks } = await import('../extractors/backlinks.mjs');
    const result = await analyzeBacklinks(consolidatedData, ctx.env);

    if (result && !result.error) {
      // ── Detect gained/lost referring domains ──────────────────────
      try {
        const prev = await ctx.kvGet('latest-backlinks', 'json');
        if (prev && !prev.error) {
          const changes = _detectBacklinkChanges(prev, result);
          if (changes.gained.length > 0 || changes.lost.length > 0) {
            result.changes = changes;
            console.log(
              `[Orchestrator] Backlink changes: +${changes.gained.length} gained, -${changes.lost.length} lost`
            );

            // Emit backlink events to marketing worker via platform event bus (non-blocking)
            try {
              const { emitPlatformEvent, PLATFORM_EVENTS } =
                await import('../platform/event-bus.mjs');
              if (changes.gained.length > 0) {
                emitPlatformEvent(
                  ctx.env,
                  PLATFORM_EVENTS.BACKLINK_ADDED,
                  {
                    userId: ctx.tenant?.siteId || 'platform',
                    domains: changes.gained.slice(0, 10),
                    count: changes.gained.length,
                  },
                  { email: null, node: 'visibility-analytics' }
                ).catch(() => {}); /* silent */
              }
              if (changes.lost.length > 0) {
                emitPlatformEvent(
                  ctx.env,
                  PLATFORM_EVENTS.BACKLINK_LOST,
                  {
                    userId: ctx.tenant?.siteId || 'platform',
                    domains: changes.lost.slice(0, 10),
                    count: changes.lost.length,
                  },
                  { email: null, node: 'visibility-analytics' }
                ).catch(() => {}); /* silent */
              }
            } catch {
              /* marketing event non-critical */
            }
          }
        }
      } catch {
        /* change detection non-critical */
      }

      // Store latest backlinks
      await ctx.kvPut('latest-backlinks', JSON.stringify(result), {
        expirationTtl: TTL.AI_FORECAST,
      });

      // Store backlink trend data for sparkline
      await storeBacklinkTrend(ctx, result);

      console.log(
        `[Orchestrator] ✓ Backlink analysis (${result.mode}): authority=${result.estimatedAuthority}, score=${result.authorityScore || result.domainRating || 'N/A'}`
      );
    }

    return result;
  } catch (error) {
    console.warn('[Orchestrator] Backlink analysis failed:', error.message);
    return null;
  }
}

/**
 * Compare previous and current backlink results to detect gained/lost referring domains.
 * @param {Object} prev - Previous backlink result
 * @param {Object} current - Current backlink result
 * @returns {{ gained: string[], lost: string[] }}
 */
function _detectBacklinkChanges(prev, current) {
  const extractDomains = (result) => {
    const domains = new Set();
    // Handle different backlink report formats
    const links = result.backlinks || result.referringDomainsList || [];
    for (const bl of links) {
      const d = bl.sourceDomain || bl.domain || bl.referringDomain;
      if (d) {
        domains.add(d.replace(/^www\./, '').toLowerCase());
      }
    }
    // Also count from topReferringSites if available
    if (result.topReferringSites) {
      for (const site of result.topReferringSites) {
        const d = site.domain || site.site;
        if (d) {
          domains.add(d.replace(/^www\./, '').toLowerCase());
        }
      }
    }
    return domains;
  };

  const prevDomains = extractDomains(prev);
  const currentDomains = extractDomains(current);

  const gained = [...currentDomains].filter((d) => !prevDomains.has(d));
  const lost = [...prevDomains].filter((d) => !currentDomains.has(d));

  return { gained, lost };
}

/**
 * Store backlink trend data for historical sparkline visualization.
 * Maintains 90 days of referring domain counts.
 */
export async function storeBacklinkTrend(ctx, backlinksResult) {
  try {
    const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
    const referringDomains = backlinksResult.referringDomains || 0;

    // Get existing trend data
    const existingTrend = (await ctx.kvGet('backlink-trends', 'json')) || {
      dataPoints: [],
      lastUpdated: null,
    };

    // Add today's data point
    const newDataPoint = {
      date: today,
      referringDomains: referringDomains,
      authorityScore: backlinksResult.authorityScore || backlinksResult.domainRating || 0,
    };

    // Remove old data points (keep only last 90 days)
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - 90);
    const cutoffString = cutoffDate.toISOString().split('T')[0];

    existingTrend.dataPoints = existingTrend.dataPoints.filter(
      (point) => point.date >= cutoffString
    );

    // Add new data point (avoid duplicates for same day)
    const existingIndex = existingTrend.dataPoints.findIndex((point) => point.date === today);
    if (existingIndex >= 0) {
      existingTrend.dataPoints[existingIndex] = newDataPoint;
    } else {
      existingTrend.dataPoints.push(newDataPoint);
    }

    // Sort by date
    existingTrend.dataPoints.sort((a, b) => a.date.localeCompare(b.date));
    existingTrend.lastUpdated = new Date().toISOString();

    // Store updated trend data
    await ctx.kvPut('backlink-trends', JSON.stringify(existingTrend), {
      expirationTtl: TTL.PROGRESS_SNAPSHOT,
    });
  } catch (error) {
    console.warn('[Orchestrator] Failed to store backlink trend:', error.message);
  }
}

/**
 * Generate content briefs from identified gaps and opportunities.
 */
export async function runContentBriefGeneration(
  ctx,
  consolidatedData,
  intelligence,
  intentAnalysis,
  serpAnalysis
) {
  try {
    const { generateContentBriefs } = await import('../analysis/content-briefs.mjs');

    // Load content audit if available
    let contentAudit = null;
    try {
      contentAudit = await ctx.kvGet('latest-content-audit', 'json');
    } catch {
      /* not critical */
    }

    // Pre-fetch NER entities for brief candidates via AI Engine
    let aiEntities = null;
    try {
      const aiEngine = await ctx.getAiEngineClient();
      if (aiEngine?.enabled) {
        const gsc = consolidatedData?.gsc || {};
        const queries = gsc.queries || [];
        // Pick top keywords by impressions as NER candidates
        const topKeywords = queries
          .filter((q) => q.query && q.impressions > 0)
          .sort((a, b) => (b.impressions || 0) - (a.impressions || 0))
          .slice(0, 20)
          .map((q) => ({ url: q.query, text: q.query }));

        if (topKeywords.length > 0) {
          aiEntities = await aiEngine.extractEntities(topKeywords);
        }
      }
    } catch (err) {
      console.warn('[Orchestrator] NER pre-fetch failed (non-critical):', err.message);
    }

    const result = generateContentBriefs(
      consolidatedData,
      intelligence,
      intentAnalysis,
      serpAnalysis,
      contentAudit,
      { maxBriefs: 10, siteUrl: ctx.siteUrl || '', aiEntities }
    );

    if (result.briefs.length > 0) {
      await ctx.kvPut('latest-content-briefs', JSON.stringify(result), {
        expirationTtl: TTL.AI_RECOMMENDATIONS,
      });
      console.log(
        `[Orchestrator] ✓ Content briefs: ${result.briefs.length} briefs generated (traffic potential: +${result.summary.estimatedTotalTrafficPotential} clicks)`
      );
    }

    return result;
  } catch (error) {
    console.warn('[Orchestrator] Content brief generation failed:', error.message);
    return null;
  }
}
