/**
 * User Settings API Handlers
 *
 * GET  /my/settings â€” Settings/configuration page
 * POST /my/settings â€” Save user configuration
 */

import { getSessionUser, userSiteId } from '../workers/session.mjs';
import { serveAuthGatePage } from '../render/shared/auth-gate-entry.mjs';
import { logJourneyEvent, JOURNEY_EVENTS } from '../feedback/journey-tracker.mjs';
import { TTL } from '../config/ttl.mjs';
import { resolveBrand } from '@internal/cloudflare-wl-platform/brand';
import { saveConfig, listConfigRevisions } from '@internal/cloudflare-wl-platform/config';
import { createLogger } from '../platform/logger.mjs';
import { getDeployMode } from '@internal/cloudflare-wl-platform/tenancy';
import { SERVICE_NAMES } from '../config/service-names.mjs';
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
} from '../render/settings/user-settings-helpers.mjs';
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
import { buildSettingsPage } from '../render/settings/entry.mjs';
import { getOutboundSummary } from '../outbound/outbound-funnel-query.mjs';

const logger = createLogger({ service: SERVICE_NAMES.CORE, component: 'user-settings' });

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

// â”€â”€â”€ GET /my/settings â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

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

    // Allow access when user has a session â€” GSC token is optional.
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
    } catch { } /* silent: KV read failure â€” proceed with default settings */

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
      () => { }
    ); /* silent: telemetry */

    let outboundSummary = {};
    if (env.DB) {
      try {
        outboundSummary = await getOutboundSummary(env.DB, tenant?.siteId || env.SITE_ID || 'default');
      } catch { } /* silent: outbound card degrades gracefully */
    }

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
      outboundSummary,
    });
    return new Response(html, {
      headers: { 'Content-Type': 'text/html', 'Cache-Control': 'private, no-cache' },
    });
  } catch (error) {
    logger.error('[UserSettings] Error:', error);
    return serveAuthGatePage(request, { errorMessage: `Settings error: ${error.message}` });
  }
}

// â”€â”€â”€ POST /my/settings â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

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
    } catch { } /* silent: KV read failure â€” proceed with empty previous settings */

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

    // â”€â”€ Instant-connect: trigger background extraction for newly configured platforms â”€â”€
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

// â”€â”€â”€ Instant-Connect Background Extraction â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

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
      return; // No new credentials â€” nothing to do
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
      expirationTtl: TTL.RATE_LIMIT_WINDOW, // 1h â€” just for debugging/audit
    });

    logger.info(`[InstantConnect] Extraction complete:`, JSON.stringify(extractionResult));
  } catch (err) {
    // Never let background extraction crash â€” log and move on
    logger.error('[InstantConnect] Background extraction failed:', err);
  }
}

// â”€â”€â”€ Helpers â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
