/**
 * Share Cockpit Renderer — Serves scoped read-only cockpit for share link recipients.
 *
 * Route: GET /s/:token
 *
 * Loads the owner's cockpit data, filters it to the share's allowed scopes,
 * and renders a scoped cockpit view with the appropriate role constraints.
 * No authentication required — the share token IS the access credential.
 *
 * @module sharing/share-cockpit
 */

import { getShare, recordShareAccess, roleAllows } from './share-token-manager.mjs';
import {
  SHARE_SCOPES,
  SHARE_ROLES,
  SHARE_STATUS,
  SHARE_TIER_LIMITS,
  SHARE_CONTEXT_SCHEMA,
  SHARE_CONTEXT_TYPE,
  resolveLifecyclePhase,
} from './share-constants.mjs';
import { buildContracts } from '../contracts/index.mjs';
import { TTL } from '../config/ttl.mjs';
import { resolveBrand, brandCSSOverrides } from '@internal/cloudflare-wl-platform/brand';
import { APP_BRAND_DEFAULTS as PLATFORM_DEFAULTS } from '../config/app-brand.mjs';
import { escapeHtml } from '../utils/sanitize.mjs';
import { t } from '../i18n/index.mjs';
import { emitShareEvent } from './share-events.mjs';
import { getClientIp } from '../workers/rate-limiter.mjs';
import { checkSubscriptionStatus } from '../workers/payment-handler.mjs';
import { resolveEffectiveTier } from '../workers/tier-gate.mjs';

/**
 * Handle GET /s/:token — render a scoped cockpit for the share recipient.
 *
 * @param {Request} request
 * @param {object} env
 * @param {object} tenant
 * @param {object} ctx - execution context (for waitUntil)
 * @param {string} token - share token from URL
 * @returns {Promise<Response>}
 */
export async function handleShareCockpit(request, env, tenant, ctx, token) {
  // ── 1. Validate share token ─────────────────────────────────────────
  const share = await getShare(env, token);

  if (!share) {
    return renderShareError(
      'Share Link Expired',
      'This share link is no longer available. It may have expired or been revoked by the owner.',
      tenant
    );
  }

  // ── 1b. Parse deep-link from URL hash / query params ────────────────
  // Supports: /s/{token}?view=action&section=task-1
  // The hash (#action:task-1) is client-side only — we inject JS to handle it.
  const url = new URL(request.url);
  const deepLinkView = url.searchParams.get('view') || null;
  const deepLinkSection = url.searchParams.get('section') || null;

  // ── 2. Record access (non-blocking) ─────────────────────────────────
  const ip = getClientIp(request);
  const ua = request.headers.get('User-Agent') || '';

  if (ctx?.waitUntil) {
    ctx.waitUntil(
      Promise.all([
        recordShareAccess(env, token, { ip, userAgent: ua }),
        emitShareEvent(env, 'share.viewed', {
          token,
          owner: share.owner,
          scopes: share.scopes,
          accessCount: (share.accessCount || 0) + 1,
          ip,
        }),
      ])
    );
  }

  // ── 3. Load owner's cockpit data ────────────────────────────────────
  const userKvPrefix = share.siteId; // e.g. "user:owner@example.com"
  const ownerEmail = share.owner;

  let consolidatedData = null;
  let opportunities = null;
  let clusters = null;
  let aiResult = null;
  let pageSpeed = null;
  let trends = null;
  let contentAudit = null;
  let serpAnalysis = null;
  let indexingResults = null;
  let backlinks = null;
  let backlinkTrends = null;
  let anomalyResults = null;
  let intentAnalysis = null;
  let predictions = null;
  let contentBriefs = null;
  let contentRewrites = null;
  let weeklyMissionState = null;
  let impactData = null;

  try {
    // Batch-read owner's data from KV (same keys as user-cockpit.mjs)
    const kv = env.KV_ANALYTICS;

    const [consolidatedResult, ...enrichmentResults] = await Promise.allSettled([
      kv.get(`${userKvPrefix}:latest-consolidated`, 'json'),
      kv.get(`${userKvPrefix}:latest-ai-result`, 'json'),
      kv.get(`${userKvPrefix}:latest-pagespeed`, 'json'),
    ]);

    if (consolidatedResult.status === 'fulfilled' && consolidatedResult.value) {
      consolidatedData = consolidatedResult.value?.data || consolidatedResult.value;
    }
    aiResult = enrichmentResults[0]?.status === 'fulfilled' ? enrichmentResults[0].value : null;
    pageSpeed = enrichmentResults[1]?.status === 'fulfilled' ? enrichmentResults[1].value : null;

    // Load platform fallback data via tenant if available
    if (tenant) {
      const _tkvGet = tenant.kvGet ? (k, t) => tenant.kvGet(k, t) : (k, t) => kv.get(k, t);
      const platformResults = await Promise.allSettled([
        _tkvGet('latest-opportunities', 'json'),
        _tkvGet('latest-clusters', 'json'),
        _tkvGet('latest-content-audit', 'json'),
        _tkvGet('latest-content-rewrites', 'json'),
        _tkvGet('latest-serp-analysis', 'json'),
        _tkvGet('latest-indexing', 'json'),
        _tkvGet('latest-backlinks', 'json'),
        _tkvGet('backlink-trends', 'json'),
        _tkvGet('latest-content-briefs', 'json'),
        _tkvGet('latest-anomalies', 'json'),
        _tkvGet('latest-trends', 'json'),
        _tkvGet('latest-intent-analysis', 'json'),
        _tkvGet('latest-predictions', 'json'),
      ]);
      const pv = (r) => (r.status === 'fulfilled' ? r.value : null);
      opportunities = pv(platformResults[0]);
      clusters = pv(platformResults[1]);
      contentAudit = pv(platformResults[2]);
      contentRewrites = pv(platformResults[3]);
      serpAnalysis = pv(platformResults[4]);
      indexingResults = pv(platformResults[5]);
      backlinks = pv(platformResults[6]);
      backlinkTrends = pv(platformResults[7]);
      contentBriefs = pv(platformResults[8]);
      anomalyResults = pv(platformResults[9]);
      trends = pv(platformResults[10]);
      intentAnalysis = pv(platformResults[11]);
      predictions = pv(platformResults[12]);
    }

    // ── 3b. Load weekly mission state & impact data ─────────────────────
    // These are stored separately from the main analytics pipeline.
    try {
      const _tHistGet = tenant?.historyGet
        ? (k, t) => tenant.historyGet(k, t)
        : (k, t) => (env.KV_HISTORY || kv)?.get(k, t);

      const now = new Date();
      const day = now.getUTCDay();
      const monday = new Date(now);
      monday.setUTCDate(now.getUTCDate() - ((day + 6) % 7));
      const weekKey = 'wm-week-' + monday.toISOString().slice(0, 10);
      weeklyMissionState = (await _tHistGet('weekly-mission:' + weekKey, 'json')) || null;
    } catch {
      weeklyMissionState = null;
    }

    try {
      const { getEffectivenessSummary } = await import('../feedback/impact-tracker.mjs');
      impactData = await getEffectivenessSummary(env, { days: 90 });
    } catch {
      impactData = null;
    }
  } catch (err) {
    console.error('[ShareCockpit] Error loading data:', err);
    return renderShareError(
      'Data Unavailable',
      "We couldn't load the shared data right now. Please try again later.",
      tenant
    );
  }

  // ── 4. Apply scope filtering ────────────────────────────────────────
  const scopes = new Set(share.scopes);
  // Match both exact scopes ("pulse") AND sub-scoped entries ("action:task-42"
  // should match hasScope("action")).  Without the prefix check, shares with
  // action:<id> scopes result in ALL data being nulled → empty view.
  const hasScope = (s) => scopes.has(s) || [...scopes].some((sc) => sc.startsWith(s + ':'));

  // ── 4b. Resolve white-label brand ───────────────────────────────────
  // Resolve owner's LIVE tier (not the stale tier snapshot from share creation).
  // This ensures share views reflect tier upgrades/downgrades correctly.
  let ownerTier = share.tier || 'free';
  try {
    const liveSubStatus = await checkSubscriptionStatus(env, share.owner);
    ownerTier = resolveEffectiveTier(liveSubStatus);
  } catch {
    // Fall back to stored tier on lookup failure
  }
  const tierLimits = SHARE_TIER_LIMITS[ownerTier] || SHARE_TIER_LIMITS.free;
  const isBranded = tierLimits.brandedShares && share.brand;
  const resolvedBrand = resolveBrand(env, tenant, isBranded ? share.brand : null);
  const brandCSS = isBranded ? brandCSSOverrides(resolvedBrand) : '';

  // Build analyticsData with only scoped sections populated
  const analyticsData = {
    consolidatedData:
      hasScope(SHARE_SCOPES.PULSE) ||
      hasScope(SHARE_SCOPES.EXPLORE) ||
      hasScope(SHARE_SCOPES.REPORT)
        ? consolidatedData
        : null,
    opportunities:
      hasScope(SHARE_SCOPES.ACTION) || hasScope(SHARE_SCOPES.EXPLORE) ? opportunities : null,
    trends: hasScope(SHARE_SCOPES.PULSE) || hasScope(SHARE_SCOPES.EXPLORE) ? trends : null,
    clusters: hasScope(SHARE_SCOPES.EXPLORE) ? clusters : null,
    aiResult: hasScope(SHARE_SCOPES.AI) ? aiResult : null,
    contentAudit: hasScope(SHARE_SCOPES.EXPLORE) ? contentAudit : null,
    contentRewrites: hasScope(SHARE_SCOPES.EXPLORE) ? contentRewrites : null,
    intentAnalysis: hasScope(SHARE_SCOPES.EXPLORE) ? intentAnalysis : null,
    serpAnalysis: hasScope(SHARE_SCOPES.EXPLORE) ? serpAnalysis : null,
    indexingResults: hasScope(SHARE_SCOPES.EXPLORE) ? indexingResults : null,
    anomalyResults: hasScope(SHARE_SCOPES.PULSE) ? anomalyResults : null,
    predictions: hasScope(SHARE_SCOPES.PULSE) ? predictions : null,
    pageSpeed: hasScope(SHARE_SCOPES.EXPLORE) ? pageSpeed : null,
    backlinks: hasScope(SHARE_SCOPES.EXPLORE) ? backlinks : null,
    backlinkTrends: hasScope(SHARE_SCOPES.EXPLORE) ? backlinkTrends : null,
    contentBriefs: hasScope(SHARE_SCOPES.EXPLORE) ? contentBriefs : null,
    weeklyMissionState: hasScope(SHARE_SCOPES.PULSE) ? weeklyMissionState : null,
    impactData: hasScope(SHARE_SCOPES.ACTION) ? impactData : null,
    recommendationBatches: [],
    // ── Branding & context ──
    branding: {
      productName: `${escapeHtml(share.siteDomain)} — ${escapeHtml(resolvedBrand.productName)}`,
    },
    tenantInfo: {
      siteId: 'shared',
      domain: share.siteDomain,
      displayName: share.siteDomain,
    },
    authContext: {
      isAuthenticated: false,
      isSharedView: true,
      shareToken: token,
      shareRole: share.role,
      shareScopes: share.scopes,
      shareLabel: share.label,
      shareOwner: maskEmail(share.owner),
    },
    injections: {
      afterHeader:
        buildShareBanner(share, resolvedBrand) +
        (brandCSS ? `<style>${brandCSS}</style>` : '') +
        `<style>
/* Hide owner-only action buttons in shared views */
.wm-share-btn, .wm-share-json-btn,
.pc-share, .pc-share-json,
.pc-secondary-actions,
.mc-share, .mc-share-json,
.mc-secondary-actions,
.pc-share-mini { display: none !important; }
</style>`,
      beforeBody:
        buildShareCTA(share, resolvedBrand, new URL(request.url).origin, isBranded) +
        buildDeepLinkScript(share.scopes, deepLinkView, deepLinkSection, token),
    },
  };

  // ── 5. Build contracts and render ───────────────────────────────────
  const { streamRenderCockpit, computeCockpitData } =
    await import('../visualization/cockpit/cockpit-renderer.mjs');
  const { analyticsData: contractData, appState } = buildContracts(analyticsData, {
    role: 'viewer',
    isAuthenticated: false,
    siteId: 'shared',
    pipeline: 'shared',
    // Whittle down appState: hide views the share doesn't include
    visibleViews: share.scopes
      .map((s) => (s.includes(':') ? s.split(':')[0] : s))
      .filter((s) => s !== SHARE_SCOPES.REPORT),
  });
  contractData.appState = appState;

  // ── 5b. Action-level filtering ──────────────────────────────────────
  // If scopes contain action:{id} sub-scopes, pre-compute cockpit data and
  // filter the ranked list to only the specified action IDs.
  const actionSubScopes = share.scopes
    .filter((s) => s.startsWith('action:'))
    .map((s) => s.split(':')[1]);

  if (actionSubScopes.length > 0) {
    const precomputed = computeCockpitData(contractData);
    const actionIdSet = new Set(actionSubScopes);
    precomputed.ranked = (precomputed.ranked || []).filter((r) => actionIdSet.has(r.id));
    // Also filter quickWins to matching actions
    precomputed.quickWins = (precomputed.quickWins || []).filter((qw) => {
      const parentId = qw.parentId || qw.insightId;
      return !parentId || actionIdSet.has(parentId);
    });

    // Embed structured JSON context envelope for AI agent consumption.
    // This enables machine-readable task handoff without lossy screen-scraping.
    // Schema v2.0 mirrors buildTaskContext() in actions.mjs for full lifecycle fidelity.
    const actionContexts = precomputed.ranked.map((task) => ({
      schemaVersion: SHARE_CONTEXT_SCHEMA,
      type: SHARE_CONTEXT_TYPE,
      exportedAt: new Date().toISOString(),
      task: {
        id: task.id,
        title: task.title,
        rank: task.rank || 0,
        totalTasks: precomputed.ranked.length,
        category: task.category || null,
        dataSource: task.dataSource,
        type: task.type || 'insight',
      },
      diagnostic: {
        severity: task.severity,
        why: task.why || '',
        evidence: task.evidence || '',
        confidence: task.confidence || '',
        confidenceLabel: task.confidenceLabel || '',
        confidenceScore: task.confidenceScore || null,
        keywordIntent: task.keywordIntent || null,
        businessValueScore: task.businessValueScore || null,
      },
      lifecycle: {
        phase: resolveLifecyclePhase(task.status),
      },
      scope: {
        effort: task.effort || null,
        effortTime: task.effortTime || '',
        pageCount: task.pageCount || 0,
        estimatedImpact: task.estimatedImpact || null,
        totalProjectedClicks: task.totalProjectedClicks || 0,
        pages: (task.pageDetails || []).map((pd) => ({
          url: pd.url || pd.path || '',
          path: pd.path || (pd.url || '').replace(/^https?:\/\/[^/]+/, '') || '',
          problem: pd.problem || '',
          position: pd.position || null,
          impressions: pd.impressions || 0,
          clicks: pd.clicks || 0,
          ctr: pd.ctr || null,
          projectedClicks: pd.projectedClicks || 0,
          keywords: (pd.keywords || []).slice(0, 15).map((kw) =>
            typeof kw === 'string'
              ? { query: kw }
              : {
                  query: kw.query || '',
                  position: kw.position || null,
                  impressions: kw.impressions || 0,
                  clicks: kw.clicks || 0,
                }
          ),
          steps: (pd.whatToDo || []).map((step, si) => ({
            index: si + 1,
            instruction: step,
            completed: false,
          })),
          currentTitle: pd.currentTitle || null,
          suggestedTitle: pd.suggestedTitle || null,
          currentDescription: pd.currentDescription || null,
          suggestedDescription: pd.suggestedDescription || null,
        })),
      },
      actions: (task.actions || []).map((a, i) => ({
        index: i + 1,
        instruction: typeof a === 'string' ? a : a.text || a.description || '',
      })),
      outcome: {
        whatDoneLooksLike: task.whatDoneLooksLike || '',
        projectedOutcome: task.projectedOutcome || '',
        expectedOutcome: task.expectedOutcome || '',
        reversibility: task.reversibility || '',
        requiresConfirmation: task.requiresConfirmation || false,
        projectedImpact: task.projectedImpact
          ? {
              metric: task.projectedImpact.metric || 'clicks',
              currentValue: task.projectedImpact.currentValue || null,
              projectedValue: task.projectedImpact.projectedValue || null,
              confidence: task.projectedImpact.confidence || null,
            }
          : null,
      },
    }));

    // Inject the context envelope into the page
    const contextScript = `<script type="application/json" id="__actionContext">${JSON.stringify(
      actionContexts.length === 1 ? actionContexts[0] : actionContexts
    )}<\/script>`;
    contractData.injections = contractData.injections || {};
    contractData.injections.beforeBody = (contractData.injections.beforeBody || '') + contextScript;

    return streamRenderCockpit(contractData, precomputed, {
      headers: {
        'Cache-Control': `private, max-age=${TTL.CACHE_SHORT}`,
        'X-Share-Scopes': share.scopes.join(','),
        'X-Share-Role': share.role,
      },
    });
  }

  return streamRenderCockpit(contractData, null, {
    headers: {
      'Cache-Control': `private, max-age=${TTL.CACHE_SHORT}`,
      'X-Share-Scopes': share.scopes.join(','),
      'X-Share-Role': share.role,
    },
  });
}

// ── Collaborator action handler ───────────────────────────────────────

/**
 * Handle POST /s/:token/actions/:actionId/done — mark action as done via share.
 * Only allowed for collaborator/contributor roles.
 */
export async function handleShareAction(request, env, tenant, ctx, token, actionId) {
  const share = await getShare(env, token);
  if (!share) {
    return new Response(JSON.stringify({ ok: false, error: 'Share not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (!roleAllows(share.role, 'mark_done')) {
    return new Response(JSON.stringify({ ok: false, error: 'Insufficient permissions' }), {
      status: 403,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  // Check that 'action' scope is included
  const hasActionScope = share.scopes.some((s) => s === 'action' || s.startsWith('action:'));
  if (!hasActionScope) {
    return new Response(
      JSON.stringify({ ok: false, error: 'Action scope not included in this share' }),
      {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }

  // Proxy the action completion to the owner's action handler
  // This writes progress to the owner's data, visible in their cockpit
  try {
    const { handleDashboardActions } = await import('../workers/admin-routes.mjs');
    const proxyUrl = new URL(request.url);
    proxyUrl.pathname = `/dashboard/actions/complete/${actionId}`;
    const proxyRequest = new Request(proxyUrl.toString(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env.ADMIN_TOKEN}`,
      },
    });
    const result = await handleDashboardActions(proxyRequest, env, ctx);
    return result;
  } catch (err) {
    console.error('[ShareCockpit] Action completion failed:', err);
    return new Response(JSON.stringify({ ok: false, error: 'Action update failed' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}

// ── Helper: Share banner (injected at top of scoped cockpit) ──────────

function buildShareBanner(share, brand) {
  const brandName = escapeHtml(brand.productName || PLATFORM_DEFAULTS.productName);
  const label = escapeHtml(share.label || '');
  const role = escapeHtml(share.role);
  const primaryColor = brand.primaryColor || PLATFORM_DEFAULTS.primaryColor;
  const expiresDate = new Date(share.expiresAt).toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const scopeLabels = share.scopes.map((s) => escapeHtml(s)).join(', ');

  // Contextual helper text based on role and scopes
  const isCollaborator =
    share.role === SHARE_ROLES.COLLABORATOR || share.role === SHARE_ROLES.CONTRIBUTOR;
  const hasActionScope = share.scopes.some((s) => s === 'action' || s.startsWith('action:'));
  let helperText = '';
  if (isCollaborator && hasActionScope) {
    helperText =
      '<div style="font-size:12px;color:var(--text-tertiary,#94a3b8);margin-top:4px;">You can view task details and mark tasks as completed. Proof validation is then handled in the owner cockpit.</div>';
  } else if (hasActionScope) {
    helperText =
      '<div style="font-size:12px;color:var(--text-tertiary,#94a3b8);margin-top:4px;">Review the task details below. Contact the owner to discuss next steps.</div>';
  }

  return `
<div id="share-banner" style="
  background: linear-gradient(135deg, var(--accent-bg, #f0f4ff), var(--surface-hover, #e8ecf4));
  border-bottom: 1px solid var(--border, #d1d5db);
  padding: 10px 20px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
  color: var(--text-secondary, #64748b);
  gap: 12px;
  flex-wrap: wrap;
">
  <div style="display:flex;align-items:center;gap:8px;">
    <span style="font-size:16px;">🔗</span>
    <span>Shared view${label ? `: <strong>${label}</strong>` : ''}</span>
    <span style="
      background: var(--primary, ${primaryColor});
      color: #fff;
      padding: 2px 8px;
      border-radius: 9999px;
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
    ">${role}</span>
  </div>
  <div style="display:flex;align-items:center;gap:12px;font-size:12px;">
    <span>Scopes: ${scopeLabels}</span>
    <span>Expires: ${escapeHtml(expiresDate)}</span>
  </div>
  ${helperText}
</div>`;
}

// ── Helper: CTA banner for share recipients ───────────────────────────

/**
 * Build the bottom CTA bar for share recipients.
 *
 * White-label enforcement:
 *   - brandedShares=true (Pro/Agency) → CTA shows owner's brand, links to owner's domain
 *   - brandedShares=false → CTA shows platform brand ("Powered by Visibility Engine")
 *   - The CTA always drives the recipient toward signup (PLG funnel)
 *
 * @param {object} share - Share record
 * @param {object} brand - Resolved brand object
 * @param {string} origin - Current request origin
 * @param {boolean} isBranded - Whether the owner has branded shares
 */
function buildShareCTA(share, brand, origin, isBranded) {
  const brandName = escapeHtml(brand.productName || PLATFORM_DEFAULTS.productName);
  const primaryColor = brand.primaryColor || PLATFORM_DEFAULTS.primaryColor;
  const hoverColor = brand.accentHoverColor || PLATFORM_DEFAULTS.accentHoverColor;
  // If branded, link to owner's site URL; otherwise link to platform signup
  const signupUrl = isBranded && brand.siteUrl ? `${brand.siteUrl}/my` : `${origin}/my`;
  const poweredByText = isBranded
    ? `Shared via <strong>${brandName}</strong>`
    : `Powered by <strong>${brandName}</strong> — Get your own SEO command center.`;

  return `
<div id="share-cta" style="
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  background: linear-gradient(135deg, #1e293b, #334155);
  color: #fff;
  padding: 14px 24px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  z-index: 9999;
  box-shadow: 0 -4px 16px rgba(0,0,0,0.15);
  flex-wrap: wrap;
">
  <div style="display:flex;align-items:center;gap:8px;">
    <span style="font-size:18px;">📊</span>
    <span style="font-size:14px;">
      ${poweredByText}
    </span>
  </div>
  <a href="${escapeHtml(signupUrl)}" style="
    background: ${primaryColor};
    color: #fff;
    padding: 8px 20px;
    border-radius: 8px;
    text-decoration: none;
    font-weight: 600;
    font-size: 14px;
    white-space: nowrap;
    transition: background 0.2s;
  " onmouseover="this.style.background='${hoverColor}'" onmouseout="this.style.background='${primaryColor}'"
     onclick="fetch('/api/share-cta', {method:'POST',body:JSON.stringify({token:'${share.token}'}),headers:{'Content-Type':'application/json'}}).catch(()=>{})">
    ${t('share.cta.startFree')}
  </a>
  <button onclick="this.parentElement.style.display='none'" style="
    background: none;
    border: none;
    color: #94a3b8;
    cursor: pointer;
    font-size: 18px;
    padding: 4px;
    line-height: 1;
  " aria-label="Dismiss">×</button>
</div>
<script>
document.addEventListener('DOMContentLoaded',function(){
  var cta=document.getElementById('share-cta');
  if(!cta)return;
  var startTime=Date.now();
  // Track engagement at progressive dwell thresholds (PQL scoring)
  var thresholds=[30,60,120,300];
  thresholds.forEach(function(sec){
    setTimeout(function(){
      var dwell=Math.floor((Date.now()-startTime)/1000);
      fetch('/api/share-cta',{method:'POST',body:JSON.stringify({token:'${share.token}',event:'engaged',dwellSeconds:dwell}),headers:{'Content-Type':'application/json'}}).catch(function(){});
    },sec*1000);
  });
});
</script>`;
}

// ── Helper: Deep-link script for shares ───────────────────────────────

/**
 * Build a script that auto-navigates to the correct view/section on load.
 *
 * Supports three deep-link formats:
 *   1. Query params: /s/{token}?view=action&section=task-1
 *   2. URL hash:     /s/{token}#action:task-1  (client-side only)
 *   3. Scope-based:  If share has only one scope, auto-switch to that view
 *
 * This ensures the freelancer/client lands directly on the relevant action
 * or data view, rather than always seeing the first tab.
 */
function buildDeepLinkScript(scopes, deepLinkView, deepLinkSection, token) {
  // Determine initial view: explicit deep-link > single-scope default > first scope
  const scopeViews = scopes
    .map((s) => (s.includes(':') ? s.split(':')[0] : s))
    .filter((s) => s !== 'report');
  const defaultView =
    deepLinkView || (scopeViews.length === 1 ? scopeViews[0] : scopeViews[0] || 'pulse');
  const defaultSection = deepLinkSection || '';

  return `
<script>
document.addEventListener('DOMContentLoaded',function(){
  // Deep-link: switch to the target view
  var targetView = '${escapeHtml(defaultView)}';
  var targetSection = '${escapeHtml(defaultSection)}';

  // Also check URL hash for client-side deep-linking: #action:task-1
  var hash = window.location.hash.replace('#','');
  if (hash) {
    var parts = hash.split(':');
    targetView = parts[0] || targetView;
    targetSection = parts[1] || targetSection;
  }

  // Wait for navigation module to be ready
  var maxWait = 20;
  var interval = setInterval(function(){
    maxWait--;
    if (window.switchView || maxWait <= 0) {
      clearInterval(interval);
      if (window.switchView && targetView) {
        window.switchView(targetView, targetSection || undefined);
      }
    }
  }, 100);

  // Listen for hash changes (e.g., user shares link with different hash)
  window.addEventListener('hashchange', function() {
    var h = window.location.hash.replace('#','');
    if (h && window.switchView) {
      var p = h.split(':');
      window.switchView(p[0], p[1] || undefined);
    }
  });
});
</script>`;
}

// ── Helper: Resolve brand name (backward compat) ──────────────────────

function shareBrandName(share, tenant) {
  if (share.brand?.productName) {
    return share.brand.productName;
  }
  if (tenant?.getBranding) {
    const b = tenant.getBranding();
    if (b?.productName) {
      return b.productName;
    }
  }
  return PLATFORM_DEFAULTS.productName;
}

// ── Helper: Mask email for privacy (show first 2 chars + domain) ──────

function maskEmail(email) {
  if (!email || !email.includes('@')) {
    return 'someone';
  }
  const [local, domain] = email.split('@');
  const masked = local.slice(0, 2) + '***';
  return `${masked}@${domain}`;
}

// ── Helper: Error page for expired/invalid shares ─────────────────────

function renderShareError(title, message, tenant) {
  const brand = tenant?.getBrand?.() || PLATFORM_DEFAULTS;
  const brandName = brand.productName || PLATFORM_DEFAULTS.productName;
  const primaryColor = brand.primaryColor || PLATFORM_DEFAULTS.primaryColor;
  const hoverColor = brand.accentHoverColor || PLATFORM_DEFAULTS.accentHoverColor;
  return new Response(
    `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)} — ${escapeHtml(brandName)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
           display: flex; align-items: center; justify-content: center;
           min-height: 100vh; margin: 0; background: #f8fafc; color: #334155; }
    .card { text-align: center; max-width: 440px; padding: 48px 32px;
            background: #fff; border-radius: 16px; box-shadow: 0 4px 24px rgba(0,0,0,0.08); }
    h1 { font-size: 24px; margin: 0 0 12px; color: #1e293b; }
    p { font-size: 15px; line-height: 1.6; margin: 0 0 24px; color: #64748b; }
    a { display: inline-block; background: ${primaryColor}; color: #fff; padding: 10px 24px;
        border-radius: 8px; text-decoration: none; font-weight: 600; font-size: 14px; }
    a:hover { background: ${hoverColor}; }
  </style>
</head>
<body>
  <div class="card">
    <div style="font-size:48px;margin-bottom:16px;">🔗</div>
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(message)}</p>
    <a href="/my">${t('share.cta.getOwnDashboard')}</a>
  </div>
</body>
</html>`,
    {
      status: 410,
      headers: { 'Content-Type': 'text/html;charset=utf-8', 'Cache-Control': 'no-store' },
    }
  );
}
