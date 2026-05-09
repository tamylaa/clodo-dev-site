/**
 * User Settings - pure render layer (large server-side settings page template).
 *
 * Extracted from src/workers/user-settings.mjs during P3c refactor.
 * Exports: buildSettingsPage (the DOCTYPE template composer).
 * Private helpers: _buildTimezoneOptions, formatStatusLabel, formatTimestampLabel.
 *
 * NOTE (boundary cleanup backlog): this file currently imports from ../../tenancy/*-service.mjs
 * and ../../config/auth-identity.mjs / ../../config/communications.mjs for section summaries.
 * During P4, consider hoisting those summary calls into the handler and passing the computed
 * summaries as props so this file becomes strictly pure render (no tenancy/config side imports).
 *
 * @module render/settings/entry
 */

import { escapeHtml } from '../../utils/sanitize.mjs';
import { resolveBrand } from '@internal/cloudflare-wl-platform/brand';
import { APP_BRAND_DEFAULTS as PLATFORM_DEFAULTS } from '../../config/app-brand.mjs';
import { buildNavLinks } from '../../config/page-nav.mjs';
import { getDeployMode } from '@internal/cloudflare-wl-platform/tenancy';
import { renderBrandingSection } from './branding-entry.mjs';
import { renderDomainControlSection } from './domain-control-entry.mjs';
import { renderAuthIdentitySection } from './auth-entry.mjs';
import { renderCommunicationsSection } from './communications-entry.mjs';
import { renderSettingsClientScript } from '../../assets/user-settings-client-script.mjs';
import { renderOutboundCard } from './outbound-card-entry.mjs';
import {
  canManageInstanceBranding,
  getPersonalBranding,
  getPreferredBrandingScope,
} from './user-settings-helpers.mjs';
import { resolveDomainControl } from '@internal/cloudflare-wl-platform/domain';
import {
  CROSS_TENANT_LEARNING_MODE_VALUES,
  DATA_ISOLATION_MODE_VALUES,
  TENANT_HIERARCHY_ROLE_VALUES,
  resolveTenantIsolation,
} from '../../config/tenant-isolation.mjs';
import { resolveAuthIdentity } from '../../config/auth-identity.mjs';
import { resolveCommunications } from '../../config/communications.mjs';
import {
  buildDomainControlConfigLayers,
  buildDomainControlSummary,
  resolveDomainControlFromConfig,
} from '../../tenancy/domain-control-service.mjs';
import { buildTenantIsolationSummary } from '../../tenancy/tenant-isolation-service.mjs';
import { buildAuthIdentitySummary } from '../../tenancy/auth-identity-service.mjs';
import { buildCommunicationsSummary } from '../../tenancy/communications-service.mjs';
function formatStatusLabel(value, fallback = 'Unconfigured') {
  const normalized = String(value || fallback)
    .replace(/_/g, ' ')
    .trim();
  if (!normalized) {
    return fallback;
  }
  return normalized.replace(/\b\w/g, (char) => char.toUpperCase());
}

function formatTimestampLabel(value) {
  if (!value) {
    return 'Unknown time';
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return String(value);
  }

  return parsed
    .toISOString()
    .replace('T', ' ')
    .replace(/\.\d{3}Z$/, ' UTC');
}

function _buildTimezoneOptions(selected) {
  const zones = [
    'UTC',
    'America/New_York',
    'America/Chicago',
    'America/Denver',
    'America/Los_Angeles',
    'America/Toronto',
    'America/Vancouver',
    'America/Sao_Paulo',
    'America/Mexico_City',
    'Europe/London',
    'Europe/Paris',
    'Europe/Berlin',
    'Europe/Moscow',
    'Europe/Istanbul',
    'Asia/Kolkata',
    'Asia/Dubai',
    'Asia/Singapore',
    'Asia/Tokyo',
    'Asia/Shanghai',
    'Asia/Seoul',
    'Asia/Jakarta',
    'Asia/Bangkok',
    'Asia/Karachi',
    'Asia/Dhaka',
    'Australia/Sydney',
    'Australia/Melbourne',
    'Pacific/Auckland',
    'Africa/Lagos',
    'Africa/Cairo',
    'Africa/Johannesburg',
  ];
  return zones
    .map((tz) => {
      const sel = tz === selected ? ' selected' : '';
      const label = tz.replace(/_/g, ' ').replace('/', ' / ');
      return `<option value="${tz}"${sel}>${label}</option>`;
    })
    .join('');
}

// Settings Page Template

export function buildSettingsPage(
  workerUrl,
  siteUrl,
  siteDomain,
  userEmail,
  settings,
  brand = PLATFORM_DEFAULTS,
  options = {}
) {
  const personalBranding =
    options.personalBranding || settings?.personalization?.branding || settings?.branding || {};
  const instanceBranding = options.instanceBranding || {};
  const instanceDomainControl = resolveDomainControl(options.instanceDomainControl || {});
  const instanceTenantIsolation = resolveTenantIsolation(options.instanceTenantIsolation || {});
  const instanceAuthIdentity = resolveAuthIdentity(options.instanceAuthIdentity || {});
  const instanceCommunications = resolveCommunications(
    options.instanceCommunications || {},
    instanceBranding || brand || {}
  );
  const tenantIsolationModel = buildTenantIsolationSummary(instanceTenantIsolation);
  const authIdentityModel = buildAuthIdentitySummary(instanceAuthIdentity);
  const communicationsModel = buildCommunicationsSummary(
    instanceCommunications,
    instanceBranding || brand || {}
  );
  const canManageInstanceBranding = Boolean(options.canManageInstanceBranding);
  const activeBrandScope =
    options.activeBrandScope === 'instance' && canManageInstanceBranding ? 'instance' : 'personal';
  const displayedBranding = activeBrandScope === 'instance' ? instanceBranding : personalBranding;
  const displayedBrandingCount = Object.keys(displayedBranding || {}).length;
  const deployMode = options.deployMode || 'dedicated';
  const currentHost = options.currentHost || '';
  const domainControlModel = buildDomainControlSummary(instanceDomainControl, {
    APP_URL: workerUrl,
  });
  const domainControlState = domainControlModel.domainControl;
  const domainControlSummary =
    domainControlState.appHostname || currentHost || 'Not configured yet';
  const helpCenterSummary =
    domainControlState.helpCenterUrl ||
    domainControlState.docsUrl ||
    brand.docsUrl ||
    'Not configured yet';
  const domainControlReady =
    domainControlModel.readiness.domainReady && domainControlModel.readiness.sslReady;
  const dnsPreviewRecords = [
    ...domainControlModel.dnsRecords,
    ...domainControlModel.emailDnsRecords,
  ]
    .slice(0, 6)
    .map(
      (record) =>
        `<div style="padding:0.55rem 0.65rem;border:1px solid var(--border);border-radius:8px;background:var(--bg);font-size:0.75rem;line-height:1.45;"><strong>${escapeHtml(record.type)} ${escapeHtml(record.host)}</strong><div style="color:var(--text-muted);word-break:break-all;">${escapeHtml(record.target)}</div><div style="margin-top:0.25rem;color:var(--text-muted);">${escapeHtml(record.purpose)}</div></div>`
    )
    .join('');
  const nextStepItems = domainControlModel.nextSteps
    .map((step) => `<li>${escapeHtml(step)}</li>`)
    .join('');
  const vendorLeakNotice = domainControlModel.vendorLeaks.length
    ? `<div class="data-note" style="margin-top:0.75rem;border-left:3px solid var(--warning);"><strong>Vendor-host leakage still detected:</strong> ${domainControlModel.vendorLeaks.map((item) => escapeHtml(item.field)).join(', ')}.</div>`
    : '';
  const instanceOwnerEmails = Array.isArray(options.instanceOwnerEmails)
    ? options.instanceOwnerEmails
    : [];
  const brandingStateJson = JSON.stringify({
    instance: instanceBranding,
    personal: personalBranding,
  }).replace(/</g, '\\u003c');
  const ownerSummary = instanceOwnerEmails.length
    ? instanceOwnerEmails.map((email) => escapeHtml(email)).join(', ')
    : 'Not configured yet';
  const tenantSiteId = String(options.tenantSiteId || '');
  const outboundSummary = options.outboundSummary || {};
  const tenantIsolationStrict =
    tenantIsolationModel.privacy.strictIsolation && !tenantIsolationModel.learning.enabled;
  const tenantIsolationRiskNotice = tenantIsolationModel.riskFlags.length
    ? `<div class="data-note" style="margin-top:0.75rem;border-left:3px solid var(--warning);"><strong>Isolation warning:</strong> ${tenantIsolationModel.riskFlags.map((item) => escapeHtml(item)).join(' ')}</div>`
    : '';
  const tenantSubtenantList = instanceTenantIsolation.subtenantIds.join(', ');
  const authIdentityCustomRolesJson = JSON.stringify(
    authIdentityModel.accessControl.customRoles || [],
    null,
    2
  );
  const authIdentityCustomPermissionsText = (
    authIdentityModel.accessControl.customPermissions || []
  ).join(', ');
  const authIdentityRiskNotice = authIdentityModel.riskFlags.length
    ? `<div class="data-note" style="margin-top:0.75rem;border-left:3px solid var(--warning);"><strong>Auth warning:</strong> ${authIdentityModel.riskFlags.map((item) => escapeHtml(item)).join(' ')}</div>`
    : '';
  const authNextStepItems = authIdentityModel.nextSteps
    .map((step) => `<li>${escapeHtml(step)}</li>`)
    .join('');
  const communicationsRiskNotice = communicationsModel.riskFlags.length
    ? `<div class="data-note" style="margin-top:0.75rem;border-left:3px solid var(--warning);"><strong>Communications warning:</strong> ${communicationsModel.riskFlags.map((item) => escapeHtml(item)).join(' ')}</div>`
    : '';
  const communicationsNextStepItems = communicationsModel.nextSteps
    .map((step) => `<li>${escapeHtml(step)}</li>`)
    .join('');
  const configHistory = Array.isArray(options.configHistory) ? options.configHistory : [];
  const configHistoryItems = configHistory.length
    ? configHistory
      .map((entry) => {
        const changedPaths = Array.isArray(entry?.changedPaths) ? entry.changedPaths : [];
        const visiblePaths = changedPaths.slice(0, 6);
        const changeChips = visiblePaths
          .map(
            (path) =>
              `<span style="display:inline-flex;align-items:center;padding:0.2rem 0.5rem;border-radius:999px;background:var(--bg);border:1px solid var(--border);font-size:0.72rem;">${escapeHtml(path)}</span>`
          )
          .join('');
        const overflowChip =
          changedPaths.length > visiblePaths.length
            ? `<span style="display:inline-flex;align-items:center;padding:0.2rem 0.5rem;border-radius:999px;background:var(--bg);border:1px solid var(--border);font-size:0.72rem;">+${changedPaths.length - visiblePaths.length} more</span>`
            : '';
        const validationSummary = entry?.validation?.errorCount
          ? `<div style="margin-top:0.35rem;font-size:0.75rem;color:var(--danger);">${escapeHtml(String(entry.validation.errorCount))} validation error(s) were recorded on this save.</div>`
          : entry?.validation?.warningCount
            ? `<div style="margin-top:0.35rem;font-size:0.75rem;color:var(--warning);">${escapeHtml(String(entry.validation.warningCount))} warning(s) were recorded on this save.</div>`
            : '';
        const changeSummary =
          changeChips || overflowChip
            ? `${changeChips}${overflowChip}`
            : '<span style="font-size:0.75rem;color:var(--text-muted);">Full snapshot change recorded.</span>';
        const rollbackButton =
          canManageInstanceBranding && entry?.revisionId && entry?.canRollback
            ? `<button class="btn btn-outline" type="button" data-rollback-revision="${escapeHtml(String(entry.revisionId))}" onclick='rollbackConfigRevision(${JSON.stringify(String(entry.revisionId || ''))})'>Restore previous state</button>`
            : '';
        return `<div style="display:flex;justify-content:space-between;gap:0.85rem;align-items:flex-start;padding:0.9rem;border:1px solid var(--border);border-radius:10px;background:var(--bg);flex-wrap:wrap;">
          <div style="flex:1;min-width:240px;">
            <div style="font-size:0.85rem;font-weight:600;color:var(--text);">${escapeHtml(formatTimestampLabel(entry?.timestamp))}</div>
            <div style="font-size:0.76rem;color:var(--text-muted);margin-top:0.25rem;">By ${escapeHtml(entry?.actor || 'system')} &middot; ${escapeHtml(formatStatusLabel(entry?.scope, 'Tenant config'))}${entry?.reason ? ` &middot; ${escapeHtml(entry.reason)}` : ''}</div>
            <div style="display:flex;gap:0.35rem;flex-wrap:wrap;margin-top:0.55rem;">${changeSummary}</div>
            ${validationSummary}
          </div>
          ${rollbackButton}
        </div>`;
      })
      .join('')
    : '<div class="data-note">No recent deployment-level branding or domain-control changes have been recorded yet.</div>';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Settings - ${escapeHtml(siteDomain)} - ${escapeHtml(brand.productName)}</title>
  <script>try{if(localStorage.getItem('cockpit-theme')!=='dark'){document.documentElement.setAttribute('data-theme','light');}}catch(e){}</script>
  <style>
    :root { --bg: #0c0f17; --bg-card: #151923; --bg-hover: #1c2233; --border: #262d3d; --text: #e8ecf4; --text-muted: #94a3b8; --accent: #3b82f6; --success: #10b981; --warning: #f59e0b; --danger: #ef4444; }
    [data-theme="light"] { --bg: #f8f9fb; --bg-card: #ffffff; --bg-hover: #f1f5f9; --border: #e2e8f0; --text: #1e293b; --text-muted: #64748b; }
    * { margin:0; padding:0; box-sizing:border-box; }
    body { font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif; background:var(--bg); color:var(--text); min-height:100vh; }
    .topbar { background:var(--bg-card); border-bottom:1px solid var(--border); padding:0.75rem 1.5rem; display:flex; align-items:center; justify-content:space-between; position:sticky; top:0; z-index:100; }
    .topbar-left { display:flex; align-items:center; gap:0.75rem; }
    .topbar-left a { color:var(--text-muted); text-decoration:none; font-size:0.9rem; display:flex; align-items:center; gap:0.4rem; transition:color 0.2s; }
    .topbar-left a:hover { color:var(--text); }
    .topbar-title { font-size:1.1rem; font-weight:700; color:var(--text); }
    .topbar-right { display:flex; align-items:center; gap:0.8rem; min-width:0; flex-wrap:wrap; justify-content:flex-end; }
    .topbar-right a { min-width:0; }
    .topbar-user { font-size:0.85rem; color:var(--text-muted); overflow-wrap:anywhere; }
    .container { max-width:800px; margin:0 auto; padding:2rem 1.5rem; }
    h2 { font-size:1.25rem; margin-bottom:1.5rem; color:var(--text); display:flex; align-items:center; gap:0.5rem; }
    .section { background:var(--bg-card); border:1px solid var(--border); border-radius:12px; padding:1.5rem; margin-bottom:1.5rem; }
    .section-header { display:flex; align-items:center; justify-content:space-between; margin-bottom:1rem; }
    .section-title { font-size:1rem; font-weight:600; display:flex; align-items:center; gap:0.5rem; }
    .badge { display:inline-flex; align-items:center; padding:0.2rem 0.6rem; border-radius:99px; font-size:0.7rem; font-weight:600; }
    .badge.on { background:#064e3b; color:#6ee7b7; }
    .badge.off { background:#451a03; color:#fbbf24; }
    .source-desc { font-size:0.85rem; color:var(--text-muted); margin-bottom:1rem; line-height:1.5; }
    .source-impact { font-size:0.8rem; padding:0.75rem; background:rgba(59,130,246,0.1); border:1px solid rgba(59,130,246,0.2); border-radius:8px; margin-bottom:1rem; }
    .source-impact strong { color:var(--accent); }
    .field-group { margin-bottom:1rem; }
    .field-group label { display:block; font-size:0.85rem; font-weight:500; margin-bottom:0.4rem; color:var(--text); }
    .field-group input, .field-group select { width:100%; padding:0.6rem 0.75rem; background:var(--bg); border:1px solid var(--border); border-radius:8px; color:var(--text); font-size:0.9rem; outline:none; transition:border 0.2s; }
    .field-group input:focus, .field-group select:focus { border-color:var(--accent); }
    .field-group .hint { font-size:0.75rem; color:var(--text-muted); margin-top:0.3rem; }
    .actions { display:flex; gap:0.75rem; margin-top:1rem; }
    .btn { padding:0.6rem 1.25rem; border-radius:8px; font-size:0.85rem; font-weight:600; cursor:pointer; transition:all 0.2s; border:none; display:inline-flex; align-items:center; gap:0.4rem; }
    .btn-primary { background:var(--accent); color:#fff; }
    .btn-primary:hover { background:#2563eb; }
    .btn-outline { background:transparent; color:var(--text-muted); border:1px solid var(--border); }
    .btn-outline:hover { border-color:var(--text-muted); color:var(--text); }
    .btn-danger { background:transparent; color:var(--danger); border:1px solid rgba(239,68,68,0.3); }
    .btn-danger:hover { background:rgba(239,68,68,0.1); }
    .toast { position:fixed; bottom:2rem; right:2rem; background:var(--success); color:#fff; padding:0.75rem 1.25rem; border-radius:10px; font-size:0.9rem; font-weight:500; opacity:0; transform:translateY(10px); transition:all 0.3s; z-index:999; pointer-events:none; }
    .toast.show { opacity:1; transform:translateY(0); }
    .overview-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(200px,1fr)); gap:1rem; margin-bottom:1.5rem; }
    .overview-card { background:var(--bg); border:1px solid var(--border); border-radius:10px; padding:1rem; text-align:center; }
    .overview-card .icon { font-size:1.5rem; margin-bottom:0.35rem; }
    .overview-card .label { font-size:0.8rem; color:var(--text-muted); margin-bottom:0.2rem; }
    .overview-card .status { font-size:0.85rem; font-weight:600; }
    .overview-card .status.on { color:var(--success); }
    .overview-card .status.off { color:var(--warning); }
    .data-note { font-size:0.8rem; color:var(--text-muted); padding:1rem; background:var(--bg); border-radius:8px; line-height:1.6; border-left:3px solid var(--accent); }
    .scope-grid { display:grid; grid-template-columns:repeat(auto-fit,minmax(220px,1fr)); gap:0.75rem; margin:0.75rem 0 1rem; }
    .scope-card { border:1px solid var(--border); border-radius:10px; padding:0.85rem; background:var(--bg); }
    .scope-card strong { display:block; margin-bottom:0.35rem; color:var(--text); }
    .scope-card .meta { font-size:0.75rem; color:var(--text-muted); line-height:1.5; }
    .settings-quick-nav { position:sticky; top:64px; z-index:20; display:flex; flex-wrap:wrap; gap:0.5rem; padding:0.75rem; margin-bottom:1rem; background:var(--bg-card); border:1px solid var(--border); border-radius:12px; }
    .settings-quick-nav a { text-decoration:none; color:var(--text-muted); border:1px solid var(--border); background:var(--bg); padding:0.35rem 0.65rem; border-radius:999px; font-size:0.78rem; font-weight:600; }
    .settings-quick-nav a:hover { color:var(--text); border-color:var(--accent); }
    .settings-group { margin-bottom:1.25rem; }
    .settings-group-header { margin:0 0 0.9rem; }
    .settings-group-title { font-size:0.95rem; font-weight:700; color:var(--text); letter-spacing:0.02em; text-transform:uppercase; }
    .settings-group-help { margin-top:0.25rem; font-size:0.8rem; color:var(--text-muted); }
    .stack { display:grid; gap:1rem; }
    details.settings-fold { background:var(--bg-card); border:1px solid var(--border); border-radius:12px; margin-bottom:1rem; }
    details.settings-fold > summary { list-style:none; cursor:pointer; padding:0.85rem 1rem; font-size:0.86rem; font-weight:700; color:var(--text); border-bottom:1px solid transparent; }
    details.settings-fold[open] > summary { border-bottom-color:var(--border); }
    details.settings-fold > summary::-webkit-details-marker { display:none; }
    details.settings-fold .fold-body { padding:1rem 1rem 0.25rem; }
    .source-connector { border:1px solid var(--border); border-radius:12px; margin-bottom:0.5rem; overflow:hidden; background:var(--bg-card); }
    .source-connector > summary { list-style:none; cursor:pointer; padding:0.75rem 1rem; display:flex; align-items:center; gap:0.75rem; }
    .source-connector > summary::-webkit-details-marker { display:none; }
    .source-connector[open] > summary { border-bottom:1px solid var(--border); }
    .source-connector .connector-body { padding:1.25rem 1rem 1rem; }
    .connector-name { font-size:0.88rem; font-weight:600; color:var(--text); flex:0 0 auto; }
    .connector-tagline { font-size:0.78rem; color:var(--text-muted); flex:1; min-width:0; }
    .connector-group-label { font-size:0.7rem; font-weight:700; letter-spacing:0.08em; text-transform:uppercase; color:var(--text-muted); margin:1.25rem 0 0.5rem 0.1rem; }
    .subsection-label { font-size:0.7rem; font-weight:700; letter-spacing:0.08em; text-transform:uppercase; color:var(--text-muted); margin:1.75rem 0 0.6rem 0.1rem; }
    @media(max-width:640px) {
      .topbar { padding:0.65rem 0.9rem; flex-direction:column; align-items:flex-start; gap:0.5rem; }
      .topbar-left { width:100%; justify-content:flex-start; }
      .topbar-right { width:100%; justify-content:flex-start; gap:0.5rem; }
      .topbar-user { font-size:0.78rem; }
      .container { padding:1rem; }
      .overview-grid { grid-template-columns:1fr 1fr; }
    }
  </style>
</head>
<body>
  <div class="topbar">
    <div class="topbar-left">
      <a href="${workerUrl}/my${siteUrl ? '?site=' + encodeURIComponent(siteUrl) : ''}">&#x2190; Back to Cockpit</a>
      <span style="color:#334155">|</span>
      <span class="topbar-title">Settings</span>
    </div>
    <div class="topbar-right">
      ${buildNavLinks({ workerUrl, activePath: '/my/settings', authenticated: true, items: ['shares', 'billing', 'refer'] }).join('\n      ')}
      <span class="topbar-user">Account: ${escapeHtml(userEmail)}</span>
    </div>
  </div>

  <div class="container">
    <nav class="settings-quick-nav" aria-label="Settings sections">
      <a href="#data-sources">Data Sources</a>
      <a href="#preferences">Preferences</a>
      <a href="#outbound-section">Outbound</a>
      <a href="#brand-delivery">Instance Settings</a>
      <a href="#support-dev">Help</a>
    </nav>

    <section class="settings-group" id="core-setup">

    <!-- ── Data Sources ─────────────────────────────────────────── -->
    <div class="subsection-label" id="data-sources">Data Sources</div>

    <!-- GSC: connected — shown open, anchors the page with existing value -->
    <div class="section">
      <div class="section-header">
        <span class="section-title">Google Search Console</span>
        <span class="badge on">&#10003; Connected</span>
      </div>
      <div style="display:flex; gap:1.25rem; flex-wrap:wrap; margin-bottom:1rem;">
        <div style="flex:1; min-width:130px;">
          <div style="font-size:0.78rem; color:var(--text-muted); margin-bottom:0.2rem;">Site</div>
          <div style="font-size:0.9rem; font-weight:500;">${escapeHtml(siteDomain)}</div>
        </div>
        <div style="flex:1; min-width:130px;">
          <div style="font-size:0.78rem; color:var(--text-muted); margin-bottom:0.2rem;">Account</div>
          <div style="font-size:0.9rem; font-weight:500;">${escapeHtml(userEmail)}</div>
        </div>
      </div>
      <div class="source-impact">
        <strong>Unlocks:</strong> Pulse KPIs, keyword trends, position tracking, top queries &amp; pages, device &amp; geo breakdown.
      </div>
      <div class="actions">
        <a href="${workerUrl}/my${siteUrl ? '?site=' + encodeURIComponent(siteUrl) : ''}" class="btn btn-outline">View Cockpit</a>
        <button class="btn btn-danger" onclick="if(confirm('Disconnect your Google account?')) { fetch('${workerUrl}/api/oauth/google/disconnect',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({provider:'gsc'})}).then(()=>window.location.href='${workerUrl}/my') }">Disconnect</button>
      </div>
    </div>

    <!-- Recommended add-ons: collapsed until clicked — one-line value prop visible at a glance -->
    <div class="connector-group-label">Recommended add-ons</div>

    <details class="source-connector" ${settings.cloudflareToken ? 'open' : ''}>
      <summary>
        <span class="badge ${settings.cloudflareToken ? 'on' : 'off'}" style="flex:0 0 auto;min-width:22px;text-align:center;">${settings.cloudflareToken ? '&#10003;' : '+'}</span>
        <span class="connector-name">Cloudflare Analytics</span>
        <span class="connector-tagline">Direct visitors, cache rate &amp; richer geo data</span>
      </summary>
      <div class="connector-body">
        <div class="source-impact" style="margin-bottom:1rem;"><strong>Unlocks:</strong> Direct Visitors KPI, page view counts, cache hit rate, Cloudflare-sourced geo breakdown.</div>
        <div class="field-group">
          <label>API Token</label>
          <input type="password" id="cf-token" placeholder="Your Cloudflare API token" value="${escapeHtml(settings.cloudflareToken || '')}" />
          <div class="hint">Create a token with <em>Analytics Read</em> permission at <a href="https://dash.cloudflare.com/profile/api-tokens" target="_blank" style="color:var(--accent)">dash.cloudflare.com</a></div>
        </div>
        <div class="field-group">
          <label>Zone ID</label>
          <input type="text" id="cf-zone" placeholder="Your Cloudflare Zone ID" value="${escapeHtml(settings.cloudflareZoneId || '')}" />
          <div class="hint">Found on your domain's Overview page in Cloudflare Dashboard</div>
        </div>
      </div>
    </details>

    <details class="source-connector" ${settings.ga4PropertyId ? 'open' : ''}>
      <summary>
        <span class="badge ${settings.ga4PropertyId ? 'on' : 'off'}" style="flex:0 0 auto;min-width:22px;text-align:center;">${settings.ga4PropertyId ? '&#10003;' : '+'}</span>
        <span class="connector-name">GA4 / Firebase</span>
        <span class="connector-tagline">Sessions, bounce rate &amp; AI-agent referral traffic</span>
      </summary>
      <div class="connector-body">
        <div class="source-impact" style="margin-bottom:1rem;"><strong>Unlocks:</strong> Session &amp; engagement KPIs, traffic source breakdown (organic / AI / social / direct), event tracking.</div>
        <div class="field-group">
          <label>GA4 Property ID</label>
          <input type="text" id="ga4-property" placeholder="properties/123456789" value="${escapeHtml(settings.ga4PropertyId || '')}" />
          <div class="hint">Found in GA4 &rarr; Admin &rarr; Property Details. Format: <code>properties/123456789</code></div>
        </div>
        <div class="data-note" style="margin-top:0.5rem;">Uses the same Google OAuth token as Search Console — no extra login needed.</div>
      </div>
    </details>

    <details class="source-connector" ${settings.pageSpeedApiKey ? 'open' : ''}>
      <summary>
        <span class="badge ${settings.pageSpeedApiKey ? 'on' : 'off'}" style="flex:0 0 auto;min-width:22px;text-align:center;">${settings.pageSpeedApiKey ? '&#10003;' : '+'}</span>
        <span class="connector-name">PageSpeed Insights</span>
        <span class="connector-tagline">Core Web Vitals — LCP, FID, CLS scores</span>
      </summary>
      <div class="connector-body">
        <div class="source-impact" style="margin-bottom:1rem;"><strong>Unlocks:</strong> Health Score (CWV), Speed Score KPI, PageSpeed history, Core Web Vitals card in Explore.</div>
        <div class="field-group">
          <label>PageSpeed API Key</label>
          <input type="text" id="psi-key" placeholder="AIzaSy..." value="${escapeHtml(settings.pageSpeedApiKey || '')}" />
          <div class="hint">Free key from <a href="https://developers.google.com/speed/docs/insights/v5/get-started" target="_blank" style="color:var(--accent)">Google Developers Console</a></div>
        </div>
      </div>
    </details>

    <details class="source-connector" ${settings.aiApiKey ? 'open' : ''}>
      <summary>
        <span class="badge ${settings.aiApiKey ? 'on' : 'off'}" style="flex:0 0 auto;min-width:22px;text-align:center;">${settings.aiApiKey ? '&#10003;' : '+'}</span>
        <span class="connector-name">AI Engine</span>
        <span class="connector-tagline">Chat, content rewrites &amp; SEO forecasts</span>
      </summary>
      <div class="connector-body">
        <div class="source-impact" style="margin-bottom:1rem;"><strong>Unlocks:</strong> AI tab (chat, rewrites, forecasts), AI-generated recommendations in Action tab, predictive insights in Pulse.</div>
        <div class="data-note" style="margin-bottom:1rem;">Leave blank to use the platform's built-in AI engine automatically when available.</div>
        <div class="field-group">
          <label>AI API Key <span style="font-weight:400;color:var(--text-muted);">(OpenAI-compatible, optional)</span></label>
          <input type="password" id="ai-key" placeholder="sk-..." value="${escapeHtml(settings.aiApiKey || '')}" />
        </div>
      </div>
    </details>

    <!-- More connectors: niche / platform-specific — behind one extra fold -->
    <details class="settings-fold" style="margin-top:0.25rem;">
      <summary>More connectors &mdash; Bing, Vercel, Netlify, Shopify</summary>
      <div class="fold-body">

        <details class="source-connector" ${settings.bingApiKey ? 'open' : ''}>
          <summary>
            <span class="badge ${settings.bingApiKey ? 'on' : 'off'}" style="flex:0 0 auto;min-width:22px;text-align:center;">${settings.bingApiKey ? '&#10003;' : '+'}</span>
            <span class="connector-name">Bing Webmaster Tools</span>
            <span class="connector-tagline">Bing keyword data merged with Google results</span>
          </summary>
          <div class="connector-body">
            <div class="field-group">
              <label>Bing API Key</label>
              <input type="password" id="bing-key" placeholder="Your Bing Webmaster API key" value="${escapeHtml(settings.bingApiKey || '')}" />
              <div class="hint">Get your key from <a href="https://www.bing.com/webmasters" target="_blank" style="color:var(--accent)">Bing Webmaster Tools</a> &rarr; API Access</div>
            </div>
          </div>
        </details>

        <details class="source-connector" ${settings.vercelToken && settings.vercelProjectId ? 'open' : ''}>
          <summary>
            <span class="badge ${settings.vercelToken && settings.vercelProjectId ? 'on' : 'off'}" style="flex:0 0 auto;min-width:22px;text-align:center;">${settings.vercelToken && settings.vercelProjectId ? '&#10003;' : '+'}</span>
            <span class="connector-name">Vercel Analytics</span>
            <span class="connector-tagline">Edge visitor counts &amp; AI-agent traffic detection</span>
          </summary>
          <div class="connector-body">
            <div class="field-group">
              <label>API Token</label>
              <input type="password" id="vercel-token" placeholder="Your Vercel API token" value="${escapeHtml(settings.vercelToken || '')}" />
              <div class="hint">Create at <a href="https://vercel.com/account/tokens" target="_blank" style="color:var(--accent)">vercel.com &rarr; Settings &rarr; Tokens</a></div>
            </div>
            <div class="field-group">
              <label>Project ID</label>
              <input type="text" id="vercel-project" placeholder="prj_..." value="${escapeHtml(settings.vercelProjectId || '')}" />
              <div class="hint">Found in your Vercel project settings page</div>
            </div>
            <div class="field-group">
              <label>Team ID <span style="font-weight:400;color:var(--text-muted);">(optional)</span></label>
              <input type="text" id="vercel-team" placeholder="team_..." value="${escapeHtml(settings.vercelTeamId || '')}" />
              <div class="hint">Only needed for team-owned projects</div>
            </div>
          </div>
        </details>

        <details class="source-connector" ${settings.netlifyToken && settings.netlifySiteId ? 'open' : ''}>
          <summary>
            <span class="badge ${settings.netlifyToken && settings.netlifySiteId ? 'on' : 'off'}" style="flex:0 0 auto;min-width:22px;text-align:center;">${settings.netlifyToken && settings.netlifySiteId ? '&#10003;' : '+'}</span>
            <span class="connector-name">Netlify Analytics</span>
            <span class="connector-tagline">Server-side requests, 404s &amp; bot traffic</span>
          </summary>
          <div class="connector-body">
            <div class="field-group">
              <label>Personal Access Token</label>
              <input type="password" id="netlify-token" placeholder="Your Netlify access token" value="${escapeHtml(settings.netlifyToken || '')}" />
              <div class="hint">Create at <a href="https://app.netlify.com/user/applications#personal-access-tokens" target="_blank" style="color:var(--accent)">app.netlify.com &rarr; User Settings &rarr; Applications</a></div>
            </div>
            <div class="field-group">
              <label>Site ID</label>
              <input type="text" id="netlify-site" placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" value="${escapeHtml(settings.netlifySiteId || '')}" />
              <div class="hint">Found in Site Settings &rarr; General &rarr; Site ID</div>
            </div>
          </div>
        </details>

        <details class="source-connector" ${settings.shopifyDomain && settings.shopifyAccessToken ? 'open' : ''}>
          <summary>
            <span class="badge ${settings.shopifyDomain && settings.shopifyAccessToken ? 'on' : 'off'}" style="flex:0 0 auto;min-width:22px;text-align:center;">${settings.shopifyDomain && settings.shopifyAccessToken ? '&#10003;' : '+'}</span>
            <span class="connector-name">Shopify</span>
            <span class="connector-tagline">Product catalog SEO audit &amp; schema markup</span>
          </summary>
          <div class="connector-body">
            <div class="field-group">
              <label>Store Domain</label>
              <input type="text" id="shopify-domain" placeholder="your-store.myshopify.com" value="${escapeHtml(settings.shopifyDomain || '')}" />
              <div class="hint">Your Shopify store domain (e.g. <code>my-store.myshopify.com</code>)</div>
            </div>
            <div class="field-group">
              <label>Admin API Access Token</label>
              <input type="password" id="shopify-token" placeholder="shpat_xxxxx" value="${escapeHtml(settings.shopifyAccessToken || '')}" />
              <div class="hint">Create a custom app: Shopify Admin &rarr; Settings &rarr; Apps &rarr; Develop apps. Needs <code>read_products</code>, <code>read_content</code>, <code>read_themes</code>.</div>
            </div>
            <div class="data-note">Read-only tokens only. We never modify your Shopify data.</div>
          </div>
        </details>

      </div>
    </details>

    <!-- ── Preferences ──────────────────────────────────────────── -->
    <div class="subsection-label" id="preferences">Preferences</div>
    <div class="section" id="email-prefs">
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:1.5rem; align-items:start;">
        <div>
          <div style="font-size:0.82rem; font-weight:600; color:var(--text); margin-bottom:0.65rem;">Daily report time</div>
          <div class="field-group" style="margin-bottom:0.6rem;">
            <select id="sched-tz" style="width:100%; padding:0.5rem 0.65rem; background:var(--bg); border:1px solid var(--border); border-radius:8px; color:var(--text); font-size:0.85rem;">
              ${_buildTimezoneOptions(settings.timezone || 'UTC')}
            </select>
            <div class="hint">Timezone</div>
          </div>
          <div class="field-group">
            <select id="sched-hour" style="width:100%; padding:0.5rem 0.65rem; background:var(--bg); border:1px solid var(--border); border-radius:8px; color:var(--text); font-size:0.85rem;">
              ${Array.from({ length: 24 }, (_, h) => {
    const selected = h === (settings.reportHour ?? 9) ? 'selected' : '';
    const label = h === 0 ? '12 AM (midnight)' : h < 12 ? h + ' AM' : h === 12 ? '12 PM (noon)' : (h - 12) + ' PM';
    return '<option value="' + h + '" ' + selected + '>' + label + '</option>';
  }).join('')}
            </select>
            <div class="hint">Delivery hour</div>
          </div>
        </div>
        <div>
          <div style="font-size:0.82rem; font-weight:600; color:var(--text); margin-bottom:0.65rem;">Email subscriptions</div>
          <div style="display:flex; flex-direction:column; gap:0.4rem;">
            <label style="display:flex; align-items:center; gap:0.6rem; padding:0.5rem 0.65rem; background:var(--bg); border:1px solid var(--border); border-radius:8px; cursor:pointer; font-size:0.84rem;">
              <input type="checkbox" id="pref-lifecycle" ${settings.emailPrefs?.lifecycle !== false ? 'checked' : ''} style="width:15px;height:15px;accent-color:var(--accent);cursor:pointer;" />
              <span>Onboarding &amp; weekly recaps</span>
            </label>
            <label style="display:flex; align-items:center; gap:0.6rem; padding:0.5rem 0.65rem; background:var(--bg); border:1px solid var(--border); border-radius:8px; cursor:pointer; font-size:0.84rem;">
              <input type="checkbox" id="pref-product" ${settings.emailPrefs?.productUpdates !== false ? 'checked' : ''} style="width:15px;height:15px;accent-color:var(--accent);cursor:pointer;" />
              <span>Product updates &amp; changelog</span>
            </label>
            <label style="display:flex; align-items:center; gap:0.6rem; padding:0.5rem 0.65rem; background:var(--bg); border:1px solid var(--border); border-radius:8px; cursor:pointer; font-size:0.84rem;">
              <input type="checkbox" id="pref-seo" ${settings.emailPrefs?.seoTips !== false ? 'checked' : ''} style="width:15px;height:15px;accent-color:var(--accent);cursor:pointer;" />
              <span>SEO tips tailored to your site</span>
            </label>
            <label style="display:flex; align-items:center; gap:0.6rem; padding:0.5rem 0.65rem; background:var(--bg); border:1px solid var(--border); border-radius:8px; cursor:pointer; font-size:0.84rem;">
              <input type="checkbox" id="pref-credits" ${settings.emailPrefs?.creditAlerts !== false ? 'checked' : ''} style="width:15px;height:15px;accent-color:var(--accent);cursor:pointer;" />
              <span>Billing &amp; credit alerts</span>
            </label>
          </div>
        </div>
      </div>
    </div>

    <!-- ── Outbound ──────────────────────────────────────────────── -->
    <div class="subsection-label" id="outbound-section">Outbound</div>
    ${renderOutboundCard({ summary: outboundSummary, workerUrl, siteParam: siteUrl })}
    </section>

    <section class="settings-group" id="brand-delivery">
      <div class="settings-group-header">
        <div class="settings-group-title">Instance Settings</div>
        <div class="settings-group-help">Branding, domain delivery, tenant isolation and auth controls for this deployment. Most fields here are admin-only.</div>
      </div>

    ${renderBrandingSection({
    brand,
    displayedBranding,
    displayedBrandingCount,
    deployMode,
    currentHost,
    workerUrl,
    siteDomain,
    canManageInstanceBranding,
    activeBrandScope,
    ownerSummary,
  })}

    <details class="settings-fold">
      <summary>Domain and Delivery Controls</summary>
      <div class="fold-body">
    ${renderDomainControlSection({
    domainControlReady,
    domainControlSummary,
    helpCenterSummary,
    instanceDomainControl,
    canManageInstanceBranding,
    vendorLeakNotice,
    nextStepItems,
    dnsPreviewRecords,
  })}
      </div>
    </details>
    </section>

    <!-- tenant / security folds follow within brand-delivery section -->

    <details class="settings-fold" open>
      <summary>Tenant Hierarchy and Isolation</summary>
      <div class="fold-body">

    <div class="section" id="tenant-isolation-section">
      <div class="section-header">
        <span class="section-title">Tenant Hierarchy &amp; Data Isolation</span>
        <span class="badge ${tenantIsolationStrict ? 'on' : 'off'}">${tenantIsolationStrict ? 'Strict default' : 'Custom policy'}</span>
      </div>
      <div class="source-desc">
        Model whether this deployment is standalone, a master tenant, or a sub-tenant. Keep isolation strict by default and only allow cross-tenant learning through anonymized or explicit opt-in rules.
      </div>
      <div class="source-impact">
        <strong>Role:</strong> ${escapeHtml(tenantIsolationModel.hierarchy.roleLabel)} &middot; <strong>Data boundary:</strong> ${escapeHtml(tenantIsolationModel.privacy.dataIsolationLabel)} &middot; <strong>Learning:</strong> ${escapeHtml(tenantIsolationModel.learning.modeLabel)}
      </div>
      <div class="data-note" style="margin-top:0.75rem;">
        Recommended default: <strong>standalone + strict + disabled</strong>. Only relax this when a white-label master tenant explicitly governs approved child tenants.
      </div>
      ${tenantIsolationRiskNotice}

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem; margin-top:1rem;">
        <div class="field-group">
          <label>Organization / Group ID</label>
          <input type="text" id="tenant-organization-id" placeholder="acme-group" value="${escapeHtml(instanceTenantIsolation.organizationId || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
          <div class="hint">Shared identifier used when a master tenant oversees multiple branded child tenants.</div>
        </div>
        <div class="field-group">
          <label>Tenant Role</label>
          <select id="tenant-role" ${!canManageInstanceBranding ? 'disabled' : ''}>
            ${TENANT_HIERARCHY_ROLE_VALUES.map((value) => `<option value="${value}" ${instanceTenantIsolation.tenantRole === value ? 'selected' : ''}>${escapeHtml(formatStatusLabel(value, 'Standalone'))}</option>`).join('')}
          </select>
          <div class="hint">Use <em>master</em> only when this deployment governs approved sub-tenants.</div>
        </div>
      </div>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem;">
        <div class="field-group">
          <label>Master Tenant ID</label>
          <input type="text" id="tenant-master-id" placeholder="acme-master" value="${escapeHtml(instanceTenantIsolation.masterTenantId || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
          <div class="hint">Required when this deployment is a sub-tenant under a parent organization.</div>
        </div>
        <div class="field-group">
          <label>Known Sub-tenant IDs</label>
          <input type="text" id="tenant-subtenant-ids" placeholder="acme-us, acme-eu" value="${escapeHtml(tenantSubtenantList)}" ${!canManageInstanceBranding ? 'disabled' : ''} />
          <div class="hint">Comma-separated list of approved child tenants for controlled delegation and benchmarking.</div>
        </div>
      </div>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem;">
        <div class="field-group">
          <label>Data Isolation Mode</label>
          <select id="tenant-isolation-mode" ${!canManageInstanceBranding ? 'disabled' : ''}>
            ${DATA_ISOLATION_MODE_VALUES.map((value) => `<option value="${value}" ${instanceTenantIsolation.dataIsolationMode === value ? 'selected' : ''}>${escapeHtml(formatStatusLabel(value, 'Strict'))}</option>`).join('')}
          </select>
          <div class="hint">Keep this on <em>strict</em> unless you intentionally allow only aggregate rollups across approved tenants.</div>
        </div>
        <div class="field-group">
          <label>Cross-tenant Learning Mode</label>
          <select id="tenant-learning-mode" ${!canManageInstanceBranding ? 'disabled' : ''}>
            ${CROSS_TENANT_LEARNING_MODE_VALUES.map((value) => `<option value="${value}" ${instanceTenantIsolation.crossTenantLearningMode === value ? 'selected' : ''}>${escapeHtml(formatStatusLabel(value, 'Disabled'))}</option>`).join('')}
          </select>
          <div class="hint">Use anonymized or explicit opt-in modes only when privacy and contract terms allow it.</div>
        </div>
      </div>

      <div style="display:flex; flex-direction:column; gap:0.75rem; margin:0.75rem 0;">
        <label style="display:flex; align-items:center; gap:0.75rem; padding:0.75rem; background:var(--bg); border:1px solid var(--border); border-radius:8px; cursor:pointer;">
          <input type="checkbox" id="tenant-allow-benchmarking" ${instanceTenantIsolation.allowBenchmarking ? 'checked' : ''} ${!canManageInstanceBranding ? 'disabled' : ''} style="width:18px;height:18px;accent-color:var(--accent);cursor:pointer;" />
          <div>
            <div style="font-weight:600;font-size:0.9rem;color:var(--text);">Allow anonymized benchmarking</div>
            <div style="font-size:0.8rem;color:var(--text-muted);">Permits aggregate benchmarks across approved tenants without exposing raw customer data.</div>
          </div>
        </label>
        <label style="display:flex; align-items:center; gap:0.75rem; padding:0.75rem; background:var(--bg); border:1px solid var(--border); border-radius:8px; cursor:pointer;">
          <input type="checkbox" id="tenant-require-consent" ${instanceTenantIsolation.requireExplicitConsent !== false ? 'checked' : ''} ${!canManageInstanceBranding ? 'disabled' : ''} style="width:18px;height:18px;accent-color:var(--accent);cursor:pointer;" />
          <div>
            <div style="font-weight:600;font-size:0.9rem;color:var(--text);">Require explicit consent</div>
            <div style="font-size:0.8rem;color:var(--text-muted);">Recommended safeguard before any learning, benchmarking, or benchmark-derived recommendations are shared across tenants.</div>
          </div>
        </label>
      </div>

      <div class="field-group">
        <label>Isolation Notes</label>
        <textarea id="tenant-isolation-notes" rows="4" placeholder="Document any privacy commitments, approved cross-tenant learning boundaries, or contractual exceptions..." style="width:100%; resize:vertical; font-family:var(--font-mono,monospace);" ${!canManageInstanceBranding ? 'disabled' : ''}>${escapeHtml(instanceTenantIsolation.notes || '')}</textarea>
        <div class="hint">Use this to capture customer-specific privacy obligations before turning on any shared learning mode.</div>
      </div>
    </div>
      </div>
    </details>

    <details class="settings-fold">
      <summary>Auth and Identity Controls</summary>
      <div class="fold-body">

    ${renderAuthIdentitySection({
    authIdentityModel,
    instanceAuthIdentity,
    canManageInstanceBranding,
    authIdentityRiskNotice,
    authNextStepItems,
    authIdentityCustomRolesJson,
    authIdentityCustomPermissionsText,
    tenantSiteId,
  })}
      </div>
    </details>

    <details class="settings-fold">
      <summary>Communications and Notification Controls</summary>
      <div class="fold-body">

    ${renderCommunicationsSection({
    brandProductName: brand.productName,
    communicationsModel,
    instanceCommunications,
    canManageInstanceBranding,
    communicationsRiskNotice,
    communicationsNextStepItems,
  })}
      </div>
    </details>

    ${canManageInstanceBranding
      ? `
    <details class="settings-fold">
      <summary>Configuration History and Rollback</summary>
      <div class="fold-body">
    <div class="section" id="config-history-section" style="margin-bottom:0;">
      <div class="section-header">
        <span class="section-title">Configuration History &amp; Rollback</span>
        <span class="badge ${configHistory.length ? 'on' : 'off'}">${configHistory.length ? `${configHistory.length} recent change${configHistory.length === 1 ? '' : 's'}` : 'No history yet'}</span>
      </div>
      <div class="source-desc">
        Review recent deployment-level branding and domain-control updates. Restoring a previous state rolls the shared instance config back to the snapshot captured before the selected change.
      </div>
      <div class="data-note" style="margin-bottom:1rem;">
        This affects the shared white-label deployment only. Personal workspace preferences remain untouched.
      </div>
      <div style="display:grid;gap:0.75rem;">
        ${configHistoryItems}
      </div>
    </div>
      </div>
    </details>`
      : ''
    }
    </section>

    </section>

    <section class="settings-group" id="support-dev">

    <!-- Community & Support Section -->
    <div class="section">
      <div class="section-header">
        <span class="section-title">Community & Support</span>
      </div>
      <div class="source-desc">
        Get help, share feedback, and stay connected.
      </div>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.75rem;">
        <a href="${brand.socialUrl}" target="_blank" style="display:flex;align-items:center;gap:0.6rem;padding:0.85rem;background:var(--bg);border:1px solid var(--border);border-radius:8px;text-decoration:none;color:var(--text);transition:all 0.2s;" onmouseover="this.style.borderColor='var(--accent)'" onmouseout="this.style.borderColor='var(--border)'">
          <span style="font-size:1.2rem;">X</span>
          <div>
            <div style="font-weight:600;font-size:0.85rem;">Follow ${escapeHtml(brand.socialHandle)}</div>
            <div style="font-size:0.75rem;color:var(--text-muted);">SEO tips & product updates</div>
          </div>
        </a>
        <a href="${brand.docsUrl}" target="_blank" style="display:flex;align-items:center;gap:0.6rem;padding:0.85rem;background:var(--bg);border:1px solid var(--border);border-radius:8px;text-decoration:none;color:var(--text);transition:all 0.2s;" onmouseover="this.style.borderColor='var(--accent)'" onmouseout="this.style.borderColor='var(--border)'">
          <span style="font-size:1.2rem;">&#128218;</span>
          <div>
            <div style="font-weight:600;font-size:0.85rem;">Documentation</div>
            <div style="font-size:0.75rem;color:var(--text-muted);">Guides & API reference</div>
          </div>
        </a>
        <a href="mailto:${brand.supportEmail}" style="display:flex;align-items:center;gap:0.6rem;padding:0.85rem;background:var(--bg);border:1px solid var(--border);border-radius:8px;text-decoration:none;color:var(--text);transition:all 0.2s;" onmouseover="this.style.borderColor='var(--accent)'" onmouseout="this.style.borderColor='var(--border)'">
          <span style="font-size:1.2rem;">&#9993;</span>
          <div>
            <div style="font-weight:600;font-size:0.85rem;">Email Support</div>
            <div style="font-size:0.75rem;color:var(--text-muted);">${escapeHtml(brand.supportEmail)}</div>
          </div>
        </a>
        <a href="mailto:${brand.feedbackEmail}?subject=${encodeURIComponent(brand.productName + ' Feedback')}" style="display:flex;align-items:center;gap:0.6rem;padding:0.85rem;background:var(--bg);border:1px solid var(--border);border-radius:8px;text-decoration:none;color:var(--text);transition:all 0.2s;" onmouseover="this.style.borderColor='var(--accent)'" onmouseout="this.style.borderColor='var(--border)'">
          <span style="font-size:1.2rem;">&#128172;</span>
          <div>
            <div style="font-weight:600;font-size:0.85rem;">Send Feedback</div>
            <div style="font-size:0.75rem;color:var(--text-muted);">We read every message</div>
          </div>
        </a>
      </div>
    </div>

    <details class="settings-fold">
      <summary>Developer and Agents</summary>
      <div class="fold-body">
    <!-- Developer & Agents Section -->
    <div class="section" id="developer-agents-section" style="margin-bottom:0;">
      <div class="section-header">
        <span class="section-title">&#x1F916; Developer &amp; Agents</span>
      </div>
      <p style="font-size:0.85rem;color:var(--text-muted);margin-bottom:1rem;">
        Use API keys and MCP configuration to connect AI agents (Claude, Cursor, etc.) directly to your analytics data.
      </p>
      <div style="display:grid;gap:1rem;">
        <!-- API Key Generation -->
        <div style="background:var(--bg-muted,#f6f8fa);border:1px solid var(--border);border-radius:8px;padding:1rem;">
          <div style="font-weight:600;font-size:0.9rem;margin-bottom:0.5rem;">API Key</div>
          <div style="font-size:0.8rem;color:var(--text-muted);margin-bottom:0.75rem;">
            Bearer API keys authenticate external agents and scripts. Keys are valid for 90 days.
          </div>
          <div id="agent-key-display" style="display:none;margin-bottom:0.75rem;">
            <code id="agent-key-value" style="display:block;background:var(--bg-card);border:1px solid var(--border);border-radius:6px;padding:0.6rem;font-size:0.78rem;word-break:break-all;user-select:all;"></code>
            <div style="font-size:0.75rem;color:var(--text-muted);margin-top:0.4rem;">&#x26A0;&#xFE0F; Copy this key now; it will not be shown again.</div>
          </div>
          <button class="btn btn-outline" id="gen-key-btn" onclick="generateAgentKey()" style="font-size:0.82rem;">Generate API Key</button>
        </div>
        <!-- MCP Config Block -->
        <div style="background:var(--bg-muted,#f6f8fa);border:1px solid var(--border);border-radius:8px;padding:1rem;">
          <div style="font-weight:600;font-size:0.9rem;margin-bottom:0.5rem;">MCP Configuration</div>
          <div style="font-size:0.8rem;color:var(--text-muted);margin-bottom:0.75rem;">
            Paste this into your AI client (Claude Desktop, Cursor, etc.) to connect via Model Context Protocol.
          </div>
          <pre id="mcp-config-pre" style="background:var(--bg-card);border:1px solid var(--border);border-radius:6px;padding:0.75rem;font-size:0.75rem;overflow-x:auto;white-space:pre-wrap;word-break:break-all;">{
  "mcpServers": {
    "visibility-analytics": {
      "url": "${workerUrl}/api/agent/mcp",
      "headers": { "Authorization": "Bearer &lt;your_api_key&gt;" }
    }
  }
}</pre>
          <button class="btn btn-outline" onclick="copyMcpConfig()" style="font-size:0.82rem;margin-top:0.6rem;">&#x1F4CB; Copy MCP Config</button>
        </div>
      </div>
    </div>
      </div>
    </details>
    </section>

    <!-- Save Actions -->
    <div style="display:flex; justify-content:space-between; align-items:center; margin-top:0.5rem;">
      <a href="${workerUrl}/my${siteUrl ? '?site=' + encodeURIComponent(siteUrl) : ''}" class="btn btn-outline">&#x2190; Back to Cockpit</a>
      <button class="btn btn-primary" id="save-btn" onclick="saveSettings()">&#x1F4BE; Save Settings</button>
    </div>
  </div>

  <div class="toast" id="toast">Settings saved!</div>

  ${renderSettingsClientScript({
      workerUrl,
      userEmail,
      brand,
      activeBrandScope,
      canManageInstanceBranding,
      tenantSiteId,
      brandingState: {
        instance: instanceBranding,
        personal: personalBranding,
      },
    })}
</body>
</html>`;
}
