/**
 * Admin Outbound Pipeline Dashboard — /admin/outbound
 *
 * Shows:
 *   1. Pipeline summary — total prospects, avg score, data quality grade
 *   2. Data quality checks — email coverage, name quality, industry spread
 *   3. Enrichment status — last batch, emails found, audit results
 *   4. Prospect table — company, domain, score, status, email, audit grade, tech, angles
 *   5. Discovery history — source, found/stored/dupes/errors per run
 *   6. Action buttons — trigger discovery & enrichment from UI
 *
 * Extracted from index-notification.mjs to keep the router thin.
 */

import { escapeHtml as _esc } from '../../utils/sanitize.mjs';
import { isServiceBindingOrAdmin, jsonError } from '../../workers/middleware.mjs';
import { createLogger } from '../../platform/logger.mjs';
import { SERVICE_NAMES } from '../../config/service-names.mjs';
import {
  HIGH_INTENT_LIMITS,
  EMIT_BACKFILL,
  METRICS_DEFAULTS,
} from '../../config/outbound-admin-config.mjs';
import { APP_BRAND_DEFAULTS } from '../../config/app-brand.mjs';
import { t } from '../../i18n/index.mjs';
import {
  ICP_PATTERN_KV_PREFIX,
  MANUAL_SUPPRESSION_REASONS,
} from '../../config/outbound-constants.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'admin-outbound-dashboard' });

const SUPPRESSION_REASON_SET = new Set(Object.values(MANUAL_SUPPRESSION_REASONS));

function _normalizeSuppressionEntries(body = {}) {
  const entries = [];

  if (Array.isArray(body.entries)) {
    for (const row of body.entries) {
      entries.push({ email: row?.email, reason: row?.reason });
    }
  }

  if (Array.isArray(body.rows)) {
    for (const row of body.rows) {
      entries.push({ email: row?.email, reason: row?.reason });
    }
  }

  if (Array.isArray(body.prospects)) {
    for (const row of body.prospects) {
      entries.push({ email: row?.email, reason: row?.reason });
    }
  }

  if (typeof body.csv === 'string' && body.csv.trim()) {
    const lines = body.csv
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    for (const line of lines) {
      if (/^email\s*,\s*reason$/i.test(line)) {
        continue;
      }
      const [email, reason] = line.split(',').map((part) => String(part || '').trim());
      entries.push({ email, reason });
    }
  }

  return entries;
}

async function _insertSuppressionRows(env, siteId, normalizedRows) {
  if (!env?.DB) {
    return { ok: false, error: 'DB not available', inserted: 0 };
  }

  const tableInfo = await env.DB.prepare('PRAGMA table_info(suppression_list)').all().catch(() => null);
  const columns = new Set((tableInfo?.results || []).map((row) => String(row.name || '')));
  if (columns.size === 0) {
    return { ok: false, error: 'suppression_list table not found', inserted: 0 };
  }

  let inserted = 0;
  for (const row of normalizedRows) {
    const values = {
      email: row.email,
      reason: row.reason,
      source: 'admin_suppression_import',
      site_id: siteId,
      tenant_id: siteId,
      created_at: Math.floor(Date.now() / 1000),
      updated_at: Math.floor(Date.now() / 1000),
      metadata: JSON.stringify({ importedBy: 'admin-outbound', importedAt: new Date().toISOString() }),
    };

    const allowedEntries = Object.entries(values).filter(([key]) => columns.has(key));
    if (allowedEntries.length === 0) {
      continue;
    }
    const colSql = allowedEntries.map(([key]) => key).join(', ');
    const placeholderSql = allowedEntries.map(() => '?').join(', ');
    const bindValues = allowedEntries.map(([, value]) => value);

    const result = await env.DB.prepare(
      `INSERT OR IGNORE INTO suppression_list (${colSql}) VALUES (${placeholderSql})`
    ).bind(...bindValues).run();

    if ((result?.meta?.changes || 0) > 0) {
      inserted++;
    }
  }

  return { ok: true, inserted };
}

// ─── Format helpers ─────────────────────────────────────────────────────────

/** Format raw milliseconds to a human-readable string: 12340 → "12.3s", 850 → "850ms" */
function _fmtMs(ms) {
  if (!ms && ms !== 0) {
    return '—';
  }
  if (ms >= 1000) {
    return (ms / 1000).toFixed(1) + 's';
  }
  return ms + 'ms';
}

/**
 * POST /admin/outbound/suppression/import
 * Accepts JSON payload with `entries`, `rows`, `prospects`, or `csv` body.
 */
export async function handleAdminOutboundSuppressionImport(c) {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }

  const body = await c.req.json().catch(() => ({}));
  const siteId = String(body.siteId || body.site_id || c.get('tenant')?.siteId || c.env.SITE_ID || 'default').trim();
  const rawEntries = _normalizeSuppressionEntries(body);

  const normalizedRows = [];
  const invalid = [];

  for (const entry of rawEntries) {
    const email = String(entry?.email || '').trim().toLowerCase();
    const reason = String(entry?.reason || '').trim().toLowerCase();
    const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    if (!isEmail || !SUPPRESSION_REASON_SET.has(reason)) {
      invalid.push({ email, reason });
      continue;
    }
    normalizedRows.push({ email, reason });
  }

  if (normalizedRows.length === 0) {
    return c.json(
      {
        ok: false,
        error: 'No valid suppression rows found',
        acceptedReasons: Array.from(SUPPRESSION_REASON_SET),
        invalid,
      },
      422
    );
  }

  const inserted = await _insertSuppressionRows(c.env, siteId, normalizedRows);
  if (!inserted.ok) {
    return c.json({ ok: false, error: inserted.error }, 503);
  }

  return c.json({
    ok: true,
    siteId,
    received: rawEntries.length,
    valid: normalizedRows.length,
    inserted: inserted.inserted,
    ignored: normalizedRows.length - inserted.inserted,
    invalid,
  });
}

/**
 * GET /admin/outbound/icp/pattern
 * Reads tenant-scoped weekly ICP summary written by scheduled-handler.
 */
export async function handleAdminOutboundIcpPattern(c) {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }

  const url = new URL(c.req.url);
  const siteId = String(
    url.searchParams.get('siteId') || c.get('tenant')?.siteId || c.env.SITE_ID || 'default'
  ).trim();

  const key = `${ICP_PATTERN_KV_PREFIX}${siteId}`;
  const data = await c.env.KV_ANALYTICS?.get(key, 'json').catch(() => null);
  if (!data) {
    return c.json({ ok: false, error: 'ICP pattern not found', siteId, key }, 404);
  }

  return c.json({ ok: true, siteId, key, pattern: data });
}

/**
 * POST /admin/outbound/dlq/drain
 * Runs the same replay logic used by weekly cron.
 */
export async function handleAdminOutboundDlqDrain(c) {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }

  const { _replayDLQ } = await import('../../workers/scheduled-handler.mjs');
  const result = await _replayDLQ(c.env);
  return c.json({
    ok: true,
    replayed: Number(result?.replayed || 0),
    failed: Number(result?.failed || 0),
    expired: Number(result?.deleted || 0),
    mode: 'outbound-admin-drain',
    drainedAt: new Date().toISOString(),
  });
}

/**
 * Format an ISO timestamp to "Apr 6, 2:23 PM" (locale-agnostic admin display).
 * If the value is already relative/short text, returns it as-is.
 */
function _fmtDate(iso) {
  if (!iso) {
    return '—';
  }
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) {
      return String(iso);
    }
    return d.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return String(iso);
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// Route Handlers
// ═══════════════════════════════════════════════════════════════════════════

/**
 * GET /admin/outbound — Full pipeline dashboard (HTML or JSON).
 * Query params: ?format=json|html  ?status=new|enriched|qualified  ?source=hackernews  ?limit=50
 */
export async function handleAdminOutbound(c) {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }

  const { getProspectPipeline, getDiscoveryHistory, getRecentProspects, getDataQuality } =
    await import('../../outbound/prospect-discovery.mjs');

  const url = new URL(c.req.url);
  const accept = c.req.raw.headers.get('Accept') || '';
  const format = url.searchParams.get('format') || (accept.includes('text/html') ? 'html' : 'json');
  const status = url.searchParams.get('status') || undefined;
  const source = url.searchParams.get('source') || undefined;
  const limit = parseInt(url.searchParams.get('limit') || '50', 10);

  const [pipeline, history, prospects, lastRun, dataQuality, lastEnrichment, funnelStats] =
    await Promise.all([
      getProspectPipeline(c.env),
      getDiscoveryHistory(c.env),
      getRecentProspects(c.env, { limit, status, source }),
      c.env.KV_ANALYTICS?.get('outbound:discovery:last', 'json').catch(() => null),
      getDataQuality(c.env),
      c.env.KV_ANALYTICS?.get('outbound:enrichment:last', 'json').catch(() => null),
      _getFunnelStats(c.env),
    ]);

  // ── Human-readable summary ──
  const lastRunAt = history.length > 0 ? history[0].created_at : 'Never';
  const lastRunSource = history.length > 0 ? history[0].source : 'N/A';
  const lastRunFound = history.length > 0 ? history[0].found : 0;
  const lastRunStored = history.length > 0 ? history[0].stored : 0;

  // Email count from DB (not page-limited)
  const emailCheck = dataQuality.checks?.find((ch) => ch.name === 'Contact Email Coverage');
  const emailCountFromDB = emailCheck ? parseInt(emailCheck.value) || 0 : 0;

  const summary = {
    headline: `${pipeline.total} prospects | Avg score: ${pipeline.avgScore}/100 | Quality: ${dataQuality.grade} (${dataQuality.score}/100)`,
    lastRun: `Last discovery: ${lastRunAt} via ${lastRunSource} — found ${lastRunFound}, stored ${lastRunStored}`,
    lastEnrichment: lastEnrichment
      ? `Last enrichment: ${lastEnrichment.batchId} — enriched ${lastEnrichment.enriched}/${lastEnrichment.total}, emails found: ${lastEnrichment.emailsFound}, qualified: ${lastEnrichment.qualified}`
      : 'No enrichment runs yet',
    phase2Ready: dataQuality.phase2Ready
      ? '✅ Phase 2 (outbound sequences) is unblocked'
      : `❌ Phase 2 blocked — ${dataQuality.blockers.length} critical issue(s)`,
    sources:
      Object.entries(pipeline.bySource)
        .map(([s, ct]) => `${s}: ${ct}`)
        .join(' | ') || 'None active',
    status:
      Object.entries(pipeline.byStatus)
        .map(([s, ct]) => `${s}: ${ct}`)
        .join(' | ') || 'Empty',
  };

  // ── Format prospects with enrichment data ──
  const formattedProspects = prospects.map((p) => {
    let rawParsed = null;
    try {
      rawParsed = p.raw_data ? JSON.parse(p.raw_data) : null;
    } catch {
      /* ignore */
    }
    let techParsed = null;
    try {
      techParsed = p.tech_stack ? JSON.parse(p.tech_stack) : null;
    } catch {
      /* ignore */
    }

    return {
      id: p.id,
      company: p.company_name || p.domain,
      domain: p.domain,
      industry: p.industry || '—',
      score: p.score,
      status: p.status,
      email: p.contact_email || null,
      contactName: p.contact_name || null,
      source: p.source,
      sourceUrl: p.source_url || null,
      discovered: p.created_at,
      enrichedAt: p.enriched_at || null,
      description: p.description || null,
      // Enrichment-specific fields (from raw_data JSON)
      auditScore: rawParsed?.auditScore ?? null,
      auditGrade: rawParsed?.auditGrade ?? null,
      issueCount: rawParsed?.issueCount ?? null,
      passCount: rawParsed?.passCount ?? null,
      wordCount: rawParsed?.wordCount ?? null,
      topicCount: rawParsed?.topicCount ?? null,
      primaryTopic: rawParsed?.primaryTopic ?? null,
      contactsFound: rawParsed?.contactsFound ?? null,
      pagesScanned: rawParsed?.pagesScanned ?? null,
      techStack: techParsed,
      angles: rawParsed?.angles ?? null,
    };
  });

  const enrichedCount = formattedProspects.filter((p) => p.enrichedAt).length;
  const qualifiedCount = formattedProspects.filter((p) => p.status === 'qualified').length;

  const data = {
    summary,
    dataQuality,
    pipeline,
    counts: {
      total: pipeline.total,
      enriched: enrichedCount,
      qualified: qualifiedCount,
      withEmail: emailCountFromDB,
      unenriched: pipeline.total - enrichedCount,
    },
    lastDiscovery: lastRun,
    lastEnrichment,
    discoveryHistory: history,
    recentProspects: formattedProspects,
    funnelStats,
  };

  if (format === 'html') {
    return new Response(_renderDashboard(data), {
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    });
  }

  return c.json(data);
}

/**
 * POST /admin/outbound/discover — trigger manual discovery run.
 */
export async function handleAdminOutboundDiscover(c) {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }
  const { runDiscovery } = await import('../../outbound/prospect-discovery.mjs');
  const body = await c.req.json().catch(() => ({}));
  const result = await runDiscovery(c.env, {
    sources: body.sources || undefined,
    maxPerBatch: body.maxPerBatch || undefined,
  });
  return c.json({ ok: true, ...result });
}

/**
 * POST /admin/outbound/enrich — trigger manual enrichment batch.
 */
export async function handleAdminOutboundEnrich(c) {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }
  const { enrichBatch } = await import('../../outbound/prospect-enrichment.mjs');
  const body = await c.req.json().catch(() => ({}));
  const result = await enrichBatch(c.env, {
    batchSize: body.batchSize || 5,
    ids: body.ids || undefined,
  });
  return c.json({ ok: true, ...result });
}

/**
 * POST /admin/outbound/import — manual CSV/JSON import.
 */
export async function handleAdminOutboundImport(c) {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }

  const { importManualProspects } = await import('../../outbound/prospect-import.mjs');
  const body = await c.req.json().catch(() => ({}));
  const result = await importManualProspects(c.env, {
    format: body.format,
    csv: body.csv,
    prospects: body.prospects,
    rows: body.rows,
    strict: body.strict,
    dryRun: body.dryRun,
    siteId: body.siteId || body.site_id || null,
  });

  const status = result.ok ? 200 : 422;
  return c.json(result, status);
}

/**
 * GET /admin/outbound/high-intent — High-Intent Prospect Queue
 *
 * Surfaces the operator-actionable view of prospects that the automated
 * pipeline has enriched but which deserve *manual* attention because their
 * score / audit grade / tech stack indicates 3-5x higher close likelihood
 * than a generic cold email.
 *
 * Returns the full intelligence we have per prospect:
 *   - score + audit grade + issue/pass counts
 *   - tech stack (with delta if re-enriched)
 *   - primary topic + industry + employee range
 *   - angles (full hook + detail per angle, not just count)
 *   - capability hook picked for this prospect
 *   - social handles (LinkedIn, Twitter, GitHub — direct-outreach channels)
 *   - contact form URLs
 *   - report URL
 *
 * Query params:
 *   ?minScore=85           (default 85)
 *   ?limit=50              (default 50, max 200)
 *   ?techContains=shopify  (optional substring match on tech_stack)
 *   ?industry=saas         (optional substring match on industry)
 *   ?format=json|html      (default html)
 */
export async function handleAdminOutboundHighIntent(c) {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }

  const url = new URL(c.req.url);
  const minScoreRaw = parseInt(url.searchParams.get('minScore') || String(HIGH_INTENT_LIMITS.MIN_SCORE_DEFAULT), 10);
  const minScore = Math.max(
    HIGH_INTENT_LIMITS.MIN_SCORE_FLOOR,
    Math.min(
      Number.isFinite(minScoreRaw) ? minScoreRaw : HIGH_INTENT_LIMITS.MIN_SCORE_DEFAULT,
      HIGH_INTENT_LIMITS.MIN_SCORE_CEILING,
    ),
  );
  const limitRaw = parseInt(url.searchParams.get('limit') || String(HIGH_INTENT_LIMITS.LIMIT_DEFAULT), 10);
  const limit = Math.max(
    HIGH_INTENT_LIMITS.LIMIT_FLOOR,
    Math.min(
      Number.isFinite(limitRaw) ? limitRaw : HIGH_INTENT_LIMITS.LIMIT_DEFAULT,
      HIGH_INTENT_LIMITS.LIMIT_CEILING,
    ),
  );
  const techFilter = (url.searchParams.get('techContains') || '').trim().toLowerCase();
  const industryFilter = (url.searchParams.get('industry') || '').trim().toLowerCase();
  const format = (url.searchParams.get('format') || 'html').toLowerCase();

  const { pickCapabilityHook } = await import('../../outbound/capability-catalog.mjs');

  const rows = await c.env.DB.prepare(
    `SELECT id, domain, company_name, contact_email, contact_name, contact_title,
            source, score, industry, employee_range, status,
            raw_data, tech_stack, prev_tech_stack, linkedin_url, source_url,
            enriched_at, qualified_at, last_engaged_at
     FROM lead_sources
     WHERE status = 'qualified' AND score >= ?
     ORDER BY score DESC, qualified_at DESC
     LIMIT ?`
  )
    .bind(minScore, limit * HIGH_INTENT_LIMITS.OVERFETCH_MULTIPLIER) // over-fetch to allow filtering
    .all();

  const prospects = (rows?.results || [])
    .map((r) => {
      let raw = {};
      try {
        raw = r.raw_data ? JSON.parse(r.raw_data) : {};
      } catch {
        /* ignore */
      }
      let tech = [];
      try {
        tech = r.tech_stack ? JSON.parse(r.tech_stack) : [];
      } catch {
        /* ignore */
      }
      let prevTech = [];
      try {
        prevTech = r.prev_tech_stack ? JSON.parse(r.prev_tech_stack) : [];
      } catch {
        /* ignore */
      }
      const techArr = Array.isArray(tech) ? tech : [];
      const prevTechArr = Array.isArray(prevTech) ? prevTech : [];
      const techAdded = techArr.filter((t) => !prevTechArr.includes(t));
      const techRemoved = prevTechArr.filter((t) => !techArr.includes(t));

      const capability = pickCapabilityHook({
        score: r.score,
        auditScore: raw.auditScore,
        auditGrade: raw.auditGrade,
        issueCount: raw.issueCount,
        passCount: raw.passCount,
        techStack: techArr,
        prevTechStack: prevTechArr,
        primaryTopic: raw.primaryTopic,
        industry: r.industry,
        angles: raw.angles || [],
        wordCount: raw.wordCount,
      });

      return {
        id: r.id,
        domain: r.domain,
        companyName: r.company_name,
        contactEmail: r.contact_email,
        contactName: r.contact_name,
        contactTitle: r.contact_title,
        source: r.source,
        score: r.score,
        industry: r.industry,
        employeeRange: r.employee_range,
        auditScore: raw.auditScore ?? null,
        auditGrade: raw.auditGrade ?? null,
        issueCount: raw.issueCount ?? 0,
        passCount: raw.passCount ?? 0,
        techStack: techArr,
        techAdded,
        techRemoved,
        techMigration: techAdded.length > 0 || techRemoved.length > 0,
        primaryTopic: raw.primaryTopic ?? null,
        angles: Array.isArray(raw.angles) ? raw.angles : [],
        capabilityHook: capability,
        reportUrl: raw.reportUrl ?? null,
        linkedinUrl: r.linkedin_url ?? raw.socialHandles?.linkedin ?? null,
        twitterHandle: raw.socialHandles?.twitter ?? null,
        githubHandle: raw.socialHandles?.github ?? null,
        contactForms: Array.isArray(raw.contactForms) ? raw.contactForms : [],
        sourceUrl: r.source_url ?? null,
        enrichedAt: r.enriched_at,
        qualifiedAt: r.qualified_at,
        lastEngagedAt: r.last_engaged_at,
      };
    })
    .filter((p) => {
      if (techFilter && !p.techStack.some((t) => String(t).toLowerCase().includes(techFilter))) {
        return false;
      }
      if (industryFilter && !String(p.industry || '').toLowerCase().includes(industryFilter)) {
        return false;
      }
      return true;
    })
    .slice(0, limit);

  const summary = {
    total: prospects.length,
    minScore,
    limit,
    filters: { techContains: techFilter || null, industry: industryFilter || null },
    capabilityBreakdown: prospects.reduce((acc, p) => {
      const id = p.capabilityHook?.id || 'unknown';
      acc[id] = (acc[id] || 0) + 1;
      return acc;
    }, {}),
    techMigrations: prospects.filter((p) => p.techMigration).length,
    withLinkedIn: prospects.filter((p) => p.linkedinUrl).length,
    withContactForm: prospects.filter((p) => p.contactForms.length > 0).length,
  };

  if (format === 'json') {
    return c.json({ ok: true, summary, prospects });
  }

  return c.html(_renderHighIntentHtml(summary, prospects));
}

/**
 * POST /admin/outbound/emit — Bulk re-emit events for qualified prospects.
 * Use when prospects were qualified before event emission was wired up.
 * Body: { batchSize?: number, dryRun?: boolean }
 */
export async function handleAdminOutboundEmit(c) {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }

  const { PLATFORM_EVENTS, emitPlatformEvent } = await import('../../platform/event-bus.mjs');
  const { buildOutboundPayload } = await import('../../outbound/outbound-payload.mjs');
  const body = await c.req.json().catch(() => ({}));
  const batchSize = Math.min(body.batchSize || EMIT_BACKFILL.BATCH_SIZE_DEFAULT, EMIT_BACKFILL.BATCH_SIZE_MAX);
  const dryRun = body.dryRun === true;

  // Get qualified prospects with email that haven't had events emitted yet.
  // Use a KV flag to track which have been emitted.
  const rows = await c.env.DB.prepare(
    `SELECT id, domain, company_name, contact_email, contact_name, contact_title,
            source, score, industry, employee_range,
            raw_data, tech_stack, prev_tech_stack, description
     FROM lead_sources
     WHERE status = 'qualified' AND contact_email IS NOT NULL
     ORDER BY score DESC
     LIMIT ?`
  )
    .bind(batchSize)
    .all();

  const prospects = rows?.results || [];
  const results = {
    total: prospects.length,
    emitted: 0,
    forwarded: 0,
    skipped: 0,
    errors: 0,
    dryRun,
    prospects: [],
  };

  for (const p of prospects) {
    // Check if already emitted via KV flag
    const emitKey = `emit:outbound:${p.id}`;
    const already = await c.env.KV_ANALYTICS?.get(emitKey).catch(() => null);
    if (already) {
      results.skipped++;
      results.prospects.push({ id: p.id, domain: p.domain, status: 'skipped' });
      continue;
    }

    if (dryRun) {
      results.emitted++;
      const previewPayload = buildOutboundPayload(p, { batchId: `backfill-${Date.now()}` });
      results.prospects.push({
        id: p.id,
        domain: p.domain,
        email: p.contact_email,
        score: p.score,
        status: 'would-emit',
        capabilityHook: previewPayload.capabilityHook,
      });
      continue;
    }

    const payload = buildOutboundPayload(p, { batchId: `backfill-${Date.now()}` });

    try {
      const eventResult = await emitPlatformEvent(
        c.env,
        PLATFORM_EVENTS.OUTBOUND_PROSPECT_ENRICHED,
        payload,
        {
          email: p.contact_email,
          node: 'visibility-analytics',
        },
        {
          kvPersist: false, // Skip KV journal/stream/profile to conserve KV writes (free tier: 1,000/day)
        }
      );

      results.emitted++;
      if (eventResult?.forwarded) {
        results.forwarded++;
      }
      results.prospects.push({
        id: p.id,
        domain: p.domain,
        email: p.contact_email,
        score: p.score,
        capabilityHookId: payload.capabilityHook?.id,
        forwarded: eventResult?.forwarded,
      });

      // Mark as emitted so we don't re-emit on next call
      await c.env.KV_ANALYTICS?.put(emitKey, new Date().toISOString(), {
        expirationTtl: EMIT_BACKFILL.EMIT_FLAG_TTL_SECONDS,
      }).catch(() => { });
    } catch (err) {
      results.errors++;
      results.prospects.push({ id: p.id, domain: p.domain, error: err?.message });
    }
  }

  logger.info('admin_outbound_emit_backfill_summary', {
    emitted: results.emitted,
    forwarded: results.forwarded,
    skipped: results.skipped,
    errors: results.errors,
  });
  return c.json({ ok: true, ...results });
}

// ═══════════════════════════════════════════════════════════════════════════
// HTML Renderer
// ═══════════════════════════════════════════════════════════════════════════

const GRADE_COLORS = { A: '#10b981', B: '#22c55e', C: '#f59e0b', D: '#f97316', F: '#ef4444' };
const STATUS_COLORS = {
  new: '#94a3b8',
  enriched: '#3b82f6',
  qualified: '#10b981',
  sent: '#8b5cf6',
  engaged: '#f59e0b',
  converted: '#06b6d4',
  rejected: '#ef4444',
};

function _badge(text, color) {
  return `<span class="badge" style="background:${color}18;color:${color};border-color:${color}44;">${_esc(String(text))}</span>`;
}

function _card(label, value, color) {
  return `<div class="card">
    <div class="card-label">${_esc(label)}</div>
    <div class="card-value" style="color:${color || '#f1f5f9'};">${_esc(String(value))}</div>
  </div>`;
}

function _timeAgo(isoStr) {
  if (!isoStr) {
    return 'never';
  }
  const ms = Date.now() - new Date(isoStr).getTime();
  if (ms < 60_000) {
    return 'just now';
  }
  if (ms < 3_600_000) {
    return Math.floor(ms / 60_000) + 'm ago';
  }
  if (ms < 86_400_000) {
    return Math.floor(ms / 3_600_000) + 'h ago';
  }
  return Math.floor(ms / 86_400_000) + 'd ago';
}

function _renderDashboard(data) {
  const {
    summary,
    dataQuality,
    pipeline,
    counts,
    lastEnrichment,
    discoveryHistory,
    recentProspects,
    funnelStats,
  } = data;

  // ── Summary Cards ──────────────────────────────────────────────
  const cards = [
    _card('Total Prospects', counts.total, '#f1f5f9'),
    _card('With Email', counts.withEmail, counts.withEmail > 0 ? '#10b981' : '#ef4444'),
    _card('Enriched', counts.enriched, counts.enriched > 0 ? '#3b82f6' : '#94a3b8'),
    _card('Qualified', counts.qualified, counts.qualified > 0 ? '#22c55e' : '#94a3b8'),
    _card('Unenriched', counts.unenriched, counts.unenriched > 0 ? '#f59e0b' : '#10b981'),
    _card(
      'Quality Grade',
      `${dataQuality.grade} (${dataQuality.score})`,
      GRADE_COLORS[dataQuality.grade] || '#94a3b8'
    ),
  ].join('');

  // ── Data Quality Checks ────────────────────────────────────────
  const qualityRows = (dataQuality.checks || [])
    .map((ch) => {
      const passed = ch.ok === true;
      const icon = passed ? '✅' : '❌';
      const color = passed ? '#10b981' : '#ef4444';
      return `<tr>
      <td style="font-size:1.1rem;width:30px;text-align:center;">${icon}</td>
      <td style="color:${color};font-weight:600;">${_esc(ch.name || '')}</td>
      <td>${_esc(ch.value != null ? String(ch.value) : '')}</td>
    </tr>`;
    })
    .join('');

  // ── Blockers ───────────────────────────────────────────────────
  const blockerList = (dataQuality.blockers || [])
    .map((b) => {
      const msg = typeof b === 'string' ? b : b.message || JSON.stringify(b);
      return `<div class="alert alert-error">🚫 ${_esc(msg)}</div>`;
    })
    .join('');

  // ── Warnings ───────────────────────────────────────────────────
  const warningList = (dataQuality.warnings || [])
    .map((w) => {
      const msg = typeof w === 'string' ? w : w.message || JSON.stringify(w);
      return `<div class="alert alert-warn">⚠️ ${_esc(msg)}</div>`;
    })
    .join('');

  // ── Next Steps ─────────────────────────────────────────────────
  const nextSteps = (dataQuality.nextSteps || [])
    .map(
      (s) =>
        `<li><strong>${_esc(s.action)}</strong> <span class="muted">(${_esc(s.effort || '')})</span></li>`
    )
    .join('');

  // ── Prospect Table ─────────────────────────────────────────────
  const prospectRows = recentProspects
    .map((p) => {
      const sColor = STATUS_COLORS[p.status] || '#94a3b8';
      const gColor = GRADE_COLORS[p.auditGrade] || '#64748b';

      // Email cell
      const emailCell = p.email
        ? `<a href="mailto:${_esc(p.email)}" class="link">${_esc(p.email)}</a>`
        : '<span class="muted">—</span>';

      // Audit grade cell
      const auditCell = p.auditGrade
        ? _badge(`${p.auditGrade} (${p.auditScore})`, gColor)
        : '<span class="muted">—</span>';

      // Tech stack cell
      const techCell =
        p.techStack?.length > 0
          ? p.techStack
            .slice(0, 3)
            .map((t) => `<span class="tag">${_esc(t)}</span>`)
            .join(' ')
          : '<span class="muted">—</span>';

      // Angles cell
      const anglesCell =
        p.angles?.length > 0
          ? `<span title="${_esc(p.angles.map((a) => a.hook || a.type).join('\n'))}">${p.angles.length} angle${p.angles.length > 1 ? 's' : ''}</span>`
          : '<span class="muted">—</span>';

      // Enriched time
      const enrichedCell = p.enrichedAt
        ? `<span title="${_esc(p.enrichedAt)}">${_timeAgo(p.enrichedAt)}</span>`
        : '<span class="muted">—</span>';

      return `<tr>
      <td class="company-cell">
        <div class="company-name">${_esc(p.company)}</div>
        <a href="https://${_esc(p.domain)}" target="_blank" rel="noopener" class="domain-link">${_esc(p.domain)}</a>
      </td>
      <td class="center">${_badge(`${p.score}/100`, p.score >= 50 ? '#10b981' : p.score >= 30 ? '#f59e0b' : '#ef4444')}</td>
      <td>${_badge(p.status, sColor)}</td>
      <td>${emailCell}</td>
      <td>${p.contactName ? `<span style="color:#94a3b8;font-size:.8rem;">${_esc(p.contactName)}</span>` : '<span class="muted">—</span>'}</td>
      <td class="center">${auditCell}</td>
      <td>${techCell}</td>
      <td class="center">${anglesCell}</td>
      <td>${_esc(p.industry)}</td>
      <td>${enrichedCell}</td>
    </tr>`;
    })
    .join('');

  // ── Discovery History Table ────────────────────────────────────
  const historyRows = (discoveryHistory || [])
    .slice(0, 15)
    .map(
      (h) => `<tr>
    <td>${_esc(h.source || '')}</td>
    <td class="center">${h.found ?? 0}</td>
    <td class="center">${h.stored ?? 0}</td>
    <td class="center">${h.duplicates ?? 0}</td>
    <td class="center">${h.errors ?? 0}</td>
    <td class="center">${_fmtMs(h.duration_ms)}</td>
    <td class="muted small" title="${_esc(h.created_at || '')}">${_fmtDate(h.created_at)}</td>
  </tr>`
    )
    .join('');

  // ── Enrichment Status ──────────────────────────────────────────
  const enrichSection = lastEnrichment
    ? `<div class="card-row">
        ${_card('Last Batch', lastEnrichment.batchId || '—', '#8b5cf6')}
        ${_card('Enriched', `${lastEnrichment.enriched || 0}/${lastEnrichment.total || 0}`, '#3b82f6')}
        ${_card('Emails Found', lastEnrichment.emailsFound || 0, '#10b981')}
        ${_card('Qualified', lastEnrichment.qualified || 0, '#22c55e')}
        ${_card('Errors', lastEnrichment.errors || 0, lastEnrichment.errors > 0 ? '#ef4444' : '#94a3b8')}
        ${_card('Duration', _fmtMs(lastEnrichment.durationMs || 0), '#94a3b8')}
       </div>
       ${lastEnrichment.prospects?.length > 0 ? _renderEnrichmentDetails(lastEnrichment.prospects) : ''}`
    : '<p class="muted">No enrichment runs yet. Click "Enrich Batch" to start.</p>';

  // ── Source Breakdown ───────────────────────────────────────────
  const sourceBreakdown = Object.entries(pipeline.bySource || {})
    .map(
      ([s, ct]) =>
        `<div class="breakdown-row"><span>${_esc(s)}</span><span class="fw-600">${ct}</span></div>`
    )
    .join('');

  // ── Status Funnel ──────────────────────────────────────────────
  const statusFunnel = Object.entries(pipeline.byStatus || {})
    .map(
      ([s, ct]) =>
        `<div class="breakdown-row">${_badge(s, STATUS_COLORS[s] || '#94a3b8')}<span class="fw-600">${ct}</span></div>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${_esc(t('outbound.admin.pipeline.title'))} \u2014 ${_esc(APP_BRAND_DEFAULTS.productName)}</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #0f172a; color: #e2e8f0; line-height: 1.6; padding: 24px; max-width: 1400px; margin: 0 auto; }
    h1 { font-size: 1.5rem; margin-bottom: 4px; color: #f1f5f9; }
    h2 { font-size: 1.1rem; margin: 28px 0 10px; color: #cbd5e1; border-bottom: 1px solid #334155; padding-bottom: 6px; }
    .subtitle { color: #94a3b8; margin-bottom: 20px; font-size: .9rem; }

    /* Cards */
    .card-row { display: flex; gap: 12px; flex-wrap: wrap; margin-bottom: 16px; }
    .card { flex: 1; min-width: 130px; background: #1e293b; border-radius: 8px; padding: 14px; border: 1px solid #334155; }
    .card-label { font-size: .7rem; color: #94a3b8; text-transform: uppercase; letter-spacing: .5px; margin-bottom: 2px; }
    .card-value { font-size: 1.4rem; font-weight: 700; }

    /* Badge */
    .badge { display: inline-block; padding: 2px 8px; border-radius: 4px; font-size: .75rem; font-weight: 600; border: 1px solid; }

    /* Tag */
    .tag { display: inline-block; padding: 1px 6px; border-radius: 3px; font-size: .7rem; background: #334155; color: #94a3b8; margin-right: 2px; }

    /* Table */
    table { width: 100%; border-collapse: collapse; margin-bottom: 16px; }
    th { text-align: left; padding: 8px 10px; font-size: .7rem; text-transform: uppercase; letter-spacing: .5px; color: #64748b; border-bottom: 2px solid #334155; white-space: nowrap; }
    td { padding: 7px 10px; border-bottom: 1px solid #1e293b; font-size: .85rem; }
    tr:hover { background: #1e293b44; }
    .center { text-align: center; }

    /* Alerts */
    .alert { padding: 8px 12px; margin: 4px 0; border-radius: 6px; font-size: .85rem; }
    .alert-error { background: #ef444418; border: 1px solid #ef444444; color: #fca5a5; }
    .alert-warn { background: #f59e0b18; border: 1px solid #f59e0b44; color: #fcd34d; }
    .alert-info { background: #3b82f618; border: 1px solid #3b82f644; color: #93c5fd; }

    /* Actions */
    .actions { display: flex; gap: 10px; margin: 20px 0; flex-wrap: wrap; }
    .btn { padding: 10px 20px; border: none; border-radius: 6px; font-size: .85rem; font-weight: 600; cursor: pointer; color: #fff; transition: opacity .2s; text-decoration: none; }
    .btn:hover { opacity: .85; }
    .btn-blue { background: #3b82f6; }
    .btn-purple { background: #8b5cf6; }
    .btn-slate { background: #475569; }
    .btn-green { background: #10b981; }

    /* Layout */
    .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 16px; }
    .panel { background: #1e293b; border-radius: 8px; padding: 12px; border: 1px solid #334155; }
    .breakdown-row { display: flex; justify-content: space-between; padding: 5px 0; border-bottom: 1px solid #0f172a; }

    /* Utilities */
    .muted { color: #64748b; }
    .small { font-size: .8rem; }
    .fw-600 { font-weight: 600; }
    .link { color: #3b82f6; text-decoration: none; }
    .link:hover { text-decoration: underline; }
    .company-cell { min-width: 160px; }
    .company-name { font-weight: 600; }
    .domain-link { font-size: .8rem; color: #64748b; text-decoration: none; }
    .domain-link:hover { color: #3b82f6; }
    #actionResult { margin-top: 12px; padding: 12px; border-radius: 6px; display: none; font-size: .85rem; white-space: pre-wrap; font-family: monospace; max-height: 300px; overflow-y: auto; }

    /* Enrichment detail table */
    .enrich-detail { font-size: .8rem; }
    .enrich-detail td { padding: 4px 8px; }

    /* Next steps */
    .next-steps { list-style: none; padding: 0; }
    .next-steps li { padding: 6px 0; border-bottom: 1px solid #1e293b; font-size: .85rem; }
    .next-steps li:last-child { border-bottom: none; }

    @media (max-width: 900px) { .grid-2 { grid-template-columns: 1fr; } }
    @media (max-width: 600px) { body { padding: 12px; } }
  </style>
</head>
<body>
  <h1>📡 ${_esc(t('outbound.admin.pipeline.title'))}</h1>
  <p class="subtitle">${_esc(summary.headline)}</p>
  <p class="subtitle">
    <a href="/admin/outbound/high-intent" style="color:#60a5fa;">${_esc(t('outbound.admin.highIntent.link', { minScore: HIGH_INTENT_LIMITS.MIN_SCORE_DEFAULT }))}</a>
    &nbsp;·&nbsp;
    <a href="/admin/outbound/metrics" style="color:#60a5fa;">${_esc(t('outbound.admin.metrics.link'))}</a>
  </p>

  <!-- Summary Cards -->
  <div class="card-row">${cards}</div>

  <!-- Phase 2 Status -->
  <div class="alert ${dataQuality.phase2Ready ? 'alert-info' : 'alert-error'}">
    ${_esc(summary.phase2Ready)}
  </div>

  <!-- Actions -->
  <div class="actions">
    <button class="btn btn-blue" onclick="triggerAction('/admin/outbound/discover', {})">🔍 Discover</button>
    <button class="btn btn-purple" onclick="triggerAction('/admin/outbound/enrich', {batchSize: 5})">🧪 Enrich (5)</button>
    <button class="btn btn-green" onclick="triggerAction('/admin/outbound/enrich', {batchSize: 20})">🧪 Enrich (20)</button>
    <a href="?format=json" class="btn btn-slate">📄 JSON</a>
  </div>
  <div id="actionResult"></div>

  <!-- Data Quality -->
  <h2>📊 Data Quality — ${_esc(dataQuality.grade)}</h2>
  ${blockerList}${warningList}
  <table>
    <thead><tr><th></th><th>Check</th><th>Result</th></tr></thead>
    <tbody>${qualityRows || '<tr><td colspan="3" class="muted center">No checks</td></tr>'}</tbody>
  </table>
  ${nextSteps ? `<h2>📝 Next Steps</h2><ol class="next-steps">${nextSteps}</ol>` : ''}

  <!-- Enrichment -->
  <h2>🧪 Enrichment</h2>
  ${enrichSection}

  <div class="grid-2">
    <div>
      <h2>🔌 Sources</h2>
      <div class="panel">${sourceBreakdown || '<span class="muted">None</span>'}</div>
    </div>
    <div>
      <h2>📋 Status Funnel</h2>
      <div class="panel">${statusFunnel || '<span class="muted">Empty</span>'}</div>
    </div>
  </div>

  <!-- Prospects Table -->
  <h2>👥 Prospects (${recentProspects.length})</h2>
  <div style="overflow-x:auto;">
  <table>
    <thead><tr>
      <th>Company / Domain</th>
      <th>Score</th>
      <th>Status</th>
      <th>Email</th>
      <th>Contact</th>
      <th>Audit</th>
      <th>Tech Stack</th>
      <th>Angles</th>
      <th>Industry</th>
      <th>Enriched</th>
    </tr></thead>
    <tbody>${prospectRows || '<tr><td colspan="10" class="muted center">No prospects yet</td></tr>'}</tbody>
  </table>
  </div>

  <!-- Discovery History -->
  <h2>📜 Discovery Runs (last 15)</h2>
  <table>
    <thead><tr><th>Source</th><th>Found</th><th>Stored</th><th>Dupes</th><th>Errors</th><th>Duration</th><th>Date</th></tr></thead>
    <tbody>${historyRows || '<tr><td colspan="7" class="muted center">No runs yet</td></tr>'}</tbody>
  </table>

  <!-- Campaign Conversion Rates -->
  <h2>📈 Campaign Conversion Rates (by batch)</h2>
  ${_renderFunnelStats(funnelStats)}

  <script>
    async function triggerAction(url, body) {
      const el = document.getElementById('actionResult');
      el.style.display = 'block';
      el.className = 'alert alert-info';
      el.textContent = 'Running…';
      try {
        const token = new URLSearchParams(location.search).get('token');
        const headers = { 'Content-Type': 'application/json' };
        if (token) headers['Authorization'] = 'Bearer ' + token;
        const resp = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
        const data = await resp.json();
        el.className = 'alert ' + (data.ok ? 'alert-info' : 'alert-error');
        el.textContent = JSON.stringify(data, null, 2);
        if (data.ok) setTimeout(() => location.reload(), 2000);
      } catch (err) {
        el.className = 'alert alert-error';
        el.textContent = 'Error: ' + err.message;
      }
    }
  </script>
</body>
</html>`;
}

// ── Funnel Stats ──────────────────────────────────────────────────────────

/**
 * Query D1 for cold-email campaign funnel metrics.
 * Returns: { byStatus, byBatch, bySource } — all safe to include in JSON or HTML.
 * Non-fatal: returns empty structure if D1 is unavailable.
 *
 * @param {object} env
 * @returns {Promise<{ byStatus: Record<string,number>, byBatch: Array, bySource: Record<string,{total,converted,rate}> }>}
 */
async function _getFunnelStats(env) {
  const empty = { byStatus: {}, byBatch: [], bySource: {}, funnelDrop: [] };
  if (!env?.DB) {
    return empty;
  }

  try {
    const [statusRows, batchRows, sourceRows, funnelRows] = await Promise.all([
      env.DB.prepare(`SELECT status, COUNT(*) as count FROM lead_sources GROUP BY status`).all(),
      env.DB.prepare(
        `SELECT discovery_batch,
                COUNT(*) as total,
                SUM(CASE WHEN status = 'converted' THEN 1 ELSE 0 END) as converted,
                MIN(created_at) as first_seen
         FROM lead_sources
         GROUP BY discovery_batch
         ORDER BY first_seen DESC
         LIMIT 20`
      ).all(),
      env.DB.prepare(
        `SELECT source,
                COUNT(*) as total,
                SUM(CASE WHEN status = 'converted' THEN 1 ELSE 0 END) as converted
         FROM lead_sources
         GROUP BY source`
      ).all(),
      env.DB.prepare(
        `SELECT event,
                COUNT(*) as total,
                COUNT(DISTINCT visitor_id) as unique_visitors
         FROM journey_events
         WHERE created_at > datetime('now', '-30 days')
         GROUP BY event
         ORDER BY total DESC`
      )
        .all()
        .catch(() => ({ results: [] })),
    ]);

    const byStatus = Object.fromEntries((statusRows.results || []).map((r) => [r.status, r.count]));

    const byBatch = (batchRows.results || []).map((r) => ({
      batch: r.discovery_batch || '(unknown)',
      total: r.total,
      converted: r.converted,
      rate: r.total > 0 ? ((r.converted / r.total) * 100).toFixed(1) : '0.0',
      firstSeen: r.first_seen,
    }));

    const bySource = Object.fromEntries(
      (sourceRows.results || []).map((r) => [
        r.source,
        {
          total: r.total,
          converted: r.converted,
          rate: r.total > 0 ? ((r.converted / r.total) * 100).toFixed(1) : '0.0',
        },
      ])
    );

    const funnelDrop = (funnelRows.results || []).map((r) => ({
      event: r.event,
      total: r.total,
      uniqueVisitors: r.unique_visitors,
    }));

    return { byStatus, byBatch, bySource, funnelDrop };
  } catch {
    return empty;
  }
}

/**
 * Render the campaign conversion rate section as HTML.
 * @param {{ byStatus, byBatch, bySource }} funnelStats
 * @returns {string}
 */
function _renderFunnelStats(funnelStats) {
  if (!funnelStats) {
    return '<p class="muted">No data.</p>';
  }
  const { byBatch, bySource } = funnelStats;

  const STATUS_ORDER = ['new', 'enriched', 'qualified', 'sent', 'engaged', 'converted', 'rejected'];

  // ── Funnel bar (horizontal) ──
  const funnelByStatus = funnelStats.byStatus || {};
  const funnelItems = STATUS_ORDER.filter((s) => funnelByStatus[s] > 0)
    .map((s) => {
      const ct = funnelByStatus[s] || 0;
      const color = STATUS_COLORS[s] || '#94a3b8';
      return `<div class="breakdown-row">${_badge(s, color)}<span class="fw-600">${ct}</span></div>`;
    })
    .join('');

  // ── Per-source table ──
  const sourceRows = Object.entries(bySource || {})
    .sort(([, a], [, b]) => b.converted - a.converted)
    .map(([src, d]) => {
      const rateColor =
        Number(d.rate) >= 5 ? '#10b981' : Number(d.rate) >= 1 ? '#f59e0b' : '#ef4444';
      return `<tr>
        <td>${_esc(src)}</td>
        <td class="center">${d.total}</td>
        <td class="center">${d.converted}</td>
        <td class="center" style="color:${rateColor};font-weight:600;">${d.rate}%</td>
      </tr>`;
    })
    .join('');

  // ── Per-batch table ──
  const batchRows = (byBatch || [])
    .map((b) => {
      const rateColor =
        Number(b.rate) >= 5 ? '#10b981' : Number(b.rate) >= 1 ? '#f59e0b' : '#ef4444';
      return `<tr>
        <td class="small muted">${_esc(b.batch)}</td>
        <td class="center">${b.total}</td>
        <td class="center">${b.converted}</td>
        <td class="center" style="color:${rateColor};font-weight:600;">${b.rate}%</td>
        <td class="muted small" title="${_esc(b.firstSeen || '')}">${_fmtDate(b.firstSeen)}</td>
      </tr>`;
    })
    .join('');

  return `<div class="grid-2" style="margin-bottom:16px;">
    <div>
      <h3 style="font-size:.9rem;color:#94a3b8;margin-bottom:8px;">Status funnel</h3>
      <div class="panel">${funnelItems || '<span class="muted">No data</span>'}</div>
    </div>
    <div>
      <h3 style="font-size:.9rem;color:#94a3b8;margin-bottom:8px;">By source</h3>
      <table>
        <thead><tr><th>Source</th><th>Total</th><th>Converted</th><th>Rate</th></tr></thead>
        <tbody>${sourceRows || '<tr><td colspan="4" class="muted center">No data</td></tr>'}</tbody>
      </table>
    </div>
  </div>
  <h3 style="font-size:.9rem;color:#94a3b8;margin:12px 0 8px;">Per campaign batch (last 20)</h3>
  <div style="overflow-x:auto;">
  <table>
    <thead><tr><th>Batch ID</th><th>Total</th><th>Converted</th><th>Rate</th><th>First Seen</th></tr></thead>
    <tbody>${batchRows || '<tr><td colspan="5" class="muted center">No batches yet</td></tr>'}</tbody>
  </table>
  </div>
  ${_renderFunnelDrop(funnelStats.funnelDrop)}`;
}

/**
 * Render the journey_events funnel drop-off table (last 30 days).
 * @param {Array<{ event: string, total: number, uniqueVisitors: number }>} rows
 * @returns {string}
 */
function _renderFunnelDrop(rows) {
  if (!rows || rows.length === 0) {
    return '';
  }
  const tableRows = rows
    .map((r, i) => {
      const prev = i > 0 ? rows[i - 1].total : null;
      const dropPct =
        prev && prev > 0
          ? ((1 - r.total / prev) * 100).toFixed(1) + '% drop'
          : i === 0
            ? '—'
            : '100% drop';
      const dropColor =
        prev && r.total / prev < 0.5
          ? '#ef4444'
          : prev && r.total / prev < 0.8
            ? '#f59e0b'
            : '#10b981';
      return `<tr>
      <td>${_esc(r.event)}</td>
      <td class="center">${r.total}</td>
      <td class="center">${r.uniqueVisitors}</td>
      <td class="center" style="color:${i === 0 ? '#94a3b8' : dropColor};font-weight:600;">${dropPct}</td>
    </tr>`;
    })
    .join('');
  return `
  <h3 style="font-size:.9rem;color:#94a3b8;margin:12px 0 8px;">Event funnel (last 30 days — journey_events)</h3>
  <div style="overflow-x:auto;">
  <table>
    <thead><tr><th>Event</th><th>Total</th><th>Unique Visitors</th><th>Drop from prev</th></tr></thead>
    <tbody>${tableRows}</tbody>
  </table>
  </div>`;
}

// ── Enrichment Details Sub-table ─────────────────────────────────────────

function _renderEnrichmentDetails(prospects) {
  const rows = prospects
    .map((p) => {
      if (p.error) {
        return `<tr>
        <td>${_esc(p.domain || '')}</td>
        <td class="muted" colspan="4">${_esc(p.error)}</td>
      </tr>`;
      }
      return `<tr>
      <td>${_esc(p.domain || '')}</td>
      <td class="center">${_badge(p.auditGrade || '—', GRADE_COLORS[p.auditGrade] || '#94a3b8')}</td>
      <td>${p.email ? `<span class="link">${_esc(p.email)}</span>` : '<span class="muted">—</span>'}</td>
      <td class="center">${p.score ?? '—'}</td>
      <td class="center">${p.angles || 0} angles</td>
    </tr>`;
    })
    .join('');

  return `<table class="enrich-detail">
    <thead><tr><th>Domain</th><th>Audit</th><th>Email</th><th>Score</th><th>Angles</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

// ═══════════════════════════════════════════════════════════════════════════
// High-Intent Queue — operator-facing action view
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Render a single prospect "card" with every piece of intelligence we hold.
 * Designed for operator review: one glance → decide email / LinkedIn / skip.
 */
function _renderHighIntentCard(p) {
  const gradeColor = GRADE_COLORS[String(p.auditGrade || '').toUpperCase()] || '#64748b';

  const anglesHtml =
    p.angles.length > 0
      ? p.angles
        .slice(0, HIGH_INTENT_LIMITS.CARD_ANGLES_LIMIT)
        .map(
          (a) =>
            `<li><strong>${_esc(a.hook || a.type || '—')}</strong>${a.detail ? `<div class="angle-detail">${_esc(a.detail)}</div>` : ''
            }</li>`
        )
        .join('')
      : `<li class="muted">${_esc(t('outbound.admin.empty.prospects'))}</li>`;

  const techHtml =
    (p.techStack || []).slice(0, HIGH_INTENT_LIMITS.CARD_TECH_CHIPS_LIMIT).map((t) => `<span class="chip">${_esc(t)}</span>`).join(' ') ||
    '<span class="muted">unknown stack</span>';

  const techDeltaHtml = p.techMigration
    ? `<div class="tech-delta">
         ${p.techAdded.length ? `<span class="delta-add">+ ${_esc(p.techAdded.join(', '))}</span>` : ''}
         ${p.techRemoved.length ? `<span class="delta-remove">− ${_esc(p.techRemoved.join(', '))}</span>` : ''}
       </div>`
    : '';

  const capHtml = p.capabilityHook
    ? `<div class="capability-hook">
         <div class="cap-label">${_esc(t('outbound.admin.section.emailHook'))}</div>
         <div class="cap-headline">${_esc(p.capabilityHook.headline)}</div>
         <div class="cap-one">${_esc(p.capabilityHook.oneLiner)}</div>
         <div class="cap-id muted">id: ${_esc(p.capabilityHook.id)}</div>
       </div>`
    : '';

  const channelsHtml = [
    p.contactEmail
      ? `<a href="mailto:${_esc(p.contactEmail)}" class="channel">✉ ${_esc(p.contactEmail)}</a>`
      : '',
    p.linkedinUrl
      ? `<a href="${_esc(p.linkedinUrl)}" target="_blank" rel="noopener noreferrer" class="channel">in LinkedIn</a>`
      : '',
    p.twitterHandle
      ? `<a href="https://x.com/${_esc(String(p.twitterHandle).replace(/^@/, ''))}" target="_blank" rel="noopener noreferrer" class="channel">X ${_esc(p.twitterHandle)}</a>`
      : '',
    p.githubHandle
      ? `<a href="https://github.com/${_esc(String(p.githubHandle).replace(/^@/, ''))}" target="_blank" rel="noopener noreferrer" class="channel">GH ${_esc(p.githubHandle)}</a>`
      : '',
    ...(p.contactForms || []).slice(0, HIGH_INTENT_LIMITS.CARD_CONTACT_FORMS_LIMIT).map(
      (f) =>
        `<a href="${_esc(f.pageUrl || f.action)}" target="_blank" rel="noopener noreferrer" class="channel">⇱ Contact form</a>`
    ),
    p.reportUrl
      ? `<a href="${_esc(p.reportUrl)}" target="_blank" rel="noopener noreferrer" class="channel report">📄 Audit report</a>`
      : '',
  ]
    .filter(Boolean)
    .join(' ');

  return `<article class="hi-card" data-id="${_esc(String(p.id))}">
    <header class="hi-head">
      <div class="hi-domain">
        <a href="https://${_esc(p.domain)}" target="_blank" rel="noopener noreferrer">${_esc(p.domain)}</a>
        ${p.companyName ? `<span class="muted"> · ${_esc(p.companyName)}</span>` : ''}
      </div>
      <div class="hi-score">
        ${_badge('Score ' + (p.score ?? '—'), '#3b82f6')}
        ${_badge('Audit ' + (p.auditGrade || '?'), gradeColor)}
        ${p.techMigration ? _badge('Migration', '#8b5cf6') : ''}
        ${p.industry ? _badge(p.industry, '#64748b') : ''}
      </div>
    </header>

    <div class="hi-body">
      <section class="hi-signals">
        <div class="hi-signals-row">
          <div><strong>Contact:</strong> ${_esc(p.contactName || '—')}${p.contactTitle ? ` <span class="muted">(${_esc(p.contactTitle)})</span>` : ''}</div>
          <div><strong>Primary topic:</strong> ${_esc(p.primaryTopic || '—')}</div>
          <div><strong>Source:</strong> ${_esc(p.source || '—')}${p.employeeRange ? ` · ${_esc(p.employeeRange)}` : ''}</div>
        </div>
        <div class="hi-tech">${techHtml}${techDeltaHtml}</div>
      </section>

      <section class="hi-angles">
        <div class="section-label">Personalization angles (audit-driven)</div>
        <ul>${anglesHtml}</ul>
      </section>

      ${capHtml}

      <section class="hi-channels">
        <div class="section-label">${_esc(t('outbound.admin.section.channels'))}</div>
        <div class="channels-row">${channelsHtml || '<span class="muted">No channels detected.</span>'}</div>
      </section>

      <section class="hi-actions">
        ${p.contactEmail
      ? `<button type="button" class="hi-btn hi-btn-primary" data-enqueue data-id="${_esc(String(p.id))}" data-email="${_esc(p.contactEmail)}" data-domain="${_esc(p.domain)}">${_esc(t('outbound.admin.button.enqueue'))}</button>`
      : ''}
        <a href="/admin/outbound/prospect/${_esc(String(p.id))}" class="hi-btn hi-btn-ghost">${_esc(t('outbound.admin.button.viewTimeline'))}</a>
        <span class="hi-action-result" data-result-for="${_esc(String(p.id))}" hidden></span>
      </section>
    </div>
  </article>`;
}

function _renderHighIntentHtml(summary, prospects) {
  const cards = prospects.map(_renderHighIntentCard).join('\n');

  const capabilityRows = Object.entries(summary.capabilityBreakdown || {})
    .sort(([, a], [, b]) => b - a)
    .slice(0, 8)
    .map(
      ([id, count]) =>
        `<tr><td>${_esc(id)}</td><td class="center">${count}</td></tr>`
    )
    .join('');

  const styles = `
    body{margin:0;background:#0f172a;color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;}
    .wrap{max-width:1200px;margin:0 auto;padding:2rem 1.5rem;}
    h1{font-size:1.6rem;margin:0 0 .25rem;}
    .subtitle{color:#94a3b8;margin-bottom:1.5rem;}
    .summary-bar{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:1rem;margin-bottom:2rem;}
    .card{background:#1e293b;border:1px solid #334155;border-radius:8px;padding:1rem;}
    .card-label{color:#94a3b8;font-size:.75rem;text-transform:uppercase;letter-spacing:.05em;margin-bottom:.5rem;}
    .card-value{font-size:1.5rem;font-weight:600;}
    .filter-row{background:#1e293b;border:1px solid #334155;border-radius:8px;padding:1rem;margin-bottom:1.5rem;display:flex;gap:1rem;flex-wrap:wrap;align-items:end;}
    .filter-row label{font-size:.75rem;color:#94a3b8;text-transform:uppercase;letter-spacing:.05em;display:flex;flex-direction:column;gap:.25rem;}
    .filter-row input,.filter-row select{background:#0f172a;color:#f1f5f9;border:1px solid #334155;border-radius:6px;padding:.5rem .75rem;font-size:.9rem;min-width:150px;}
    .filter-row button{background:#3b82f6;color:#fff;border:0;border-radius:6px;padding:.55rem 1.2rem;font-weight:600;cursor:pointer;}
    .filter-row button:hover{background:#2563eb;}
    .hi-card{background:#1e293b;border:1px solid #334155;border-radius:10px;padding:1.25rem 1.5rem;margin-bottom:1rem;}
    .hi-head{display:flex;justify-content:space-between;align-items:flex-start;gap:1rem;flex-wrap:wrap;margin-bottom:1rem;padding-bottom:.75rem;border-bottom:1px solid #334155;}
    .hi-domain{font-size:1.1rem;font-weight:600;}
    .hi-domain a{color:#60a5fa;text-decoration:none;}
    .hi-domain a:hover{text-decoration:underline;}
    .hi-score{display:flex;gap:.4rem;flex-wrap:wrap;}
    .badge{display:inline-block;padding:.15rem .55rem;border-radius:999px;border:1px solid;font-size:.75rem;font-weight:500;}
    .hi-signals-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:.75rem;font-size:.85rem;margin-bottom:.75rem;}
    .hi-tech{display:flex;flex-wrap:wrap;gap:.35rem;margin-top:.5rem;}
    .chip{background:#334155;color:#cbd5e1;padding:.15rem .55rem;border-radius:4px;font-size:.7rem;font-family:"SF Mono","Monaco",Consolas,monospace;}
    .tech-delta{margin-top:.5rem;font-size:.75rem;display:flex;gap:1rem;}
    .delta-add{color:#10b981;}
    .delta-remove{color:#f87171;text-decoration:line-through;}
    .hi-angles{margin:1rem 0;}
    .section-label{color:#94a3b8;font-size:.7rem;text-transform:uppercase;letter-spacing:.08em;margin-bottom:.35rem;}
    .hi-angles ul{margin:0;padding-left:1.2rem;font-size:.9rem;}
    .hi-angles li{margin-bottom:.35rem;}
    .angle-detail{font-size:.8rem;color:#94a3b8;margin-top:.15rem;}
    .capability-hook{background:#0b1220;border:1px solid #1e40af;border-radius:8px;padding:.75rem 1rem;margin:.75rem 0;}
    .cap-label{color:#60a5fa;font-size:.7rem;text-transform:uppercase;letter-spacing:.08em;margin-bottom:.35rem;}
    .cap-headline{font-weight:600;font-size:.95rem;margin-bottom:.25rem;}
    .cap-one{color:#cbd5e1;font-size:.85rem;}
    .cap-id{font-family:"SF Mono","Monaco",Consolas,monospace;font-size:.65rem;margin-top:.35rem;}
    .hi-channels{margin-top:.75rem;}
    .channels-row{display:flex;gap:.5rem;flex-wrap:wrap;}
    .channel{display:inline-flex;align-items:center;gap:.35rem;background:#0b1220;color:#cbd5e1;padding:.35rem .7rem;border-radius:6px;border:1px solid #334155;font-size:.8rem;text-decoration:none;}
    .channel:hover{border-color:#60a5fa;color:#60a5fa;}
    .channel.report{background:#1e1b4b;border-color:#4c1d95;color:#c4b5fd;}
    .muted{color:#64748b;}
    .center{text-align:center;}
    table{width:100%;border-collapse:collapse;font-size:.85rem;}
    th,td{padding:.35rem .75rem;border-bottom:1px solid #334155;text-align:left;}
    .capability-table{background:#1e293b;border:1px solid #334155;border-radius:8px;padding:1rem;margin-bottom:1.5rem;}
    .capability-table h3{margin:0 0 .5rem;font-size:.9rem;color:#cbd5e1;}
    .hi-actions{margin-top:.75rem;display:flex;gap:.5rem;align-items:center;flex-wrap:wrap;}
    .hi-btn{font:inherit;padding:.4rem .9rem;border-radius:6px;border:1px solid #334155;cursor:pointer;text-decoration:none;font-size:.8rem;font-weight:600;display:inline-flex;align-items:center;}
    .hi-btn-primary{background:#3b82f6;color:#fff;border-color:#2563eb;}
    .hi-btn-primary:hover{background:#2563eb;}
    .hi-btn-primary:disabled{background:#475569;border-color:#334155;cursor:wait;}
    .hi-btn-ghost{background:transparent;color:#cbd5e1;}
    .hi-btn-ghost:hover{border-color:#60a5fa;color:#60a5fa;}
    .hi-action-result{font-size:.75rem;color:#94a3b8;}
    .hi-action-result[data-kind="ok"]{color:#10b981;}
    .hi-action-result[data-kind="err"]{color:#f87171;}
  `;

  return `<!doctype html><html><head><meta charset="utf-8"><title>${_esc(t('outbound.admin.highIntent.title'))} \u00b7 ${_esc(APP_BRAND_DEFAULTS.productName)}</title><style>${styles}</style></head><body><div class="wrap">
    <h1>${_esc(t('outbound.admin.highIntent.title'))}</h1>
    <p class="subtitle">${_esc(t('outbound.admin.highIntent.subtitle', { minScore: summary.minScore }))}</p>

    <div class="summary-bar">
      ${_card('Prospects shown', summary.total)}
      ${_card('Tech migrations', summary.techMigrations, '#8b5cf6')}
      ${_card('Have LinkedIn', summary.withLinkedIn, '#60a5fa')}
      ${_card('Have contact form', summary.withContactForm, '#10b981')}
      ${_card('Min score', summary.minScore)}
    </div>

    <form class="filter-row" method="get" action="/admin/outbound/high-intent">
      <label>${_esc(t('outbound.admin.filter.minScore'))} <input type="number" name="minScore" min="0" max="100" value="${summary.minScore}"></label>
      <label>${_esc(t('outbound.admin.filter.techContains'))} <input type="text" name="techContains" value="${_esc(summary.filters.techContains || '')}" placeholder="shopify"></label>
      <label>${_esc(t('outbound.admin.filter.industry'))} <input type="text" name="industry" value="${_esc(summary.filters.industry || '')}" placeholder="saas"></label>
      <label>${_esc(t('outbound.admin.filter.limit'))} <input type="number" name="limit" min="1" max="200" value="${summary.limit}"></label>
      <button type="submit">${_esc(t('outbound.admin.filter.submit'))}</button>
      <a href="/admin/outbound/high-intent?${new URLSearchParams({ ...summary.filters, minScore: String(summary.minScore), limit: String(summary.limit), format: 'json' }).toString().replace(/\w+=null&?/g, '')}" class="channel">${_esc(t('outbound.admin.button.jsonExport'))}</a>
    </form>

    <div class="capability-table">
      <h3>${_esc(t('outbound.admin.capability.distribution'))}</h3>
      <table><thead><tr><th>Hook id</th><th class="center">Prospects</th></tr></thead>
      <tbody>${capabilityRows || '<tr><td colspan="2" class="muted center">No data.</td></tr>'}</tbody></table>
    </div>

    ${cards || `<p class="muted">${_esc(t('outbound.admin.empty.prospects'))}</p>`}
  </div>
  <script>
    (function(){
      document.addEventListener('click', async function(ev){
        var btn = ev.target.closest('[data-enqueue]');
        if (!btn) return;
        ev.preventDefault();
        var id = btn.getAttribute('data-id');
        var email = btn.getAttribute('data-email');
        var out = document.querySelector('[data-result-for="' + id + '"]');
        btn.disabled = true;
        if (out) { out.hidden = false; out.removeAttribute('data-kind'); out.textContent = 'Enqueuing\u2026'; }
        try {
          var resp = await fetch('/admin/outbound/prospect/' + encodeURIComponent(id) + '/enqueue', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({})
          });
          var data = await resp.json();
          if (resp.ok && data.ok) {
            if (out) {
              out.setAttribute('data-kind','ok');
              out.textContent = data.enrolled > 0
                ? ${JSON.stringify(t('outbound.admin.enqueue.success', { count: '__COUNT__', email: '__EMAIL__' }))}
                    .replace('__COUNT__', data.enrolled).replace('__EMAIL__', email)
                : ${JSON.stringify(t('outbound.admin.enqueue.skipped', { reason: '__REASON__' }))}
                    .replace('__REASON__', data.reason || 'already-enrolled');
            }
          } else {
            if (out) {
              out.setAttribute('data-kind','err');
              out.textContent = ${JSON.stringify(t('outbound.admin.enqueue.failed', { error: '__ERR__' }))}
                .replace('__ERR__', (data && data.error) || resp.statusText);
            }
          }
        } catch (err) {
          if (out) {
            out.setAttribute('data-kind','err');
            out.textContent = ${JSON.stringify(t('outbound.admin.enqueue.failed', { error: '__ERR__' }))}
              .replace('__ERR__', err && err.message || 'network error');
          }
        } finally {
          btn.disabled = false;
        }
      });
    })();
  </script>
  </body></html>`;
}

// ═══════════════════════════════════════════════════════════════════════════
// Email Metrics — /admin/outbound/metrics
// Proxies to the marketing worker's /api/internal/outbound/metrics endpoint
// and renders the result as HTML or passes JSON through.
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Fetch aggregated email metrics from the marketing worker via service binding.
 * Falls back to a descriptive error structure when the binding is unavailable.
 *
 * @param {object} env
 * @param {number} windowDays
 * @returns {Promise<{ ok: boolean, data?: any, error?: string }>}
 */
async function _fetchMarketingMetrics(env, windowDays) {
  if (!env?.MARKETING?.fetch) {
    return { ok: false, error: 'Marketing service binding unavailable' };
  }
  try {
    const resp = await env.MARKETING.fetch(
      new Request(
        `https://internal/api/internal/outbound/metrics?windowDays=${encodeURIComponent(String(windowDays))}`,
        {
          method: 'GET',
          headers: {
            'cf-worker': SERVICE_NAMES.CORE,
            ...(env.INTERNAL_SECRET ? { 'X-Internal-Secret': env.INTERNAL_SECRET } : {}),
          },
        },
      ),
    );
    if (!resp.ok) {
      return { ok: false, error: `Marketing returned ${resp.status}` };
    }
    const json = await resp.json();
    return { ok: true, data: json?.data ?? json };
  } catch (err) {
    return { ok: false, error: err?.message || 'fetch failed' };
  }
}

/**
 * Fetch per-contact email timeline from the marketing worker.
 *
 * @param {object} env
 * @param {string} email
 * @returns {Promise<{ ok: boolean, data?: any, error?: string }>}
 */
async function _fetchMarketingTimeline(env, email) {
  if (!env?.MARKETING?.fetch) {
    return { ok: false, error: 'Marketing service binding unavailable' };
  }
  try {
    const resp = await env.MARKETING.fetch(
      new Request(
        `https://internal/api/internal/outbound/timeline?email=${encodeURIComponent(email)}`,
        {
          method: 'GET',
          headers: {
            'cf-worker': SERVICE_NAMES.CORE,
            ...(env.INTERNAL_SECRET ? { 'X-Internal-Secret': env.INTERNAL_SECRET } : {}),
          },
        },
      ),
    );
    if (!resp.ok) {
      return { ok: false, error: `Marketing returned ${resp.status}` };
    }
    const json = await resp.json();
    return { ok: true, data: json?.data ?? json };
  } catch (err) {
    return { ok: false, error: err?.message || 'fetch failed' };
  }
}

/**
 * POST a manual enqueue to the marketing worker.
 *
 * @param {object} env
 * @param {object} payload
 * @returns {Promise<{ ok: boolean, data?: any, error?: string, status?: number }>}
 */
async function _postMarketingEnqueue(env, payload) {
  if (!env?.MARKETING?.fetch) {
    return { ok: false, error: 'Marketing service binding unavailable' };
  }
  try {
    const resp = await env.MARKETING.fetch(
      new Request('https://internal/api/internal/outbound/enqueue', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'cf-worker': SERVICE_NAMES.CORE,
          ...(env.INTERNAL_SECRET ? { 'X-Internal-Secret': env.INTERNAL_SECRET } : {}),
        },
        body: JSON.stringify(payload),
      }),
    );
    const json = await resp.json().catch(() => ({}));
    return { ok: resp.ok, data: json?.data ?? json, status: resp.status, error: json?.error };
  } catch (err) {
    return { ok: false, error: err?.message || 'fetch failed' };
  }
}

/**
 * Fetch per-variant engagement breakdown from the marketing worker.
 *
 * @param {object} env
 * @param {number} windowDays
 * @returns {Promise<{ ok: boolean, data?: any, error?: string }>}
 */
async function _fetchMarketingVariants(env, windowDays) {
  if (!env?.MARKETING?.fetch) {
    return { ok: false, error: 'Marketing service binding unavailable' };
  }
  try {
    const resp = await env.MARKETING.fetch(
      new Request(
        `https://internal/api/internal/outbound/variants?windowDays=${encodeURIComponent(String(windowDays))}`,
        {
          method: 'GET',
          headers: {
            'cf-worker': SERVICE_NAMES.CORE,
            ...(env.INTERNAL_SECRET ? { 'X-Internal-Secret': env.INTERNAL_SECRET } : {}),
          },
        },
      ),
    );
    if (!resp.ok) {
      return { ok: false, error: `Marketing returned ${resp.status}` };
    }
    const json = await resp.json();
    return { ok: true, data: json?.data ?? json };
  } catch (err) {
    return { ok: false, error: err?.message || 'fetch failed' };
  }
}

/**
 * GET /admin/outbound/metrics?windowDays=30&format=json|html
 */
export async function handleAdminOutboundMetrics(c) {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }

  const url = new URL(c.req.url);
  const raw = parseInt(url.searchParams.get('windowDays') || String(METRICS_DEFAULTS.WINDOW_DAYS_DEFAULT), 10);
  const windowDays = Number.isFinite(raw) && raw > 0
    ? Math.min(raw, METRICS_DEFAULTS.WINDOW_DAYS_MAX)
    : METRICS_DEFAULTS.WINDOW_DAYS_DEFAULT;
  const format = (url.searchParams.get('format') || 'html').toLowerCase();

  const result = await _fetchMarketingMetrics(c.env, windowDays);
  if (!result.ok) {
    if (format === 'json') {
      return c.json({ ok: false, error: result.error }, 502);
    }
    return c.html(_renderMetricsErrorHtml(result.error, windowDays), 502);
  }

  if (format === 'json') {
    return c.json({ ok: true, windowDays, ...result.data });
  }
  return c.html(_renderMetricsHtml(result.data, windowDays));
}

/**
 * GET /admin/outbound/prospect/:id — detailed view + email timeline
 */
export async function handleAdminOutboundProspectDetail(c) {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }
  const idStr = c.req.param('id');
  const id = parseInt(idStr, 10);
  if (!Number.isFinite(id) || id <= 0) {
    return jsonError('Invalid prospect id', 400, c.req.raw);
  }
  const format = (new URL(c.req.url).searchParams.get('format') || 'html').toLowerCase();

  const row = await c.env.DB.prepare(
    `SELECT id, domain, company_name, contact_email, contact_name, contact_title,
            source, score, industry, employee_range, status,
            raw_data, tech_stack, prev_tech_stack, linkedin_url, source_url,
            enriched_at, qualified_at, last_engaged_at, rejected_reason
       FROM lead_sources WHERE id = ? LIMIT 1`,
  ).bind(id).first();

  if (!row) {
    return jsonError('Prospect not found', 404, c.req.raw);
  }

  let raw = {};
  let tech = [];
  let prevTech = [];
  try { raw = row.raw_data ? JSON.parse(row.raw_data) : {}; } catch { /* ignore */ }
  try { tech = row.tech_stack ? JSON.parse(row.tech_stack) : []; } catch { /* ignore */ }
  try { prevTech = row.prev_tech_stack ? JSON.parse(row.prev_tech_stack) : []; } catch { /* ignore */ }

  const { pickCapabilityHook } = await import('../../outbound/capability-catalog.mjs');
  const capabilityHook = pickCapabilityHook({
    score: row.score,
    auditScore: raw.auditScore,
    auditGrade: raw.auditGrade,
    issueCount: raw.issueCount,
    passCount: raw.passCount,
    techStack: Array.isArray(tech) ? tech : [],
    prevTechStack: Array.isArray(prevTech) ? prevTech : [],
    primaryTopic: raw.primaryTopic,
    industry: row.industry,
    angles: Array.isArray(raw.angles) ? raw.angles : [],
    wordCount: raw.wordCount,
  });

  const prospect = {
    id: row.id,
    domain: row.domain,
    companyName: row.company_name,
    contactEmail: row.contact_email,
    contactName: row.contact_name,
    contactTitle: row.contact_title,
    source: row.source,
    score: row.score,
    industry: row.industry,
    employeeRange: row.employee_range,
    status: row.status,
    rejectedReason: row.rejected_reason,
    auditScore: raw.auditScore ?? null,
    auditGrade: raw.auditGrade ?? null,
    issueCount: raw.issueCount ?? 0,
    passCount: raw.passCount ?? 0,
    techStack: Array.isArray(tech) ? tech : [],
    primaryTopic: raw.primaryTopic ?? null,
    angles: Array.isArray(raw.angles) ? raw.angles : [],
    capabilityHook,
    reportUrl: raw.reportUrl ?? null,
    linkedinUrl: row.linkedin_url ?? raw.socialHandles?.linkedin ?? null,
    sourceUrl: row.source_url ?? null,
    enrichedAt: row.enriched_at,
    qualifiedAt: row.qualified_at,
    lastEngagedAt: row.last_engaged_at,
  };

  const timelineResult = prospect.contactEmail
    ? await _fetchMarketingTimeline(c.env, prospect.contactEmail)
    : { ok: true, data: { email: null, sends: [], sendCount: 0, contact: null, suppression: null } };

  if (format === 'json') {
    return c.json({ ok: true, prospect, timeline: timelineResult.ok ? timelineResult.data : null, timelineError: timelineResult.ok ? null : timelineResult.error });
  }
  return c.html(_renderProspectDetailHtml(prospect, timelineResult));
}

/**
 * POST /admin/outbound/prospect/:id/enqueue — manual enroll in cold outreach
 *
 * Body (optional):
 *   { force?: boolean }
 *
 * Builds a full OUTBOUND_PROSPECT_ENRICHED-style payload from the stored
 * lead_sources row (including capability hook) and calls the marketing
 * worker's internal enqueue endpoint. This bypasses the score gate but
 * still honours suppression + personal-email gates on the marketing side.
 */
export async function handleAdminOutboundProspectEnqueue(c) {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }
  const idStr = c.req.param('id');
  const id = parseInt(idStr, 10);
  if (!Number.isFinite(id) || id <= 0) {
    return jsonError('Invalid prospect id', 400, c.req.raw);
  }

  const row = await c.env.DB.prepare(
    `SELECT id, domain, company_name, contact_email, contact_name, contact_title,
            source, score, industry, employee_range,
            raw_data, tech_stack, prev_tech_stack, description
       FROM lead_sources WHERE id = ? LIMIT 1`,
  ).bind(id).first();

  if (!row) {
    return jsonError('Prospect not found', 404, c.req.raw);
  }
  if (!row.contact_email) {
    return jsonError('Prospect has no contact email', 400, c.req.raw);
  }

  const { buildOutboundPayload } = await import('../../outbound/outbound-payload.mjs');
  const payload = buildOutboundPayload(row, { batchId: `manual-enqueue-${Date.now()}` });

  const result = await _postMarketingEnqueue(c.env, {
    email: payload.contactEmail,
    prospect: payload,
    force: true,
  });

  if (!result.ok) {
    logger.warn('admin_manual_enqueue_failed', { id, error: result.error, status: result.status });
    return c.json(
      { ok: false, error: result.error || 'Marketing worker rejected enqueue', status: result.status || 502 },
      result.status || 502,
    );
  }

  logger.info('admin_manual_enqueue_ok', {
    id,
    email: payload.contactEmail,
    capabilityHookId: payload.capabilityHook?.id ?? null,
    enrolled: result.data?.enrolled ?? 0,
  });
  return c.json({ ok: true, ...(result.data || {}) });
}

// ═══════════════════════════════════════════════════════════════════════════
// Metrics + Prospect Detail renderers
// ═══════════════════════════════════════════════════════════════════════════

function _renderMetricsErrorHtml(error, windowDays) {
  return `<!doctype html><html><body style="background:#0f172a;color:#f1f5f9;font-family:sans-serif;padding:2rem;">
    <h1>${_esc(t('outbound.admin.metrics.title'))}</h1>
    <p class="alert alert-error">${_esc(error || 'Unknown error')}</p>
    <p><a href="/admin/outbound" style="color:#60a5fa;">\u2190 back</a></p>
    <p class="muted">windowDays: ${windowDays}</p>
  </body></html>`;
}

function _renderMetricsHtml(data, windowDays) {
  const statusCounts = data?.statusCounts ?? {};
  const byCap = Array.isArray(data?.byCapabilityHook) ? data.byCapabilityHook : [];
  const bySeq = Array.isArray(data?.bySequence) ? data.bySequence : [];
  const suppression = data?.suppression ?? { total: 0, byReason: [] };

  const statusCards = ['sent', 'scheduled', 'failed', 'cancelled']
    .map((s) => _card(s, statusCounts[s] ?? 0, s === 'sent' ? '#10b981' : s === 'failed' ? '#ef4444' : '#3b82f6'))
    .join('');

  const capRows = byCap.length
    ? byCap.map((r) => `<tr>
        <td>${_esc(r.capability_hook_id || '(none)')}</td>
        <td class="center">${r.sent ?? 0}</td>
        <td class="center">${r.scheduled ?? 0}</td>
        <td class="center">${r.failed ?? 0}</td>
        <td class="center fw-600">${r.total ?? 0}</td>
      </tr>`).join('')
    : `<tr><td colspan="5" class="muted center">${_esc(t('outbound.admin.empty.metrics'))}</td></tr>`;

  const seqRows = bySeq.length
    ? bySeq.map((r) => `<tr>
        <td>${_esc(r.name || `seq#${r.sequence_id}`)}</td>
        <td class="center">${r.sent ?? 0}</td>
        <td class="center">${r.scheduled ?? 0}</td>
        <td class="center">${r.failed ?? 0}</td>
        <td class="center fw-600">${r.total ?? 0}</td>
      </tr>`).join('')
    : `<tr><td colspan="5" class="muted center">${_esc(t('outbound.admin.empty.metrics'))}</td></tr>`;

  const suppRows = (suppression.byReason || []).length
    ? suppression.byReason.map((r) => `<tr>
        <td>${_esc(r.reason || '(none)')}</td>
        <td class="center fw-600">${r.count ?? 0}</td>
      </tr>`).join('')
    : `<tr><td colspan="2" class="muted center">${_esc(t('outbound.admin.empty.metrics'))}</td></tr>`;

  return `<!doctype html><html><head><meta charset="utf-8">
    <title>${_esc(t('outbound.admin.metrics.title'))} \u2014 ${_esc(APP_BRAND_DEFAULTS.productName)}</title>
    <style>
      body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#0f172a;color:#e2e8f0;line-height:1.6;padding:24px;max-width:1200px;margin:0 auto;}
      h1{font-size:1.5rem;margin-bottom:.25rem;color:#f1f5f9;}
      h2{font-size:1rem;margin:1.5rem 0 .5rem;color:#cbd5e1;border-bottom:1px solid #334155;padding-bottom:.35rem;}
      .subtitle{color:#94a3b8;margin-bottom:1.25rem;font-size:.9rem;}
      .card-row{display:flex;gap:12px;flex-wrap:wrap;margin-bottom:1rem;}
      .card{flex:1;min-width:140px;background:#1e293b;border-radius:8px;padding:14px;border:1px solid #334155;}
      .card-label{font-size:.7rem;color:#94a3b8;text-transform:uppercase;letter-spacing:.5px;}
      .card-value{font-size:1.4rem;font-weight:700;}
      table{width:100%;border-collapse:collapse;margin-bottom:1rem;}
      th{text-align:left;padding:8px 10px;font-size:.7rem;text-transform:uppercase;color:#64748b;border-bottom:2px solid #334155;}
      td{padding:7px 10px;border-bottom:1px solid #1e293b;font-size:.85rem;}
      .center{text-align:center;}.fw-600{font-weight:600;}.muted{color:#64748b;}
      .link{color:#60a5fa;text-decoration:none;}.link:hover{text-decoration:underline;}
      .grid-2{display:grid;grid-template-columns:1fr 1fr;gap:16px;}
      @media(max-width:900px){.grid-2{grid-template-columns:1fr;}}
    </style>
  </head><body>
    <h1>${_esc(t('outbound.admin.metrics.title'))}</h1>
    <p class="subtitle">Window: last ${Number(windowDays)} days</p>
    <p class="subtitle"><a href="/admin/outbound" class="link">\u2190 ${_esc(t('outbound.admin.pipeline.title'))}</a> \u00b7 <a href="/admin/outbound/variants" class="link">Subject &amp; variant performance \u2192</a></p>

    <div class="card-row">${statusCards}</div>

    <div class="grid-2">
      <div>
        <h2>By capability hook</h2>
        <table>
          <thead><tr><th>Hook id</th><th class="center">Sent</th><th class="center">Scheduled</th><th class="center">Failed</th><th class="center">Total</th></tr></thead>
          <tbody>${capRows}</tbody>
        </table>
      </div>
      <div>
        <h2>By sequence</h2>
        <table>
          <thead><tr><th>Sequence</th><th class="center">Sent</th><th class="center">Scheduled</th><th class="center">Failed</th><th class="center">Total</th></tr></thead>
          <tbody>${seqRows}</tbody>
        </table>
      </div>
    </div>

    <h2>Suppression (${suppression.total ?? 0})</h2>
    <table>
      <thead><tr><th>Reason</th><th class="center">Count</th></tr></thead>
      <tbody>${suppRows}</tbody>
    </table>
  </body></html>`;
}

/**
 * GET /admin/outbound/variants?windowDays=30&format=json|html
 *
 * Shows per-template / per-subject-variant engagement (sent, open %, click %,
 * reply %) plus a table of the top actually-rendered subject strings. Depends
 * on migration 0011 having been applied in the marketing database.
 */
export async function handleAdminOutboundVariants(c) {
  if (!isServiceBindingOrAdmin(c.req.raw, c.env)) {
    return jsonError('Unauthorized — admin access required', 403, c.req.raw);
  }
  const url = new URL(c.req.url);
  const raw = parseInt(url.searchParams.get('windowDays') || String(METRICS_DEFAULTS.WINDOW_DAYS_DEFAULT), 10);
  const windowDays = Number.isFinite(raw) && raw > 0
    ? Math.min(raw, METRICS_DEFAULTS.WINDOW_DAYS_MAX)
    : METRICS_DEFAULTS.WINDOW_DAYS_DEFAULT;
  const format = (url.searchParams.get('format') || 'html').toLowerCase();

  const result = await _fetchMarketingVariants(c.env, windowDays);
  if (!result.ok) {
    if (format === 'json') {
      return c.json({ ok: false, error: result.error }, 502);
    }
    return c.html(_renderMetricsErrorHtml(result.error, windowDays), 502);
  }
  if (format === 'json') {
    return c.json({ ok: true, windowDays, ...result.data });
  }
  return c.html(_renderVariantsHtml(result.data, windowDays));
}

function _fmtPct(n) {
  if (n == null || !Number.isFinite(n)) return '—';
  return (n * 100).toFixed(1) + '%';
}

function _renderVariantsHtml(data, windowDays) {
  const totals = data?.totals ?? { sent: 0, opened: 0, clicked: 0, replied: 0 };
  const byTier = Array.isArray(data?.byTier) ? data.byTier : [];
  const byVariant = Array.isArray(data?.byVariant) ? data.byVariant : [];
  const bySubject = Array.isArray(data?.bySubject) ? data.bySubject : [];

  const overallOpen = totals.sent > 0 ? totals.opened / totals.sent : 0;
  const overallClick = totals.sent > 0 ? totals.clicked / totals.sent : 0;
  const overallReply = totals.sent > 0 ? totals.replied / totals.sent : 0;

  const topCards = `
    ${_card('Sent', totals.sent ?? 0, '#3b82f6')}
    ${_card('Open rate', _fmtPct(overallOpen), '#10b981')}
    ${_card('Click rate', _fmtPct(overallClick), '#f59e0b')}
    ${_card('Reply rate', _fmtPct(overallReply), '#a855f7')}
  `;

  const tierRows = byTier.length
    ? byTier.map((r) => `<tr>
        <td class="small fw-600">${_esc(r.framing_tier || '—')}</td>
        <td class="center fw-600">${r.sent ?? 0}</td>
        <td class="center">${r.opened ?? 0}</td>
        <td class="center">${r.clicked ?? 0}</td>
        <td class="center">${r.replied ?? 0}</td>
        <td class="center">${_fmtPct(r.open_rate)}</td>
        <td class="center">${_fmtPct(r.click_rate)}</td>
        <td class="center">${_fmtPct(r.reply_rate)}</td>
      </tr>`).join('')
    : `<tr><td colspan="8" class="muted center">No tier data yet — framing_tier is captured only for sends after migration 0012.</td></tr>`;

  const variantRows = byVariant.length
    ? byVariant.map((r) => `<tr>
        <td class="small">${_esc(r.template_key)}</td>
        <td class="small fw-600">${_esc(r.framing_tier || '—')}</td>
        <td class="center">${r.subject_variant_idx == null ? '—' : r.subject_variant_idx}</td>
        <td class="center fw-600">${r.sent ?? 0}</td>
        <td class="center">${r.opened ?? 0}</td>
        <td class="center">${r.clicked ?? 0}</td>
        <td class="center">${r.replied ?? 0}</td>
        <td class="center">${_fmtPct(r.open_rate)}</td>
        <td class="center">${_fmtPct(r.click_rate)}</td>
        <td class="center">${_fmtPct(r.reply_rate)}</td>
      </tr>`).join('')
    : `<tr><td colspan="10" class="muted center">No variant data yet \u2014 opens/clicks are recorded only for sends after migration 0011.</td></tr>`;

  const subjectRows = bySubject.length
    ? bySubject.map((r) => `<tr>
        <td>${_esc(r.rendered_subject || '—')}</td>
        <td class="small muted">${_esc(r.template_key)}</td>
        <td class="center fw-600">${r.sent ?? 0}</td>
        <td class="center">${r.opened ?? 0}</td>
        <td class="center">${r.clicked ?? 0}</td>
        <td class="center">${_fmtPct(r.open_rate)}</td>
        <td class="center">${_fmtPct(r.click_rate)}</td>
      </tr>`).join('')
    : `<tr><td colspan="7" class="muted center">No rendered-subject data yet.</td></tr>`;

  return `<!doctype html><html><head><meta charset="utf-8">
    <title>Subject & variant performance \u2014 ${_esc(APP_BRAND_DEFAULTS.productName)}</title>
    <style>
      body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#0f172a;color:#e2e8f0;line-height:1.6;padding:24px;max-width:1200px;margin:0 auto;}
      h1{font-size:1.5rem;margin-bottom:.25rem;color:#f1f5f9;}
      h2{font-size:1rem;margin:1.5rem 0 .5rem;color:#cbd5e1;border-bottom:1px solid #334155;padding-bottom:.35rem;}
      .subtitle{color:#94a3b8;margin-bottom:1.25rem;font-size:.9rem;}
      .card-row{display:flex;gap:12px;flex-wrap:wrap;margin-bottom:1rem;}
      .card{flex:1;min-width:140px;background:#1e293b;border-radius:8px;padding:14px;border:1px solid #334155;}
      .card-label{font-size:.7rem;color:#94a3b8;text-transform:uppercase;letter-spacing:.5px;}
      .card-value{font-size:1.4rem;font-weight:700;}
      table{width:100%;border-collapse:collapse;margin-bottom:1rem;}
      th{text-align:left;padding:8px 10px;font-size:.7rem;text-transform:uppercase;color:#64748b;border-bottom:2px solid #334155;}
      td{padding:7px 10px;border-bottom:1px solid #1e293b;font-size:.85rem;vertical-align:top;}
      .center{text-align:center;}.fw-600{font-weight:600;}.muted{color:#64748b;}.small{font-size:.78rem;}
      .link{color:#60a5fa;text-decoration:none;}.link:hover{text-decoration:underline;}
    </style>
  </head><body>
    <h1>Subject &amp; variant performance</h1>
    <p class="subtitle">Window: last ${Number(windowDays)} days \u2014 totals shown are for <code>status='sent'</code> rows only.</p>
    <p class="subtitle"><a href="/admin/outbound" class="link">\u2190 Pipeline</a> \u00b7 <a href="/admin/outbound/metrics" class="link">Metrics</a></p>

    <h2>Overall</h2>
    <div class="card-row">${topCards}</div>

    <h2>By framing tier (score band)</h2>
    <table>
      <thead><tr>
        <th>Tier</th><th class="center">Sent</th>
        <th class="center">Opens</th><th class="center">Clicks</th><th class="center">Replies</th>
        <th class="center">Open%</th><th class="center">Click%</th><th class="center">Reply%</th>
      </tr></thead>
      <tbody>${tierRows}</tbody>
    </table>

    <h2>Per template / tier / subject variant index</h2>
    <table>
      <thead><tr>
        <th>Template</th><th>Tier</th><th class="center">Idx</th><th class="center">Sent</th>
        <th class="center">Opens</th><th class="center">Clicks</th><th class="center">Replies</th>
        <th class="center">Open%</th><th class="center">Click%</th><th class="center">Reply%</th>
      </tr></thead>
      <tbody>${variantRows}</tbody>
    </table>

    <h2>Top rendered subjects</h2>
    <table>
      <thead><tr>
        <th>Rendered subject</th><th>Template</th><th class="center">Sent</th>
        <th class="center">Opens</th><th class="center">Clicks</th>
        <th class="center">Open%</th><th class="center">Click%</th>
      </tr></thead>
      <tbody>${subjectRows}</tbody>
    </table>
  </body></html>`;
}

function _renderProspectDetailHtml(p, timelineResult) {
  const tl = timelineResult?.ok ? (timelineResult.data ?? {}) : { sends: [] };
  const sends = Array.isArray(tl.sends) ? tl.sends : [];
  const suppression = tl.suppression ?? null;

  const gradeColor = GRADE_COLORS[String(p.auditGrade || '').toUpperCase()] || '#64748b';

  const sendRows = sends.length
    ? sends.map((s) => {
      const when = s.sent_at
        ? new Date(s.sent_at * 1000).toISOString()
        : (s.scheduled_at ? new Date(s.scheduled_at * 1000).toISOString() : '—');
      const statusColor = s.status === 'sent' ? '#10b981' : s.status === 'failed' ? '#ef4444' : '#3b82f6';
      return `<tr>
          <td class="small muted">${_esc(when)}</td>
          <td>${_esc(s.sequence_name || `seq#${s.sequence_id}`)} <span class="muted">step ${s.step_order ?? '?'}</span></td>
          <td>${_esc(s.subject || '—')}</td>
          <td>${_badge(s.status, statusColor)}</td>
          <td class="small muted">${_esc(s.capability_hook_id || '—')}</td>
          <td class="small muted">${_esc(s.error || '')}</td>
        </tr>`;
    }).join('')
    : `<tr><td colspan="6" class="muted center">${_esc(t('outbound.admin.empty.timeline'))}</td></tr>`;

  const suppressionBanner = suppression
    ? `<div class="alert alert-error">🚫 Suppressed: ${_esc(suppression.reason || 'unknown')} (${suppression.created_at ? new Date(suppression.created_at * 1000).toISOString() : 'unknown date'})</div>`
    : '';

  const rejectedBanner = p.rejectedReason
    ? `<div class="alert alert-warn">⚠️ Prospect rejected: ${_esc(p.rejectedReason)}</div>`
    : '';

  const timelineError = timelineResult?.ok ? '' : `<div class="alert alert-warn">Timeline unavailable: ${_esc(timelineResult.error || 'unknown')}</div>`;

  const techChips = (p.techStack || []).map((tech) => `<span class="chip">${_esc(tech)}</span>`).join(' ') || '<span class="muted">\u2014</span>';

  const angleList = p.angles.length
    ? p.angles.map((a) => `<li><strong>${_esc(a.hook || a.type || '\u2014')}</strong>${a.detail ? `<div class="muted small">${_esc(a.detail)}</div>` : ''}</li>`).join('')
    : `<li class="muted">\u2014</li>`;

  return `<!doctype html><html><head><meta charset="utf-8">
    <title>${_esc(t('outbound.admin.prospect.title'))} \u2014 ${_esc(p.domain)}</title>
    <style>
      body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#0f172a;color:#e2e8f0;line-height:1.6;padding:24px;max-width:1200px;margin:0 auto;}
      h1{font-size:1.5rem;margin:0 0 .25rem;color:#f1f5f9;}
      h2{font-size:1rem;margin:1.5rem 0 .5rem;color:#cbd5e1;border-bottom:1px solid #334155;padding-bottom:.35rem;}
      .subtitle{color:#94a3b8;margin-bottom:1rem;font-size:.9rem;}
      .panel{background:#1e293b;border:1px solid #334155;border-radius:8px;padding:1rem;margin-bottom:1rem;}
      .kv{display:grid;grid-template-columns:180px 1fr;gap:.25rem .75rem;font-size:.85rem;}
      .kv > dt{color:#94a3b8;}
      .kv > dd{margin:0;}
      .chip{display:inline-block;padding:1px 6px;border-radius:3px;font-size:.7rem;background:#334155;color:#94a3b8;margin-right:2px;}
      .badge{display:inline-block;padding:2px 8px;border-radius:4px;font-size:.75rem;font-weight:600;border:1px solid;}
      table{width:100%;border-collapse:collapse;}
      th{text-align:left;padding:8px 10px;font-size:.7rem;text-transform:uppercase;color:#64748b;border-bottom:2px solid #334155;}
      td{padding:7px 10px;border-bottom:1px solid #1e293b;font-size:.85rem;vertical-align:top;}
      .muted{color:#64748b;}.small{font-size:.8rem;}.center{text-align:center;}
      .link{color:#60a5fa;text-decoration:none;}.link:hover{text-decoration:underline;}
      .alert{padding:8px 12px;margin:6px 0;border-radius:6px;font-size:.85rem;}
      .alert-error{background:#ef444418;border:1px solid #ef444444;color:#fca5a5;}
      .alert-warn{background:#f59e0b18;border:1px solid #f59e0b44;color:#fcd34d;}
      .btn{display:inline-block;padding:.4rem 1rem;border:1px solid #334155;border-radius:6px;background:#3b82f6;color:#fff;font-weight:600;cursor:pointer;font-size:.85rem;text-decoration:none;}
      .btn:hover{background:#2563eb;}
      .btn:disabled{background:#475569;cursor:wait;}
      .btn-ghost{background:transparent;color:#cbd5e1;}
      .actions{margin:1rem 0;display:flex;gap:.5rem;align-items:center;flex-wrap:wrap;}
      .result{font-size:.8rem;color:#94a3b8;}
      .result[data-kind="ok"]{color:#10b981;}
      .result[data-kind="err"]{color:#f87171;}
      ul{margin:0;padding-left:1.25rem;}
      li{margin-bottom:.35rem;}
    </style>
  </head><body>
    <h1>${_esc(p.domain)}</h1>
    <p class="subtitle">${_esc(t('outbound.admin.prospect.subtitle', { domain: p.domain }))} \u00b7 <a href="/admin/outbound/high-intent" class="link">\u2190 ${_esc(t('outbound.admin.highIntent.title'))}</a></p>

    ${suppressionBanner}${rejectedBanner}${timelineError}

    <div class="panel">
      <dl class="kv">
        <dt>Company</dt><dd>${_esc(p.companyName || '\u2014')}</dd>
        <dt>Contact</dt><dd>${_esc(p.contactName || '\u2014')}${p.contactTitle ? ` <span class="muted">(${_esc(p.contactTitle)})</span>` : ''}</dd>
        <dt>Email</dt><dd>${p.contactEmail ? `<a href="mailto:${_esc(p.contactEmail)}" class="link">${_esc(p.contactEmail)}</a>` : '<span class="muted">\u2014</span>'}</dd>
        <dt>Source</dt><dd>${_esc(p.source || '\u2014')}${p.employeeRange ? ` \u00b7 ${_esc(p.employeeRange)}` : ''}</dd>
        <dt>Industry</dt><dd>${_esc(p.industry || '\u2014')}</dd>
        <dt>Primary topic</dt><dd>${_esc(p.primaryTopic || '\u2014')}</dd>
        <dt>Status</dt><dd>${_badge(p.status || 'unknown', STATUS_COLORS[p.status] || '#94a3b8')}</dd>
        <dt>Score</dt><dd>${_badge(`${p.score ?? '\u2014'}/100`, '#3b82f6')}</dd>
        <dt>Audit</dt><dd>${p.auditGrade ? _badge(`${p.auditGrade} (${p.auditScore})`, gradeColor) : '<span class="muted">\u2014</span>'}</dd>
        <dt>Tech stack</dt><dd>${techChips}</dd>
        ${p.linkedinUrl ? `<dt>LinkedIn</dt><dd><a href="${_esc(p.linkedinUrl)}" target="_blank" rel="noopener noreferrer" class="link">${_esc(p.linkedinUrl)}</a></dd>` : ''}
        ${p.reportUrl ? `<dt>Audit report</dt><dd><a href="${_esc(p.reportUrl)}" target="_blank" rel="noopener noreferrer" class="link">${_esc(p.reportUrl)}</a></dd>` : ''}
      </dl>
    </div>

    ${p.capabilityHook ? `<div class="panel">
      <div style="color:#60a5fa;font-size:.7rem;text-transform:uppercase;letter-spacing:.08em;margin-bottom:.35rem;">${_esc(t('outbound.admin.section.emailHook'))}</div>
      <div style="font-weight:600;">${_esc(p.capabilityHook.headline)}</div>
      <div style="color:#cbd5e1;font-size:.9rem;">${_esc(p.capabilityHook.oneLiner)}</div>
      <div class="muted small" style="margin-top:.25rem;">id: ${_esc(p.capabilityHook.id)}</div>
    </div>` : ''}

    <div class="panel">
      <h2 style="margin-top:0;border:none;padding:0;">${_esc(t('outbound.admin.section.angles'))}</h2>
      <ul>${angleList}</ul>
    </div>

    ${p.contactEmail && !suppression ? `<div class="actions">
      <button type="button" class="btn" id="enqueueBtn" data-id="${_esc(String(p.id))}">${_esc(t('outbound.admin.button.enqueue'))}</button>
      <span class="result" id="enqueueResult"></span>
    </div>` : ''}

    <h2>Email timeline (${sends.length})</h2>
    <table>
      <thead><tr><th>When</th><th>Sequence/step</th><th>Subject</th><th>Status</th><th>Capability hook</th><th>Error</th></tr></thead>
      <tbody>${sendRows}</tbody>
    </table>

    <script>
      (function(){
        var btn = document.getElementById('enqueueBtn');
        if (!btn) return;
        var out = document.getElementById('enqueueResult');
        btn.addEventListener('click', async function(){
          btn.disabled = true;
          out.removeAttribute('data-kind');
          out.textContent = 'Enqueuing\u2026';
          try {
            var resp = await fetch('/admin/outbound/prospect/' + encodeURIComponent(btn.dataset.id) + '/enqueue', {
              method: 'POST',
              headers: {'Content-Type':'application/json'},
              body: JSON.stringify({})
            });
            var data = await resp.json();
            if (resp.ok && data.ok) {
              out.setAttribute('data-kind','ok');
              out.textContent = data.enrolled > 0
                ? ('Enrolled ' + data.enrolled + ' step(s).')
                : ('Skipped: ' + (data.reason || 'already-enrolled'));
            } else {
              out.setAttribute('data-kind','err');
              out.textContent = 'Failed: ' + (data.error || resp.statusText);
            }
          } catch (err) {
            out.setAttribute('data-kind','err');
            out.textContent = 'Error: ' + (err && err.message || 'network');
          } finally {
            btn.disabled = false;
          }
        });
      })();
    </script>
  </body></html>`;
}
