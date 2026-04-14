import { resolveBrand } from '@internal/cloudflare-wl-platform/brand';
import { buildOpenAPISpec } from '../api/openapi-spec.mjs';
import { getRateLimitUsageSnapshot } from './rate-limiter.mjs';
import {
    listWebhookSubscriptions,
    deliverWebhookEvent,
} from '../tenancy/webhook-delivery-service.mjs';
import {
    buildPartnerOnboardingChecklist,
    evaluateProductionCertificateGate,
    resolveSupportExperienceLinks,
} from '../tenancy/provisioning-gate.mjs';
import { escapeHtml } from '../utils/sanitize.mjs';

const JSON_HEADERS = {
    'Content-Type': 'application/json; charset=utf-8',
};

const HTML_HEADERS = {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
};

function json(data, status = 200, headers = {}) {
    return new Response(JSON.stringify(data), {
        status,
        headers: {
            ...JSON_HEADERS,
            ...headers,
        },
    });
}

function resolveTenantId(tenant, env) {
    return (
        tenant?.config?.site?.id ||
        tenant?.siteId ||
        String(env?.DEFAULT_TENANT_ID || env?.SITE_ID || '').trim() ||
        null
    );
}

function resolveEmbedBrandConfig(request, env, tenant) {
    const brand = resolveBrand(env, tenant);
    const supportLinks = resolveSupportExperienceLinks(tenant?.config || {}, brand);
    const domainRouting = tenant?.config?.domainRouting || tenant?.config?.domainControl || {};
    const requestOrigin = new URL(request.url).origin;

    return {
        productName: brand.productName || 'Visibility Analytics',
        tagline: brand.tagline || '',
        primaryColor: brand.primaryColor || '#3b82f6',
        accentColor: brand.accentColor || '#14b8a6',
        logoUrl: brand.logoUrl || '',
        faviconUrl: brand.faviconUrl || '',
        appOrigin: domainRouting.appOrigin || requestOrigin,
        ...supportLinks,
    };
}

function buildSupportLinkRows(embedBrand = {}) {
    const links = [
        embedBrand.docsUrl
            ? { label: 'Docs', href: embedBrand.docsUrl }
            : null,
        embedBrand.helpCenterUrl
            ? { label: 'Help Center', href: embedBrand.helpCenterUrl }
            : null,
        embedBrand.supportPortalUrl
            ? { label: 'Support Portal', href: embedBrand.supportPortalUrl }
            : null,
        embedBrand.supportEmail
            ? { label: 'Support Email', href: `mailto:${embedBrand.supportEmail}` }
            : null,
        embedBrand.statusPageUrl
            ? { label: 'Status Page', href: embedBrand.statusPageUrl }
            : null,
        embedBrand.incidentReportingUrl
            ? { label: 'Report Incident', href: embedBrand.incidentReportingUrl }
            : null,
    ].filter(Boolean);

    if (!links.length) {
        return '<span class="kv">Support links are not configured yet.</span>';
    }

    return links
        .map(
            (link) =>
                `<a class="support-link" href="${escapeHtml(link.href)}" target="_blank" rel="noopener">${escapeHtml(link.label)}</a>`
        )
        .join('');
}

async function loadRecentDeliveryLog(kv, subscriptionId) {
    if (!kv || typeof kv.list !== 'function') {
        return null;
    }

    const listed = await kv.list({ prefix: `webhook:log:${subscriptionId}:`, limit: 10 });
    const keys = Array.isArray(listed?.keys) ? listed.keys : [];
    if (!keys.length) {
        return null;
    }

    const rows = await Promise.all(
        keys.map(async (keyEntry) => {
            const record = await kv.get(keyEntry.name, 'json').catch(() => null);
            if (!record) {
                return null;
            }
            return record;
        })
    );

    const sorted = rows
        .filter(Boolean)
        .sort((a, b) => Date.parse(b.timestamp || 0) - Date.parse(a.timestamp || 0));

    return sorted[0] || null;
}

async function buildProvisioningAssessment(request, env, tenant) {
    const tenantId = resolveTenantId(tenant, env);
    const config = tenant?.config || {};
    const embedOrigins = config?.embed?.allowedEmbedOrigins || [];
    const domainRouting = config?.domainRouting || config?.domainControl || {};
    const mobile = config?.mobile || {};
    const operations = config?.operations || {};
    const brand = resolveBrand(env, tenant);
    const supportLinks = resolveSupportExperienceLinks(config, brand);

    let webhookCount = 0;
    if (tenantId && env.KV_NOTIFICATIONS) {
        const subs = await listWebhookSubscriptions(env.KV_NOTIFICATIONS, tenantId).catch(() => []);
        webhookCount = subs.length;
    }

    const openapi = buildOpenAPISpec(request, tenant);
    const docsChecklist = buildPartnerOnboardingChecklist(config, {
        brand,
        webhookCount,
        openapiServer: openapi.servers?.[0]?.url || '',
        apiDocsUrl: '/api-docs',
    });
    const certificateGate = evaluateProductionCertificateGate(config, {
        checklist: docsChecklist,
    });

    const checks = [];
    checks.push({
        surface: 'api-docs',
        ok: true,
        message: 'White-labeled API docs route is available at /api-docs',
    });
    checks.push({
        surface: 'openapi',
        ok: true,
        message: 'OpenAPI JSON spec is available at /api/openapi.json',
    });
    checks.push({
        surface: 'embed',
        ok: Array.isArray(embedOrigins) && embedOrigins.length > 0,
        message:
            Array.isArray(embedOrigins) && embedOrigins.length > 0
                ? `Embed origins configured (${embedOrigins.length})`
                : 'No embed.allowedEmbedOrigins configured for iframe embedding',
    });
    checks.push({
        surface: 'domain',
        ok: Boolean(domainRouting.appHostname),
        message: domainRouting.appHostname
            ? `Custom app hostname is configured (${domainRouting.appHostname})`
            : 'Custom app hostname is not configured yet',
    });
    checks.push({
        surface: 'mobile',
        ok: Boolean(mobile.pwaEnabled),
        message: mobile.pwaEnabled
            ? 'PWA integration is enabled'
            : 'PWA integration is disabled (enable mobile.pwaEnabled for install surface)',
    });
    checks.push({
        surface: 'webhooks',
        ok: webhookCount > 0,
        message:
            webhookCount > 0
                ? `Webhook subscriptions configured (${webhookCount})`
                : 'No webhook subscriptions configured yet',
    });
    checks.push({
        surface: 'production-certificate-gate',
        ok: certificateGate.allowed,
        message: certificateGate.allowed
            ? 'Production certificate gate passed.'
            : certificateGate.reason || 'Production certificate gate blocked provisioning.',
    });

    return {
        tenantId,
        checks,
        openapi,
        docs: {
            sections: docsChecklist.sections,
            missingSections: docsChecklist.missingSections,
            ready: docsChecklist.ready,
            links: supportLinks,
        },
        certificateGate,
        portalNav: {
            enabled: Boolean(
                operations.partnerAdminPortalEnabled ||
                operations.showPartnerAdminPortalLink ||
                config?.tenantIsolation?.organizationId
            ),
            href: '/partner/admin',
        },
        routes: {
            apiDocs: '/api-docs',
            openapi: '/api/openapi.json',
            usageDashboard: '/api/integrations/usage-dashboard',
            webhookDelivery: '/api/integrations/webhooks/delivery',
            embedConfig: '/.well-known/embed-config',
            partnerAdmin: '/partner/admin',
        },
    };
}

function renderApiDocsPage(request, env, tenant) {
    const embedBrand = resolveEmbedBrandConfig(request, env, tenant);
    const title = `${embedBrand.productName} API Docs`;
    const supportLinks = buildSupportLinkRows(embedBrand);

    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <style>
    :root {
      --brand-primary: ${escapeHtml(embedBrand.primaryColor)};
      --brand-accent: ${escapeHtml(embedBrand.accentColor)};
      --bg: #f8fafc;
      --card: #ffffff;
      --text: #0f172a;
      --muted: #475569;
      --border: #e2e8f0;
      --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Inter, Segoe UI, sans-serif; background: var(--bg); color: var(--text); }
    .wrap { max-width: 1120px; margin: 0 auto; padding: 1.75rem; }
    .hero { background: linear-gradient(130deg, var(--brand-primary), var(--brand-accent)); color: #fff; border-radius: 16px; padding: 1.5rem; margin-bottom: 1rem; }
    .hero h1 { margin: 0 0 0.4rem; font-size: 1.5rem; }
    .hero p { margin: 0; opacity: 0.92; }
    .grid { display: grid; gap: 1rem; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 1rem; }
    .card h2 { margin: 0 0 0.75rem; font-size: 1rem; }
    .mono { font-family: var(--mono); font-size: 0.84rem; background: #0b1220; color: #f8fafc; border-radius: 8px; padding: 0.8rem; overflow: auto; }
    .kv { margin: 0.35rem 0; color: var(--muted); font-size: 0.92rem; }
    .ok { color: #15803d; }
    .warn { color: #b45309; }
    .pill { display: inline-block; border-radius: 999px; padding: 0.2rem 0.65rem; font-size: 0.75rem; font-weight: 600; }
    .pill-ok { background: #dcfce7; color: #166534; }
    .pill-gap { background: #fef3c7; color: #92400e; }
    .support-links { display: flex; flex-wrap: wrap; gap: 0.5rem; }
    .support-link { display: inline-flex; align-items: center; border: 1px solid var(--border); border-radius: 999px; padding: 0.25rem 0.7rem; font-size: 0.8rem; }
    .footer { margin-top: 1rem; border-top: 1px solid var(--border); padding-top: 0.9rem; }
    a { color: var(--brand-primary); text-decoration: none; }
  </style>
</head>
<body>
  <main class="wrap">
    <section class="hero">
      <h1>${escapeHtml(embedBrand.productName)} API Docs</h1>
      <p>White-labeled reference for integration teams. Spec, provisioning, rate limits, and webhook health in one place.</p>
    </section>

    <section class="grid">
      <article class="card">
        <h2>OpenAPI Spec</h2>
        <div class="kv">JSON: <a href="/api/openapi.json" target="_blank" rel="noopener">/api/openapi.json</a></div>
        <pre class="mono" id="spec-summary">Loading spec summary...</pre>
      </article>

      <article class="card">
        <h2>Provisioning Check</h2>
        <div id="provisioning-status" class="kv">Running checks...</div>
        <div id="provisioning-list" class="kv"></div>
        <div id="docs-checklist" class="kv"></div>
      </article>

      <article class="card">
        <h2>Edge Rate Limits</h2>
        <div class="kv">Usage endpoint: <a href="/api/integrations/usage-dashboard" target="_blank" rel="noopener">/api/integrations/usage-dashboard</a></div>
        <div class="kv">Enforcement is applied globally by Worker middleware before route handlers run.</div>
      </article>

      <article class="card">
        <h2>Webhooks</h2>
        <div class="kv">Delivery status: <a href="/api/integrations/webhooks/delivery" target="_blank" rel="noopener">/api/integrations/webhooks/delivery</a></div>
        <div class="kv">Test delivery: <span class="mono">POST /api/integrations/webhooks/delivery/test</span></div>
      </article>

      <article class="card">
        <h2>Partner Support Links</h2>
        <div class="kv">All help/support surfaces below are sourced from tenant config.</div>
        <div class="support-links">${supportLinks}</div>
      </article>
    </section>

    <footer class="footer">
      <div class="kv">
        <a href="${escapeHtml(embedBrand.docsUrl || '/api-docs')}" target="_blank" rel="noopener">Documentation</a>
        ·
        <a href="/integrations">Integration Marketplace</a>
      </div>
    </footer>
  </main>

  <script>
    async function loadSpecSummary() {
      const el = document.getElementById('spec-summary');
      try {
        const res = await fetch('/api/openapi.json');
        const spec = await res.json();
        const pathCount = Object.keys(spec.paths || {}).length;
        const tagCount = (spec.tags || []).length;
        el.textContent = [
          'title: ' + (spec.info?.title || 'N/A'),
          'version: ' + (spec.info?.version || 'N/A'),
          'paths: ' + pathCount,
          'tags: ' + tagCount,
        ].join('\n');
      } catch (error) {
        el.textContent = 'Failed to load spec: ' + error.message;
      }
    }

    async function loadProvisioning() {
      const status = document.getElementById('provisioning-status');
      const list = document.getElementById('provisioning-list');
      const docs = document.getElementById('docs-checklist');
      try {
        const res = await fetch('/api/integrations/provisioning-check');
        const payload = await res.json();
        status.innerHTML = payload.complete
          ? '<span class="pill pill-ok">Provisioning complete</span>'
          : '<span class="pill pill-gap">Provisioning needs action</span>';

        list.innerHTML = (payload.checks || [])
          .map((check) => {
            const cls = check.ok ? 'ok' : 'warn';
            const marker = check.ok ? 'OK' : 'ACTION';
            return '<div class="kv ' + cls + '">[' + marker + '] ' + check.surface + ': ' + check.message + '</div>';
          })
          .join('');

        const missing = payload.docs?.missingSections || [];
        if (docs) {
          docs.innerHTML = missing.length
            ? '<div class="warn">Missing onboarding sections: ' + missing.join(', ') + '</div>'
            : '<div class="ok">Onboarding checklist is complete.</div>';
        }
      } catch (error) {
        status.textContent = 'Provisioning check failed: ' + error.message;
      }
    }

    loadSpecSummary();
    loadProvisioning();
  </script>
</body>
</html>`;
}

function renderIntegrationMarketplacePage(request, env, tenant, { embedded = false } = {}) {
    const embedBrand = resolveEmbedBrandConfig(request, env, tenant);
    const pageTitle = embedded
        ? `${embedBrand.productName} Embedded Integrations`
        : `${embedBrand.productName} Integration Marketplace`;
    const supportLinks = buildSupportLinkRows(embedBrand);

    return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${escapeHtml(pageTitle)}</title>
  <style>
    :root {
      --brand-primary: ${escapeHtml(embedBrand.primaryColor)};
      --brand-accent: ${escapeHtml(embedBrand.accentColor)};
      --bg: ${embedded ? '#f3f4f6' : '#f8fafc'};
      --card: #ffffff;
      --text: #0f172a;
      --muted: #475569;
      --border: #e2e8f0;
    }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: Inter, Segoe UI, sans-serif; background: var(--bg); color: var(--text); }
    .wrap { max-width: 1080px; margin: 0 auto; padding: 1.5rem; }
    .header { display: flex; align-items: center; justify-content: space-between; gap: 1rem; margin-bottom: 1rem; }
    .header-actions { display: flex; gap: 0.6rem; align-items: center; flex-wrap: wrap; }
    .header-actions a { border: 1px solid var(--border); border-radius: 999px; padding: 0.3rem 0.8rem; font-size: 0.8rem; }
    .title { margin: 0; font-size: 1.4rem; }
    .sub { margin: 0.3rem 0 0; color: var(--muted); }
    .grid { display: grid; gap: 1rem; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); }
    .card { background: var(--card); border: 1px solid var(--border); border-radius: 12px; padding: 1rem; }
    .card h2 { margin: 0 0 0.65rem; font-size: 1rem; }
    .card p { margin: 0 0 0.65rem; color: var(--muted); font-size: 0.92rem; }
    .tag { display: inline-block; border-radius: 999px; padding: 0.2rem 0.65rem; font-size: 0.75rem; background: #eff6ff; color: #1d4ed8; margin-bottom: 0.4rem; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 0.82rem; background: #0f172a; color: #e2e8f0; border-radius: 8px; padding: 0.55rem; overflow: auto; }
    .kv { margin-top: 0.4rem; color: var(--muted); font-size: 0.88rem; }
    .support-footer { margin-top: 1rem; border-top: 1px solid var(--border); padding-top: 0.9rem; }
    .support-links { display: flex; flex-wrap: wrap; gap: 0.5rem; }
    .support-link { display: inline-flex; align-items: center; border: 1px solid var(--border); border-radius: 999px; padding: 0.25rem 0.7rem; font-size: 0.8rem; }
  </style>
</head>
<body>
  <main class="wrap">
    <header class="header">
      <div>
        <h1 class="title">${escapeHtml(pageTitle)}</h1>
        <p class="sub">API docs, rate-limit telemetry, webhook delivery, and embeddable brand context.</p>
      </div>
      <div class="header-actions">
        <a href="/api-docs">API Docs</a>
        <a id="partner-admin-link" href="/partner/admin" style="display:none">Partner Admin Portal</a>
      </div>
    </header>

    <section class="grid">
      <article class="card">
        <span class="tag">Q1</span>
        <h2>White-labeled API docs</h2>
        <p>Brand-aware docs surface sourced from the active tenant config.</p>
        <div class="kv"><a href="/api-docs">Open /api-docs</a></div>
      </article>

      <article class="card">
        <span class="tag">Q2</span>
        <h2>Rate-limit usage dashboard</h2>
        <p>Edge throttling counters for this caller IP across route tiers.</p>
        <div class="kv" id="rate-limit-status">Loading /api/integrations/usage-dashboard...</div>
      </article>

      <article class="card">
        <span class="tag">Q3</span>
        <h2>Webhook delivery</h2>
        <p>Subscription status and recent delivery attempts for tenant webhooks.</p>
        <div class="kv" id="webhook-status">Loading /api/integrations/webhooks/delivery...</div>
      </article>

      <article class="card">
        <span class="tag">Q5</span>
        <h2>Embed branding context</h2>
        <p>Embedded surfaces can read the partner branding envelope from well-known config.</p>
        <pre class="mono">const res = await fetch('/.well-known/embed-config')
const brand = await res.json()
document.documentElement.style.setProperty('--brand-primary', brand.primaryColor)
document.title = brand.productName</pre>
      </article>
    </section>

    <footer class="support-footer">
      <div class="kv"><a href="${escapeHtml(embedBrand.docsUrl || '/api-docs')}" target="_blank" rel="noopener">Documentation</a></div>
      <div class="support-links">${supportLinks}</div>
    </footer>
  </main>

  <script>
    async function applyEmbeddedBranding() {
      const res = await fetch('/.well-known/embed-config');
      const brand = await res.json();
      document.documentElement.style.setProperty('--brand-primary', brand.primaryColor);
      document.title = brand.productName;
    }

    async function loadRateLimitStatus() {
      const el = document.getElementById('rate-limit-status');
      try {
        const res = await fetch('/api/integrations/usage-dashboard');
        const body = await res.json();
        if (!res.ok) {
          el.textContent = body.error || 'Unauthorized';
          return;
        }
        const busiest = (body.rateLimits?.tiers || []).sort((a, b) => (b.count || 0) - (a.count || 0))[0];
        if (!busiest) {
          el.textContent = 'No tier data available';
          return;
        }
        el.textContent = busiest.prefix + ': ' + busiest.count + '/' + busiest.maxRequests + ' used';
      } catch (error) {
        el.textContent = error.message;
      }
    }

    async function loadWebhookStatus() {
      const el = document.getElementById('webhook-status');
      try {
        const res = await fetch('/api/integrations/webhooks/delivery');
        const body = await res.json();
        if (!res.ok) {
          el.textContent = body.error || 'Unauthorized';
          return;
        }
        el.textContent = body.totals.active + ' active / ' + body.totals.paused + ' paused subscriptions';
      } catch (error) {
        el.textContent = error.message;
      }
    }

    async function loadPortalNav() {
      const link = document.getElementById('partner-admin-link');
      if (!link) {
        return;
      }
      try {
        const res = await fetch('/api/integrations/provisioning-gate');
        const payload = await res.json();
        if (!res.ok) {
          return;
        }
        if (payload.portalNav?.enabled) {
          link.style.display = 'inline-flex';
          link.href = payload.portalNav.href || '/partner/admin';
        }
      } catch (_) {
        // Non-fatal: nav link stays hidden.
      }
    }

    applyEmbeddedBranding().catch(() => {});
    loadRateLimitStatus();
    loadWebhookStatus();
    loadPortalNav();
  </script>
</body>
</html>`;
}

export function handleApiDocsPage(request, env, tenant) {
    return new Response(renderApiDocsPage(request, env, tenant), {
        status: 200,
        headers: HTML_HEADERS,
    });
}

export function handleIntegrationMarketplacePage(request, env, tenant) {
    return new Response(renderIntegrationMarketplacePage(request, env, tenant), {
        status: 200,
        headers: HTML_HEADERS,
    });
}

export function handleEmbeddedIntegrationMarketplacePage(request, env, tenant) {
    return new Response(renderIntegrationMarketplacePage(request, env, tenant, { embedded: true }), {
        status: 200,
        headers: HTML_HEADERS,
    });
}

export async function handleProvisioningCheck(request, env, tenant) {
    const assessment = await buildProvisioningAssessment(request, env, tenant);

    return json(
        {
            ok: true,
            tenantId: assessment.tenantId,
            complete: assessment.checks.every((check) => check.ok),
            checks: assessment.checks,
            openapi: {
                title: assessment.openapi.info?.title || '',
                version: assessment.openapi.info?.version || '',
                server: assessment.openapi.servers?.[0]?.url || '',
            },
            docs: assessment.docs,
            certificateGate: assessment.certificateGate,
            portalNav: assessment.portalNav,
            routes: assessment.routes,
        },
        200,
        { 'Cache-Control': 'no-store' }
    );
}

export async function handleProvisioningGate(request, env, tenant) {
    const assessment = await buildProvisioningAssessment(request, env, tenant);
    return json(
        {
            ok: true,
            tenantId: assessment.tenantId,
            certificateGate: assessment.certificateGate,
            docs: assessment.docs,
            portalNav: assessment.portalNav,
            routes: {
                partnerAdmin: assessment.routes.partnerAdmin,
            },
        },
        200,
        { 'Cache-Control': 'no-store' }
    );
}

export async function handleRateLimitUsageDashboard(request, env, tenant) {
    const url = new URL(request.url);
    const paths = String(url.searchParams.get('paths') || '')
        .split(',')
        .map((segment) => segment.trim())
        .filter(Boolean);

    const rateLimits = await getRateLimitUsageSnapshot(request, env, tenant, paths);

    return json(
        {
            ok: true,
            rateLimits,
        },
        200,
        { 'Cache-Control': 'no-store' }
    );
}

export async function handleWebhookDeliveryOverview(request, env, tenant) {
    const tenantId = resolveTenantId(tenant, env);
    if (!tenantId) {
        return json({ ok: false, error: 'Tenant not resolved' }, 500);
    }

    if (!env.KV_NOTIFICATIONS) {
        return json({ ok: false, error: 'KV_NOTIFICATIONS is not configured' }, 500);
    }

    const subscriptions = await listWebhookSubscriptions(env.KV_NOTIFICATIONS, tenantId).catch(() => []);
    const enriched = await Promise.all(
        subscriptions.map(async (subscription) => {
            const latest = await loadRecentDeliveryLog(env.KV_NOTIFICATIONS, subscription.id);
            return {
                ...subscription,
                latestDelivery: latest
                    ? {
                        event: latest.event,
                        success: Boolean(latest.success),
                        timestamp: latest.timestamp || '',
                        deliveryId: latest.deliveryId || '',
                    }
                    : null,
            };
        })
    );

    const active = enriched.filter((sub) => sub.status === 'active').length;
    const paused = enriched.filter((sub) => sub.status === 'paused').length;

    return json(
        {
            ok: true,
            tenantId,
            totals: {
                subscriptions: enriched.length,
                active,
                paused,
            },
            subscriptions: enriched,
        },
        200,
        { 'Cache-Control': 'no-store' }
    );
}

export async function handleWebhookDeliveryTest(request, env, tenant, executionCtx = null) {
    const tenantId = resolveTenantId(tenant, env);
    if (!tenantId) {
        return json({ ok: false, error: 'Tenant not resolved' }, 500);
    }

    if (!env.KV_NOTIFICATIONS) {
        return json({ ok: false, error: 'KV_NOTIFICATIONS is not configured' }, 500);
    }

    let body = {};
    try {
        body = await request.json();
    } catch {
        body = {};
    }

    const canonicalEvent = String(body.event || 'digest.sent').trim() || 'digest.sent';
    const payload =
        body.payload && typeof body.payload === 'object'
            ? body.payload
            : {
                test: true,
                source: 'integration-marketplace',
                timestamp: new Date().toISOString(),
            };

    const webhookConfig = tenant?.config?.communications?.webhooks || {};
    const result = await deliverWebhookEvent(
        env.KV_NOTIFICATIONS,
        tenantId,
        canonicalEvent,
        payload,
        webhookConfig,
        executionCtx
    );

    return json(
        {
            ok: true,
            tenantId,
            event: canonicalEvent,
            ...result,
        },
        200,
        { 'Cache-Control': 'no-store' }
    );
}

export function handleEmbedConfig(request, env, tenant) {
    return json(resolveEmbedBrandConfig(request, env, tenant), 200, {
        'Cache-Control': 'no-store',
    });
}
