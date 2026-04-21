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

import { escapeHtml as _esc } from '../utils/sanitize.mjs';
import { isServiceBindingOrAdmin, jsonError } from './middleware.mjs';
import { createLogger } from '../platform/logger.mjs';
import { SERVICE_NAMES } from '../config/service-names.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'admin-outbound-dashboard' });

// ─── Format helpers ─────────────────────────────────────────────────────────

/** Format raw milliseconds to a human-readable string: 12340 → "12.3s", 850 → "850ms" */
function _fmtMs(ms) {
  if (!ms && ms !== 0) {return '—';}
  if (ms >= 1000) {return (ms / 1000).toFixed(1) + 's';}
  return ms + 'ms';
}

/**
 * Format an ISO timestamp to "Apr 6, 2:23 PM" (locale-agnostic admin display).
 * If the value is already relative/short text, returns it as-is.
 */
function _fmtDate(iso) {
  if (!iso) {return '—';}
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) {return String(iso);}
    return d.toLocaleString('en-US', {
      month: 'short', day: 'numeric',
      hour: '2-digit', minute: '2-digit', hour12: true,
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
    await import('../outbound/prospect-discovery.mjs');

  const url = new URL(c.req.url);
  const accept = c.req.raw.headers.get('Accept') || '';
  const format = url.searchParams.get('format') || (accept.includes('text/html') ? 'html' : 'json');
  const status = url.searchParams.get('status') || undefined;
  const source = url.searchParams.get('source') || undefined;
  const limit = parseInt(url.searchParams.get('limit') || '50', 10);

  const [pipeline, history, prospects, lastRun, dataQuality, lastEnrichment, funnelStats] = await Promise.all([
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
  const { runDiscovery } = await import('../outbound/prospect-discovery.mjs');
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
  const { enrichBatch } = await import('../outbound/prospect-enrichment.mjs');
  const body = await c.req.json().catch(() => ({}));
  const result = await enrichBatch(c.env, {
    batchSize: body.batchSize || 5,
    ids: body.ids || undefined,
  });
  return c.json({ ok: true, ...result });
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

  const { PLATFORM_EVENTS, emitPlatformEvent } = await import('../platform/event-bus.mjs');
  const body = await c.req.json().catch(() => ({}));
  const batchSize = Math.min(body.batchSize || 20, 100);
  const dryRun = body.dryRun === true;

  // Get qualified prospects with email that haven't had events emitted yet.
  // Use a KV flag to track which have been emitted.
  const rows = await c.env.DB.prepare(
    `SELECT id, domain, company_name, contact_email, contact_name, source, score,
            raw_data, tech_stack, description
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
      results.prospects.push({
        id: p.id,
        domain: p.domain,
        email: p.contact_email,
        score: p.score,
        status: 'would-emit',
      });
      continue;
    }

    let rawParsed = {};
    try {
      rawParsed = p.raw_data ? JSON.parse(p.raw_data) : {};
    } catch {
      /* ignore */
    }
    let techParsed = [];
    try {
      techParsed = p.tech_stack ? JSON.parse(p.tech_stack) : [];
    } catch {
      /* ignore */
    }

    try {
      const eventResult = await emitPlatformEvent(
        c.env,
        PLATFORM_EVENTS.OUTBOUND_PROSPECT_ENRICHED,
        {
          domain: p.domain,
          companyName: p.company_name,
          contactEmail: p.contact_email,
          contactName: p.contact_name,
          source: p.source,
          score: p.score,
          auditScore: rawParsed.auditScore || null,
          auditGrade: rawParsed.auditGrade || null,
          issueCount: rawParsed.issueCount || 0,
          passCount: rawParsed.passCount || 0,
          techStack: Array.isArray(techParsed) ? techParsed : [],
          primaryTopic: rawParsed.primaryTopic || null,
          angles: rawParsed.angles || [],
          wordCount: rawParsed.wordCount || null,
          reportUrl: null,
          batchId: `backfill-${Date.now()}`,
        },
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
        forwarded: eventResult?.forwarded,
      });

      // Mark as emitted so we don't re-emit on next call
      await c.env.KV_ANALYTICS?.put(emitKey, new Date().toISOString(), {
        expirationTtl: 30 * 86400,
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
  <title>Outbound Pipeline — Admin</title>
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
  <h1>📡 Outbound Pipeline</h1>
  <p class="subtitle">${_esc(summary.headline)}</p>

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
  if (!env?.DB) {return empty;}

  try {
    const [statusRows, batchRows, sourceRows, funnelRows] = await Promise.all([
      env.DB.prepare(
        `SELECT status, COUNT(*) as count FROM lead_sources GROUP BY status`
      ).all(),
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
      ).all().catch(() => ({ results: [] })),
    ]);

    const byStatus = Object.fromEntries(
      (statusRows.results || []).map((r) => [r.status, r.count])
    );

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
  if (!funnelStats) {return '<p class="muted">No data.</p>';}
  const { byBatch, bySource } = funnelStats;

  const STATUS_ORDER = ['new', 'enriched', 'qualified', 'sent', 'engaged', 'converted', 'rejected'];

  // ── Funnel bar (horizontal) ──
  const funnelByStatus = funnelStats.byStatus || {};
  const funnelItems = STATUS_ORDER
    .filter((s) => funnelByStatus[s] > 0)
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
      const rateColor = Number(d.rate) >= 5 ? '#10b981' : Number(d.rate) >= 1 ? '#f59e0b' : '#ef4444';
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
      const rateColor = Number(b.rate) >= 5 ? '#10b981' : Number(b.rate) >= 1 ? '#f59e0b' : '#ef4444';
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
  if (!rows || rows.length === 0) {return '';}
  const tableRows = rows
    .map((r, i) => {
      const prev = i > 0 ? rows[i - 1].total : null;
      const dropPct = prev && prev > 0
        ? ((1 - r.total / prev) * 100).toFixed(1) + '% drop'
        : i === 0 ? '—' : '100% drop';
      const dropColor = prev && r.total / prev < 0.5 ? '#ef4444' : prev && r.total / prev < 0.8 ? '#f59e0b' : '#10b981';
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
