/**
 * Prospect Discovery — Scrapes external APIs to find outbound campaign targets.
 *
 * Data sources (all free-tier compatible):
 *   - Product Hunt API (recently launched products)
 *   - Hacker News Algolia API (Show HN posts, launched startups)
 *   - Reddit API (r/SaaS, r/startups, r/Entrepreneur posts)
 *   - Apollo.io (company + contact enrichment — requires API key)
 *
 * Each source adapter returns normalised prospects that get scored,
 * deduplicated, and stored in the D1 `lead_sources` table.
 *
 * Called by: `scheduled-handler.mjs` during hourly cron.
 *
 * @module outbound/prospect-discovery
 */

import {
  OUTBOUND_SOURCES,
  PROSPECT_STATUS,
  DISCOVERY_LIMITS,
  SCORING_CRITERIA,
  QUALIFICATION_THRESHOLD,
  TARGET_INDUSTRIES,
  SEO_RELEVANT_TECH,
  OUTBOUND_EVENTS,
  HN_QUERY_POOL,
  REDDIT_SUB_POOL,
  REDDIT_SUBS_PER_RUN,
  APOLLO_KEYWORD_GROUPS,
  APOLLO_MAX_PAGES,
  CONVERSION_SUMMARY_KV_PREFIX,
  isPersonalEmail,
} from '../config/outbound-constants.mjs';
import { TTL } from '../config/ttl.mjs';
import { getAndAdvanceIndex, getRedditCursor, setRedditCursor } from './discovery-rotation.mjs';
import {
  scoreDiscoveryProspect,
  mergeScoringIntoRawData,
} from './prospect-scoring.mjs';

// ── Main Orchestrator ───────────────────────────────────────────────────

/**
 * Run the full prospect discovery pipeline.
 *
 * 1. Scrape enabled sources (PH, HN, Reddit, Apollo)
 * 2. Score each prospect
 * 3. Deduplicate against existing lead_sources rows
 * 4. Insert qualified prospects into D1
 * 5. Emit `outbound.prospect_discovered` events
 * 6. Log discovery run to `discovery_runs` table
 *
 * @param {object} env — Worker environment bindings
 * @param {object} [options]
 * @param {string[]} [options.sources] — Specific sources to scrape (default: all)
 * @param {number}   [options.maxPerBatch] — Override max prospects per batch
 * @returns {Promise<DiscoveryResult>}
 */
export async function runDiscovery(env, options = {}) {
  const batchId = `disc-${Date.now()}`;
  const startTime = Date.now();
  const maxPerBatch = options.maxPerBatch || DISCOVERY_LIMITS.MAX_PER_BATCH;
  const siteId =
    typeof options.siteId === 'string' && options.siteId.trim() ? options.siteId.trim() : null;

  /** @type {DiscoveryResult} */
  const result = {
    batchId,
    sources: {},
    totalFound: 0,
    totalStored: 0,
    totalDuplicates: 0,
    totalErrors: 0,
    durationMs: 0,
  };

  // Determine which sources to scrape
  const enabledSources = options.sources || _getEnabledSources(env);

  // ── 1. Scrape all sources in parallel ────────────────────────────────
  const allProspects = [];

  const sourceResults = await Promise.allSettled(
    enabledSources.map(async (source) => {
      const sourceStart = Date.now();
      const prospects = await _scrapeSource(source, env, siteId);
      return { source, prospects, durationMs: Date.now() - sourceStart };
    })
  );

  // ── Read historical source-level conversion rates (campaign feedback loop) ──
  // Written weekly by scheduled-handler._computeOutboundBatchStats.
  // Boosts scores for sources that have historically converted well, and
  // applies a small penalty to sources with very low conversion rates.
  let conversionRates = null;
  try {
    if (siteId) {
      conversionRates = await env.KV_ANALYTICS?.get(
        `${CONVERSION_SUMMARY_KV_PREFIX}${siteId}`,
        'json'
      );
    }
    if (!conversionRates) {
      conversionRates = await env.KV_ANALYTICS?.get('outbound:campaign:conversion-summary', 'json');
    }
  } catch {
    /* non-critical — scoring works without it */
  }

  // ── Optional tenant ICP pattern weights (Phase B) ─────────────────────────
  // When weekly ICP artifact confidence is medium/high, bias scores toward
  // historically converting industries/tech and use the suggested threshold.
  let icpPattern = null;
  let qualificationFloor = DISCOVERY_LIMITS.MIN_SCORE;
  try {
    if (siteId) {
      icpPattern = await env.KV_ANALYTICS?.get(`${ICP_PATTERN_KV_PREFIX}${siteId}`, 'json');
      if (
        icpPattern &&
        typeof icpPattern.suggestedThreshold === 'number' &&
        Number.isFinite(icpPattern.suggestedThreshold)
      ) {
        qualificationFloor = Math.max(35, Math.min(85, Math.round(icpPattern.suggestedThreshold)));
      }
    }
  } catch {
    icpPattern = null;
  }

  const icpConfidence = String(icpPattern?.confidence || '').toLowerCase();
  const icpEnabled = icpConfidence === 'high' || icpConfidence === 'medium';
  const preferredIndustries = new Set(
    (Array.isArray(icpPattern?.topIndustries) ? icpPattern.topIndustries : [])
      .map((row) => String(row?.value || '').trim().toLowerCase())
      .filter(Boolean)
  );
  const preferredTech = new Set(
    (Array.isArray(icpPattern?.topTechStack) ? icpPattern.topTechStack : [])
      .map((row) => String(row?.value || '').trim().toLowerCase())
      .filter(Boolean)
  );

  for (const settled of sourceResults) {
    if (settled.status === 'rejected') {
      // Identify which source failed from the error context
      result.totalErrors++;
      console.error(`[Discovery] Source scrape failed:`, settled.reason?.message || settled.reason);
      continue;
    }
    const { source, prospects, durationMs } = settled.value;
    const sourceResult = {
      found: prospects.length,
      stored: 0,
      duplicates: 0,
      errors: 0,
      errorDetails: [],
      durationMs,
    };
    result.totalFound += prospects.length;

    for (const prospect of prospects) {
      const scorecard = scoreDiscoveryProspect(prospect);
      prospect.score = scorecard.score;
      prospect.source = source;
      prospect.discovery_batch = batchId;
      prospect.raw_data = mergeScoringIntoRawData(
        prospect.raw_data,
        scorecard,
        DISCOVERY_LIMITS.MAX_RAW_DATA
      );

      // Apply source-level conversion signal from historical data.
      // +10 pts for sources converting >5%; -5 pts for sources converting <1%.
      if (conversionRates) {
        const sourceRate = conversionRates[source];
        if (typeof sourceRate === 'number') {
          if (sourceRate >= 0.05) {
            prospect.score = Math.min(100, prospect.score + 10);
          } else if (sourceRate < 0.01 && sourceRate >= 0) {
            prospect.score = Math.max(0, prospect.score - 5);
          }
        }
      }

      // Apply ICP pattern biases when we have enough confidence in weekly data.
      if (icpEnabled) {
        const industry = String(prospect.industry || '').toLowerCase();
        if (industry && preferredIndustries.has(industry)) {
          prospect.score = Math.min(100, prospect.score + 8);
        }

        const stack = String(prospect.tech_stack || prospect.techStack || '')
          .toLowerCase()
          .split(',')
          .map((part) => part.trim())
          .filter(Boolean);
        const hasPreferredTech = stack.some((entry) => preferredTech.has(entry));
        if (hasPreferredTech) {
          prospect.score = Math.min(100, prospect.score + 5);
        }
      }
    }

    const qualified = prospects.filter((p) => p.score >= qualificationFloor);
    allProspects.push(...qualified);
    result.sources[source] = sourceResult;
  }

  // ── 2. Deduplicate and cap ─────────────────────────────────────────
  const uniqueProspects = _deduplicateByDomain(allProspects);
  const cappedProspects = uniqueProspects.slice(0, maxPerBatch);

  // ── 3. Store in D1 and emit events ─────────────────────────────────
  if (env?.DB && cappedProspects.length > 0) {
    // Batch pre-check: fetch existing domains to skip unnecessary INSERTs.
    // D1 has a 100-binding limit, so we chunk the pre-check.
    const existingDomains = new Set();
    const domainList = cappedProspects.map((p) => p.domain);
    for (let i = 0; i < domainList.length; i += 50) {
      const chunk = domainList.slice(i, i + 50);
      const placeholders = chunk.map(() => '?').join(',');
      const rows = await env.DB.prepare(
        `SELECT domain FROM lead_sources WHERE domain IN (${placeholders})`
      )
        .bind(...chunk)
        .all();
      for (const row of rows?.results || []) {
        existingDomains.add(row.domain);
      }
    }

    for (const prospect of cappedProspects) {
      // Skip domains already in DB (avoids INSERT overhead)
      if (existingDomains.has(prospect.domain)) {
        result.totalDuplicates++;
        result.sources[prospect.source].duplicates++;
        continue;
      }
      try {
        const stored = await _storeProspect(env, prospect, siteId);
        if (stored) {
          result.totalStored++;
          result.sources[prospect.source].stored++;
          // NOTE: Discovery events are NOT emitted to save KV writes (free tier: 1,000/day).
          // PQL weight for OUTBOUND_PROSPECT_DISCOVERED is 0 (no engagement signal),
          // and the marketing worker only processes OUTBOUND_PROSPECT_ENRICHED events.
          // The D1 lead_sources table is the source of truth for discovered prospects.
        } else {
          result.totalDuplicates++;
          result.sources[prospect.source].duplicates++;
        }
      } catch (err) {
        // Log but don't fail the batch for individual insert errors
        console.warn(`[Discovery] Failed to store prospect ${prospect.domain}:`, err.message);
        result.totalErrors++;
      }
    }
  }

  // ── 4. Log discovery run ───────────────────────────────────────────
  result.durationMs = Date.now() - startTime;

  if (env?.DB) {
    try {
      await _logDiscoveryRun(env, batchId, result);
    } catch (err) {
      console.warn('[Discovery] Failed to log discovery run:', err.message);
    }
  }

  // Save last run metadata to KV for admin dashboard
  if (env?.KV_ANALYTICS) {
    try {
      await env.KV_ANALYTICS.put('outbound:discovery:last', JSON.stringify(result), {
        expirationTtl: TTL.OUTBOUND_DISCOVERY,
      });
    } catch {
      /* silent */
    }
  }

  console.log(
    `[Discovery] Batch ${batchId}: found=${result.totalFound}, stored=${result.totalStored}, dupes=${result.totalDuplicates}, errors=${result.totalErrors}, ${result.durationMs}ms`
  );

  return result;
}

// ── Source Adapters ─────────────────────────────────────────────────────

/**
 * Determine which sources are enabled based on env secrets.
 * Sources are enabled if their API keys are present (or if they're free/keyless).
 */
function _getEnabledSources(env) {
  return [
    OUTBOUND_SOURCES.PRODUCT_HUNT,
    OUTBOUND_SOURCES.HACKER_NEWS,
    OUTBOUND_SOURCES.REDDIT, // Now keyless
    OUTBOUND_SOURCES.GITHUB, // GitHub Trending — keyless
    ...(env?.APOLLO_API_KEY ? [OUTBOUND_SOURCES.APOLLO] : []),
  ];
}

/**
 * Scrape a single source and return normalised prospects.
 * @param {string} source — One of OUTBOUND_SOURCES values
 * @param {object} env
 * @returns {Promise<Prospect[]>}
 */
async function _scrapeSource(source, env, siteId = null) {
  switch (source) {
    case OUTBOUND_SOURCES.PRODUCT_HUNT:
      return _scrapeProductHunt(env);
    case OUTBOUND_SOURCES.HACKER_NEWS:
      return _scrapeHackerNews(env, siteId);
    case OUTBOUND_SOURCES.REDDIT:
      return _scrapeReddit(env, siteId);
    case OUTBOUND_SOURCES.APOLLO:
      return _scrapeApollo(env, siteId);
    case OUTBOUND_SOURCES.GITHUB:
      return _scrapeGitHubTrending(env);
    default:
      console.warn(`[Discovery] Unknown source: ${source}`);
      return [];
  }
}

// ── Product Hunt Adapter ────────────────────────────────────────────────

/**
 * Scrape Product Hunt for recently launched products.
 * Uses the public Product Hunt API (no auth required for basic listing).
 *
 * @param {object} env
 * @returns {Promise<Prospect[]>}
 */
async function _scrapeProductHunt(env) {
  const prospects = [];

  try {
    // Use Product Hunt's public Atom feed — no OAuth, no API key required.
    // Returns the ~50 most recent launches in Atom XML format.
    const response = await fetch('https://www.producthunt.com/feed', {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; VisibilityBot/1.0; +https://visibility.clodo.dev)',
        Accept: 'application/atom+xml, application/xml, text/xml, */*',
      },
    });

    if (!response.ok) {
      throw new Error(`PH Atom feed returned ${response.status}`);
    }

    const xml = await response.text();

    // PH serves Atom format — parse <entry> blocks (not RSS <item>)
    const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/gi)];

    // Cap subrequests: PH redirect-following + TLD probing can generate 300+ fetches.
    // Workers free tier allows 1000 subrequests but we share budget with enrichment.
    const PH_MAX_REDIRECTS = 15; // Max entries to follow redirects for
    const PH_MAX_TLD_PROBES = 3; // TLDs to probe per entry (was 6)
    let redirectCount = 0;

    for (const [, entryXml] of entries) {
      const title = (entryXml.match(/<title>(.*?)<\/title>/) || [])[1]?.trim();
      const phLink = (entryXml.match(/<link[^>]+href="([^"]+)"/) || [])[1]?.trim();
      const content = (entryXml.match(/<content[^>]*>([\s\S]*?)<\/content>/) || [])[1] || '';

      if (!title) {
        continue;
      }

      // Decode HTML entities in content to extract the redirect URL
      const decoded = content
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&')
        .replace(/&quot;/g, '"');

      // The content contains a "Link" pointing to /r/p/{id}?app_id=339 — a redirect to the real site.
      // Try to follow it to discover the actual product domain.
      const redirectMatch = decoded.match(/href="(https:\/\/www\.producthunt\.com\/r\/p\/[^"]+)"/);
      let domain = null;
      let sourceUrl = phLink || '';

      if (redirectMatch && redirectCount < PH_MAX_REDIRECTS) {
        redirectCount++;
        try {
          const redir = await fetch(redirectMatch[1], {
            redirect: 'follow',
            headers: {
              'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            },
            signal: AbortSignal.timeout(4000),
          });
          // If redirect was followed, redir.url is the actual product website
          if (redir.redirected && redir.url) {
            domain = _extractDomain(redir.url);
            sourceUrl = redir.url;
          }
        } catch {
          /* redirect failed — try slug fallback below */
        }
      }

      // Fallback: derive domain from product slug (e.g., "Sanota" → sanota.com)
      if (!domain || _isBlockedDomain(domain) || domain.includes('producthunt.com')) {
        const slug = title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '')
          .slice(0, 30);
        // Try common TLDs with a fast HEAD probe (capped to save subrequests)
        const tlds = ['.com', '.io', '.app'].slice(0, PH_MAX_TLD_PROBES);
        for (const tld of tlds) {
          try {
            const probe = await fetch(`https://${slug}${tld}`, {
              method: 'HEAD',
              redirect: 'follow',
              signal: AbortSignal.timeout(2000),
            });
            if (probe.ok || probe.status === 403 || probe.status === 301) {
              domain = `${slug}${tld}`;
              sourceUrl = `https://${slug}${tld}`;
              break;
            }
          } catch {
            /* probe failed, try next */
          }
        }
      }

      if (!domain || _isBlockedDomain(domain) || domain.includes('producthunt.com')) {
        continue;
      }

      // Extract description from content text
      const descText = decoded.replace(/<[^>]+>/g, '').trim();
      const phSlug = (title || domain)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .slice(0, 40);

      prospects.push({
        source_id: `ph-atom-${phSlug}`,
        domain,
        company_name: title || domain,
        description: _truncate(descText, DISCOVERY_LIMITS.MAX_DESCRIPTION),
        industry: _inferIndustry(title || '', descText),
        source_url: sourceUrl,
        raw_data: _truncateJSON({ title, phLink, domain }),
      });
    }
  } catch (err) {
    console.error('[Discovery:PH]', err.message);
  }

  return prospects.slice(0, DISCOVERY_LIMITS.PH_DAILY);
}

// ── Hacker News Adapter ─────────────────────────────────────────────────

/**
 * Scrape Hacker News via Algolia API with query rotation and pagination.
 * Each cron run uses a different query from HN_QUERY_POOL (via KV rotation).
 * Fetches up to 2 pages per query for deeper coverage.
 *
 * @param {object} env
 * @returns {Promise<Prospect[]>}
 */
async function _scrapeHackerNews(env, siteId = null) {
  const prospects = [];

  try {
    const weekAgo = Math.floor((Date.now() - 7 * 86400000) / 1000);

    // Rotate through query pool
    const queryIndex = await getAndAdvanceIndex(
      env?.KV_ANALYTICS,
      'hn',
      HN_QUERY_POOL.length,
      siteId
    );
    const { query: searchQuery, tag } = HN_QUERY_POOL[queryIndex] || HN_QUERY_POOL[0];
    const hitsPerPage = Math.min(DISCOVERY_LIMITS.HN_DAILY, 50);

    // Fetch up to 2 pages per query for deeper coverage
    for (let page = 0; page < 2; page++) {
      const url = `https://hn.algolia.com/api/v1/search?query=${encodeURIComponent(searchQuery)}&tags=${tag}&numericFilters=created_at_i>${weekAgo}&hitsPerPage=${hitsPerPage}&page=${page}`;

      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`HN Algolia returned ${response.status}`);
      }

      const data = await response.json();
      const hits = data?.hits || [];
      if (hits.length === 0) {
        break;
      } // No more results

      for (const hit of hits) {
        const postUrl = hit.url;
        if (!postUrl) {
          continue;
        }

        const domain = _extractDomain(postUrl);
        if (!domain || _isBlockedDomain(domain)) {
          continue;
        }

        const title = (hit.title || '').replace(/^(Show|Launch)\s+HN:\s*/i, '').trim();
        const companyName = _extractCompanyName(title, domain);

        prospects.push({
          source_id: `hn-${hit.objectID}`,
          domain,
          company_name: companyName,
          description: _truncate(title, DISCOVERY_LIMITS.MAX_DESCRIPTION),
          industry: _inferIndustry(title, ''),
          source_url: postUrl,
          raw_data: _truncateJSON({
            objectID: hit.objectID,
            points: hit.points,
            num_comments: hit.num_comments,
            created_at: hit.created_at,
            query: searchQuery,
          }),
        });
      }

      // Stop if we have enough or if Algolia returned fewer than requested
      if (prospects.length >= DISCOVERY_LIMITS.HN_DAILY || hits.length < hitsPerPage) {
        break;
      }
    }
  } catch (err) {
    console.error('[Discovery:HN]', err.message);
  }

  return prospects.slice(0, DISCOVERY_LIMITS.HN_DAILY);
}

// ── Reddit Adapter ──────────────────────────────────────────────────────

/**
 * Scrape Reddit for startup/SaaS launch posts.
 * Uses public .json endpoints (no API key required).
 *
 * Rotates through REDDIT_SUB_POOL (12+ subs), picking REDDIT_SUBS_PER_RUN
 * per cron cycle. Uses `after` cursor for deeper page coverage.
 *
 * @param {object} env
 * @returns {Promise<Prospect[]>}
 */
async function _scrapeReddit(env, siteId = null) {
  const prospects = [];

  // Pick subreddits for this run via rotation
  const startIdx = await getAndAdvanceIndex(
    env?.KV_ANALYTICS,
    'reddit',
    Math.ceil(REDDIT_SUB_POOL.length / REDDIT_SUBS_PER_RUN),
    siteId
  );
  const offset = startIdx * REDDIT_SUBS_PER_RUN;
  const subreddits = [];
  for (let i = 0; i < REDDIT_SUBS_PER_RUN; i++) {
    subreddits.push(REDDIT_SUB_POOL[(offset + i) % REDDIT_SUB_POOL.length]);
  }

  const perSub = Math.floor(DISCOVERY_LIMITS.REDDIT_DAILY / subreddits.length);

  for (const sub of subreddits) {
    try {
      // Get stored cursor for deeper pagination
      const afterCursor = await getRedditCursor(env?.KV_ANALYTICS, sub, siteId);
      const cursorParam = afterCursor ? `&after=${afterCursor}` : '';

      const subResp = await fetch(
        `https://www.reddit.com/r/${sub}/new.json?limit=${perSub}&t=week${cursorParam}`,
        {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) VisibilityBot/1.0',
          },
        }
      );

      if (!subResp.ok) {
        console.warn(`[Discovery:Reddit] Failed to fetch r/${sub}: ${subResp.status}`);
        if (subResp.status === 429) {
          await new Promise((r) => setTimeout(r, 2000));
        }
        continue;
      }
      const subData = await subResp.json();
      const posts = subData?.data?.children || [];

      // Store cursor for next run
      const nextCursor = subData?.data?.after || null;
      await setRedditCursor(env?.KV_ANALYTICS, sub, nextCursor, siteId);

      for (const { data: post } of posts) {
        const SKIP_DOMAINS = new Set([
          'imgur.com',
          'i.redd.it',
          'v.redd.it',
          'youtube.com',
          'youtu.be',
          'twitter.com',
          'x.com',
        ]);
        let url = null;
        let domain = null;

        if (!post.is_self && post.url) {
          // Link post — use the URL directly
          url = post.url;
          domain = _extractDomain(url);
        } else if (post.is_self && post.selftext) {
          // Self-post — extract the first external URL from the text body.
          // Most startup launch posts on r/SaaS, r/startups etc. are self-posts
          // that mention their product URL in the body.
          const urlMatch = post.selftext.match(/https?:\/\/[^\s)\]>"',]+/g);
          if (urlMatch) {
            for (const candidate of urlMatch) {
              const d = _extractDomain(candidate);
              if (d && !_isBlockedDomain(d) && !SKIP_DOMAINS.has(d) && !d.includes('reddit.com')) {
                url = candidate;
                domain = d;
                break;
              }
            }
          }
        }

        if (!domain || _isBlockedDomain(domain) || SKIP_DOMAINS.has(domain)) {
          continue;
        }

        prospects.push({
          source_id: `reddit-${post.id}`,
          domain,
          company_name: domain,
          description: _truncate(post.title, DISCOVERY_LIMITS.MAX_DESCRIPTION),
          industry: _inferIndustry(post.title, sub),
          source_url: url,
          raw_data: _truncateJSON({
            id: post.id,
            subreddit: sub,
            score: post.score,
            num_comments: post.num_comments,
          }),
        });
      }
    } catch (subErr) {
      console.warn(`[Discovery:Reddit] r/${sub} failed:`, subErr.message);
    }
  }

  return _deduplicateByDomain(prospects).slice(0, DISCOVERY_LIMITS.REDDIT_DAILY);
}

// ── Apollo Adapter ──────────────────────────────────────────────────────

/**
 * Scrape Apollo.io for company + contact data.
 * Requires APOLLO_API_KEY env var (free tier: 10k records/month).
 *
 * Rotates through APOLLO_KEYWORD_GROUPS and paginates up to APOLLO_MAX_PAGES
 * per cron run for broader coverage.
 *
 * @param {object} env
 * @returns {Promise<Prospect[]>}
 */
async function _scrapeApollo(env, siteId = null) {
  if (!env?.APOLLO_API_KEY) {
    return [];
  }

  const prospects = [];

  try {
    // Rotate keyword groups each run
    const groupIndex = await getAndAdvanceIndex(
      env?.KV_ANALYTICS,
      'apollo',
      APOLLO_KEYWORD_GROUPS.length,
      siteId
    );
    const keywords = APOLLO_KEYWORD_GROUPS[groupIndex] || APOLLO_KEYWORD_GROUPS[0];
    const perPage = Math.min(DISCOVERY_LIMITS.APOLLO_DAILY, 100);

    // Paginate up to APOLLO_MAX_PAGES pages
    for (let page = 1; page <= APOLLO_MAX_PAGES; page++) {
      const response = await fetch('https://api.apollo.io/api/v1/organizations/search', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Cache-Control': 'no-cache',
          'X-Api-Key': env.APOLLO_API_KEY,
        },
        body: JSON.stringify({
          page,
          per_page: perPage,
          organization_num_employees_ranges: ['1,10', '11,50', '51,200'],
          q_organization_keyword_tags: keywords,
        }),
      });

      if (!response.ok) {
        const errBody = await response.text().catch(() => '');
        throw new Error(`Apollo API returned ${response.status}: ${errBody.slice(0, 200)}`);
      }

      const data = await response.json();
      const companies = data?.organizations || data?.accounts || [];
      if (companies.length === 0) {
        break;
      } // No more results

      for (const company of companies) {
        const domain = company.primary_domain || _extractDomain(company.website_url || '');
        if (!domain || _isBlockedDomain(domain)) {
          continue;
        }

        prospects.push({
          source_id: `apollo-${company.id}`,
          domain,
          company_name: company.name,
          description: _truncate(
            company.short_description || company.seo_description || '',
            DISCOVERY_LIMITS.MAX_DESCRIPTION
          ),
          industry: company.industry || _inferIndustry(company.short_description || '', ''),
          employee_range: _mapEmployeeRange(company.estimated_num_employees),
          linkedin_url: company.linkedin_url,
          source_url: company.website_url || `https://${domain}`,
          raw_data: _truncateJSON({
            id: company.id,
            industry: company.industry,
            employees: company.estimated_num_employees,
            founded_year: company.founded_year,
            annual_revenue: company.annual_revenue,
            keywords: keywords.join(','),
          }),
        });
      }

      // Stop if we have enough or if Apollo returned fewer than requested
      if (prospects.length >= DISCOVERY_LIMITS.APOLLO_DAILY || companies.length < perPage) {
        break;
      }
    }
  } catch (err) {
    console.error('[Discovery:Apollo]', err.message);
  }

  return prospects.slice(0, DISCOVERY_LIMITS.APOLLO_DAILY);
}

// ── Scoring ─────────────────────────────────────────────────────────────

// ── GitHub Trending Adapter ─────────────────────────────────────────────

/**
 * Scrape GitHub Trending page (HTML) for repos with homepage URLs.
 * Keyless — GitHub trending is a public page. Extracts repo names
 * and follows their homepage links for prospect domains.
 *
 * @param {object} env
 * @returns {Promise<Prospect[]>}
 */
async function _scrapeGitHubTrending(env) {
  const prospects = [];

  try {
    const response = await fetch(
      'https://github.com/trending?since=weekly&spoken_language_code=en',
      {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; VisibilityBot/1.0)',
          Accept: 'text/html',
        },
      }
    );

    if (!response.ok) {
      throw new Error(`GitHub Trending returned ${response.status}`);
    }

    const html = await response.text();

    // Parse trending repos: extract article blocks with repo links
    // GitHub trending HTML contains <article class="Box-row"> blocks
    const repoPattern =
      /<h2[^>]*class="[^"]*lh-condensed[^"]*"[^>]*>\s*<a[^>]*href="\/([^"]+)"[^>]*>/g;
    const descPattern = /<p[^>]*class="[^"]*col-9[^"]*"[^>]*>([\s\S]*?)<\/p>/g;

    const repos = [];
    let match;
    while ((match = repoPattern.exec(html)) !== null) {
      repos.push({ fullName: match[1].trim() });
    }

    let idx = 0;
    while ((match = descPattern.exec(html)) !== null) {
      if (idx < repos.length) {
        repos[idx].description = match[1].replace(/<[^>]+>/g, '').trim();
      }
      idx++;
    }

    // For each repo, check if it has a homepage URL via the GitHub API (no auth, rate limited 60/hr)
    // Only probe top repos to stay within subrequest budget
    const maxProbes = Math.min(repos.length, DISCOVERY_LIMITS.GITHUB_DAILY);

    for (let i = 0; i < maxProbes; i++) {
      const repo = repos[i];
      if (!repo?.fullName) {
        continue;
      }

      try {
        const apiResp = await fetch(`https://api.github.com/repos/${repo.fullName}`, {
          headers: {
            'User-Agent': 'VisibilityBot/1.0',
            Accept: 'application/vnd.github.v3+json',
          },
          signal: AbortSignal.timeout(4000),
        });

        if (!apiResp.ok) {
          // Rate limited — stop probing
          if (apiResp.status === 403 || apiResp.status === 429) {
            break;
          }
          continue;
        }

        const repoData = await apiResp.json();
        const homepage = repoData.homepage;
        if (!homepage) {
          continue;
        }

        const domain = _extractDomain(homepage);
        if (!domain || _isBlockedDomain(domain)) {
          continue;
        }

        prospects.push({
          source_id: `gh-${repoData.id}`,
          domain,
          company_name: _extractCompanyName(repoData.name || '', domain),
          description: _truncate(
            repoData.description || repo.description || '',
            DISCOVERY_LIMITS.MAX_DESCRIPTION
          ),
          industry: _inferIndustry(repoData.description || '', repoData.language || ''),
          source_url: homepage,
          raw_data: _truncateJSON({
            fullName: repo.fullName,
            stars: repoData.stargazers_count,
            language: repoData.language,
            forks: repoData.forks_count,
          }),
        });
      } catch {
        /* probe failed — continue */
      }
    }
  } catch (err) {
    console.error('[Discovery:GitHub]', err.message);
  }

  return prospects.slice(0, DISCOVERY_LIMITS.GITHUB_DAILY);
}

// ── Scoring (continued) ─────────────────────────────────────────────────

/**
 * Score a prospect on a 0-100 scale based on available signals.
 * @param {Prospect} prospect
 * @returns {number}
 */
export function _scoreProspect(prospect) {
  return scoreDiscoveryProspect(prospect).score;
}

// ── D1 Persistence ──────────────────────────────────────────────────────

/**
 * Store a prospect in lead_sources using INSERT OR IGNORE for efficient dedup.
 * Returns true if stored (new row), false if duplicate.
 *
 * @param {object} env
 * @param {Prospect} prospect
 * @returns {Promise<boolean>}
 */
async function _storeProspect(env, prospect, _siteId = null) {
  // Discovery always writes to the global pool (site_id = NULL).
  // Tenant ownership is recorded in lead_claims, never on lead_sources.
  // The _siteId parameter is intentionally ignored.
  const result = await env.DB.prepare(
    `
    INSERT OR IGNORE INTO lead_sources (
      source, source_id, domain, company_name, description,
      industry, employee_range, tech_stack, contact_email,
      contact_name, contact_title, linkedin_url, source_url,
      score, status, discovery_batch, raw_data, site_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
  `
  )
    .bind(
      prospect.source,
      prospect.source_id || null,
      prospect.domain,
      prospect.company_name || null,
      prospect.description || null,
      prospect.industry || null,
      prospect.employee_range || null,
      prospect.tech_stack || null,
      prospect.contact_email || null,
      prospect.contact_name || null,
      prospect.contact_title || null,
      prospect.linkedin_url || null,
      prospect.source_url || null,
      prospect.score || 0,
      PROSPECT_STATUS.NEW,
      prospect.discovery_batch || null,
      prospect.raw_data || null
    )
    .run();

  // INSERT OR IGNORE returns changes=0 on duplicate
  return (result?.meta?.changes ?? 0) > 0;
}

/**
 * Log a discovery run to the discovery_runs table.
 */
async function _logDiscoveryRun(env, batchId, result) {
  for (const [source, data] of Object.entries(result.sources)) {
    await env.DB.prepare(
      `
      INSERT INTO discovery_runs (
        batch_id, source, found, stored, duplicates, errors,
        error_details, duration_ms
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `
    )
      .bind(
        batchId,
        source,
        data.found || 0,
        data.stored || 0,
        data.duplicates || 0,
        data.errors || 0,
        data.errorDetails?.length > 0 ? JSON.stringify(data.errorDetails) : null,
        data.durationMs || 0
      )
      .run();
  }
}

// ── Admin Query Helpers ─────────────────────────────────────────────────

/**
 * Get prospect pipeline stats for admin dashboard.
 * @param {object} env
 * @returns {Promise<object>}
 */
export async function getProspectPipeline(env) {
  if (!env?.DB) {
    return { total: 0, bySource: {}, byStatus: {}, avgScore: 0 };
  }

  const [totalRow, sourceRows, statusRows, avgRow] = await Promise.all([
    env.DB.prepare('SELECT COUNT(*) as count FROM lead_sources').first(),
    env.DB.prepare('SELECT source, COUNT(*) as count FROM lead_sources GROUP BY source').all(),
    env.DB.prepare('SELECT status, COUNT(*) as count FROM lead_sources GROUP BY status').all(),
    env.DB.prepare('SELECT AVG(score) as avg FROM lead_sources').first(),
  ]);

  const bySource = {};
  for (const row of sourceRows?.results || []) {
    bySource[row.source] = row.count;
  }

  const byStatus = {};
  for (const row of statusRows?.results || []) {
    byStatus[row.status] = row.count;
  }

  return {
    total: totalRow?.count || 0,
    bySource,
    byStatus,
    avgScore: Math.round(avgRow?.avg || 0),
  };
}

/**
 * Get data quality metrics for the prospect pipeline.
 * Surfaces blockers and warnings for Phase 2+ readiness.
 * @param {object} env
 * @returns {Promise<object>}
 */
export async function getDataQuality(env) {
  if (!env?.DB) {
    return { score: 0, checks: [], blockers: [], warnings: [] };
  }

  const checks = [];
  const blockers = [];
  const warnings = [];
  let qualityScore = 100;

  // 1. Contact email coverage
  const emailRow = await env.DB.prepare(
    "SELECT COUNT(*) as total, SUM(CASE WHEN contact_email IS NOT NULL AND contact_email != '' THEN 1 ELSE 0 END) as with_email FROM lead_sources"
  ).first();
  const total = emailRow?.total || 0;
  const withEmail = emailRow?.with_email || 0;
  const emailPct = total > 0 ? Math.round((withEmail / total) * 100) : 0;
  checks.push({
    name: 'Contact Email Coverage',
    value: `${withEmail}/${total} (${emailPct}%)`,
    ok: emailPct >= 20,
  });
  if (emailPct < 5) {
    blockers.push({
      id: 'NO_CONTACT_EMAILS',
      severity: 'critical',
      message: `Only ${emailPct}% of prospects have contact emails — Phase 2 outreach cannot proceed without emails. Need enrichment pipeline (Apollo.io or Hunter.io) to fill this gap.`,
    });
    qualityScore -= 40;
  } else if (emailPct < 20) {
    warnings.push({
      id: 'LOW_EMAIL_COVERAGE',
      message: `Only ${emailPct}% email coverage — enrichment pipeline needed to improve before outreach.`,
    });
    qualityScore -= 20;
  }

  // 2. Company name quality (detect long sentence-like names)
  const nameRow = await env.DB.prepare(
    "SELECT COUNT(*) as bad FROM lead_sources WHERE LENGTH(company_name) > 40 OR company_name LIKE '%I built%' OR company_name LIKE '%I made%' OR company_name LIKE '%I rewrote%'"
  ).first();
  const badNames = nameRow?.bad || 0;
  const namePct = total > 0 ? Math.round(((total - badNames) / total) * 100) : 0;
  checks.push({
    name: 'Company Name Quality',
    value: `${total - badNames}/${total} clean (${namePct}%)`,
    ok: namePct >= 80,
  });
  if (namePct < 60) {
    warnings.push({
      id: 'POOR_COMPANY_NAMES',
      message: `${badNames} prospects have sentence-like company names instead of real company names — HN title extraction needs improvement.`,
    });
    qualityScore -= 10;
  }

  // 3. Industry diversity (not all "Tech" fallback)
  const industryRow = await env.DB.prepare(
    "SELECT COUNT(DISTINCT industry) as unique_industries, SUM(CASE WHEN industry = 'Tech' THEN 1 ELSE 0 END) as tech_fallback FROM lead_sources"
  ).first();
  const uniqueIndustries = industryRow?.unique_industries || 0;
  const techFallback = industryRow?.tech_fallback || 0;
  const techPct = total > 0 ? Math.round((techFallback / total) * 100) : 0;
  checks.push({
    name: 'Industry Classification',
    value: `${uniqueIndustries} categories, ${techPct}% generic "Tech"`,
    ok: techPct < 50,
  });
  if (techPct >= 60) {
    warnings.push({
      id: 'WEAK_INDUSTRY_CLASSIFICATION',
      message: `${techPct}% of prospects classified as generic "Tech" — need richer source data or NLP-based classification.`,
    });
    qualityScore -= 10;
  }

  // 4. Source diversity
  const sourceRow = await env.DB.prepare(
    'SELECT COUNT(DISTINCT source) as unique_sources FROM lead_sources'
  ).first();
  const uniqueSources = sourceRow?.unique_sources || 0;
  checks.push({
    name: 'Source Diversity',
    value: `${uniqueSources} source(s)`,
    ok: uniqueSources >= 2,
  });
  if (uniqueSources <= 1) {
    warnings.push({
      id: 'SINGLE_SOURCE',
      message: `Only ${uniqueSources} source active — add Reddit (free with OAuth app) and Apollo.io (free 10k/month) for diversified pipeline.`,
    });
    qualityScore -= 10;
  }

  // 5. Score distribution
  const qualifiedRow = await env.DB.prepare(
    'SELECT COUNT(*) as qualified FROM lead_sources WHERE score >= 50'
  ).first();
  const qualified = qualifiedRow?.qualified || 0;
  const qualifiedPct = total > 0 ? Math.round((qualified / total) * 100) : 0;
  checks.push({
    name: 'Qualified Prospects (score >= 50)',
    value: `${qualified}/${total} (${qualifiedPct}%)`,
    ok: qualifiedPct >= 30,
  });
  if (qualifiedPct < 10) {
    warnings.push({
      id: 'LOW_QUALIFICATION_RATE',
      message: `Only ${qualifiedPct}% pass qualification threshold — scoring criteria may be too strict, or source quality too low.`,
    });
    qualityScore -= 10;
  }

  // 6. Employee/size data
  const sizeRow = await env.DB.prepare(
    'SELECT COUNT(*) as with_size FROM lead_sources WHERE employee_range IS NOT NULL'
  ).first();
  const withSize = sizeRow?.with_size || 0;
  const sizePct = total > 0 ? Math.round((withSize / total) * 100) : 0;
  checks.push({
    name: 'Company Size Data',
    value: `${withSize}/${total} (${sizePct}%)`,
    ok: sizePct >= 20,
  });
  if (sizePct < 5) {
    warnings.push({
      id: 'NO_SIZE_DATA',
      message: `${sizePct}% have company size data — HN/Reddit don't provide this, need Apollo enrichment.`,
    });
    qualityScore -= 5;
  }

  return {
    score: Math.max(0, qualityScore),
    grade:
      qualityScore >= 80
        ? 'A'
        : qualityScore >= 60
          ? 'B'
          : qualityScore >= 40
            ? 'C'
            : qualityScore >= 20
              ? 'D'
              : 'F',
    total,
    checks,
    blockers,
    warnings,
    phase2Ready: blockers.length === 0,
    nextSteps: _getNextSteps(blockers, warnings),
  };
}

/**
 * Generate actionable next steps from quality issues.
 */
function _getNextSteps(blockers, warnings) {
  const steps = [];
  const ids = new Set([...blockers.map((b) => b.id), ...warnings.map((w) => w.id)]);

  if (ids.has('NO_CONTACT_EMAILS') || ids.has('LOW_EMAIL_COVERAGE')) {
    steps.push({
      priority: 1,
      action: 'Add enrichment pipeline — integrate Apollo.io or Hunter.io to fill contact emails',
      effort: 'Phase 2a',
    });
  }
  if (ids.has('SINGLE_SOURCE')) {
    steps.push({
      priority: 2,
      action:
        'Enable Reddit source — register Reddit OAuth app (free), add REDDIT_CLIENT_ID + REDDIT_CLIENT_SECRET to .dev.vars',
      effort: '15 min',
    });
    steps.push({
      priority: 3,
      action:
        'Enable Apollo source — sign up at apollo.io (free 10k records/mo), add APOLLO_API_KEY to .dev.vars',
      effort: '10 min',
    });
  }
  if (ids.has('POOR_COMPANY_NAMES')) {
    steps.push({
      priority: 4,
      action: 'Re-run discovery after company name extraction fix (already patched this session)',
      effort: 'Automatic',
    });
  }
  if (ids.has('NO_SIZE_DATA')) {
    steps.push({
      priority: 5,
      action: 'Apollo enrichment will auto-populate employee_range and industry',
      effort: 'Phase 2a',
    });
  }

  return steps.sort((a, b) => a.priority - b.priority);
}

/**
 * Get recent discovery run history for admin dashboard.
 * @param {object} env
 * @param {number} [limit=10]
 * @returns {Promise<object[]>}
 */
export async function getDiscoveryHistory(env, limit = 10) {
  if (!env?.DB) {
    return [];
  }

  const rows = await env.DB.prepare(
    `
    SELECT batch_id, source, found, stored, duplicates, errors, duration_ms, created_at
    FROM discovery_runs
    ORDER BY created_at DESC
    LIMIT ?
  `
  )
    .bind(limit)
    .all();

  return rows?.results || [];
}

/**
 * Get recent prospects for admin dashboard.
 * @param {object} env
 * @param {object} [options]
 * @param {number} [options.limit=25]
 * @param {string} [options.status]
 * @param {string} [options.source]
 * @returns {Promise<object[]>}
 */
export async function getRecentProspects(env, options = {}) {
  if (!env?.DB) {
    return [];
  }

  const { limit = 25, status, source } = options;
  let query =
    'SELECT id, source, domain, company_name, industry, score, status, contact_email, contact_name, description, tech_stack, raw_data, source_url, enriched_at, created_at FROM lead_sources';
  const conditions = [];
  const params = [];

  if (status) {
    conditions.push('status = ?');
    params.push(status);
  }
  if (source) {
    conditions.push('source = ?');
    params.push(source);
  }

  if (conditions.length > 0) {
    query += ' WHERE ' + conditions.join(' AND ');
  }

  query += ' ORDER BY created_at DESC LIMIT ?';
  params.push(limit);

  const stmt = env.DB.prepare(query);
  const rows = await stmt.bind(...params).all();

  return rows?.results || [];
}

// ── Utility Functions ───────────────────────────────────────────────────

/**
 * Extract clean domain from a URL.
 * @param {string} url
 * @returns {string|null}
 */
export function _extractDomain(url) {
  if (!url || typeof url !== 'string') {
    return null;
  }
  try {
    // Add protocol if missing
    let normalized = url.trim();
    if (!normalized.match(/^https?:\/\//i)) {
      normalized = 'https://' + normalized;
    }
    const parsed = new URL(normalized);
    let hostname = parsed.hostname.toLowerCase();
    // Remove www prefix
    hostname = hostname.replace(/^www\./, '');
    // Validate it looks like a real domain
    if (!hostname.includes('.') || hostname.length < 4) {
      return null;
    }
    return hostname;
  } catch {
    return null;
  }
}

/**
 * Check if a domain should be excluded from discovery.
 */
function _isBlockedDomain(domain) {
  const blocked = [
    // Major platforms (not prospects)
    'google.com',
    'facebook.com',
    'twitter.com',
    'x.com',
    'linkedin.com',
    'github.com',
    'youtube.com',
    'reddit.com',
    'medium.com',
    'wikipedia.org',
    'amazon.com',
    'apple.com',
    'microsoft.com',
    // Link shorteners
    'bit.ly',
    't.co',
    'goo.gl',
    'tinyurl.com',
    // File hosting
    'imgur.com',
    'dropbox.com',
    'drive.google.com',
    // Our own domains
    'clodo.dev',
    'wetechfounders.workers.dev',
  ];
  if (blocked.includes(domain)) {
    return true;
  }

  // Block hosting platform subdomains (not real company domains)
  const hostingPlatforms = [
    '.github.io',
    '.gitlab.io',
    '.netlify.app',
    '.vercel.app',
    '.railway.app',
    '.herokuapp.com',
    '.fly.dev',
    '.render.com',
    '.surge.sh',
    '.web.app',
    '.firebaseapp.com',
    '.cloudflare.dev',
    '.workers.dev',
    '.pages.dev',
    '.onrender.com',
    '.up.railway.app',
    '.repl.co',
    '.glitch.me',
  ];
  if (hostingPlatforms.some((h) => domain.endsWith(h))) {
    return true;
  }

  // Block subdomains of major platforms (e.g., gist.github.com, dev.moment.com)
  const parts = domain.split('.');
  if (parts.length > 2) {
    const baseDomain = parts.slice(-2).join('.');
    if (blocked.includes(baseDomain)) {
      return true;
    }
  }

  return false;
}

/**
 * Infer industry from text signals.
 */
function _inferIndustry(text, context) {
  const combined = `${text} ${context}`.toLowerCase();
  if (/\b(saas|software.as.a.service)\b/.test(combined)) {
    return 'SaaS';
  }
  if (/\b(e-?commerce|online.store|shopify|woocommerce)\b/.test(combined)) {
    return 'E-commerce';
  }
  if (/\b(marketing|seo|content.marketing|social.media)\b/.test(combined)) {
    return 'Marketing';
  }
  if (/\b(analytics|data|dashboard|metrics)\b/.test(combined)) {
    return 'Analytics';
  }
  if (/\b(ai|artificial.intelligence|machine.learning|ml)\b/.test(combined)) {
    return 'AI/ML';
  }
  if (/\b(fintech|finance|payment|banking)\b/.test(combined)) {
    return 'Fintech';
  }
  if (/\b(edtech|education|learning|course)\b/.test(combined)) {
    return 'EdTech';
  }
  if (/\b(healthtech|health|medical|wellness)\b/.test(combined)) {
    return 'HealthTech';
  }
  if (/\b(devtool|developer|api|sdk|framework)\b/.test(combined)) {
    return 'DevTools';
  }
  if (/\b(agency|consulting|freelance|service)\b/.test(combined)) {
    return 'Agency';
  }
  return 'Tech'; // fallback for anything in our pipeline
}

/**
 * Extract a clean company name from a Show HN title.
 * Heuristic: split on common delimiters, take the first meaningful segment.
 * If the segment is too long (likely a sentence), fall back to domain-based name.
 *
 * @param {string} title — Already cleaned of "Show HN:" prefix
 * @param {string} domain — Fallback domain
 * @returns {string}
 */
function _extractCompanyName(title, domain) {
  if (!title) {
    return _domainToName(domain);
  }

  // Split on common delimiters: dash, em-dash, en-dash, colon, pipe
  const segments = title.split(/\s*[–\-—:|]\s*/);
  const candidate = (segments[0] || '').trim();

  // If candidate is a reasonable company name (1-4 words, < 40 chars), use it
  const wordCount = candidate.split(/\s+/).length;
  if (candidate && wordCount <= 4 && candidate.length <= 40) {
    return candidate;
  }

  // If first segment is too long, try extracting a proper noun pattern
  const properNoun = title.match(/^([A-Z][a-z]+(?:\s[A-Z][a-z]+){0,2})/);
  if (properNoun && properNoun[1].length >= 3) {
    return properNoun[1];
  }

  // Fall back to domain-based name
  return _domainToName(domain);
}

/**
 * Convert a domain to a presentable company name.
 * e.g., "acme-saas.com" → "Acme Saas", "myapp.io" → "Myapp"
 */
function _domainToName(domain) {
  if (!domain) {
    return 'Unknown';
  }
  const name = domain
    .split('.')[0]
    .replace(/[-_]/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
  return name || domain;
}

/**
 * Map raw employee count to range bucket.
 */
function _mapEmployeeRange(count) {
  if (!count) {
    return null;
  }
  if (count <= 10) {
    return '1-10';
  }
  if (count <= 50) {
    return '11-50';
  }
  if (count <= 200) {
    return '51-200';
  }
  if (count <= 500) {
    return '201-500';
  }
  return '500+';
}

/**
 * Deduplicate prospects by domain, keeping highest-scored version.
 */
function _deduplicateByDomain(prospects) {
  const map = new Map();
  for (const p of prospects) {
    const key = p.domain;
    if (!key) {
      continue;
    }
    const existing = map.get(key);
    if (!existing || (p.score || 0) > (existing.score || 0)) {
      map.set(key, p);
    }
  }
  return [...map.values()];
}

/**
 * Truncate a string to max length.
 */
function _truncate(str, maxLen) {
  if (!str) {
    return null;
  }
  return str.length > maxLen ? str.slice(0, maxLen - 3) + '...' : str;
}

/**
 * Truncate a JSON blob to max bytes for raw_data storage.
 */
function _truncateJSON(obj) {
  const json = JSON.stringify(obj);
  if (json.length > DISCOVERY_LIMITS.MAX_RAW_DATA) {
    return json.slice(0, DISCOVERY_LIMITS.MAX_RAW_DATA - 3) + '...';
  }
  return json;
}

// ── Type Definitions ────────────────────────────────────────────────────

/**
 * @typedef {object} Prospect
 * @property {string} domain
 * @property {string} source
 * @property {string} [source_id]
 * @property {string} [company_name]
 * @property {string} [description]
 * @property {string} [industry]
 * @property {string} [employee_range]
 * @property {string} [tech_stack]
 * @property {string} [contact_email]
 * @property {string} [contact_name]
 * @property {string} [contact_title]
 * @property {string} [linkedin_url]
 * @property {string} [source_url]
 * @property {number} [score]
 * @property {string} [discovery_batch]
 * @property {string} [raw_data]
 */

/**
 * @typedef {object} DiscoveryResult
 * @property {string} batchId
 * @property {Object<string, {found:number, stored:number, duplicates:number, errors:number, durationMs:number}>} sources
 * @property {number} totalFound
 * @property {number} totalStored
 * @property {number} totalDuplicates
 * @property {number} totalErrors
 * @property {number} durationMs
 */
