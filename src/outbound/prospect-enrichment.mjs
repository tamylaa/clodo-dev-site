/**
 * Prospect Enrichment — Crawls prospect websites to extract contact emails,
 * runs a full Level 1 audit, and builds personalization signals.
 *
 * Single-pass enrichment per prospect:
 *   1. Fetch homepage HTML
 *   2. In parallel: analyzeHTML + extractContacts + extractTopics
 *   3. Build personalised outreach message angles
 *   4. Update lead_sources in D1 with enriched data
 *   5. Re-score and qualify the prospect
 *
 * Called by:
 *   src/workers/scheduled-handler.mjs   (cron: hourly batch enrichment)
 *   src/workers/index-notification.mjs  (admin: POST /admin/outbound/enrich)
 *
 * Zero external API cost — works entirely from public website HTML.
 *
 * @module outbound/prospect-enrichment
 */

import { analyzeHTML } from '../workers/free-audit.mjs';
import { extractContacts, extractOutreachChannels } from '../enrichment/contact-extractor.mjs';
import { extractTopics } from '../enrichment/topic-extractor.mjs';
import { PROSPECT_STATUS, SCORING_CRITERIA, QUALIFICATION_THRESHOLD, isPersonalEmail, OUTBOUND_EVENTS } from '../config/outbound-constants.mjs';
import { PLATFORM_EVENTS, emitPlatformEvent } from '../platform/event-bus.mjs';
import { TTL } from '../config/ttl.mjs';
import { GRADE_THRESHOLDS } from '../config/audit-constants.mjs';
import { storeProspectReport } from './prospect-report.mjs';

// ── Configuration ───────────────────────────────────────────────────────

const ENRICHMENT_BATCH_SIZE = 10;          // Max prospects per cron cycle
const ENRICHMENT_FETCH_TIMEOUT = 8000;     // 8s fetch timeout per site
const ENRICHMENT_CONCURRENCY = 3;          // Parallel fetches at once
const ENRICHMENT_USER_AGENT = 'VisibilityAudit/1.0 (+https://visibility.clodo.dev/audit)';
const ENRICHMENT_COOLDOWN_HOURS = 48;      // Don't re-enrich within 48h

// ── Main Batch Enrichment ───────────────────────────────────────────────

/**
 * Enrich a batch of un-enriched prospects.
 * Picks the top N new/unenriched prospects ordered by score DESC,
 * fetches their websites, runs audit + contact extraction, and updates D1.
 *
 * @param {object} env — Worker env bindings
 * @param {object} [options]
 * @param {number} [options.batchSize] — Override batch size
 * @param {number[]} [options.ids] — Specific prospect IDs to enrich
 * @returns {Promise<EnrichmentResult>}
 */
export async function enrichBatch(env, options = {}) {
  const batchId = `enrich-${Date.now()}`;
  const startTime = Date.now();
  const batchSize = options.batchSize || ENRICHMENT_BATCH_SIZE;

  /** @type {EnrichmentResult} */
  const result = {
    batchId,
    total: 0,
    enriched: 0,
    emailsFound: 0,
    qualified: 0,
    errors: 0,
    prospects: [],
    durationMs: 0,
  };

  if (!env?.DB) {
    result.durationMs = Date.now() - startTime;
    return result;
  }

  // ── 1. Pick prospects to enrich ────────────────────────────────────
  let rows;
  if (options.ids?.length > 0) {
    const placeholders = options.ids.map(() => '?').join(',');
    rows = await env.DB.prepare(
      `SELECT id, domain, source_url, company_name, source FROM lead_sources
       WHERE id IN (${placeholders})
       ORDER BY score DESC`
    ).bind(...options.ids).all();
  } else {
    rows = await env.DB.prepare(
      `SELECT id, domain, source_url, company_name, source FROM lead_sources
       WHERE (status = 'new' OR status = 'enriched')
         AND (enriched_at IS NULL OR enriched_at < datetime('now', '-${ENRICHMENT_COOLDOWN_HOURS} hours'))
       ORDER BY score DESC
       LIMIT ?`
    ).bind(batchSize).all();
  }

  const prospects = rows?.results || [];
  result.total = prospects.length;

  if (prospects.length === 0) {
    result.durationMs = Date.now() - startTime;
    return result;
  }

  // ── 2. Enrich in parallel batches ──────────────────────────────────
  for (let i = 0; i < prospects.length; i += ENRICHMENT_CONCURRENCY) {
    const chunk = prospects.slice(i, i + ENRICHMENT_CONCURRENCY);
    const enrichments = await Promise.allSettled(
      chunk.map(p => _enrichSingleProspect(env, p))
    );

    for (let j = 0; j < enrichments.length; j++) {
      const settlement = enrichments[j];
      const prospect = chunk[j];

      if (settlement.status === 'fulfilled' && settlement.value) {
        const enriched = settlement.value;
        result.enriched++;
        if (enriched.contactEmail) result.emailsFound++;
        if (enriched.qualified) result.qualified++;
        result.prospects.push({
          id: prospect.id,
          domain: prospect.domain,
          company: enriched.companyName || prospect.company_name,
          email: enriched.contactEmail || null,
          score: enriched.score,
          auditGrade: enriched.auditGrade,
          qualified: enriched.qualified,
          angles: enriched.angles?.length || 0,
        });
      } else {
        result.errors++;
        const errMsg = settlement.status === 'rejected'
          ? settlement.reason?.message || 'Unknown error'
          : 'No enrichment data returned';
        result.prospects.push({
          id: prospect.id,
          domain: prospect.domain,
          error: errMsg,
        });
        console.warn(`[Enrichment] Failed for ${prospect.domain}:`, errMsg);
      }
    }
  }

  result.durationMs = Date.now() - startTime;

  // ── 3. Save batch metadata to KV ──────────────────────────────────
  if (env?.KV_ANALYTICS) {
    try {
      await env.KV_ANALYTICS.put(
        'outbound:enrichment:last',
        JSON.stringify(result),
        { expirationTtl: TTL.OUTBOUND_DISCOVERY }
      );
    } catch { /* silent */ }
  }

  console.log(`[Enrichment] Batch ${batchId}: enriched=${result.enriched}/${result.total}, emails=${result.emailsFound}, qualified=${result.qualified}, errors=${result.errors}, ${result.durationMs}ms`);

  return result;
}

// ── Single Prospect Enrichment ──────────────────────────────────────────

/**
 * Enrich a single prospect: fetch site, extract contacts, run audit, score.
 *
 * @param {object} env
 * @param {{ id: number, domain: string, source_url?: string, company_name?: string, source: string }} prospect
 * @returns {Promise<EnrichedData|null>}
 */
async function _enrichSingleProspect(env, prospect) {
  const targetUrl = prospect.source_url || `https://${prospect.domain}`;
  const startTime = Date.now();

  // ── Fetch the website ──────────────────────────────────────────────
  let html, headers, statusCode, fetchDuration;
  try {
    const response = await fetch(targetUrl, {
      headers: {
        'User-Agent': ENRICHMENT_USER_AGENT,
        'Accept': 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(ENRICHMENT_FETCH_TIMEOUT),
    });
    fetchDuration = Date.now() - startTime;
    statusCode = response.status;
    headers = Object.fromEntries(response.headers.entries());
    html = await response.text();
  } catch (err) {
    // Site unreachable — mark as failed enrichment, don't reject the prospect
    await _updateProspectEnrichment(env, prospect.id, {
      enriched_at: new Date().toISOString(),
      description: `Site unreachable: ${err.message}`,
    });
    return null;
  }

  if (!html || html.length < 100) {
    await _updateProspectEnrichment(env, prospect.id, {
      enriched_at: new Date().toISOString(),
      description: 'Site returned empty or minimal HTML',
    });
    return null;
  }

  // ── Run all analysis in parallel ───────────────────────────────────
  const [audit, contacts, topics, outreachChannels] = await Promise.all([
    Promise.resolve(analyzeHTML(html, targetUrl, headers || {}, statusCode, fetchDuration)),
    extractContacts(targetUrl, html).catch(() => ({ emails: [], best: null, sources: [], pagesScanned: 0 })),
    Promise.resolve(extractTopics(html, targetUrl)),
    extractOutreachChannels(targetUrl, html).catch(() => ({ contactForms: [], socialHandles: {} })),
  ]);

  // ── Extract the best contact email ─────────────────────────────────
  const contactEmail = contacts.best && !isPersonalEmail(contacts.best) ? contacts.best : null;
  const contactName = null; // Can't reliably extract from HTML alone

  // ── Build personalisation angles ───────────────────────────────────
  const angles = _buildPersonalisationAngles(audit, topics, prospect);

  // ── Compute enriched score ─────────────────────────────────────────
  const enrichedScore = _computeEnrichedScore(audit, contacts, topics, prospect);
  const qualified = enrichedScore >= QUALIFICATION_THRESHOLD;

  // ── Determine refined industry ─────────────────────────────────────
  const industry = _refineIndustry(topics, audit, prospect);

  // ── Detect tech stack from HTML signals ─────────────────────────────
  const techStack = _detectTechStack(html, headers);

  // ── Build description from audit data ──────────────────────────────
  const description = _buildDescription(audit, topics, prospect);

  // ── Update D1 with all enriched data ───────────────────────────────
  const enrichmentData = {
    contact_email: contactEmail,
    contact_name: contactName,
    description,
    industry,
    tech_stack: techStack ? JSON.stringify(techStack) : null,
    score: enrichedScore,
    status: qualified ? PROSPECT_STATUS.QUALIFIED : PROSPECT_STATUS.ENRICHED,
    enriched_at: new Date().toISOString(),
    qualified_at: qualified ? new Date().toISOString() : null,
    raw_data: JSON.stringify({
      auditScore: audit.score,
      auditGrade: audit.grade || _scoreToGrade(audit.score),
      issueCount: audit.issues?.length || 0,
      passCount: audit.passes?.length || 0,
      wordCount: audit.wordCount,
      topicCount: topics.topics?.length || 0,
      primaryTopic: topics.primaryTopic,
      competitiveness: topics.competitiveness,
      contactsFound: contacts.emails?.length || 0,
      pagesScanned: contacts.pagesScanned || 0,
      techStack,
      angles: angles.slice(0, 3), // Keep top 3 angles in raw_data
    }).slice(0, 2048), // Cap at 2KB
  };

  await _updateProspectEnrichment(env, prospect.id, enrichmentData);

  // ── Generate persistent prospect report ──────────────────────────
  // Creates a cached, shareable report page at /report/{token} so cold
  // emails link to an instant-load page instead of triggering a live re-audit.
  let reportUrl = null;
  if (qualified && contactEmail) {
    try {
      const techStackArr = Array.isArray(techStack) ? techStack : (techStack ? String(techStack).split(',').map(t => t.trim()).filter(Boolean) : []);
      const reportResult = await storeProspectReport(env, audit, {
        domain: prospect.domain,
        companyName: enrichmentData.description?.split(' — ')[0] || prospect.company_name,
        contactEmail,
        source: prospect.source,
        primaryTopic: topics.primaryTopic,
        techStack: techStackArr,
        angles: angles.slice(0, 3),
      });
      reportUrl = reportResult.reportUrl;
      console.log(`[Enrichment] Generated report: ${reportUrl}`);
    } catch (err) {
      console.error(`[Enrichment] Failed to generate report for ${prospect.domain}: ${err?.message}`);
    }
  }

  // ── Emit PROSPECT_ENRICHED event if qualified ─────────────────────
  // Bug fix: was emitting OUTBOUND_PROSPECT_DISCOVERED which caused the
  // marketing handler for enrichment data (auditScore, angles, techStack)
  // to never fire. Now correctly emits OUTBOUND_PROSPECT_ENRICHED.
  if (qualified && contactEmail) {
    try {
      const techStackArr = Array.isArray(techStack) ? techStack : (techStack ? String(techStack).split(',').map(t => t.trim()).filter(Boolean) : []);
      await emitPlatformEvent(env, PLATFORM_EVENTS.OUTBOUND_PROSPECT_ENRICHED, {
        domain: prospect.domain,
        companyName: enrichmentData.description?.split(' — ')[0] || prospect.company_name,
        contactEmail,
        contactName,
        source: prospect.source,
        score: enrichedScore,
        auditScore: audit.score,
        auditGrade: audit.grade || _scoreToGrade(audit.score),
        issueCount: audit.issues?.length || 0,
        passCount: audit.passes?.length || 0,
        techStack: techStackArr,
        primaryTopic: topics.primaryTopic,
        angles: angles.slice(0, 3),
        wordCount: audit.wordCount || null,
        reportUrl,
        contactForms: outreachChannels.contactForms || [],
        socialHandles: outreachChannels.socialHandles || {},
        batchId: `enrich-${Date.now()}`,
      }, {
        email: contactEmail,
        node: 'visibility-analytics',
      });
    } catch { /* non-critical */ }
  }

  return {
    companyName: prospect.company_name,
    contactEmail,
    score: enrichedScore,
    auditScore: audit.score,
    auditGrade: audit.grade || _scoreToGrade(audit.score),
    qualified,
    industry,
    techStack,
    angles,
    primaryTopic: topics.primaryTopic,
  };
}

// ── Personalisation Angles ──────────────────────────────────────────────

/**
 * Build personalised outreach message angles based on audit findings.
 * Each angle is a hook that connects their weakness to our strength.
 *
 * @param {object} audit — Result from analyzeHTML
 * @param {object} topics — Result from extractTopics
 * @param {object} prospect
 * @returns {Array<{type: string, hook: string, detail: string}>}
 */
function _buildPersonalisationAngles(audit, topics, prospect) {
  const angles = [];

  // ── Critical SEO issues → immediate value prop ──
  const criticalIssues = (audit.issues || []).filter(i => i.severity === 'critical');
  if (criticalIssues.length > 0) {
    const topIssue = criticalIssues[0];
    angles.push({
      type: 'critical_seo_issue',
      hook: `Your site has ${criticalIssues.length} critical SEO issue${criticalIssues.length > 1 ? 's' : ''} affecting visibility`,
      detail: topIssue.issue,
    });
  }

  // ── Low audit score → improvement opportunity ──
  if (audit.score < 50) {
    angles.push({
      type: 'low_visibility_score',
      hook: `Your visibility score is ${audit.score}/100 — there's significant room to improve`,
      detail: `We found ${audit.issues?.length || 0} issues and ${audit.passes?.length || 0} positives across 15 checks`,
    });
  } else if (audit.score < 75) {
    angles.push({
      type: 'moderate_visibility_score',
      hook: `Your visibility score is ${audit.score}/100 — a few fixes could push you to A-grade`,
      detail: `${(audit.issues || []).filter(i => i.severity === 'warning').length} warning-level issues to address`,
    });
  }

  // ── Missing schema markup → rich results opportunity ──
  if ((audit.schema || []).length === 0) {
    angles.push({
      type: 'missing_schema',
      hook: 'Your site has no structured data — you\'re missing out on rich search results',
      detail: 'Adding JSON-LD schema can increase CTR by 20-30% with rich snippets, ratings, and FAQs in search results',
    });
  }

  // ── Topic gaps → content strategy ──
  if (topics.missingTopics?.length > 2) {
    const missing = topics.missingTopics.slice(0, 3).map(t => t.term).join(', ');
    angles.push({
      type: 'content_gaps',
      hook: `Your site could rank for related terms like "${missing}" but doesn't cover them yet`,
      detail: `We identified ${topics.missingTopics.length} topic gaps that competitors may be filling`,
    });
  }

  // ── Thin content → content depth opportunity ──
  if (audit.wordCount < 300) {
    angles.push({
      type: 'thin_content',
      hook: 'Your homepage has thin content — search engines prefer comprehensive pages',
      detail: `Only ${audit.wordCount} words detected. Pages with 1000+ words rank significantly better for competitive terms`,
    });
  }

  // ── Missing OG/social tags → social sharing ──
  const socialIssues = (audit.issues || []).filter(i => i.category === 'Social');
  if (socialIssues.length > 0) {
    angles.push({
      type: 'social_visibility',
      hook: 'Your pages don\'t display well when shared on social media',
      detail: 'Missing Open Graph tags means LinkedIn, Twitter, and Facebook show generic previews instead of your brand',
    });
  }

  // ── Visibility potential → growth framing ──
  if (topics.potential) {
    angles.push({
      type: 'growth_potential',
      hook: `Your niche has ${topics.potential.label?.toLowerCase()} search volume (${topics.potential.min?.toLocaleString()}-${topics.potential.max?.toLocaleString()} monthly impressions)`,
      detail: `Primary topic: "${topics.primaryTopic}" — AI-powered visibility can help capture this demand`,
    });
  }

  return angles;
}

// ── Enriched Scoring ────────────────────────────────────────────────────

/**
 * Compute a comprehensive prospect score using audit + contact data.
 * This replaces the initial discovery-time score with much richer signals.
 */
function _computeEnrichedScore(audit, contacts, topics, prospect) {
  let score = 0;

  // Has a working website with real content
  if (audit.statusCode >= 200 && audit.statusCode < 400) {
    score += 15; // HAS_WEBSITE
  }

  // Audit quality (higher audit score = more we can help, but not too high)
  if (audit.score < 40) {
    score += 15; // Lots of issues = big value prop
  } else if (audit.score < 70) {
    score += 20; // Sweet spot: enough issues to help, not hopeless
  } else if (audit.score < 90) {
    score += 10; // Good site, harder to sell
  }

  // Has extractable contact email (critical for outreach)
  if (contacts.best && !isPersonalEmail(contacts.best)) {
    score += 20; // Business email found
  } else if (contacts.emails?.length > 0) {
    score += 5; // Some email found, but personal
  }

  // Content depth and SEO maturity
  if (audit.wordCount >= 500) score += 5;
  if ((audit.schema || []).length > 0) score += 3; // Already has schema = SEO-aware
  if (audit.headings?.h2 >= 2) score += 3; // Structured content

  // Topic relevance for our product
  if (topics.primaryTopic) score += 5;
  if (topics.competitiveness === 'high' || topics.competitiveness === 'medium') {
    score += 5; // Competitive niche = need for visibility tools
  }

  // Contact extraction depth
  if (contacts.pagesScanned >= 2) score += 3; // Multiple contact pages = real business

  // Missing topics = content strategy opportunity
  if (topics.missingTopics?.length > 3) score += 5;

  return Math.min(100, Math.max(0, score));
}

// ── Industry Refinement ─────────────────────────────────────────────────

function _refineIndustry(topics, audit, prospect) {
  // Use existing industry if it's not the generic "Tech" fallback
  if (prospect.industry && prospect.industry !== 'Tech') {
    return prospect.industry;
  }

  // Try to infer from topic analysis
  const primary = (topics.primaryTopic || '').toLowerCase();
  const allTopics = (topics.topics || []).map(t => t.term.toLowerCase()).join(' ');
  const text = `${primary} ${allTopics} ${audit.title || ''} ${audit.description || ''}`.toLowerCase();

  if (/\b(saas|software.as.a.service)\b/.test(text)) return 'SaaS';
  if (/\b(e-?commerce|shop|store|product|cart|checkout)\b/.test(text)) return 'E-commerce';
  if (/\b(marketing|seo|content.marketing|social.media|advertising)\b/.test(text)) return 'Marketing';
  if (/\b(analytics|data|dashboard|metrics|tracking)\b/.test(text)) return 'Analytics';
  if (/\b(ai|artificial.intelligence|machine.learning|ml|llm|gpt)\b/.test(text)) return 'AI/ML';
  if (/\b(fintech|finance|payment|banking|invoice)\b/.test(text)) return 'Fintech';
  if (/\b(edtech|education|learning|course|tutorial)\b/.test(text)) return 'EdTech';
  if (/\b(health|medical|wellness|fitness|patient)\b/.test(text)) return 'HealthTech';
  if (/\b(developer|api|sdk|framework|devtool|code|programming)\b/.test(text)) return 'DevTools';
  if (/\b(agency|consulting|freelance|design.agency)\b/.test(text)) return 'Agency';
  if (/\b(real.estate|property|rental)\b/.test(text)) return 'Real Estate';
  if (/\b(hr|hiring|recruit|talent|job)\b/.test(text)) return 'HR Tech';
  if (/\b(security|cyber|auth|identity|encryption)\b/.test(text)) return 'Security';
  if (/\b(iot|hardware|device|sensor|embedded)\b/.test(text)) return 'IoT/Hardware';

  return prospect.industry || 'Tech';
}

// ── Tech Stack Detection ────────────────────────────────────────────────

function _detectTechStack(html, headers) {
  const tech = [];
  const lowerHtml = html.toLowerCase();

  // CMS
  if (/wp-content|wordpress/i.test(html)) tech.push('wordpress');
  if (/shopify/i.test(html) || headers?.['x-shopify-stage']) tech.push('shopify');
  if (/squarespace/i.test(html)) tech.push('squarespace');
  if (/wix\.com/i.test(html)) tech.push('wix');
  if (/webflow/i.test(html)) tech.push('webflow');
  if (/ghost/i.test(headers?.['x-powered-by'] || '')) tech.push('ghost');

  // Frameworks
  if (/__next/i.test(html) || headers?.['x-nextjs-cache']) tech.push('next.js');
  if (/__nuxt/i.test(html)) tech.push('nuxt');
  if (/gatsby/i.test(html)) tech.push('gatsby');
  if (/svelte/i.test(html)) tech.push('svelte');

  // Analytics
  if (/google-analytics|gtag|ga\(/i.test(html)) tech.push('google-analytics');
  if (/segment\.com|analytics\.js/i.test(html)) tech.push('segment');
  if (/hotjar/i.test(html)) tech.push('hotjar');
  if (/mixpanel/i.test(html)) tech.push('mixpanel');
  if (/plausible/i.test(html)) tech.push('plausible');
  if (/posthog/i.test(html)) tech.push('posthog');

  // Marketing
  if (/hubspot/i.test(html)) tech.push('hubspot');
  if (/intercom/i.test(html)) tech.push('intercom');
  if (/drift/i.test(html)) tech.push('drift');
  if (/crisp/i.test(html)) tech.push('crisp');
  if (/mailchimp/i.test(html)) tech.push('mailchimp');

  // CDN/Hosting
  if (headers?.server?.includes('cloudflare')) tech.push('cloudflare');
  if (headers?.server?.includes('vercel')) tech.push('vercel');
  if (headers?.server?.includes('netlify')) tech.push('netlify');
  if (headers?.['x-powered-by']?.includes('Express')) tech.push('express');

  return tech.length > 0 ? tech : null;
}

// ── Description Builder ─────────────────────────────────────────────────

function _buildDescription(audit, topics, prospect) {
  const parts = [];

  // Start with company name or domain
  if (prospect.company_name && prospect.company_name !== prospect.domain) {
    parts.push(prospect.company_name);
  }

  // Add what the site is about (from topics)
  if (topics.primaryTopic) {
    parts.push(`focuses on ${topics.primaryTopic}`);
  }

  // Add audit snapshot
  const grade = audit.grade || _scoreToGrade(audit.score);
  parts.push(`SEO: ${grade} (${audit.score}/100)`);

  // Add content depth
  if (audit.wordCount) {
    parts.push(`${audit.wordCount} words`);
  }

  return parts.join(' — ').slice(0, 500);
}

// ── D1 Update Helper ────────────────────────────────────────────────────

async function _updateProspectEnrichment(env, id, data) {
  if (!env?.DB) return;

  const fields = [];
  const values = [];

  for (const [key, value] of Object.entries(data)) {
    if (value !== undefined) {
      fields.push(`${key} = ?`);
      values.push(value);
    }
  }

  fields.push('updated_at = datetime(\'now\')');

  if (fields.length === 0) return;

  values.push(id);
  await env.DB.prepare(
    `UPDATE lead_sources SET ${fields.join(', ')} WHERE id = ?`
  ).bind(...values).run();
}

// ── Grade Helper ────────────────────────────────────────────────────────

function _scoreToGrade(score) {
  for (const t of GRADE_THRESHOLDS) {
    if (score >= t.min) return t.grade;
  }
  return 'F';
}

// ── Type Definitions ────────────────────────────────────────────────────

/**
 * @typedef {object} EnrichmentResult
 * @property {string} batchId
 * @property {number} total
 * @property {number} enriched
 * @property {number} emailsFound
 * @property {number} qualified
 * @property {number} errors
 * @property {Array<object>} prospects
 * @property {number} durationMs
 */

/**
 * @typedef {object} EnrichedData
 * @property {string} companyName
 * @property {string|null} contactEmail
 * @property {number} score
 * @property {number} auditScore
 * @property {string} auditGrade
 * @property {boolean} qualified
 * @property {string} industry
 * @property {string[]|null} techStack
 * @property {Array<{type:string, hook:string, detail:string}>} angles
 * @property {string} primaryTopic
 */
