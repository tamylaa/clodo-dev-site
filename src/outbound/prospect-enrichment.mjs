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

import { analyzeHTML } from '../api/marketing/free-audit-handler.mjs';
import { extractContacts, extractOutreachChannels } from '../enrichment/contact-extractor.mjs';
import { extractTopics } from '../enrichment/topic-extractor.mjs';
import {
  PROSPECT_STATUS,
  SCORING_CRITERIA,
  QUALIFICATION_THRESHOLD,
  isPersonalEmail,
  OUTBOUND_EVENTS,
  SCORE_DECAY,
  SEO_TOOLS,
  ICP_PATTERN_KV_PREFIX,
} from '../config/outbound-constants.mjs';
import { PLATFORM_EVENTS, emitPlatformEvent } from '../platform/event-bus.mjs';
import { TTL } from '../config/ttl.mjs';
import { GRADE_THRESHOLDS } from '../config/audit-constants.mjs';
import { storeProspectReport } from './prospect-report.mjs';
import { pickCapabilityHook } from './capability-catalog.mjs';
import {
  scoreEnrichedProspect,
  mergeScoringIntoRawData,
  normalizeProspectTechStack,
  applyConversionRateBoost,
  applyIcpPatternBoost,
} from './prospect-scoring.mjs';
import { buildPersonalizationHints } from './personalization-hook.mjs';
import { buildAuthorityContract, evaluateAuthorityContract } from '../governance/authority-contract.mjs';
import { logAuthorityDecision } from '../governance/decision-log.mjs';
import {
  mapGovernanceDecisionToLocalLog,
  requestGovernanceOutboundDecision,
} from '../governance/governance-client.mjs';

// ── Configuration ───────────────────────────────────────────────────────

const ENRICHMENT_BATCH_SIZE = 10; // Max prospects per cron cycle
const ENRICHMENT_FETCH_TIMEOUT = 12000; // 12s fetch timeout per site (increased from 8s for slow sites)
const ENRICHMENT_CONCURRENCY = 3; // Parallel fetches at once
const ENRICHMENT_USER_AGENT = 'VisibilityAudit/1.0 (+https://visibility.clodo.dev/audit)';
const ENRICHMENT_COOLDOWN_HOURS = 48; // Don't re-enrich within 48h
const ENRICHMENT_RETRY_BACKOFF_MIN_MS = 1500;
const ENRICHMENT_RETRY_BACKOFF_JITTER_MS = 1000;
const MULTI_PAGE_AUDIT = Object.freeze({
  MAX_EXTRA_PAGES: 2,
  MAX_TOTAL_PAGES: 3,
  FETCH_TIMEOUT_MS: 8000,
});

function getEnrichmentRetryBackoffMs(env) {
  const configuredMinMs = Number(env?.ENRICHMENT_RETRY_BACKOFF_MIN_MS);
  const configuredJitterMs = Number(env?.ENRICHMENT_RETRY_BACKOFF_JITTER_MS);
  const minMs =
    Number.isFinite(configuredMinMs) && configuredMinMs >= 0
      ? configuredMinMs
      : ENRICHMENT_RETRY_BACKOFF_MIN_MS;
  const jitterMs =
    Number.isFinite(configuredJitterMs) && configuredJitterMs >= 0
      ? configuredJitterMs
      : ENRICHMENT_RETRY_BACKOFF_JITTER_MS;
  return minMs + Math.random() * jitterMs;
}

function _normalizeAuditedPath(rawUrl) {
  try {
    const u = new URL(String(rawUrl));
    return u.pathname && u.pathname.length > 0 ? u.pathname : '/';
  } catch {
    return '/';
  }
}

function _extractInternalPageCandidates(html, baseUrl, limit = MULTI_PAGE_AUDIT.MAX_EXTRA_PAGES) {
  const out = [];
  const seen = new Set();
  const hrefRe = /href\s*=\s*["']([^"']+)["']/gi;

  for (const m of html.matchAll(hrefRe)) {
    if (out.length >= limit) break;
    const href = (m?.[1] || '').trim();
    if (!href) continue;
    if (href.startsWith('#') || href.startsWith('mailto:') || href.startsWith('tel:')) continue;

    try {
      const u = new URL(href, baseUrl);
      const base = new URL(baseUrl);
      if (u.hostname !== base.hostname) continue;
      if (!/^https?:$/i.test(u.protocol)) continue;

      const path = _normalizeAuditedPath(u.toString());
      if (path === _normalizeAuditedPath(baseUrl)) continue;
      if (/\.(css|js|json|xml|png|jpg|jpeg|gif|svg|webp|ico|pdf|zip)$/i.test(path)) continue;
      if (seen.has(path)) continue;

      seen.add(path);
      out.push(u.toString());
    } catch {
      // Ignore invalid URLs.
    }
  }

  return out;
}

async function _collectAuditedPages(targetUrl, homepageHtml) {
  const auditedPaths = [_normalizeAuditedPath(targetUrl)];
  const candidates = _extractInternalPageCandidates(
    homepageHtml,
    targetUrl,
    MULTI_PAGE_AUDIT.MAX_EXTRA_PAGES,
  );

  for (const pageUrl of candidates) {
    try {
      const startedAt = Date.now();
      const res = await fetch(pageUrl, {
        headers: {
          'User-Agent': ENRICHMENT_USER_AGENT,
          Accept: 'text/html,application/xhtml+xml',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(MULTI_PAGE_AUDIT.FETCH_TIMEOUT_MS),
      });

      const pageHtml = await res.text();
      if (!pageHtml || pageHtml.length < 100) continue;

      // Run the same L1 analyzer on page-level samples so the list means
      // "actually audited" (not merely linked).
      analyzeHTML(
        pageHtml,
        pageUrl,
        Object.fromEntries(res.headers.entries()),
        res.status,
        Date.now() - startedAt,
      );

      const path = _normalizeAuditedPath(pageUrl);
      if (!auditedPaths.includes(path)) {
        auditedPaths.push(path);
      }
      if (auditedPaths.length >= MULTI_PAGE_AUDIT.MAX_TOTAL_PAGES) break;
    } catch {
      // Non-fatal: keep enrichment moving with whatever pages succeeded.
    }
  }

  return auditedPaths.slice(0, MULTI_PAGE_AUDIT.MAX_TOTAL_PAGES);
}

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
      `SELECT id, domain, source_url, company_name, source, tech_stack, prev_tech_stack, site_id FROM lead_sources
       WHERE id IN (${placeholders})
       ORDER BY score DESC`
    )
      .bind(...options.ids)
      .all();
  } else {
    const cooldownCutoff = new Date(Date.now() - ENRICHMENT_COOLDOWN_HOURS * 3600000).toISOString();
    rows = await env.DB.prepare(
      `SELECT id, domain, source_url, company_name, source, tech_stack, prev_tech_stack, site_id FROM lead_sources
       WHERE (status = 'new' OR status = 'enriched')
         AND (enriched_at IS NULL OR enriched_at < ?)
       ORDER BY score DESC
       LIMIT ?`
    )
      .bind(cooldownCutoff, batchSize)
      .all();
  }

  const rawProspects = rows?.results || [];

  // Domain-level dedup: when the same domain exists from multiple sources
  // (e.g., PH + HN both discovered startup.io), only enrich the highest-scored
  // row. Rows are already sorted by score DESC, so first-seen wins.
  const seenDomains = new Set();
  const prospects = [];
  for (const p of rawProspects) {
    if (!p.domain || seenDomains.has(p.domain)) continue;
    seenDomains.add(p.domain);
    prospects.push(p);
  }

  result.total = prospects.length;

  if (prospects.length === 0) {
    result.durationMs = Date.now() - startTime;
    return result;
  }

  // ── 2. Enrich in parallel batches ──────────────────────────────────
  for (let i = 0; i < prospects.length; i += ENRICHMENT_CONCURRENCY) {
    const chunk = prospects.slice(i, i + ENRICHMENT_CONCURRENCY);
    const enrichments = await Promise.allSettled(chunk.map((p) => _enrichSingleProspect(env, p)));

    for (let j = 0; j < enrichments.length; j++) {
      const settlement = enrichments[j];
      const prospect = chunk[j];

      if (settlement.status === 'fulfilled' && settlement.value) {
        const enriched = settlement.value;
        result.enriched++;
        if (enriched.contactEmail) {
          result.emailsFound++;
        }
        if (enriched.qualified) {
          result.qualified++;
        }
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
        const errMsg =
          settlement.status === 'rejected'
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
      await env.KV_ANALYTICS.put('outbound:enrichment:last', JSON.stringify(result), {
        expirationTtl: TTL.OUTBOUND_DISCOVERY,
      });
    } catch (kvErr) {
      console.warn('[Enrichment] KV batch write failed:', kvErr?.message);
    }
  }

  console.log(
    `[Enrichment] Batch ${batchId}: enriched=${result.enriched}/${result.total}, emails=${result.emailsFound}, qualified=${result.qualified}, errors=${result.errors}, ${result.durationMs}ms`
  );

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

  // ── Fetch the website (retry once on transient failure) ──────────────
  let html, headers, statusCode, fetchDuration;
  const fetchOpts = {
    headers: {
      'User-Agent': ENRICHMENT_USER_AGENT,
      Accept: 'text/html,application/xhtml+xml',
      'Accept-Language': 'en-US,en;q=0.9',
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(ENRICHMENT_FETCH_TIMEOUT),
  };

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(
        targetUrl,
        attempt === 0
          ? fetchOpts
          : { ...fetchOpts, signal: AbortSignal.timeout(ENRICHMENT_FETCH_TIMEOUT) }
      );
      fetchDuration = Date.now() - startTime;
      statusCode = response.status;
      headers = Object.fromEntries(response.headers.entries());
      html = await response.text();
      break; // success — exit retry loop
    } catch (err) {
      const isTransient =
        err.name === 'TimeoutError' ||
        err.name === 'AbortError' ||
        err.message?.includes('network') ||
        err.message?.includes('fetch failed');
      if (attempt === 0 && isTransient) {
        console.log(
          `[Enrichment] Retrying ${prospect.domain} after transient error: ${err.message}`
        );
        await new Promise((r) => setTimeout(r, getEnrichmentRetryBackoffMs(env)));
        continue;
      }
      // Final attempt failed or non-transient error — mark as failed
      await _updateProspectEnrichment(env, prospect.id, {
        enriched_at: new Date().toISOString(),
        description: `Site unreachable: ${err.message}`,
      });
      return null;
    }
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
    extractContacts(targetUrl, html, env?.KV_CACHE).catch(() => ({
      emails: [],
      best: null,
      sources: [],
      pagesScanned: 0,
    })),
    Promise.resolve(extractTopics(html, targetUrl)),
    extractOutreachChannels(targetUrl, html).catch(() => ({ contactForms: [], socialHandles: {} })),
  ]);

  // P3: sample additional internal pages so downstream copy can reference
  // audit breadth (e.g. "/, /pricing, /docs") rather than only homepage.
  const auditedPages = await _collectAuditedPages(targetUrl, html).catch(() => ['/']);

  // ── Extract the best contact email ─────────────────────────────────
  const contactEmail = contacts.best && !isPersonalEmail(contacts.best) ? contacts.best : null;
  const contactName = null; // Can't reliably extract from HTML alone

  // ── Build personalisation angles ───────────────────────────────────
  const angles = _buildPersonalisationAngles(audit, topics, prospect);

  // ── Detect tech stack from HTML signals ─────────────────────────────
  const techStack = _detectTechStack(html, headers);

  // ── Tech stack delta detection (re-enrichment) ─────────────────────
  const techDelta = _detectTechStackDelta(prospect, techStack);
  if (techDelta.angles.length > 0) {
    angles.push(...techDelta.angles);
  }

  // ── Compute enriched score with explainable scorecard ──────────────
  const enrichedScorecard = scoreEnrichedProspect({
    audit,
    contacts,
    topics,
    angleCount: angles.length,
    techDeltaBoost: techDelta.scoringBoost,
  });

  // ── Read ICP pattern for tenant-specific scoring boost ─────────────
  let icpPattern = null;
  try {
    const siteId = String(prospect.site_id || 'default').trim();
    icpPattern = env?.KV_ANALYTICS
      ? await env.KV_ANALYTICS.get(`${ICP_PATTERN_KV_PREFIX}${siteId}`, 'json')
      : null;
  } catch {
    /* non-critical — boost falls back to base score */
  }

  // Apply ICP pattern boost: if prospect matches learned ICP attributes
  // (industry, tech stack), apply 1.1x (one match) or 1.2x (both match) multiplier.
  let enrichedScore = applyIcpPatternBoost(enrichedScorecard.score, prospect, icpPattern);

  // Apply ML-ready conversion feedback: boost/suppress score based on historical
  // conversion rates for this prospect's discovery source (Phase 4.2).
  let conversionSummary = null;
  try {
    const siteId = String(prospect.site_id || 'default').trim();
    conversionSummary = env?.KV_ANALYTICS
      ? await env.KV_ANALYTICS.get(`outbound:campaign:conversion-summary:${siteId}`, 'json')
      : null;
  } catch {
    /* non-critical — score falls back to base */
  }
  enrichedScore = applyConversionRateBoost(
    enrichedScore,
    prospect.source,
    conversionSummary
  );
  const qualified = enrichedScore >= QUALIFICATION_THRESHOLD;

  const personalization = await buildPersonalizationHints(
    env,
    {
      prospect,
      audit,
      topics,
      angles,
    },
    {
      timeoutMs: 2500,
    }
  );

  // ── Determine refined industry ─────────────────────────────────────
  const industry = _refineIndustry(topics, audit, prospect);

  // ── Build description from audit data ──────────────────────────────
  const description = _buildDescription(audit, topics, prospect);

  // ── Update D1 with all enriched data ───────────────────────────────
  const baseRawData = {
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
    angles: angles.slice(0, 3),
    auditedPages,
    auditedPagesCount: auditedPages.length,
    personalization,
  };

  const enrichmentData = {
    contact_email: contactEmail,
    contact_name: contactName || undefined, // Don't overwrite Apollo-provided name with null
    description,
    industry,
    tech_stack: techStack ? JSON.stringify(techStack) : null,
    prev_tech_stack: prospect.tech_stack || null, // Preserve current stack for next delta comparison
    score: enrichedScore,
    status: qualified ? PROSPECT_STATUS.QUALIFIED : PROSPECT_STATUS.ENRICHED,
    enriched_at: new Date().toISOString(),
    qualified_at: qualified ? new Date().toISOString() : null,
    raw_data: mergeScoringIntoRawData(baseRawData, enrichedScorecard, 2048),
  };

  await _updateProspectEnrichment(env, prospect.id, enrichmentData);

  // Propagate enriched_at to sibling rows (same domain, different source)
  // so they don't get picked up in future enrichment batches.
  if (prospect.domain && enrichmentData.enriched_at) {
    try {
      await env.DB.prepare(
        `UPDATE lead_sources SET enriched_at = ?, updated_at = datetime('now')
         WHERE domain = ? AND id != ? AND enriched_at IS NULL`
      )
        .bind(enrichmentData.enriched_at, prospect.domain, prospect.id)
        .run();
    } catch {
      /* non-critical */
    }
  }

  // ── Generate persistent prospect report ──────────────────────────
  // Creates a cached, shareable report page at /report/{token} so cold
  // emails link to an instant-load page instead of triggering a live re-audit.
  let reportUrl = null;
  if (qualified && contactEmail) {
    try {
      const techStackArr = normalizeProspectTechStack(techStack);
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
      console.error(
        `[Enrichment] Failed to generate report for ${prospect.domain}: ${err?.message}`
      );
    }
  }

  // ── Emit PROSPECT_ENRICHED event if qualified ─────────────────────
  // Bug fix: was emitting OUTBOUND_PROSPECT_DISCOVERED which caused the
  // marketing handler for enrichment data (auditScore, angles, techStack)
  // to never fire. Now correctly emits OUTBOUND_PROSPECT_ENRICHED.
  if (qualified && contactEmail) {
    try {
      const techStackArr = normalizeProspectTechStack(techStack);

      const tenantId = String(prospect.site_id || '').trim();
      const authorityContract = buildAuthorityContract({
        actorTenantId: tenantId,
        targetTenantId: tenantId,
        authorityMode: 'system_autonomous',
        policyVersion: 'tenant-isolation-v1',
        consentMode: 'inherit_tenant_policy',
        approvedBy: 'auto_policy',
      });

      let authority = evaluateAuthorityContract(env, authorityContract);
      let governanceDecision = null;

      try {
        governanceDecision = await requestGovernanceOutboundDecision(env, {
          scope: 'outbound',
          actionType: 'outbound.prospect_enriched',
          sourceWorker: 'visibility-analytics',
          authority: authorityContract,
          context: {
            prospectId: prospect.id,
            domain: prospect.domain,
            contactEmail,
            reportUrl,
          },
        });

        if (governanceDecision) {
          authority = mapGovernanceDecisionToLocalLog(governanceDecision, authorityContract);
        }
      } catch (governanceError) {
        console.warn(
          `[Enrichment] Governance worker unavailable for ${prospect.domain}: ${governanceError?.message}`
        );
      }

      // Persist decision record for observability (non-fatal).
      await logAuthorityDecision(
        env,
        authority,
        governanceDecision ? 'enrichment_emit_governance' : 'enrichment_emit'
      );

      if (!authority.allowed) {
        console.warn(
          `[Enrichment] Authority blocked for ${prospect.domain}: ${authority.reason || 'unknown'}`
        );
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
          auditedPages,
          primaryTopic: topics.primaryTopic,
        };
      }

      const eventResult = await emitPlatformEvent(
        env,
        PLATFORM_EVENTS.OUTBOUND_PROSPECT_ENRICHED,
        {
          prospectId: prospect.id,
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
          industry,
          angles: angles.slice(0, 3),
          personalizationHooks: personalization.hooks,
          personalizationSource: personalization.source,
          wordCount: audit.wordCount || null,
          auditedPages,
          reportUrl,
          contactForms: outreachChannels.contactForms || [],
          socialHandles: outreachChannels.socialHandles || {},
          capabilityHook: pickCapabilityHook({
            score: enrichedScore,
            auditScore: audit.score,
            auditGrade: audit.grade || _scoreToGrade(audit.score),
            issueCount: audit.issues?.length || 0,
            passCount: audit.passes?.length || 0,
            techStack: techStackArr,
            primaryTopic: topics.primaryTopic,
            industry,
            angles: angles.slice(0, 3),
            personalizationHooks: personalization.hooks,
            personalizationSource: personalization.source,
            wordCount: audit.wordCount || null,
          }),
          batchId: `enrich-${Date.now()}`,
          authorityContract: authority.contract,
          authorityDecision: governanceDecision
            ? {
              decisionId: governanceDecision.decisionId || authority.contract?.decisionId || null,
              signedDecisionToken: governanceDecision.signedDecisionToken || null,
              enforcement: governanceDecision.enforcement || authority.enforcement,
              reason: governanceDecision.reason || authority.reason || null,
            }
            : null,
          authorityValidation: {
            mode: authority.mode,
            enforcement: authority.enforcement,
            errors: authority.validation?.errors || [],
          },
        },
        {
          email: contactEmail,
          node: 'visibility-analytics',
          tenantId,
        },
        {
          kvPersist: false, // Skip KV journal/stream/profile — D1 is source of truth. Saves 3 KV writes per event.
          tenantId,
        }
      );
      console.log(
        `[Enrichment] Event for ${prospect.domain}: persisted=${eventResult?.persisted}, forwarded=${eventResult?.forwarded}`
      );
    } catch (emitErr) {
      console.warn(`[Enrichment] Event emission failed for ${prospect.domain}:`, emitErr?.message);
    }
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
    auditedPages,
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
  const criticalIssues = (audit.issues || []).filter((i) => i.severity === 'critical');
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
      detail: `${(audit.issues || []).filter((i) => i.severity === 'warning').length} warning-level issues to address`,
    });
  }

  // ── Missing schema markup → rich results opportunity ──
  if ((audit.schema || []).length === 0) {
    angles.push({
      type: 'missing_schema',
      hook: "Your site has no structured data — you're missing out on rich search results",
      detail:
        'Adding JSON-LD schema can increase CTR by 20-30% with rich snippets, ratings, and FAQs in search results',
    });
  }

  // ── Topic gaps → content strategy ──
  if (topics.missingTopics?.length > 2) {
    const missing = topics.missingTopics
      .slice(0, 3)
      .map((t) => t.term)
      .join(', ');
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
  const socialIssues = (audit.issues || []).filter((i) => i.category === 'Social');
  if (socialIssues.length > 0) {
    angles.push({
      type: 'social_visibility',
      hook: "Your pages don't display well when shared on social media",
      detail:
        'Missing Open Graph tags means LinkedIn, Twitter, and Facebook show generic previews instead of your brand',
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
 *
 * Compound angle multiplier: multiple audit problems = wider value proposition
 * surface area, so prospects with more fixable issues are prioritised.
 *   1 angle: no boost (1.0x)
 *   2 angles: 1.15x
 *   3+ angles: 1.3x
 *
 * @param {object} audit
 * @param {object} contacts
 * @param {object} topics
 * @param {object} prospect
 * @param {number} [angleCount=0] — Number of personalisation angles built
 * @param {number} [techDeltaBoost=0] — Extra points from tech stack changes
 */
export function _computeEnrichedScore(
  audit,
  contacts,
  topics,
  prospect,
  angleCount = 0,
  techDeltaBoost = 0
) {
  return scoreEnrichedProspect({
    audit,
    contacts,
    topics,
    prospect,
    angleCount,
    techDeltaBoost,
  }).score;
}

// ── Industry Refinement ─────────────────────────────────────────────────

function _refineIndustry(topics, audit, prospect) {
  // Use existing industry if it's not the generic "Tech" fallback
  if (prospect.industry && prospect.industry !== 'Tech') {
    return prospect.industry;
  }

  // Try to infer from topic analysis
  const primary = (topics.primaryTopic || '').toLowerCase();
  const allTopics = (topics.topics || []).map((t) => t.term.toLowerCase()).join(' ');
  const text =
    `${primary} ${allTopics} ${audit.title || ''} ${audit.description || ''}`.toLowerCase();

  if (/\b(saas|software.as.a.service)\b/.test(text)) {
    return 'SaaS';
  }
  if (/\b(e-?commerce|shop|store|product|cart|checkout)\b/.test(text)) {
    return 'E-commerce';
  }
  if (/\b(marketing|seo|content.marketing|social.media|advertising)\b/.test(text)) {
    return 'Marketing';
  }
  if (/\b(analytics|data|dashboard|metrics|tracking)\b/.test(text)) {
    return 'Analytics';
  }
  if (/\b(ai|artificial.intelligence|machine.learning|ml|llm|gpt)\b/.test(text)) {
    return 'AI/ML';
  }
  if (/\b(fintech|finance|payment|banking|invoice)\b/.test(text)) {
    return 'Fintech';
  }
  if (/\b(edtech|education|learning|course|tutorial)\b/.test(text)) {
    return 'EdTech';
  }
  if (/\b(health|medical|wellness|fitness|patient)\b/.test(text)) {
    return 'HealthTech';
  }
  if (/\b(developer|api|sdk|framework|devtool|code|programming)\b/.test(text)) {
    return 'DevTools';
  }
  if (/\b(agency|consulting|freelance|design.agency)\b/.test(text)) {
    return 'Agency';
  }
  if (/\b(real.estate|property|rental)\b/.test(text)) {
    return 'Real Estate';
  }
  if (/\b(hr|hiring|recruit|talent|job)\b/.test(text)) {
    return 'HR Tech';
  }
  if (/\b(security|cyber|auth|identity|encryption)\b/.test(text)) {
    return 'Security';
  }
  if (/\b(iot|hardware|device|sensor|embedded)\b/.test(text)) {
    return 'IoT/Hardware';
  }

  return prospect.industry || 'Tech';
}

// ── Tech Stack Detection ────────────────────────────────────────────────

function _detectTechStack(html, headers) {
  const tech = [];
  const lowerHtml = html.toLowerCase();

  // CMS
  if (/wp-content|wordpress/i.test(html)) {
    tech.push('wordpress');
  }
  if (/shopify/i.test(html) || headers?.['x-shopify-stage']) {
    tech.push('shopify');
  }
  if (/squarespace/i.test(html)) {
    tech.push('squarespace');
  }
  if (/wix\.com/i.test(html)) {
    tech.push('wix');
  }
  if (/webflow/i.test(html)) {
    tech.push('webflow');
  }
  if (/ghost/i.test(headers?.['x-powered-by'] || '')) {
    tech.push('ghost');
  }

  // Frameworks
  if (/__next/i.test(html) || headers?.['x-nextjs-cache']) {
    tech.push('next.js');
  }
  if (/__nuxt/i.test(html)) {
    tech.push('nuxt');
  }
  if (/gatsby/i.test(html)) {
    tech.push('gatsby');
  }
  if (/svelte/i.test(html)) {
    tech.push('svelte');
  }

  // Analytics
  if (/google-analytics|gtag|ga\(/i.test(html)) {
    tech.push('google-analytics');
  }
  if (/segment\.com|analytics\.js/i.test(html)) {
    tech.push('segment');
  }
  if (/hotjar/i.test(html)) {
    tech.push('hotjar');
  }
  if (/mixpanel/i.test(html)) {
    tech.push('mixpanel');
  }
  if (/plausible/i.test(html)) {
    tech.push('plausible');
  }
  if (/posthog/i.test(html)) {
    tech.push('posthog');
  }

  // Marketing
  if (/hubspot/i.test(html)) {
    tech.push('hubspot');
  }
  if (/intercom/i.test(html)) {
    tech.push('intercom');
  }
  if (/drift/i.test(html)) {
    tech.push('drift');
  }
  if (/crisp/i.test(html)) {
    tech.push('crisp');
  }
  if (/mailchimp/i.test(html)) {
    tech.push('mailchimp');
  }

  // SEO Tools (critical for delta detection)
  if (/yoast/i.test(html)) {
    tech.push('yoast');
  }
  if (/rank.?math/i.test(html)) {
    tech.push('rank-math');
  }
  if (/aioseo|all.in.one.seo/i.test(html)) {
    tech.push('all-in-one-seo');
  }
  if (/ahrefs-site-verification/i.test(html)) {
    tech.push('ahrefs');
  }
  if (/google-site-verification/i.test(html)) {
    tech.push('google-search-console');
  }

  // CDN/Hosting
  if (headers?.server?.includes('cloudflare')) {
    tech.push('cloudflare');
  }
  if (headers?.server?.includes('vercel')) {
    tech.push('vercel');
  }
  if (headers?.server?.includes('netlify')) {
    tech.push('netlify');
  }
  if (headers?.['x-powered-by']?.includes('Express')) {
    tech.push('express');
  }

  return tech.length > 0 ? tech : null;
}

// ── Tech Stack Delta Detection ──────────────────────────────────────────

/**
 * Compare current tech stack against the previous enrichment's stack.
 * Detects meaningful changes that are hot intent signals:
 *
 * - SEO tool removed (Yoast, RankMath, Ahrefs verification) → evaluating alternatives
 * - CMS migration (WordPress → Next.js) → SEO configuration likely needs rework
 * - Analytics added but no Search Console → awareness growing, visibility gap
 *
 * Only fires on RE-enrichment (prospect.tech_stack exists from prior run).
 * First-time enrichments return no delta.
 *
 * @param {object} prospect — Row from lead_sources with tech_stack and prev_tech_stack columns
 * @param {string[]|null} currentStack — Tech stack detected from current HTML
 * @returns {{ added: string[], removed: string[], angles: Array<{type: string, hook: string, detail: string}>, scoringBoost: number }}
 */
export function _detectTechStackDelta(prospect, currentStack) {
  const result = { added: [], removed: [], angles: [], scoringBoost: 0 };

  // Parse previous tech stack from D1 row (stored as JSON string)
  let previousStack;
  try {
    previousStack = prospect.tech_stack ? JSON.parse(prospect.tech_stack) : null;
  } catch {
    previousStack = null;
  }

  // No previous stack → first enrichment, no delta possible
  if (!previousStack || !Array.isArray(previousStack) || previousStack.length === 0) {
    return result;
  }

  const current = new Set((currentStack || []).map((t) => t.toLowerCase()));
  const previous = new Set(previousStack.map((t) => t.toLowerCase()));

  // Find removals and additions
  for (const tool of previous) {
    if (!current.has(tool)) {
      result.removed.push(tool);
    }
  }
  for (const tool of current) {
    if (!previous.has(tool)) {
      result.added.push(tool);
    }
  }

  // No changes → no delta signal
  if (result.removed.length === 0 && result.added.length === 0) {
    return result;
  }

  // ── SEO tool removal → hot signal (evaluating alternatives) ────────
  const removedSeoTools = result.removed.filter((t) => SEO_TOOLS.includes(t));
  if (removedSeoTools.length > 0) {
    result.angles.push({
      type: 'seo_tool_removed',
      hook: `Your site recently dropped ${removedSeoTools.join(', ')} — are you evaluating alternatives?`,
      detail: `We detected ${removedSeoTools.length} SEO tool${removedSeoTools.length > 1 ? 's' : ''} removed since our last check. This often means a team is looking for a better solution.`,
    });
    result.scoringBoost += 10;
  }

  // ── CMS migration → configuration likely broken ────────────────────
  const CMS_LIST = [
    'wordpress',
    'shopify',
    'squarespace',
    'wix',
    'webflow',
    'ghost',
    'drupal',
    'joomla',
  ];
  const removedCms = result.removed.filter((t) => CMS_LIST.includes(t));
  const addedCms = result.added.filter((t) => CMS_LIST.includes(t));
  // Also detect CMS → framework migration (e.g., WordPress → Next.js)
  const FRAMEWORK_LIST = ['next.js', 'nuxt', 'gatsby', 'svelte'];
  const addedFramework = result.added.filter((t) => FRAMEWORK_LIST.includes(t));

  if (removedCms.length > 0 && (addedCms.length > 0 || addedFramework.length > 0)) {
    const from = removedCms[0];
    const to = addedCms[0] || addedFramework[0];
    result.angles.push({
      type: 'cms_migration',
      hook: `Looks like you migrated from ${from} to ${to} — SEO configs often break during platform moves`,
      detail:
        'CMS migrations frequently cause redirect gaps, schema loss, and metadata resets. A quick audit can catch these before they impact rankings.',
    });
    result.scoringBoost += 8;
  }

  // ── Analytics added without Search Console → visibility gap ────────
  const ANALYTICS_TOOLS = [
    'google-analytics',
    'segment',
    'mixpanel',
    'posthog',
    'plausible',
    'hotjar',
  ];
  const addedAnalytics = result.added.filter((t) => ANALYTICS_TOOLS.includes(t));
  const hasSearchConsole = current.has('google-search-console');

  if (addedAnalytics.length > 0 && !hasSearchConsole) {
    result.angles.push({
      type: 'analytics_gap',
      hook: `You added ${addedAnalytics[0]} recently but don't have Google Search Console — you're missing organic search data`,
      detail:
        "Analytics tools show traffic after it arrives, but Search Console shows how people find you. Without it, you can't track keyword rankings or fix indexing issues.",
    });
    result.scoringBoost += 5;
  }

  return result;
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
  if (!env?.DB) {
    return;
  }

  const fields = [];
  const values = [];

  for (const [key, value] of Object.entries(data)) {
    if (value !== undefined) {
      fields.push(`${key} = ?`);
      values.push(value);
    }
  }

  fields.push("updated_at = datetime('now')");

  if (fields.length === 0) {
    return;
  }

  values.push(id);
  await env.DB.prepare(`UPDATE lead_sources SET ${fields.join(', ')} WHERE id = ?`)
    .bind(...values)
    .run();
}

// ── Grade Helper ────────────────────────────────────────────────────────

function _scoreToGrade(score) {
  for (const t of GRADE_THRESHOLDS) {
    if (score >= t.min) {
      return t.grade;
    }
  }
  return 'F';
}

// ── Score Decay — degrade stale prospect scores weekly ──────────────────

/**
 * Apply score decay to prospects based on freshness tiers and engagement.
 *
 * Freshness tiers:
 *   0-7 days since enrichment:   No decay (immediate window)
 *   7-30 days:                   Half decay (hot period, HOT_DECAY_POINTS)
 *   30+ days:                    Full decay (DECAY_POINTS)
 *
 * Engagement protection:
 *   If a prospect was engaged (open/click) within ENGAGEMENT_SHIELD_DAYS,
 *   they skip decay entirely — the signal is still warm.
 *
 * Called by the weekly cron (0 3 * * 7).
 *
 * @param {object} env — Worker env bindings
 * @returns {Promise<{decayed: number, rejected: number, shielded: number}>}
 */
export async function applyScoreDecay(env) {
  if (!env?.DB) {
    return { decayed: 0, rejected: 0, shielded: 0 };
  }

  const graceDays = SCORE_DECAY.GRACE_PERIOD_DAYS;
  const hotDays = SCORE_DECAY.HOT_PERIOD_DAYS;
  const decayPoints = SCORE_DECAY.DECAY_POINTS;
  const hotDecayPoints = SCORE_DECAY.HOT_DECAY_POINTS;
  const floor = SCORE_DECAY.FLOOR;
  const shieldDays = SCORE_DECAY.ENGAGEMENT_SHIELD_DAYS;

  // Epoch-ms cutoffs for JS-side comparisons (avoids ISO vs D1 datetime format mismatch)
  const now = Date.now();
  const shieldCutoffMs = now - shieldDays * 86400000;
  const hotCutoffMs = now - hotDays * 86400000;

  // ISO cutoff for SQL bind — enriched_at is stored as ISO in the DB
  const graceCutoff = new Date(now - graceDays * 86400000).toISOString();

  const staleProspects = await env.DB.prepare(
    `
    SELECT id, score, status, enriched_at, last_engaged_at FROM lead_sources
    WHERE enriched_at IS NOT NULL
      AND enriched_at < ?
      AND status IN (?, ?)
    ORDER BY score ASC
    LIMIT 200
  `
  )
    .bind(graceCutoff, PROSPECT_STATUS.ENRICHED, PROSPECT_STATUS.QUALIFIED)
    .all();

  const rows = staleProspects?.results || [];
  let decayed = 0;
  let rejected = 0;
  let shielded = 0;

  for (const row of rows) {
    // Engagement shield: if prospect opened/clicked within shield window, skip decay.
    // Use epoch-ms comparison to handle both ISO and D1 datetime('now') formats.
    if (row.last_engaged_at && new Date(row.last_engaged_at).getTime() > shieldCutoffMs) {
      shielded++;
      continue;
    }

    // Freshness tiering: hot (7-30d) = half decay, stale (30d+) = full decay
    const isHot = new Date(row.enriched_at).getTime() > hotCutoffMs;
    const points = isHot ? hotDecayPoints : decayPoints;
    const newScore = Math.max(0, (row.score || 0) - points);

    if (newScore < floor) {
      await env.DB.prepare('UPDATE lead_sources SET score = ?, status = ? WHERE id = ?')
        .bind(newScore, PROSPECT_STATUS.REJECTED, row.id)
        .run();
      rejected++;
    } else {
      await env.DB.prepare('UPDATE lead_sources SET score = ? WHERE id = ?')
        .bind(newScore, row.id)
        .run();
      decayed++;
    }
  }

  console.log(
    `[ScoreDecay] Decayed ${decayed}, rejected ${rejected}, shielded ${shielded} (engagement-protected)`
  );
  return { decayed, rejected, shielded };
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
