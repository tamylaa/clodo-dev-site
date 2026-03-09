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
  isPersonalEmail,
} from '../config/outbound-constants.mjs';
import { PLATFORM_EVENTS, emitPlatformEvent } from '../platform/event-bus.mjs';
import { TTL } from '../config/ttl.mjs';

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

  // ── 1. Scrape each source ──────────────────────────────────────────
  const allProspects = [];

  for (const source of enabledSources) {
    const sourceStart = Date.now();
    const sourceResult = { found: 0, stored: 0, duplicates: 0, errors: 0, errorDetails: [] };

    try {
      const prospects = await _scrapeSource(source, env);
      sourceResult.found = prospects.length;
      result.totalFound += prospects.length;

      // Score and filter
      for (const prospect of prospects) {
        prospect.score = _scoreProspect(prospect);
        prospect.source = source;
        prospect.discovery_batch = batchId;
      }

      const qualified = prospects.filter(p => p.score >= DISCOVERY_LIMITS.MIN_SCORE);
      allProspects.push(...qualified);
    } catch (err) {
      sourceResult.errors++;
      sourceResult.errorDetails.push(err.message);
      result.totalErrors++;
      console.error(`[Discovery] Source '${source}' failed:`, err.message);
    }

    sourceResult.durationMs = Date.now() - sourceStart;
    result.sources[source] = sourceResult;
  }

  // ── 2. Deduplicate and cap ─────────────────────────────────────────
  const uniqueProspects = _deduplicateByDomain(allProspects);
  const cappedProspects = uniqueProspects.slice(0, maxPerBatch);

  // ── 3. Store in D1 and emit events ─────────────────────────────────
  if (env?.DB && cappedProspects.length > 0) {
    for (const prospect of cappedProspects) {
      try {
        const stored = await _storeProspect(env, prospect);
        if (stored) {
          result.totalStored++;
          result.sources[prospect.source].stored++;

          // Emit event for marketing worker
          await emitPlatformEvent(env, PLATFORM_EVENTS.OUTBOUND_PROSPECT_DISCOVERED, {
            domain: prospect.domain,
            companyName: prospect.company_name,
            contactEmail: prospect.contact_email,
            contactName: prospect.contact_name,
            source: prospect.source,
            score: prospect.score,
            industry: prospect.industry,
            batchId,
          }, {
            email: prospect.contact_email || undefined,
            node: 'visibility-analytics',
          });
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
      await env.KV_ANALYTICS.put(
        'outbound:discovery:last',
        JSON.stringify(result),
        { expirationTtl: TTL.OUTBOUND_DISCOVERY }
      );
    } catch { /* silent */ }
  }

  console.log(`[Discovery] Batch ${batchId}: found=${result.totalFound}, stored=${result.totalStored}, dupes=${result.totalDuplicates}, errors=${result.totalErrors}, ${result.durationMs}ms`);

  return result;
}

// ── Source Adapters ─────────────────────────────────────────────────────

/**
 * Determine which sources are enabled based on env secrets.
 * Sources are enabled if their API keys are present (or if they're free/keyless).
 */
function _getEnabledSources(env) {
  const sources = [
    // Free, no API key required
    OUTBOUND_SOURCES.PRODUCT_HUNT,
    OUTBOUND_SOURCES.HACKER_NEWS,
  ];

  // Reddit requires client ID/secret (free to register)
  if (env?.REDDIT_CLIENT_ID) {
    sources.push(OUTBOUND_SOURCES.REDDIT);
  }

  // Apollo requires API key (free tier: 10k/month)
  if (env?.APOLLO_API_KEY) {
    sources.push(OUTBOUND_SOURCES.APOLLO);
  }

  return sources;
}

/**
 * Scrape a single source and return normalised prospects.
 * @param {string} source — One of OUTBOUND_SOURCES values
 * @param {object} env
 * @returns {Promise<Prospect[]>}
 */
async function _scrapeSource(source, env) {
  switch (source) {
    case OUTBOUND_SOURCES.PRODUCT_HUNT:
      return _scrapeProductHunt(env);
    case OUTBOUND_SOURCES.HACKER_NEWS:
      return _scrapeHackerNews(env);
    case OUTBOUND_SOURCES.REDDIT:
      return _scrapeReddit(env);
    case OUTBOUND_SOURCES.APOLLO:
      return _scrapeApollo(env);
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
    // PH API v2 uses GraphQL, but we can use the simpler posts endpoint
    // For free tier without OAuth: use the Hacker News-style API or web scraping fallback
    const response = await fetch('https://www.producthunt.com/frontend/graphql', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      body: JSON.stringify({
        query: `{
          posts(order: NEWEST, first: ${DISCOVERY_LIMITS.PH_DAILY}) {
            edges {
              node {
                id
                name
                tagline
                website
                topics { edges { node { name } } }
                votesCount
              }
            }
          }
        }`,
      }),
    });

    if (!response.ok) {
      throw new Error(`PH API returned ${response.status}`);
    }

    const data = await response.json();
    const posts = data?.data?.posts?.edges || [];

    for (const { node } of posts) {
      if (!node.website) continue;
      const domain = _extractDomain(node.website);
      if (!domain || _isBlockedDomain(domain)) continue;

      const topics = (node.topics?.edges || []).map(e => e.node.name).join(', ');

      prospects.push({
        source_id: `ph-${node.id}`,
        domain,
        company_name: node.name,
        description: _truncate(node.tagline, DISCOVERY_LIMITS.MAX_DESCRIPTION),
        industry: _inferIndustry(node.tagline, topics),
        source_url: node.website,
        raw_data: _truncateJSON({ id: node.id, votes: node.votesCount, topics }),
      });
    }
  } catch (err) {
    console.error('[Discovery:PH]', err.message);
    // Fall back to empty — don't crash the batch
  }

  return prospects.slice(0, DISCOVERY_LIMITS.PH_DAILY);
}

// ── Hacker News Adapter ─────────────────────────────────────────────────

/**
 * Scrape Hacker News via Algolia API for "Show HN" and "Launch HN" posts.
 * Algolia API is free, fast, and has generous rate limits.
 *
 * @param {object} env
 * @returns {Promise<Prospect[]>}
 */
async function _scrapeHackerNews(env) {
  const prospects = [];

  try {
    // Search for recent "Show HN" posts (last 7 days)
    const weekAgo = Math.floor((Date.now() - 7 * 86400000) / 1000);
    const url = `https://hn.algolia.com/api/v1/search?query=Show%20HN&tags=show_hn&numericFilters=created_at_i>${weekAgo}&hitsPerPage=${DISCOVERY_LIMITS.HN_DAILY}`;

    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`HN Algolia returned ${response.status}`);
    }

    const data = await response.json();
    const hits = data?.hits || [];

    for (const hit of hits) {
      // Extract URL from the HN post
      const postUrl = hit.url;
      if (!postUrl) continue;

      const domain = _extractDomain(postUrl);
      if (!domain || _isBlockedDomain(domain)) continue;

      // Extract company name from title (remove "Show HN: " prefix)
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
        }),
      });
    }
  } catch (err) {
    console.error('[Discovery:HN]', err.message);
  }

  return prospects.slice(0, DISCOVERY_LIMITS.HN_DAILY);
}

// ── Reddit Adapter ──────────────────────────────────────────────────────

/**
 * Scrape Reddit for startup/SaaS launch posts.
 * Requires REDDIT_CLIENT_ID + REDDIT_CLIENT_SECRET env vars.
 *
 * Targets: r/SaaS, r/startups, r/Entrepreneur, r/sideproject
 *
 * @param {object} env
 * @returns {Promise<Prospect[]>}
 */
async function _scrapeReddit(env) {
  if (!env?.REDDIT_CLIENT_ID || !env?.REDDIT_CLIENT_SECRET) {
    return [];
  }

  const prospects = [];

  try {
    // Get OAuth token (application-only auth)
    const authResponse = await fetch('https://www.reddit.com/api/v1/access_token', {
      method: 'POST',
      headers: {
        'Authorization': 'Basic ' + btoa(`${env.REDDIT_CLIENT_ID}:${env.REDDIT_CLIENT_SECRET}`),
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'VisibilityEngine/1.0',
      },
      body: 'grant_type=client_credentials',
    });

    if (!authResponse.ok) {
      throw new Error(`Reddit auth failed: ${authResponse.status}`);
    }

    const authData = await authResponse.json();
    const token = authData.access_token;

    // Search relevant subreddits
    const subreddits = ['SaaS', 'startups', 'Entrepreneur', 'sideproject'];
    const perSub = Math.floor(DISCOVERY_LIMITS.REDDIT_DAILY / subreddits.length);

    for (const sub of subreddits) {
      try {
        const subResp = await fetch(
          `https://oauth.reddit.com/r/${sub}/new.json?limit=${perSub}&t=week`,
          {
            headers: {
              'Authorization': `Bearer ${token}`,
              'User-Agent': 'VisibilityEngine/1.0',
            },
          }
        );

        if (!subResp.ok) continue;
        const subData = await subResp.json();
        const posts = subData?.data?.children || [];

        for (const { data: post } of posts) {
          // Look for posts with external URLs (not self posts)
          const postUrl = post.url;
          if (!postUrl || post.is_self) continue;

          const domain = _extractDomain(postUrl);
          if (!domain || _isBlockedDomain(domain)) continue;

          // Skip common non-company domains
          if (['imgur.com', 'i.redd.it', 'v.redd.it', 'youtube.com', 'youtu.be', 'twitter.com', 'x.com'].includes(domain)) continue;

          prospects.push({
            source_id: `reddit-${post.id}`,
            domain,
            company_name: domain, // Reddit doesn't always have company name
            description: _truncate(post.title, DISCOVERY_LIMITS.MAX_DESCRIPTION),
            industry: _inferIndustry(post.title, sub),
            source_url: postUrl,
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
  } catch (err) {
    console.error('[Discovery:Reddit]', err.message);
  }

  return _deduplicateByDomain(prospects).slice(0, DISCOVERY_LIMITS.REDDIT_DAILY);
}

// ── Apollo Adapter ──────────────────────────────────────────────────────

/**
 * Scrape Apollo.io for company + contact data.
 * Requires APOLLO_API_KEY env var (free tier: 10k records/month).
 *
 * Targets: SaaS companies, 1-200 employees, with website.
 *
 * @param {object} env
 * @returns {Promise<Prospect[]>}
 */
async function _scrapeApollo(env) {
  if (!env?.APOLLO_API_KEY) {
    return [];
  }

  const prospects = [];

  try {
    const response = await fetch('https://api.apollo.io/v1/mixed_companies/search', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-cache',
        'X-Api-Key': env.APOLLO_API_KEY,
      },
      body: JSON.stringify({
        page: 1,
        per_page: Math.min(DISCOVERY_LIMITS.APOLLO_DAILY, 100), // Apollo max per page = 100
        organization_num_employees_ranges: ['1,10', '11,50', '51,200'],
        organization_industry_tag_ids: [], // SaaS/tech
        q_organization_keyword_tags: ['saas', 'software', 'marketing', 'analytics', 'seo', 'ecommerce'],
      }),
    });

    if (!response.ok) {
      throw new Error(`Apollo API returned ${response.status}`);
    }

    const data = await response.json();
    const companies = data?.organizations || [];

    for (const company of companies) {
      const domain = company.primary_domain || _extractDomain(company.website_url || '');
      if (!domain || _isBlockedDomain(domain)) continue;

      prospects.push({
        source_id: `apollo-${company.id}`,
        domain,
        company_name: company.name,
        description: _truncate(company.short_description || company.seo_description || '', DISCOVERY_LIMITS.MAX_DESCRIPTION),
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
        }),
      });
    }
  } catch (err) {
    console.error('[Discovery:Apollo]', err.message);
  }

  return prospects.slice(0, DISCOVERY_LIMITS.APOLLO_DAILY);
}

// ── Scoring ─────────────────────────────────────────────────────────────

/**
 * Score a prospect on a 0-100 scale based on available signals.
 * @param {Prospect} prospect
 * @returns {number}
 */
export function _scoreProspect(prospect) {
  let score = 0;

  // Has a real domain (not blocked/parked)
  if (prospect.domain && !_isBlockedDomain(prospect.domain)) {
    score += SCORING_CRITERIA.HAS_WEBSITE;
  }

  // Is in target industry
  const text = `${prospect.company_name || ''} ${prospect.description || ''} ${prospect.industry || ''}`.toLowerCase();
  if (TARGET_INDUSTRIES.some(kw => text.includes(kw))) {
    score += SCORING_CRITERIA.IS_SAAS_TECH;
  }

  // Sweet-spot company size
  if (prospect.employee_range) {
    const sweetSpots = ['1-10', '11-50', '51-200'];
    if (sweetSpots.includes(prospect.employee_range)) {
      score += SCORING_CRITERIA.SWEET_SPOT_SIZE;
    }
  }

  // Has contact email (business, not personal)
  if (prospect.contact_email && !isPersonalEmail(prospect.contact_email)) {
    score += SCORING_CRITERIA.HAS_CONTACT_EMAIL;
  }

  // Recently active (has source_url and recent data)
  if (prospect.source_url) {
    score += SCORING_CRITERIA.RECENTLY_ACTIVE;
  }

  // Has content-related signals in description
  const contentKeywords = ['blog', 'content', 'article', 'guide', 'resource', 'documentation', 'docs'];
  if (contentKeywords.some(kw => text.includes(kw))) {
    score += SCORING_CRITERIA.HAS_CONTENT;
  }

  // Uses SEO-relevant technology
  const techText = `${prospect.tech_stack || ''} ${text}`.toLowerCase();
  if (SEO_RELEVANT_TECH.some(tech => techText.includes(tech))) {
    score += SCORING_CRITERIA.SEO_TECH_STACK;
  }

  return Math.min(100, score);
}

// ── D1 Persistence ──────────────────────────────────────────────────────

/**
 * Store a prospect in lead_sources, handling dedup via UNIQUE(domain, source).
 * Returns true if stored (new row), false if duplicate.
 *
 * @param {object} env
 * @param {Prospect} prospect
 * @returns {Promise<boolean>}
 */
async function _storeProspect(env, prospect) {
  try {
    await env.DB.prepare(`
      INSERT INTO lead_sources (
        source, source_id, domain, company_name, description,
        industry, employee_range, tech_stack, contact_email,
        contact_name, contact_title, linkedin_url, source_url,
        score, status, discovery_batch, raw_data
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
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
      prospect.raw_data || null,
    ).run();

    return true;
  } catch (err) {
    // UNIQUE constraint violation = duplicate
    if (err.message?.includes('UNIQUE')) {
      return false;
    }
    throw err;
  }
}

/**
 * Log a discovery run to the discovery_runs table.
 */
async function _logDiscoveryRun(env, batchId, result) {
  for (const [source, data] of Object.entries(result.sources)) {
    await env.DB.prepare(`
      INSERT INTO discovery_runs (
        batch_id, source, found, stored, duplicates, errors,
        error_details, duration_ms
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      batchId,
      source,
      data.found || 0,
      data.stored || 0,
      data.duplicates || 0,
      data.errors || 0,
      data.errorDetails?.length > 0 ? JSON.stringify(data.errorDetails) : null,
      data.durationMs || 0,
    ).run();
  }
}

// ── Admin Query Helpers ─────────────────────────────────────────────────

/**
 * Get prospect pipeline stats for admin dashboard.
 * @param {object} env
 * @returns {Promise<object>}
 */
export async function getProspectPipeline(env) {
  if (!env?.DB) return { total: 0, bySource: {}, byStatus: {}, avgScore: 0 };

  const [totalRow, sourceRows, statusRows, avgRow] = await Promise.all([
    env.DB.prepare('SELECT COUNT(*) as count FROM lead_sources').first(),
    env.DB.prepare('SELECT source, COUNT(*) as count FROM lead_sources GROUP BY source').all(),
    env.DB.prepare('SELECT status, COUNT(*) as count FROM lead_sources GROUP BY status').all(),
    env.DB.prepare('SELECT AVG(score) as avg FROM lead_sources').first(),
  ]);

  const bySource = {};
  for (const row of (sourceRows?.results || [])) {
    bySource[row.source] = row.count;
  }

  const byStatus = {};
  for (const row of (statusRows?.results || [])) {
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
  if (!env?.DB) return { score: 0, checks: [], blockers: [], warnings: [] };

  const checks = [];
  const blockers = [];
  const warnings = [];
  let qualityScore = 100;

  // 1. Contact email coverage
  const emailRow = await env.DB.prepare(
    'SELECT COUNT(*) as total, SUM(CASE WHEN contact_email IS NOT NULL AND contact_email != \'\' THEN 1 ELSE 0 END) as with_email FROM lead_sources'
  ).first();
  const total = emailRow?.total || 0;
  const withEmail = emailRow?.with_email || 0;
  const emailPct = total > 0 ? Math.round((withEmail / total) * 100) : 0;
  checks.push({ name: 'Contact Email Coverage', value: `${withEmail}/${total} (${emailPct}%)`, ok: emailPct >= 20 });
  if (emailPct < 5) {
    blockers.push({ id: 'NO_CONTACT_EMAILS', severity: 'critical', message: `Only ${emailPct}% of prospects have contact emails — Phase 2 outreach cannot proceed without emails. Need enrichment pipeline (Apollo.io or Hunter.io) to fill this gap.` });
    qualityScore -= 40;
  } else if (emailPct < 20) {
    warnings.push({ id: 'LOW_EMAIL_COVERAGE', message: `Only ${emailPct}% email coverage — enrichment pipeline needed to improve before outreach.` });
    qualityScore -= 20;
  }

  // 2. Company name quality (detect long sentence-like names)
  const nameRow = await env.DB.prepare(
    'SELECT COUNT(*) as bad FROM lead_sources WHERE LENGTH(company_name) > 40 OR company_name LIKE \'%I built%\' OR company_name LIKE \'%I made%\' OR company_name LIKE \'%I rewrote%\''
  ).first();
  const badNames = nameRow?.bad || 0;
  const namePct = total > 0 ? Math.round(((total - badNames) / total) * 100) : 0;
  checks.push({ name: 'Company Name Quality', value: `${total - badNames}/${total} clean (${namePct}%)`, ok: namePct >= 80 });
  if (namePct < 60) {
    warnings.push({ id: 'POOR_COMPANY_NAMES', message: `${badNames} prospects have sentence-like company names instead of real company names — HN title extraction needs improvement.` });
    qualityScore -= 10;
  }

  // 3. Industry diversity (not all "Tech" fallback)
  const industryRow = await env.DB.prepare(
    'SELECT COUNT(DISTINCT industry) as unique_industries, SUM(CASE WHEN industry = \'Tech\' THEN 1 ELSE 0 END) as tech_fallback FROM lead_sources'
  ).first();
  const uniqueIndustries = industryRow?.unique_industries || 0;
  const techFallback = industryRow?.tech_fallback || 0;
  const techPct = total > 0 ? Math.round((techFallback / total) * 100) : 0;
  checks.push({ name: 'Industry Classification', value: `${uniqueIndustries} categories, ${techPct}% generic "Tech"`, ok: techPct < 50 });
  if (techPct >= 60) {
    warnings.push({ id: 'WEAK_INDUSTRY_CLASSIFICATION', message: `${techPct}% of prospects classified as generic "Tech" — need richer source data or NLP-based classification.` });
    qualityScore -= 10;
  }

  // 4. Source diversity
  const sourceRow = await env.DB.prepare(
    'SELECT COUNT(DISTINCT source) as unique_sources FROM lead_sources'
  ).first();
  const uniqueSources = sourceRow?.unique_sources || 0;
  checks.push({ name: 'Source Diversity', value: `${uniqueSources} source(s)`, ok: uniqueSources >= 2 });
  if (uniqueSources <= 1) {
    warnings.push({ id: 'SINGLE_SOURCE', message: `Only ${uniqueSources} source active — add Reddit (free with OAuth app) and Apollo.io (free 10k/month) for diversified pipeline.` });
    qualityScore -= 10;
  }

  // 5. Score distribution
  const qualifiedRow = await env.DB.prepare(
    'SELECT COUNT(*) as qualified FROM lead_sources WHERE score >= 50'
  ).first();
  const qualified = qualifiedRow?.qualified || 0;
  const qualifiedPct = total > 0 ? Math.round((qualified / total) * 100) : 0;
  checks.push({ name: 'Qualified Prospects (score >= 50)', value: `${qualified}/${total} (${qualifiedPct}%)`, ok: qualifiedPct >= 30 });
  if (qualifiedPct < 10) {
    warnings.push({ id: 'LOW_QUALIFICATION_RATE', message: `Only ${qualifiedPct}% pass qualification threshold — scoring criteria may be too strict, or source quality too low.` });
    qualityScore -= 10;
  }

  // 6. Employee/size data
  const sizeRow = await env.DB.prepare(
    'SELECT COUNT(*) as with_size FROM lead_sources WHERE employee_range IS NOT NULL'
  ).first();
  const withSize = sizeRow?.with_size || 0;
  const sizePct = total > 0 ? Math.round((withSize / total) * 100) : 0;
  checks.push({ name: 'Company Size Data', value: `${withSize}/${total} (${sizePct}%)`, ok: sizePct >= 20 });
  if (sizePct < 5) {
    warnings.push({ id: 'NO_SIZE_DATA', message: `${sizePct}% have company size data — HN/Reddit don't provide this, need Apollo enrichment.` });
    qualityScore -= 5;
  }

  return {
    score: Math.max(0, qualityScore),
    grade: qualityScore >= 80 ? 'A' : qualityScore >= 60 ? 'B' : qualityScore >= 40 ? 'C' : qualityScore >= 20 ? 'D' : 'F',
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
  const ids = new Set([...blockers.map(b => b.id), ...warnings.map(w => w.id)]);

  if (ids.has('NO_CONTACT_EMAILS') || ids.has('LOW_EMAIL_COVERAGE')) {
    steps.push({ priority: 1, action: 'Add enrichment pipeline — integrate Apollo.io or Hunter.io to fill contact emails', effort: 'Phase 2a' });
  }
  if (ids.has('SINGLE_SOURCE')) {
    steps.push({ priority: 2, action: 'Enable Reddit source — register Reddit OAuth app (free), add REDDIT_CLIENT_ID + REDDIT_CLIENT_SECRET to .dev.vars', effort: '15 min' });
    steps.push({ priority: 3, action: 'Enable Apollo source — sign up at apollo.io (free 10k records/mo), add APOLLO_API_KEY to .dev.vars', effort: '10 min' });
  }
  if (ids.has('POOR_COMPANY_NAMES')) {
    steps.push({ priority: 4, action: 'Re-run discovery after company name extraction fix (already patched this session)', effort: 'Automatic' });
  }
  if (ids.has('NO_SIZE_DATA')) {
    steps.push({ priority: 5, action: 'Apollo enrichment will auto-populate employee_range and industry', effort: 'Phase 2a' });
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
  if (!env?.DB) return [];

  const rows = await env.DB.prepare(`
    SELECT batch_id, source, found, stored, duplicates, errors, duration_ms, created_at
    FROM discovery_runs
    ORDER BY created_at DESC
    LIMIT ?
  `).bind(limit).all();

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
  if (!env?.DB) return [];

  const { limit = 25, status, source } = options;
  let query = 'SELECT id, source, domain, company_name, industry, score, status, contact_email, description, tech_stack, raw_data, source_url, enriched_at, created_at FROM lead_sources';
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
  if (!url || typeof url !== 'string') return null;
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
    if (!hostname.includes('.') || hostname.length < 4) return null;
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
    'google.com', 'facebook.com', 'twitter.com', 'x.com', 'linkedin.com',
    'github.com', 'youtube.com', 'reddit.com', 'medium.com', 'wikipedia.org',
    'amazon.com', 'apple.com', 'microsoft.com',
    // Link shorteners
    'bit.ly', 't.co', 'goo.gl', 'tinyurl.com',
    // File hosting
    'imgur.com', 'dropbox.com', 'drive.google.com',
    // Our own domains
    'clodo.dev', 'wetechfounders.workers.dev',
  ];
  if (blocked.includes(domain)) return true;

  // Block hosting platform subdomains (not real company domains)
  const hostingPlatforms = [
    '.github.io', '.gitlab.io', '.netlify.app', '.vercel.app',
    '.railway.app', '.herokuapp.com', '.fly.dev', '.render.com',
    '.surge.sh', '.web.app', '.firebaseapp.com', '.cloudflare.dev',
    '.workers.dev', '.pages.dev', '.onrender.com', '.up.railway.app',
    '.repl.co', '.glitch.me',
  ];
  if (hostingPlatforms.some(h => domain.endsWith(h))) return true;

    // Block subdomains of major platforms (e.g., gist.github.com, dev.moment.com)
    const parts = domain.split('.');
    if (parts.length > 2) {
      const baseDomain = parts.slice(-2).join('.');
      if (blocked.includes(baseDomain)) return true;
    }

  return false;
}

/**
 * Infer industry from text signals.
 */
function _inferIndustry(text, context) {
  const combined = `${text} ${context}`.toLowerCase();
  if (/\b(saas|software.as.a.service)\b/.test(combined)) return 'SaaS';
  if (/\b(e-?commerce|online.store|shopify|woocommerce)\b/.test(combined)) return 'E-commerce';
  if (/\b(marketing|seo|content.marketing|social.media)\b/.test(combined)) return 'Marketing';
  if (/\b(analytics|data|dashboard|metrics)\b/.test(combined)) return 'Analytics';
  if (/\b(ai|artificial.intelligence|machine.learning|ml)\b/.test(combined)) return 'AI/ML';
  if (/\b(fintech|finance|payment|banking)\b/.test(combined)) return 'Fintech';
  if (/\b(edtech|education|learning|course)\b/.test(combined)) return 'EdTech';
  if (/\b(healthtech|health|medical|wellness)\b/.test(combined)) return 'HealthTech';
  if (/\b(devtool|developer|api|sdk|framework)\b/.test(combined)) return 'DevTools';
  if (/\b(agency|consulting|freelance|service)\b/.test(combined)) return 'Agency';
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
  if (!title) return _domainToName(domain);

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
  if (!domain) return 'Unknown';
  const name = domain.split('.')[0]
    .replace(/[-_]/g, ' ')
    .replace(/\b\w/g, c => c.toUpperCase());
  return name || domain;
}

/**
 * Map raw employee count to range bucket.
 */
function _mapEmployeeRange(count) {
  if (!count) return null;
  if (count <= 10) return '1-10';
  if (count <= 50) return '11-50';
  if (count <= 200) return '51-200';
  if (count <= 500) return '201-500';
  return '500+';
}

/**
 * Deduplicate prospects by domain, keeping highest-scored version.
 */
function _deduplicateByDomain(prospects) {
  const map = new Map();
  for (const p of prospects) {
    const key = p.domain;
    if (!key) continue;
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
  if (!str) return null;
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
