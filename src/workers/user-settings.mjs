/**
 * User Settings Routes
 *
 * GET  /my/settings — Settings/configuration page
 * POST /my/settings — Save user configuration
 */

import { getSessionUser, userSiteId } from './session.mjs';
import { serveAuthGatePage } from './auth-gate-page.mjs';
import { logJourneyEvent, JOURNEY_EVENTS } from './journey-tracker.mjs';
import { escapeHtml } from '../utils/sanitize.mjs';
import { TTL } from '../config/ttl.mjs';
import { resolveBrand } from '@internal/cloudflare-wl-platform/brand';
import { APP_BRAND_DEFAULTS as PLATFORM_DEFAULTS } from '../config/app-brand.mjs';
import { saveConfig, listConfigRevisions } from '@internal/cloudflare-wl-platform/config';
import { buildNavLinks } from '../config/page-nav.mjs';
import { createLogger } from '../platform/logger.mjs';
import { getDeployMode } from '@internal/cloudflare-wl-platform/tenancy';
import { SERVICE_NAMES } from '../config/service-names.mjs';
import { renderBrandingSection } from './settings-branding-view.mjs';
import { renderDomainControlSection } from './settings-domain-control-view.mjs';
import { renderAuthIdentitySection } from './settings-auth-view.mjs';
import { renderCommunicationsSection } from './settings-communications-view.mjs';
import { renderSettingsClientScript } from './user-settings-client-script.mjs';
import {
  SaveSettingsBody,
  canManageInstanceBranding,
  getPersonalBranding,
  getPreferredBrandingScope,
  listInstanceOwnerEmails,
  normalizeAuthIdentityInput,
  normalizeBrandingInput,
  normalizeCommunicationsInput,
  normalizeDomainControlInput,
  normalizeTenantIsolationInput,
} from './user-settings-helpers.mjs';
import { resolveDomainControl } from '@internal/cloudflare-wl-platform/domain';
import {
  CROSS_TENANT_LEARNING_MODE_VALUES,
  DATA_ISOLATION_MODE_VALUES,
  TENANT_HIERARCHY_ROLE_VALUES,
  resolveTenantIsolation,
} from '../config/tenant-isolation.mjs';
import { resolveAuthIdentity } from '../config/auth-identity.mjs';
import { resolveCommunications } from '../config/communications.mjs';
import {
  buildDomainControlConfigLayers,
  buildDomainControlSummary,
  resolveDomainControlFromConfig,
} from '../tenancy/domain-control-service.mjs';
import { buildTenantIsolationSummary } from '../tenancy/tenant-isolation-service.mjs';
import { buildAuthIdentitySummary } from '../tenancy/auth-identity-service.mjs';
import { buildCommunicationsSummary } from '../tenancy/communications-service.mjs';
import { enforceBrandingSecurityPolicy } from '../config/branding-security-policy.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'user-settings' });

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

function buildPolicyFieldErrors(issues = [], prefix = 'branding') {
  const map = {};
  for (const issue of issues || []) {
    const field = `${prefix}.${String(issue?.field || 'unknown')}`;
    if (!map[field]) {
      map[field] = [];
    }
    map[field].push(String(issue?.message || 'Policy violation'));
  }
  return map;
}

// ─── GET /my/settings ────────────────────────────────────────────────────────

export async function handleUserSettings(request, env, tenant) {
  try {
    const sessionUser = await getSessionUser(request, env);
    if (!sessionUser) {
      return serveAuthGatePage(request);
    }

    const userTenant = tenant.withSiteId(userSiteId(sessionUser.email));
    const { OAuthIntegration } = await import('../oauth/oauth-integration.mjs');
    const oauth = new OAuthIntegration(env, userTenant);

    let accessToken;
    try {
      accessToken = await oauth.getAccessToken('gsc');
    } catch {
      accessToken = null;
    }

    // Allow access when user has a session — GSC token is optional.
    // Users who connected via Cloudflare/GA4 API keys can still manage settings.
    const userEmail = sessionUser.email;

    const url = new URL(request.url);
    const siteUrl = url.searchParams.get('site') || '';
    const siteDomain =
      siteUrl.replace(/^(sc-domain:|https?:\/\/)/, '').replace(/\/$/, '') || 'your site';
    const workerUrl = url.origin;

    let userSettings = {};
    try {
      const raw = await env.KV_ANALYTICS.get(`user-settings:${tenant.siteId}:${userEmail}`, 'json');
      if (raw) {
        userSettings = raw;
      }
    } catch {} /* silent: KV read failure — proceed with default settings */

    const allowInstancePublishing = canManageInstanceBranding(sessionUser, env, tenant);
    const personalBranding = getPersonalBranding(userSettings);
    const activeBrandScope = getPreferredBrandingScope(userSettings, allowInstancePublishing);
    const instanceDomainControl = resolveDomainControl(tenant?.config?.domainControl || {});
    const instanceTenantIsolation = resolveTenantIsolation(tenant?.config?.tenantIsolation || {});
    const instanceAuthIdentity = resolveAuthIdentity(tenant?.config?.authIdentity || {});
    const instanceCommunications = resolveCommunications(
      tenant?.config?.communications || {},
      tenant?.config?.branding || {}
    );
    const brand = resolveBrand(env, tenant);

    let configHistory = [];
    if (allowInstancePublishing && tenant?.siteId) {
      try {
        const revisions = await listConfigRevisions(env, tenant.siteId, { limit: 8 });
        configHistory = revisions
          .filter(
            (entry) =>
              entry?.category === 'white-label' ||
              [
                'instance-branding',
                'domain-control',
                'tenant-isolation',
                'auth-identity',
                'communications',
                'tenant-config',
              ].includes(entry?.scope)
          )
          .slice(0, 8)
          .map((entry) => ({
            revisionId: entry?.revisionId || '',
            timestamp: entry?.timestamp || '',
            actor: entry?.actor || 'system',
            source: entry?.source || 'config-loader',
            reason: entry?.reason || '',
            scope: entry?.scope || 'tenant-config',
            category: entry?.category || 'config',
            canRollback: Boolean(entry?.before && typeof entry.before === 'object'),
            changedPaths: Array.isArray(entry?.changedPaths) ? entry.changedPaths.slice(0, 8) : [],
            changedFieldCount: Number(entry?.changedFieldCount) || 0,
            validation: entry?.validation || { valid: true, errorCount: 0, warningCount: 0 },
          }));
      } catch {
        configHistory = [];
      }
    }

    logJourneyEvent(env, userEmail, JOURNEY_EVENTS.SETTINGS_VIEWED, { page: '/my/settings' }).catch(
      () => {}
    ); /* silent: telemetry */

    const html = buildSettingsPage(workerUrl, siteUrl, siteDomain, userEmail, userSettings, brand, {
      instanceBranding: tenant?.getBranding?.() || tenant?.config?.branding || {},
      instanceDomainControl,
      instanceTenantIsolation,
      instanceAuthIdentity,
      instanceCommunications,
      personalBranding,
      canManageInstanceBranding: allowInstancePublishing,
      activeBrandScope,
      deployMode: tenant?.deployMode || getDeployMode(env),
      currentHost: new URL(request.url).hostname,
      instanceOwnerEmails: listInstanceOwnerEmails(env, tenant),
      tenantSiteId: tenant?.siteId || '',
      configHistory,
    });
    return new Response(html, {
      headers: { 'Content-Type': 'text/html', 'Cache-Control': 'private, no-cache' },
    });
  } catch (error) {
    logger.error('[UserSettings] Error:', error);
    return serveAuthGatePage(request, { errorMessage: `Settings error: ${error.message}` });
  }
}

// ─── POST /my/settings ───────────────────────────────────────────────────────

export async function handleSaveUserSettings(request, env, tenant, ctx) {
  try {
    const sessionUser = await getSessionUser(request, env);
    if (!sessionUser) {
      return new Response(JSON.stringify({ error: 'Not authenticated' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    const userEmail = sessionUser.email;
    let rawBody;
    try {
      rawBody = await request.json();
    } catch {
      return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    const bodyResult = SaveSettingsBody.safeParse(rawBody);
    if (!bodyResult.success) {
      return new Response(
        JSON.stringify({
          error: 'Invalid settings',
          details: bodyResult.error.flatten().fieldErrors,
        }),
        {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }
    const body = bodyResult.data;
    const allowInstancePublishing = canManageInstanceBranding(sessionUser, env, tenant);
    const requestedBrandingScope = body.brandingScope === 'instance' ? 'instance' : 'personal';
    const normalizedBranding = normalizeBrandingInput(body.branding);
    const brandingPolicy = enforceBrandingSecurityPolicy(normalizedBranding, {
      mode: 'save',
      scope: requestedBrandingScope,
    });
    if (brandingPolicy.errors.length > 0) {
      return new Response(
        JSON.stringify({
          error: 'Branding payload violates security policy',
          details: buildPolicyFieldErrors(brandingPolicy.errors),
        }),
        {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }
    const securedBranding = brandingPolicy.branding;
    if (brandingPolicy.warnings.length > 0) {
      logger.warn('[UserSettings] Branding policy warnings:', brandingPolicy.warnings);
    }
    const normalizedDomainControl = normalizeDomainControlInput(body.domainControl);
    const normalizedTenantIsolation = normalizeTenantIsolationInput(body.tenantIsolation);
    const normalizedAuthIdentity = normalizeAuthIdentityInput(body.authIdentity);
    const normalizedCommunications = normalizeCommunicationsInput(
      body.communications,
      tenant?.config?.branding || body.branding || {}
    );
    if (requestedBrandingScope === 'instance' && !allowInstancePublishing) {
      return new Response(
        JSON.stringify({
          error:
            'Only the instance owner/admin can publish white-label branding for this deployment.',
        }),
        {
          status: 403,
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }

    // Read previous settings to detect newly connected platforms
    let previousSettings = {};
    try {
      const raw = await env.KV_ANALYTICS.get(`user-settings:${tenant.siteId}:${userEmail}`, 'json');
      if (raw) {
        previousSettings = raw;
      }
    } catch {} /* silent: KV read failure — proceed with empty previous settings */

    if (requestedBrandingScope === 'instance') {
      const tenantConfig = tenant?.config || {};
      const currentDomainControl = resolveDomainControlFromConfig(tenantConfig);
      const domainLayers = buildDomainControlConfigLayers(
        normalizedDomainControl
          ? {
              ...currentDomainControl,
              ...normalizedDomainControl,
            }
          : currentDomainControl
      );

      const instanceScope = normalizedAuthIdentity
        ? 'auth-identity'
        : normalizedCommunications
          ? 'communications'
          : normalizedTenantIsolation
            ? 'tenant-isolation'
            : normalizedDomainControl
              ? 'domain-control'
              : 'instance-branding';
      const instanceReason = normalizedAuthIdentity
        ? 'instance_auth_identity_publish'
        : normalizedCommunications
          ? 'instance_communications_publish'
          : normalizedTenantIsolation
            ? 'instance_isolation_policy_publish'
            : normalizedDomainControl
              ? 'instance_branding_and_domain_publish'
              : 'instance_branding_publish';

      await saveConfig(
        env,
        tenant.siteId,
        {
          ...tenantConfig,
          branding: securedBranding || tenantConfig.branding || {},
          ...domainLayers,
          tenantIsolation: normalizedTenantIsolation || tenantConfig.tenantIsolation || {},
          authIdentity: normalizedAuthIdentity || tenantConfig.authIdentity || {},
          communications: normalizedCommunications || tenantConfig.communications || {},
        },
        {
          merge: false,
          audit: {
            actor: userEmail,
            source: 'user-settings',
            reason: instanceReason,
            requestId: request.headers.get('X-Request-Id') || request.headers.get('CF-Ray') || '',
            scope: instanceScope,
            category: 'white-label',
          },
        }
      );
    }

    const personalBranding =
      requestedBrandingScope === 'personal'
        ? securedBranding
        : getPersonalBranding(previousSettings);

    const nextUserSettings = {
      ...body,
      brandingScope: requestedBrandingScope,
      branding: personalBranding,
      personalization: {
        ...(previousSettings?.personalization || {}),
        branding: personalBranding,
      },
      updatedAt: new Date().toISOString(),
    };

    if (!personalBranding) {
      delete nextUserSettings.branding;
      if (nextUserSettings.personalization) {
        delete nextUserSettings.personalization.branding;
        if (Object.keys(nextUserSettings.personalization).length === 0) {
          delete nextUserSettings.personalization;
        }
      }
    }

    await env.KV_ANALYTICS.put(
      `user-settings:${tenant.siteId}:${userEmail}`,
      JSON.stringify(nextUserSettings),
      { expirationTtl: TTL.OAUTH_TOKEN }
    );

    if (body.emailPrefs) {
      await env.KV_ANALYTICS.put(
        `email-prefs:${userEmail}`,
        JSON.stringify({
          lifecycle: body.emailPrefs.lifecycle !== false,
          productUpdates: body.emailPrefs.productUpdates !== false,
          seoTips: body.emailPrefs.seoTips !== false,
          creditAlerts: body.emailPrefs.creditAlerts !== false,
          allEmails:
            body.emailPrefs.lifecycle !== false || body.emailPrefs.productUpdates !== false,
          updatedAt: new Date().toISOString(),
        }),
        { expirationTtl: TTL.OAUTH_TOKEN }
      );
    }

    if (body.timezone || body.reportHour !== undefined) {
      const scheduleOverride = {
        timezone: body.timezone || 'UTC',
        dailyCron: `0 ${body.reportHour ?? 9} * * *`,
        updatedBy: userEmail,
        updatedAt: new Date().toISOString(),
      };
      await env.KV_ANALYTICS.put(
        `schedule-override:${tenant.siteId}`,
        JSON.stringify(scheduleOverride),
        { expirationTtl: TTL.OAUTH_TOKEN }
      );
      logger.info(
        `[UserSettings] Schedule override saved: ${scheduleOverride.timezone} @ hour ${body.reportHour ?? 9}`
      );
    }

    // ── Instant-connect: trigger background extraction for newly configured platforms ──
    // If the user just added Cloudflare/Bing/etc. credentials, pull data immediately
    // so the cockpit shows it on next page load instead of waiting for the hourly cron.
    if (ctx?.waitUntil) {
      ctx.waitUntil(_triggerInstantExtraction(env, tenant, userEmail, body, previousSettings));
    }

    return new Response(
      JSON.stringify({
        success: true,
        brandingScope: requestedBrandingScope,
        instanceBrandingSaved: requestedBrandingScope === 'instance',
        domainControlSaved: requestedBrandingScope === 'instance' && Boolean(body.domainControl),
        authIdentitySaved: requestedBrandingScope === 'instance' && Boolean(body.authIdentity),
        communicationsSaved: requestedBrandingScope === 'instance' && Boolean(body.communications),
      }),
      {
        headers: { 'Content-Type': 'application/json' },
      }
    );
  } catch (error) {
    logger.error('[UserSettings] Save error:', error);
    return new Response(JSON.stringify({ error: error.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}

// ─── Instant-Connect Background Extraction ───────────────────────────────────

/**
 * Detect newly added platform credentials and trigger extraction immediately.
 * Runs in `ctx.waitUntil()` so the save response returns instantly.
 */
async function _triggerInstantExtraction(env, tenant, userEmail, newSettings, previousSettings) {
  try {
    // Credential keys we monitor for changes
    const CREDENTIAL_KEYS = [
      { key: 'cloudflareToken', platform: 'cloudflare' },
      { key: 'cloudflareZoneId', platform: 'cloudflare' },
      { key: 'bingApiKey', platform: 'bing' },
      { key: 'ga4PropertyId', platform: 'firebase' },
      { key: 'vercelToken', platform: 'vercel' },
      { key: 'vercelProjectId', platform: 'vercel' },
      { key: 'netlifyToken', platform: 'netlify' },
      { key: 'netlifySiteId', platform: 'netlify' },
      { key: 'shopifyDomain', platform: 'shopify' },
      { key: 'shopifyAccessToken', platform: 'shopify' },
    ];

    const changedPlatforms = new Set();
    for (const { key, platform } of CREDENTIAL_KEYS) {
      const oldVal = previousSettings?.[key];
      const newVal = newSettings?.[key];
      // Trigger if credential is newly provided or changed (not just removed)
      if (newVal && newVal !== oldVal) {
        changedPlatforms.add(platform);
      }
    }

    if (changedPlatforms.size === 0) {
      return; // No new credentials — nothing to do
    }

    logger.info(
      `[InstantConnect] Newly configured platforms: ${[...changedPlatforms].join(', ')} for ${userEmail}`
    );

    // Dynamically import the platform registry to avoid loading it on every save
    const { createPlatformRegistry } = await import('../platforms/registry.mjs');
    const registry = createPlatformRegistry();

    const results = await registry.extractConnected(env, newSettings, {
      platforms: [...changedPlatforms],
    });

    // Store extraction results in KV so the cockpit can pick them up
    const kvKey = `instant:${tenant}:${userEmail}`;
    const extractionResult = {
      timestamp: new Date().toISOString(),
      platforms: {},
    };

    for (const [platform, result] of results.entries()) {
      if (result.success) {
        extractionResult.platforms[platform] = {
          success: true,
          recordCount: Object.keys(result.data || {}).length,
        };
        // Also store the actual data in the standard cache key so consolidator picks it up
        const dataKey = `cache:${tenant}:${platform}`;
        await env.KV_ANALYTICS.put(
          dataKey,
          JSON.stringify({
            data: result.data,
            extractedAt: new Date().toISOString(),
            source: 'instant-connect',
          }),
          { expirationTtl: TTL.USER_SETTINGS }
        ); // 24h TTL
      } else {
        extractionResult.platforms[platform] = {
          success: false,
          error: result.error || 'Unknown error',
        };
      }
    }

    await env.KV_ANALYTICS.put(kvKey, JSON.stringify(extractionResult), {
      expirationTtl: TTL.RATE_LIMIT_WINDOW, // 1h — just for debugging/audit
    });

    logger.info(`[InstantConnect] Extraction complete:`, JSON.stringify(extractionResult));
  } catch (err) {
    // Never let background extraction crash — log and move on
    logger.error('[InstantConnect] Background extraction failed:', err);
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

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

// ─── Settings Page Template ──────────────────────────────────────────────────

function buildSettingsPage(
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
            <div style="font-size:0.76rem;color:var(--text-muted);margin-top:0.25rem;">By ${escapeHtml(entry?.actor || 'system')} · ${escapeHtml(formatStatusLabel(entry?.scope, 'Tenant config'))}${entry?.reason ? ` · ${escapeHtml(entry.reason)}` : ''}</div>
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
  <title>Settings — ${escapeHtml(siteDomain)} — ${escapeHtml(brand.productName)}</title>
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
    .topbar-user { font-size:0.85rem; color:var(--text-muted); }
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
    @media(max-width:640px) { .container { padding:1rem; } .overview-grid { grid-template-columns:1fr 1fr; } }
  </style>
</head>
<body>
  <div class="topbar">
    <div class="topbar-left">
      <a href="${workerUrl}/my${siteUrl ? '?site=' + encodeURIComponent(siteUrl) : ''}">← Back to Cockpit</a>
      <span style="color:#334155">|</span>
      <span class="topbar-title">⚙️ Settings</span>
    </div>
    <div style="display:flex;align-items:center;gap:0.8rem;">
      ${buildNavLinks({ workerUrl, activePath: '/my/settings', authenticated: true, items: ['shares', 'billing', 'refer'] }).join('\n      ')}
      <span class="topbar-user">👤 ${escapeHtml(userEmail)}</span>
    </div>
  </div>

  <div class="container">
    <h2>📊 Data Source Configuration</h2>
    <p style="color:var(--text-muted); margin-bottom:1.5rem; font-size:0.9rem;">
      The more data sources you connect, the richer your Cockpit insights become.
      Each source unlocks specific sections of the dashboard.
    </p>

    <!-- Overview Grid -->
    <div class="overview-grid">
      <div class="overview-card">
        <div class="icon">🔍</div>
        <div class="label">Search Console</div>
        <div class="status on">✓ Connected</div>
      </div>
      <div class="overview-card">
        <div class="icon">☁️</div>
        <div class="label">Cloudflare</div>
        <div class="status off">Not configured</div>
      </div>
      <div class="overview-card">
        <div class="icon">🤖</div>
        <div class="label">AI Engine</div>
        <div class="status off">Not configured</div>
      </div>
      <div class="overview-card">
        <div class="icon">⚡</div>
        <div class="label">PageSpeed</div>
        <div class="status off">Not configured</div>
      </div>
      <div class="overview-card">
        <div class="icon">🔎</div>
        <div class="label">Bing Webmaster</div>
        <div class="status off">Not configured</div>
      </div>
      <div class="overview-card">
        <div class="icon">📝</div>
        <div class="label">Content Audit</div>
        <div class="status off">Not configured</div>
      </div>
    </div>

    <!-- GSC Section (Connected) -->
    <div class="section">
      <div class="section-header">
        <span class="section-title">🔍 Google Search Console</span>
        <span class="badge on">✓ Connected</span>
      </div>
      <div class="source-desc">
        Your primary data source. Provides keyword rankings, impressions, clicks, CTR, and position data for your site.
      </div>
      <div style="display:flex; gap:1rem; flex-wrap:wrap;">
        <div style="flex:1; min-width:150px;">
          <div style="font-size:0.8rem; color:var(--text-muted);">Site</div>
          <div style="font-size:0.95rem; font-weight:500;">${escapeHtml(siteDomain)}</div>
        </div>
        <div style="flex:1; min-width:150px;">
          <div style="font-size:0.8rem; color:var(--text-muted);">Account</div>
          <div style="font-size:0.95rem; font-weight:500;">${escapeHtml(userEmail)}</div>
        </div>
      </div>
      <div class="source-impact" style="margin-top:1rem;">
        <strong>Unlocks:</strong> Pulse KPIs, keyword trends, position tracking, top queries, top pages, device breakdown, geo breakdown, daily trend charts.
      </div>
      <div class="actions">
        <a href="${workerUrl}/my${siteUrl ? '?site=' + encodeURIComponent(siteUrl) : ''}" class="btn btn-outline">View Cockpit</a>
        <button class="btn btn-danger" onclick="if(confirm('Disconnect your Google account?')) { fetch('${workerUrl}/api/oauth/google/disconnect',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({provider:'gsc'})}).then(()=>window.location.href='${workerUrl}/my') }">Disconnect</button>
      </div>
    </div>

    <!-- Cloudflare Section -->
    <div class="section">
      <div class="section-header">
        <span class="section-title">☁️ Cloudflare Analytics</span>
        <span class="badge off">Not configured</span>
      </div>
      <div class="source-desc">
        Adds direct visitor counts, page views, cache metrics, and country-level traffic data that GSC doesn't provide.
      </div>
      <div class="source-impact">
        <strong>Unlocks:</strong> Direct Visitors KPI, page view counts, cache hit rate, Cloudflare-sourced geo breakdown, richer daily trends.
      </div>
      <div class="field-group">
        <label>Cloudflare API Token</label>
        <input type="password" id="cf-token" placeholder="Your Cloudflare API token" value="${escapeHtml(settings.cloudflareToken || '')}" />
        <div class="hint">Create a token with <em>Analytics Read</em> permission at <a href="https://dash.cloudflare.com/profile/api-tokens" target="_blank" style="color:var(--accent)">dash.cloudflare.com</a></div>
      </div>
      <div class="field-group">
        <label>Zone ID</label>
        <input type="text" id="cf-zone" placeholder="Your Cloudflare Zone ID" value="${escapeHtml(settings.cloudflareZoneId || '')}" />
        <div class="hint">Found on your domain's Overview page in Cloudflare Dashboard</div>
      </div>
    </div>

    <!-- AI Engine Section -->
    <div class="section">
      <div class="section-header">
        <span class="section-title">🤖 AI Engine</span>
        <span class="badge off">Not configured</span>
      </div>
      <div class="source-desc">
        Enables AI-powered features: conversational chat about your data, content rewrite suggestions, SEO forecasts, and schema markup generation.
      </div>
      <div class="source-impact">
        <strong>Unlocks:</strong> AI tab (chat, rewrites, forecasts), AI-generated recommendations in Action tab, predictive insights in Pulse.
      </div>
      <div class="data-note">
        The AI Engine is a separate service. Contact the administrator to get access, or provide your own OpenAI-compatible API key below.
      </div>
      <div class="field-group" style="margin-top:1rem;">
        <label>AI API Key (OpenAI-compatible)</label>
        <input type="password" id="ai-key" placeholder="sk-..." value="${escapeHtml(settings.aiApiKey || '')}" />
        <div class="hint">Optional. If blank, the system's built-in AI engine will be used (when available).</div>
      </div>
    </div>

    <!-- PageSpeed Section -->
    <div class="section">
      <div class="section-header">
        <span class="section-title">⚡ PageSpeed Insights</span>
        <span class="badge off">Not configured</span>
      </div>
      <div class="source-desc">
        Runs Google's PageSpeed Insights on your pages to measure Core Web Vitals (LCP, FID, CLS) and provide speed optimization suggestions.
      </div>
      <div class="source-impact">
        <strong>Unlocks:</strong> Health Score (CWV component), Speed Score KPI, PageSpeed history trends, Core Web Vitals card in Explore.
      </div>
      <div class="field-group">
        <label>PageSpeed API Key</label>
        <input type="text" id="psi-key" placeholder="AIzaSy..." value="${escapeHtml(settings.pageSpeedApiKey || '')}" />
        <div class="hint">Get a free key from <a href="https://developers.google.com/speed/docs/insights/v5/get-started" target="_blank" style="color:var(--accent)">Google Developers Console</a></div>
      </div>
    </div>

    <!-- Bing Section -->
    <div class="section">
      <div class="section-header">
        <span class="section-title">🔎 Bing Webmaster Tools</span>
        <span class="badge off">Not configured</span>
      </div>
      <div class="source-desc">
        Adds Bing search data which is merged with Google's to give a complete picture of your organic search visibility.
      </div>
      <div class="source-impact">
        <strong>Unlocks:</strong> Bing keyword data merged into queries, broader search visibility picture, Bing-specific ranking insights.
      </div>
      <div class="field-group">
        <label>Bing API Key</label>
        <input type="password" id="bing-key" placeholder="Your Bing Webmaster API key" value="${escapeHtml(settings.bingApiKey || '')}" />
        <div class="hint">Get your key from <a href="https://www.bing.com/webmasters" target="_blank" style="color:var(--accent)">Bing Webmaster Tools</a> → API Access</div>
      </div>
    </div>

    <!-- Firebase / GA4 Section -->
    <div class="section">
      <div class="section-header">
        <span class="section-title">🔥 Firebase / GA4</span>
        <span class="badge ${settings.ga4PropertyId ? 'on' : 'off'}">${settings.ga4PropertyId ? 'Connected' : 'Not configured'}</span>
      </div>
      <div class="source-desc">
        Captures user behaviour analytics — sessions, pageviews, bounce rate, events, conversions, and traffic sources including AI-agent referrals that GSC misses.
      </div>
      <div class="source-impact">
        <strong>Unlocks:</strong> Session &amp; engagement KPIs, traffic source breakdown (organic / AI / social / direct), event tracking, conversion data.
      </div>
      <div class="field-group">
        <label>GA4 Property ID</label>
        <input type="text" id="ga4-property" placeholder="properties/123456789" value="${escapeHtml(settings.ga4PropertyId || '')}" />
        <div class="hint">Found in GA4 → Admin → Property Details. Format: <code>properties/123456789</code></div>
      </div>
      <div class="data-note">
        <span class="warning-icon">ℹ</span> Uses the same Google OAuth token as GSC — no extra authentication needed.
      </div>
    </div>

    <!-- Vercel Analytics Section -->
    <div class="section">
      <div class="section-header">
        <span class="section-title">▲ Vercel Analytics</span>
        <span class="badge ${settings.vercelToken && settings.vercelProjectId ? 'on' : 'off'}">${settings.vercelToken && settings.vercelProjectId ? 'Connected' : 'Not configured'}</span>
      </div>
      <div class="source-desc">
        Edge analytics from Vercel — server-side visitor counts, Web Vitals, and referrer data captured before JavaScript loads. Detects bot and AI-agent visits GSC never sees.
      </div>
      <div class="source-impact">
        <strong>Unlocks:</strong> Edge visitor counts, Web Vitals (LCP, CLS), AI-agent traffic detection, top referrers, country breakdown.
      </div>
      <div class="field-group">
        <label>Vercel API Token</label>
        <input type="password" id="vercel-token" placeholder="Your Vercel API token" value="${escapeHtml(settings.vercelToken || '')}" />
        <div class="hint">Create at <a href="https://vercel.com/account/tokens" target="_blank" style="color:var(--accent)">vercel.com → Settings → Tokens</a></div>
      </div>
      <div class="field-group">
        <label>Project ID</label>
        <input type="text" id="vercel-project" placeholder="prj_..." value="${escapeHtml(settings.vercelProjectId || '')}" />
        <div class="hint">Found in your Vercel project settings page</div>
      </div>
      <div class="field-group">
        <label>Team ID (optional)</label>
        <input type="text" id="vercel-team" placeholder="team_..." value="${escapeHtml(settings.vercelTeamId || '')}" />
        <div class="hint">Only needed for team-owned projects</div>
      </div>
    </div>

    <!-- Netlify Analytics Section -->
    <div class="section">
      <div class="section-header">
        <span class="section-title">◆ Netlify Analytics</span>
        <span class="badge ${settings.netlifyToken && settings.netlifySiteId ? 'on' : 'off'}">${settings.netlifyToken && settings.netlifySiteId ? 'Connected' : 'Not configured'}</span>
      </div>
      <div class="source-desc">
        Pure server-side analytics — counts every HTTP request at the CDN edge including bots, AI scrapers, RSS readers, and API consumers that never execute JavaScript.
      </div>
      <div class="source-impact">
        <strong>Unlocks:</strong> Server-side pageviews &amp; visitors, bandwidth usage, 404 detection, status code breakdown, AI-agent traffic.
      </div>
      <div class="field-group">
        <label>Personal Access Token</label>
        <input type="password" id="netlify-token" placeholder="Your Netlify access token" value="${escapeHtml(settings.netlifyToken || '')}" />
        <div class="hint">Create at <a href="https://app.netlify.com/user/applications#personal-access-tokens" target="_blank" style="color:var(--accent)">app.netlify.com → User Settings → Applications</a></div>
      </div>
      <div class="field-group">
        <label>Site ID</label>
        <input type="text" id="netlify-site" placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx" value="${escapeHtml(settings.netlifySiteId || '')}" />
        <div class="hint">Found in Site Settings → General → Site ID</div>
      </div>
    </div>

    <!-- Shopify Section -->
    <div class="section">
      <div class="section-header">
        <span class="section-title">🛒 Shopify</span>
        <span class="badge ${settings.shopifyDomain && settings.shopifyAccessToken ? 'on' : 'off'}">${settings.shopifyDomain && settings.shopifyAccessToken ? 'Connected' : 'Not configured'}</span>
      </div>
      <div class="source-desc">
        Connects to your Shopify store’s Admin API to pull product catalog data, page content, collections, and blog posts for SEO analysis.
      </div>
      <div class="source-impact">
        <strong>Unlocks:</strong> Product catalog SEO audit, collection/page content analysis, thin content detection, schema markup generation for products.
      </div>
      <div class="field-group">
        <label>Store Domain</label>
        <input type="text" id="shopify-domain" placeholder="your-store.myshopify.com" value="${escapeHtml(settings.shopifyDomain || '')}" />
        <div class="hint">Your Shopify store domain (e.g. <code>my-store.myshopify.com</code>)</div>
      </div>
      <div class="field-group">
        <label>Admin API Access Token</label>
        <input type="password" id="shopify-token" placeholder="shpat_xxxxx" value="${escapeHtml(settings.shopifyAccessToken || '')}" />
        <div class="hint">Create a custom app in Shopify Admin → Settings → Apps → Develop apps. Needs <code>read_products</code>, <code>read_content</code>, <code>read_themes</code> scopes.</div>
      </div>
      <div class="data-note">
        <span class="warning-icon">!</span> Only store read-only tokens. We never modify your Shopify store data.
      </div>
    </div>

    <!-- Schedule & Timezone Section -->
    <div class="section">
      <div class="section-header">
        <span class="section-title">🕐 Report Schedule</span>
        <span class="badge ${settings.timezone ? 'on' : 'off'}">${settings.timezone ? escapeHtml(settings.timezone) : 'UTC (default)'}</span>
      </div>
      <div class="source-desc">
        Choose when you receive your daily analytics report. The system runs your pipeline at the selected hour in your timezone.
      </div>
      <div class="field-group">
        <label>Timezone</label>
        <select id="sched-tz">
          ${_buildTimezoneOptions(settings.timezone || 'UTC')}
        </select>
        <div class="hint">Your daily report runs at the hour below, in this timezone.</div>
      </div>
      <div class="field-group">
        <label>Report Hour (0–23)</label>
        <select id="sched-hour">
          ${Array.from({ length: 24 }, (_, h) => {
            const selected = h === (settings.reportHour ?? 9) ? 'selected' : '';
            const label =
              h === 0
                ? '12 AM (midnight)'
                : h < 12
                  ? h + ' AM'
                  : h === 12
                    ? '12 PM (noon)'
                    : h - 12 + ' PM';
            return '<option value="' + h + '" ' + selected + '>' + label + '</option>';
          }).join('')}
        </select>
        <div class="hint">Default: 9 AM. Your daily SEO report will be generated and emailed at this hour.</div>
      </div>
    </div>

    <!-- Email Preferences Section -->
    <div class="section" id="email-prefs">
      <div class="section-header">
        <span class="section-title">📧 Email Preferences</span>
        <span class="badge on">Manage</span>
      </div>
      <div class="source-desc">
        Choose which emails you'd like to receive. We respect your inbox.
      </div>
      <div style="display:flex; flex-direction:column; gap:0.75rem;">
        <label style="display:flex; align-items:center; gap:0.75rem; padding:0.75rem; background:var(--bg); border:1px solid var(--border); border-radius:8px; cursor:pointer; transition:border-color 0.2s;" onmouseover="this.style.borderColor='var(--accent)'" onmouseout="this.style.borderColor='var(--border)'">
          <input type="checkbox" id="pref-lifecycle" ${settings.emailPrefs?.lifecycle !== false ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--accent);cursor:pointer;" />
          <div>
            <div style="font-weight:600;font-size:0.9rem;color:var(--text);">🚀 Onboarding & Lifecycle</div>
            <div style="font-size:0.8rem;color:var(--text-muted);">Welcome email, quick-start tips, weekly recaps, trial reminders</div>
          </div>
        </label>
        <label style="display:flex; align-items:center; gap:0.75rem; padding:0.75rem; background:var(--bg); border:1px solid var(--border); border-radius:8px; cursor:pointer; transition:border-color 0.2s;" onmouseover="this.style.borderColor='var(--accent)'" onmouseout="this.style.borderColor='var(--border)'">
          <input type="checkbox" id="pref-product" ${settings.emailPrefs?.productUpdates !== false ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--accent);cursor:pointer;" />
          <div>
            <div style="font-weight:600;font-size:0.9rem;color:var(--text);">📦 Product Updates</div>
            <div style="font-size:0.8rem;color:var(--text-muted);">New features, improvements, and changelog highlights</div>
          </div>
        </label>
        <label style="display:flex; align-items:center; gap:0.75rem; padding:0.75rem; background:var(--bg); border:1px solid var(--border); border-radius:8px; cursor:pointer; transition:border-color 0.2s;" onmouseover="this.style.borderColor='var(--accent)'" onmouseout="this.style.borderColor='var(--border)'">
          <input type="checkbox" id="pref-seo" ${settings.emailPrefs?.seoTips !== false ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--accent);cursor:pointer;" />
          <div>
            <div style="font-weight:600;font-size:0.9rem;color:var(--text);">💡 SEO Tips & Insights</div>
            <div style="font-size:0.8rem;color:var(--text-muted);">Actionable SEO advice tailored to your site data</div>
          </div>
        </label>
        <label style="display:flex; align-items:center; gap:0.75rem; padding:0.75rem; background:var(--bg); border:1px solid var(--border); border-radius:8px; cursor:pointer; transition:border-color 0.2s;" onmouseover="this.style.borderColor='var(--accent)'" onmouseout="this.style.borderColor='var(--border)'">
          <input type="checkbox" id="pref-credits" ${settings.emailPrefs?.creditAlerts !== false ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--accent);cursor:pointer;" />
          <div>
            <div style="font-weight:600;font-size:0.9rem;color:var(--text);">Credit & Billing Alerts</div>
            <div style="font-size:0.8rem;color:var(--text-muted);">Low credit warnings, trial expiry notices, payment confirmations</div>
          </div>
        </label>
      </div>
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

    <div class="section" id="tenant-isolation-section">
      <div class="section-header">
        <span class="section-title">🛡️ Tenant Hierarchy &amp; Data Isolation</span>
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

    ${renderCommunicationsSection({
      brandProductName: brand.productName,
      communicationsModel,
      instanceCommunications,
      canManageInstanceBranding,
      communicationsRiskNotice,
      communicationsNextStepItems,
    })}

    ${
      canManageInstanceBranding
        ? `
    <div class="section" id="config-history-section">
      <div class="section-header">
        <span class="section-title">🕘 Configuration History &amp; Rollback</span>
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
    </div>`
        : ''
    }

    <!-- Community & Support Section -->
    <div class="section">
      <div class="section-header">
        <span class="section-title">🤝 Community & Support</span>
      </div>
      <div class="source-desc">
        Get help, share feedback, and stay connected.
      </div>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.75rem;">
        <a href="${brand.socialUrl}" target="_blank" style="display:flex;align-items:center;gap:0.6rem;padding:0.85rem;background:var(--bg);border:1px solid var(--border);border-radius:8px;text-decoration:none;color:var(--text);transition:all 0.2s;" onmouseover="this.style.borderColor='var(--accent)'" onmouseout="this.style.borderColor='var(--border)'">
          <span style="font-size:1.2rem;">𝕏</span>
          <div>
            <div style="font-weight:600;font-size:0.85rem;">Follow ${escapeHtml(brand.socialHandle)}</div>
            <div style="font-size:0.75rem;color:var(--text-muted);">SEO tips & product updates</div>
          </div>
        </a>
        <a href="${brand.docsUrl}" target="_blank" style="display:flex;align-items:center;gap:0.6rem;padding:0.85rem;background:var(--bg);border:1px solid var(--border);border-radius:8px;text-decoration:none;color:var(--text);transition:all 0.2s;" onmouseover="this.style.borderColor='var(--accent)'" onmouseout="this.style.borderColor='var(--border)'">
          <span style="font-size:1.2rem;">📚</span>
          <div>
            <div style="font-weight:600;font-size:0.85rem;">Documentation</div>
            <div style="font-size:0.75rem;color:var(--text-muted);">Guides & API reference</div>
          </div>
        </a>
        <a href="mailto:${brand.supportEmail}" style="display:flex;align-items:center;gap:0.6rem;padding:0.85rem;background:var(--bg);border:1px solid var(--border);border-radius:8px;text-decoration:none;color:var(--text);transition:all 0.2s;" onmouseover="this.style.borderColor='var(--accent)'" onmouseout="this.style.borderColor='var(--border)'">
          <span style="font-size:1.2rem;">📧</span>
          <div>
            <div style="font-weight:600;font-size:0.85rem;">Email Support</div>
            <div style="font-size:0.75rem;color:var(--text-muted);">${escapeHtml(brand.supportEmail)}</div>
          </div>
        </a>
        <a href="mailto:${brand.feedbackEmail}?subject=${encodeURIComponent(brand.productName + ' Feedback')}" style="display:flex;align-items:center;gap:0.6rem;padding:0.85rem;background:var(--bg);border:1px solid var(--border);border-radius:8px;text-decoration:none;color:var(--text);transition:all 0.2s;" onmouseover="this.style.borderColor='var(--accent)'" onmouseout="this.style.borderColor='var(--border)'">
          <span style="font-size:1.2rem;">💬</span>
          <div>
            <div style="font-weight:600;font-size:0.85rem;">Send Feedback</div>
            <div style="font-size:0.75rem;color:var(--text-muted);">We read every message</div>
          </div>
        </a>
      </div>
    </div>

    <!-- Save Actions -->
    <div style="display:flex; justify-content:space-between; align-items:center; margin-top:0.5rem;">
      <a href="${workerUrl}/my${siteUrl ? '?site=' + encodeURIComponent(siteUrl) : ''}" class="btn btn-outline">← Back to Cockpit</a>
      <button class="btn btn-primary" id="save-btn" onclick="saveSettings()">💾 Save Settings</button>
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
