import { brandCSSOverrides, resolveBrand } from '@internal/cloudflare-wl-platform/brand';
import { TTL } from '../config/ttl.mjs';
import { escapeHtml } from '../utils/sanitize.mjs';
import {
    AI_METHODOLOGY,
    COMPLIANCE_DEFAULTS,
    COMPLIANCE_LAST_UPDATED,
    COMPLIANCE_PAGES,
    COMPLIANCE_PATHS,
    COMPLIANCE_POLICY_VERSION,
    CONSENT_FIELD_LIMITS,
    CONSENT_LOG,
    CONSENT_SCOPE_ALLOWLIST,
    PUBLIC_CHANGELOG,
    PUBLIC_INCIDENTS,
    RELIABILITY_TARGETS,
    STATUS_FEED,
} from '../config/compliance.mjs';
import { JOURNEY_EVENTS, logJourneyEvent } from './journey-tracker.mjs';

function jsonResponse(payload, status = 200) {
    return new Response(JSON.stringify(payload), {
        status,
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
}

function safeString(value, maxLen = 160) {
    if (typeof value !== 'string') {
        return '';
    }
    return value.trim().slice(0, maxLen);
}

function safePath(value) {
    const path = safeString(value, CONSENT_FIELD_LIMITS.PAGE);
    if (!path || !path.startsWith('/')) {
        return '/';
    }
    return path;
}

function contactEmailFromBrand(brand, env) {
    const raw =
        safeString(env?.PRIVACY_CONTACT_EMAIL, 120) ||
        safeString(brand?.supportEmail, 120) ||
        safeString(env?.SUPPORT_EMAIL, 120) ||
        COMPLIANCE_DEFAULTS.CONTACT_EMAIL;
    const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw);
    return valid ? raw : COMPLIANCE_DEFAULTS.CONTACT_EMAIL;
}

function detectContentLanguage(request) {
    const value = safeString(request.headers.get('Accept-Language'), CONSENT_FIELD_LIMITS.LOCALE)
        .toLowerCase();
    if (!value) {
        return COMPLIANCE_DEFAULTS.CONTENT_LANGUAGE;
    }

    const first = value.split(',')[0]?.trim() || '';
    const primary = first.split('-')[0] || '';
    return /^[a-z]{2}$/.test(primary) ? primary : COMPLIANCE_DEFAULTS.CONTENT_LANGUAGE;
}

function resolveConsentScope(value) {
    const requested =
        safeString(value || COMPLIANCE_DEFAULTS.CONSENT_SCOPE_DEFAULT, CONSENT_FIELD_LIMITS.SCOPE) ||
        COMPLIANCE_DEFAULTS.CONSENT_SCOPE_DEFAULT;

    if (CONSENT_SCOPE_ALLOWLIST.includes(requested)) {
        return requested;
    }

    return COMPLIANCE_DEFAULTS.CONSENT_SCOPE_DEFAULT;
}

function severityTagClass(severity) {
    if (severity === 'major') {
        return 'danger';
    }
    if (severity === 'minor') {
        return 'warn';
    }
    return 'ok';
}

function renderNav(workerUrl, currentPath) {
    const links = Object.values(COMPLIANCE_PAGES).map((page) => ({
        label: page.navLabel,
        path: page.path,
    }));

    return links
        .map(({ label, path }) => {
            const active = path === currentPath ? ' class="active"' : '';
            return `<a href="${workerUrl}${path}"${active}>${escapeHtml(label)}</a>`;
        })
        .join('');
}

function renderLayout({
    workerUrl,
    currentPath,
    title,
    description,
    brandName,
    bodyHtml,
    contentLanguage,
    brandCss,
}) {
    const navHtml = renderNav(workerUrl, currentPath);

    return `<!DOCTYPE html>
<html lang="${escapeHtml(contentLanguage)}">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)} - ${escapeHtml(brandName)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <meta name="robots" content="index,follow">
  <link rel="canonical" href="${workerUrl}${currentPath}">
  <style>
    :root {
      --bg: #0c0f17;
      --surface: #151923;
      --border: #262d3d;
      --text: #e8ecf4;
      --muted: #94a3b8;
      --accent: #3b82f6;
      --ok: #10b981;
      --warn: #f59e0b;
      --danger: #ef4444;
    }
    ${brandCss || ''}
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.55;
    }
    .wrap {
      max-width: 960px;
      margin: 0 auto;
      padding: 24px 16px 64px;
    }
    .top {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 20px;
    }
    .brand {
      font-weight: 700;
      color: var(--accent);
      text-decoration: none;
    }
    nav {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
    }
    nav a {
      color: var(--muted);
      text-decoration: none;
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 6px 10px;
      font-size: 13px;
    }
    nav a.active,
    nav a:hover {
      color: var(--text);
      border-color: var(--accent);
    }
    .hero {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 20px;
      margin-bottom: 16px;
    }
    .hero h1 {
      margin: 0 0 8px;
      font-size: 28px;
      line-height: 1.2;
    }
    .hero p {
      margin: 0;
      color: var(--muted);
    }
    .meta {
      margin-top: 10px;
      font-size: 13px;
      color: var(--muted);
    }
    .panel {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 18px;
      margin-bottom: 12px;
    }
    .panel h2 {
      margin: 0 0 10px;
      font-size: 20px;
    }
    .panel h3 {
      margin: 14px 0 6px;
      font-size: 16px;
    }
    .panel p,
    .panel li {
      color: var(--muted);
      font-size: 15px;
    }
    ul { margin: 0; padding-left: 20px; }
    table {
      width: 100%;
      border-collapse: collapse;
      margin-top: 10px;
      font-size: 14px;
    }
    th,
    td {
      border: 1px solid var(--border);
      padding: 8px;
      text-align: left;
      vertical-align: top;
    }
    th {
      color: var(--text);
      background: rgba(255, 255, 255, 0.02);
    }
    .tag {
      display: inline-block;
      font-size: 12px;
      border-radius: 999px;
      padding: 2px 8px;
      border: 1px solid var(--border);
      margin-left: 6px;
      color: var(--muted);
    }
    .tag.ok { color: var(--ok); }
    .tag.warn { color: var(--warn); }
    .tag.danger { color: var(--danger); }
    .links {
      display: grid;
      gap: 10px;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      margin-top: 8px;
    }
    .link-card {
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 12px;
      text-decoration: none;
      color: var(--text);
      background: rgba(255, 255, 255, 0.01);
    }
    .link-card:hover {
      border-color: var(--accent);
    }
    .link-card .sub {
      color: var(--muted);
      font-size: 13px;
      margin-top: 4px;
    }
    .footer {
      margin-top: 18px;
      color: var(--muted);
      font-size: 13px;
    }
    .footer a { color: var(--muted); }
  </style>
</head>
<body>
  <main class="wrap">
    <div class="top">
      <a class="brand" href="${workerUrl}/">${escapeHtml(brandName)}</a>
      <nav>${navHtml}</nav>
    </div>
    <section class="hero">
      <h1>${escapeHtml(title)}</h1>
      <p>${escapeHtml(description)}</p>
      <div class="meta">Policy version ${escapeHtml(COMPLIANCE_POLICY_VERSION)} | Last updated ${escapeHtml(COMPLIANCE_LAST_UPDATED)}</div>
    </section>
    ${bodyHtml}
    <div class="footer">
      <a href="${workerUrl}${COMPLIANCE_PATHS.TRUST}">Trust</a> |
      <a href="${workerUrl}${COMPLIANCE_PATHS.PRIVACY}">Privacy</a> |
      <a href="${workerUrl}${COMPLIANCE_PATHS.SECURITY}">Security</a> |
      <a href="${workerUrl}${COMPLIANCE_PATHS.DATA_PRACTICES}">Data Practices</a> |
      <a href="${workerUrl}${COMPLIANCE_PATHS.CONSENT}">Consent</a> |
      <a href="${workerUrl}${COMPLIANCE_PATHS.STATUS}">Status</a> |
      <a href="${workerUrl}${COMPLIANCE_PATHS.CHANGELOG}">Changelog</a> |
      <a href="${workerUrl}${COMPLIANCE_PATHS.METHODOLOGY}">Methodology</a> |
      <a href="${workerUrl}${COMPLIANCE_PATHS.EVIDENCE}">Evidence</a>
    </div>
  </main>
</body>
</html>`;
}

function trustBody(workerUrl, contactEmail) {
    return `<section class="panel">
      <h2>Live Product Evidence</h2>
      <p>These links are public and live right now. They exist so prospects and security reviewers can validate product execution before connecting OAuth data.</p>
      <div class="links">
        <a class="link-card" href="${workerUrl}/cockpit">
          <strong>Live Demo Cockpit</strong>
          <div class="sub">Read-only product surface with current diagnostics.</div>
        </a>
        <a class="link-card" href="${workerUrl}/health">
          <strong>Platform Health Endpoint</strong>
          <div class="sub">Machine-readable service health and runtime state.</div>
        </a>
        <a class="link-card" href="${workerUrl}/api/ai/status">
          <strong>AI Availability Endpoint</strong>
          <div class="sub">Current AI capability and connectivity status.</div>
        </a>
        <a class="link-card" href="${workerUrl}/my">
          <strong>Public Beta Onboarding</strong>
          <div class="sub">Google sign-in flow for first-party GSC data onboarding.</div>
        </a>
        <a class="link-card" href="${workerUrl}${COMPLIANCE_PATHS.STATUS}">
          <strong>Reliability Status</strong>
          <div class="sub">SLO targets, incident summaries, and live status references.</div>
        </a>
        <a class="link-card" href="${workerUrl}${COMPLIANCE_PATHS.CHANGELOG}">
          <strong>Public Changelog</strong>
          <div class="sub">User-visible release history and shipping cadence.</div>
        </a>
      </div>
    </section>
    <section class="panel">
      <h2>Trust and Compliance Surfaces</h2>
      <ul>
        <li>Privacy policy reflects current OAuth and analytics data handling. <span class="tag ok">chk-v2-256</span></li>
        <li>PII inventory is published with retention and controls. <span class="tag ok">chk-v2-250</span></li>
        <li>Consent events are recorded before OAuth initiation. <span class="tag ok">chk-v2-253</span></li>
      </ul>
    </section>
    <section class="panel">
      <h2>Security Contact</h2>
      <p>Report security concerns to <a href="mailto:${escapeHtml(contactEmail)}">${escapeHtml(contactEmail)}</a>. Vulnerability reports are triaged daily.</p>
      <p>Machine-readable disclosure policy: <a href="${workerUrl}${COMPLIANCE_PATHS.SECURITY_TXT_WELL_KNOWN}">${escapeHtml(COMPLIANCE_PATHS.SECURITY_TXT_WELL_KNOWN)}</a>.</p>
    </section>`;
}

function privacyBody(contactEmail) {
    return `<section class="panel">
      <h2>What We Collect</h2>
      <ul>
        <li>Account identity and session metadata required to authenticate users.</li>
        <li>Google Search Console OAuth tokens and selected site references after user approval.</li>
        <li>Search performance metrics (queries, clicks, impressions, CTR, position) for dashboards and recommendations.</li>
        <li>Optional integration credentials users provide for additional sources, such as Cloudflare or GA4.</li>
        <li>Product telemetry and audit logs needed for reliability, abuse detection, and support.</li>
      </ul>
    </section>
    <section class="panel">
      <h2>How We Use Data</h2>
      <ul>
        <li>Deliver visibility diagnostics, recommendations, and product analytics requested by the user.</li>
        <li>Maintain service reliability, monitor incidents, and prevent abuse.</li>
        <li>Support user requests such as disconnection, troubleshooting, and account recovery.</li>
      </ul>
      <p>We do not sell customer data.</p>
    </section>
    <section class="panel">
      <h2>Retention and Deletion</h2>
      <ul>
        <li>OAuth and session records follow platform TTL controls and explicit disconnect actions.</li>
        <li>Consent events are retained to provide an auditable record of disclosures accepted before OAuth flows.</li>
        <li>Users can disconnect OAuth at any time, which revokes active usage from the product.</li>
      </ul>
      <h3>Privacy Requests</h3>
      <p>Email <a href="mailto:${escapeHtml(contactEmail)}">${escapeHtml(contactEmail)}</a> for data access or deletion requests.</p>
    </section>`;
}

function securityBody(workerUrl, contactEmail) {
    return `<section class="panel">
      <h2>Security Controls</h2>
      <ul>
        <li>HTTPS-only transport and strict security headers on application routes.</li>
        <li>Scoped OAuth flows with state validation and provider-specific callback checks.</li>
        <li>Session and token storage in managed platform services with explicit TTL rules.</li>
        <li>Administrative route protection using bearer auth and service-binding checks.</li>
        <li>Operational logging and diagnostics for incident response.</li>
      </ul>
    </section>
    <section class="panel">
      <h2>Data Protection Practices</h2>
      <ul>
        <li>Least-privilege integration model: users connect only the providers they choose.</li>
        <li>User-facing disconnect controls to terminate OAuth access on demand.</li>
        <li>Rate limiting and abuse guards on public endpoints.</li>
      </ul>
    </section>
    <section class="panel">
      <h2>Disclosure and Contact</h2>
      <p>Security reports: <a href="mailto:${escapeHtml(contactEmail)}">${escapeHtml(contactEmail)}</a>.</p>
      <p>Disclosure policy: <a href="${workerUrl}${COMPLIANCE_PATHS.SECURITY_TXT_WELL_KNOWN}">${escapeHtml(COMPLIANCE_PATHS.SECURITY_TXT_WELL_KNOWN)}</a>.</p>
    </section>`;
}

function dataPracticesBody() {
    return `<section class="panel">
      <h2>PII and Sensitive Data Catalog</h2>
      <p>This catalog documents major data classes handled by the product and maps them to purpose and control surfaces.</p>
      <table>
        <thead>
          <tr>
            <th>Data Class</th>
            <th>Examples</th>
            <th>Purpose</th>
            <th>Control Surface</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>User Identity</td>
            <td>Email, account display name</td>
            <td>Authentication, session continuity</td>
            <td>Session/logout routes, remember-me controls</td>
          </tr>
          <tr>
            <td>OAuth Credentials</td>
            <td>Provider refresh/access token metadata</td>
            <td>Fetch authorized analytics data</td>
            <td>OAuth disconnect and token lifecycle handlers</td>
          </tr>
          <tr>
            <td>Search Performance</td>
            <td>Queries, clicks, impressions, CTR</td>
            <td>Diagnostics, recommendations, trend analysis</td>
            <td>Dashboard APIs and data retention TTLs</td>
          </tr>
          <tr>
            <td>Integration Inputs</td>
            <td>Cloudflare token, zone ID, GA4 property ID</td>
            <td>Optional data-source enrichment</td>
            <td>User-initiated integration setup and removal</td>
          </tr>
          <tr>
            <td>Consent Records</td>
            <td>Consent ID, timestamp, scope, policy version</td>
            <td>Evidence of disclosure acceptance</td>
            <td>Consent capture endpoint and compliance log</td>
          </tr>
        </tbody>
      </table>
    </section>
    <section class="panel">
      <h2>Catalog Governance</h2>
      <ul>
        <li>Catalog updates are required when new integrations or identifiers are added.</li>
        <li>Policy version is published on all trust pages and included in consent logs.</li>
        <li>Retention windows are aligned with named TTL constants in platform config.</li>
      </ul>
    </section>`;
}

function consentBody(workerUrl) {
    return `<section class="panel">
      <h2>How Consent Is Captured</h2>
      <ol>
        <li>User reviews disclosures and checks the consent box on the landing page.</li>
        <li>Client calls <code>/api/compliance/consent</code> before OAuth initiation.</li>
        <li>Server records a consent event with policy version, scope, and timestamp.</li>
        <li>OAuth flow starts only after consent capture succeeds.</li>
      </ol>
    </section>
    <section class="panel">
      <h2>Recorded Fields</h2>
      <table>
        <thead>
          <tr>
            <th>Field</th>
            <th>Description</th>
          </tr>
        </thead>
        <tbody>
          <tr><td>consentId</td><td>Unique audit identifier returned to the client.</td></tr>
          <tr><td>acceptedAt</td><td>ISO timestamp for disclosure acceptance.</td></tr>
          <tr><td>policyVersion</td><td>Published policy revision accepted by the user.</td></tr>
          <tr><td>scope</td><td>Connection context, such as gsc-oauth or ga4-oauth.</td></tr>
          <tr><td>page</td><td>Page path where consent was accepted.</td></tr>
          <tr><td>userAgent</td><td>Truncated user-agent string for audit context.</td></tr>
          <tr><td>ipHash</td><td>SHA-256 hash of client IP (raw IP is not stored).</td></tr>
        </tbody>
      </table>
    </section>
    <section class="panel">
      <h2>Review Surfaces</h2>
      <ul>
        <li>Human-readable policy pages: <a href="${workerUrl}${COMPLIANCE_PATHS.PRIVACY}">Privacy</a>, <a href="${workerUrl}${COMPLIANCE_PATHS.SECURITY}">Security</a>, <a href="${workerUrl}${COMPLIANCE_PATHS.DATA_PRACTICES}">Data Practices</a>.</li>
        <li>Operational trust page: <a href="${workerUrl}${COMPLIANCE_PATHS.TRUST}">Trust Center</a>.</li>
        <li>Product transparency pages: <a href="${workerUrl}${COMPLIANCE_PATHS.STATUS}">Status</a>, <a href="${workerUrl}${COMPLIANCE_PATHS.CHANGELOG}">Changelog</a>, <a href="${workerUrl}${COMPLIANCE_PATHS.METHODOLOGY}">Methodology</a>, <a href="${workerUrl}${COMPLIANCE_PATHS.EVIDENCE}">Evidence</a>.</li>
      </ul>
    </section>`;
}

function statusBody(workerUrl) {
    const incidentRows = PUBLIC_INCIDENTS.map((incident) => {
        const severity = safeString(incident.severity, 20) || 'info';
        const tagClass = severityTagClass(severity);
        return `<tr>
      <td>${escapeHtml(incident.date)}</td>
      <td><span class="tag ${tagClass}">${escapeHtml(severity)}</span></td>
      <td>${escapeHtml(incident.summary)}</td>
      <td>${escapeHtml(incident.impact)}</td>
      <td>${escapeHtml(incident.resolution)}</td>
    </tr>`;
    }).join('');

    return `<section class="panel">
      <h2>Reliability Targets</h2>
      <ul>
        <li>Availability SLO target: <strong>${escapeHtml(RELIABILITY_TARGETS.AVAILABILITY_SLO)}</strong>.</li>
        <li>Incident response target: <strong>${escapeHtml(RELIABILITY_TARGETS.INCIDENT_RESPONSE_TARGET)}</strong>.</li>
        <li>Status page cache window: <strong>${escapeHtml(String(RELIABILITY_TARGETS.STATUS_PAGE_CACHE_SECONDS))} seconds</strong>.</li>
      </ul>
    </section>
    <section class="panel">
      <h2>Live Status Surfaces</h2>
      <div class="links">
        <a class="link-card" href="${workerUrl}${COMPLIANCE_PATHS.STATUS_JSON}">
          <strong>${escapeHtml(COMPLIANCE_PATHS.STATUS_JSON)}</strong>
          <div class="sub">Machine-readable status feed for external monitors and integrations.</div>
        </a>
        <a class="link-card" href="${workerUrl}/health">
          <strong>/health</strong>
          <div class="sub">Primary service health payload for uptime checks.</div>
        </a>
        <a class="link-card" href="${workerUrl}/api/ai/status">
          <strong>/api/ai/status</strong>
          <div class="sub">AI provider readiness and capability status.</div>
        </a>
        <a class="link-card" href="${workerUrl}${COMPLIANCE_PATHS.SECURITY}">
          <strong>Security Controls</strong>
          <div class="sub">Public security controls and disclosure contact.</div>
        </a>
      </div>
    </section>
    <section class="panel">
      <h2>Recent Incident Log</h2>
      <table>
        <thead>
          <tr>
            <th>Date</th>
            <th>Severity</th>
            <th>Summary</th>
            <th>Impact</th>
            <th>Resolution</th>
          </tr>
        </thead>
        <tbody>
          ${incidentRows}
        </tbody>
      </table>
    </section>`;
}

function inferPublicStatusLevel(incidents) {
    if (incidents.some((incident) => incident.severity === 'major')) {
        return 'degraded';
    }
    return 'operational';
}

function resolveStatusFeedAllowOrigin(request, env) {
  const requestOrigin = new URL(request.url).origin;
  const appUrl = safeString(env?.APP_URL, 200);
  const originHeader = safeString(request.headers.get('Origin'), 200);
  const allowedOrigins = new Set([requestOrigin, appUrl].filter(Boolean));

  if (originHeader && allowedOrigins.has(originHeader)) {
    return originHeader;
  }

  return appUrl || requestOrigin;
}

function buildStatusFeedCorsHeaders(request, env) {
  return {
    'Access-Control-Allow-Origin': resolveStatusFeedAllowOrigin(request, env),
    'Access-Control-Allow-Methods': STATUS_FEED.CORS_ALLOW_METHODS,
    'Access-Control-Allow-Headers': STATUS_FEED.CORS_ALLOW_HEADERS,
    Vary: STATUS_FEED.CORS_VARY,
  };
}

function buildSitemapXml(request) {
  const workerUrl = new URL(request.url).origin;
  const nowIso = new Date().toISOString();
  const paths = [
    '/',
    COMPLIANCE_PATHS.TRUST,
    COMPLIANCE_PATHS.PRIVACY,
    COMPLIANCE_PATHS.SECURITY,
    COMPLIANCE_PATHS.DATA_PRACTICES,
    COMPLIANCE_PATHS.CONSENT,
    COMPLIANCE_PATHS.STATUS,
    COMPLIANCE_PATHS.STATUS_JSON,
    COMPLIANCE_PATHS.CHANGELOG,
    COMPLIANCE_PATHS.METHODOLOGY,
    COMPLIANCE_PATHS.EVIDENCE,
    COMPLIANCE_PATHS.SECURITY_TXT_WELL_KNOWN,
  ];

  const urlEntries = paths
    .map((path) => {
      const loc = `${workerUrl}${path}`;
      return `  <url><loc>${escapeHtml(loc)}</loc><lastmod>${nowIso}</lastmod></url>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urlEntries}\n</urlset>\n`;
}

function buildStatusJsonPayload(request, env, tenant) {
    const workerUrl = new URL(request.url).origin;
    const brand = resolveBrand(env, tenant);
    const brandName = brand.productName || 'Visibility Engine';
    const incidents = PUBLIC_INCIDENTS.map((incident) => ({
        date: safeString(incident.date, 40),
        severity: safeString(incident.severity, 20) || 'info',
        summary: safeString(incident.summary, 260),
        impact: safeString(incident.impact, 260),
        resolution: safeString(incident.resolution, 260),
    }));

    return {
        schemaVersion: STATUS_FEED.SCHEMA_VERSION,
        service: brandName,
        status: inferPublicStatusLevel(incidents),
        generatedAt: new Date().toISOString(),
        lastUpdated: COMPLIANCE_LAST_UPDATED,
        policyVersion: COMPLIANCE_POLICY_VERSION,
        reliabilityTargets: {
            availabilitySLO: RELIABILITY_TARGETS.AVAILABILITY_SLO,
            incidentResponseTarget: RELIABILITY_TARGETS.INCIDENT_RESPONSE_TARGET,
            cacheSeconds: RELIABILITY_TARGETS.STATUS_PAGE_CACHE_SECONDS,
        },
        endpoints: {
            statusPage: `${workerUrl}${COMPLIANCE_PATHS.STATUS}`,
            health: `${workerUrl}/health`,
            aiStatus: `${workerUrl}/api/ai/status`,
        },
        incidents,
    };
}

function changelogBody() {
    const releases = PUBLIC_CHANGELOG.map((release) => {
        const highlights = Array.isArray(release.highlights)
            ? release.highlights.map((item) => `<li>${escapeHtml(item)}</li>`).join('')
            : '';
        return `<section class="panel">
      <h2>${escapeHtml(release.date)} <span class="tag ok">${escapeHtml(release.version)}</span></h2>
      <p><strong>${escapeHtml(release.title)}</strong></p>
      <ul>${highlights}</ul>
    </section>`;
    }).join('');

    return `<section class="panel">
      <h2>Release Cadence</h2>
      <p>Every entry below tracks externally visible changes that affect onboarding trust, diagnostics, security posture, or recommendation quality.</p>
    </section>
    ${releases}`;
}

function methodologyBody(_workerUrl, _contactEmail, brandName) {
    const pipeline = AI_METHODOLOGY.PIPELINE_STEPS.map((step) => `<li>${escapeHtml(step)}</li>`).join('');
    const differentiators = AI_METHODOLOGY.DIFFERENTIATORS.map((item) => `<li>${escapeHtml(item)}</li>`).join('');
    const sampleOutputs = AI_METHODOLOGY.SAMPLE_OUTPUTS.map((item) => `<li>${escapeHtml(item)}</li>`).join('');
    const promptSurfaces = AI_METHODOLOGY.PROMPT_SURFACES.map((path) => `<li><code>${escapeHtml(path)}</code></li>`).join('');

    return `<section class="panel">
      <h2>How ${escapeHtml(brandName)} Generates Guidance</h2>
      <ol>
        ${pipeline}
      </ol>
    </section>
    <section class="panel">
      <h2>Why This Is Not Generic LLM Output</h2>
      <ul>
        ${differentiators}
      </ul>
    </section>
    <section class="panel">
      <h2>Prompt and Logic Surfaces</h2>
      <p>These source modules are versioned in the repository and updated through standard code review workflows.</p>
      <ul>
        ${promptSurfaces}
      </ul>
    </section>
    <section class="panel">
      <h2>Representative Output Types</h2>
      <ul>
        ${sampleOutputs}
      </ul>
    </section>`;
}

function evidenceBody(workerUrl, _contactEmail, brandName) {
    return `<section class="panel">
      <h2>Live Verification Checklist</h2>
      <ol>
        <li>Open <a href="${workerUrl}/cockpit">/cockpit</a> to review current diagnostic surfaces.</li>
        <li>Check <a href="${workerUrl}/health">/health</a> and <a href="${workerUrl}/api/ai/status">/api/ai/status</a> for runtime status.</li>
        <li>Review compliance pages before OAuth onboarding at <a href="${workerUrl}${COMPLIANCE_PATHS.TRUST}">Trust Center</a>.</li>
      </ol>
    </section>
    <section class="panel">
      <h2>Evidence Categories</h2>
      <div class="links">
        <a class="link-card" href="${workerUrl}${COMPLIANCE_PATHS.STATUS}">
          <strong>Reliability Evidence</strong>
          <div class="sub">Targets, incidents, and machine-readable health endpoints.</div>
        </a>
        <a class="link-card" href="${workerUrl}${COMPLIANCE_PATHS.CHANGELOG}">
          <strong>Velocity Evidence</strong>
          <div class="sub">Timestamped release notes for user-visible changes.</div>
        </a>
        <a class="link-card" href="${workerUrl}${COMPLIANCE_PATHS.METHODOLOGY}">
          <strong>Intelligence Evidence</strong>
          <div class="sub">Pipeline and prompt surfaces behind recommendation generation.</div>
        </a>
        <a class="link-card" href="${workerUrl}${COMPLIANCE_PATHS.CONSENT}">
          <strong>Compliance Evidence</strong>
          <div class="sub">Consent capture flow and auditable disclosure acceptance records.</div>
        </a>
      </div>
    </section>
    <section class="panel">
      <h2>Public Beta Access</h2>
      <p>${escapeHtml(brandName)} onboarding is available at <a href="${workerUrl}/my">/my</a>. OAuth initiation is disclosure-gated and consent is captured before provider redirects.</p>
    </section>`;
}

function pageResponse(request, env, tenant, pageConfig, bodyHtmlBuilder) {
    const workerUrl = new URL(request.url).origin;
    const brand = resolveBrand(env, tenant);
    const contentLanguage = detectContentLanguage(request);
    const brandName = brand.productName || 'Visibility Engine';
    const contactEmail = contactEmailFromBrand(brand, env);
    const html = renderLayout({
        workerUrl,
        currentPath: pageConfig.path,
        title: pageConfig.title,
        description: pageConfig.description,
        brandName,
        bodyHtml: bodyHtmlBuilder(workerUrl, contactEmail, brandName),
        contentLanguage,
        brandCss: brandCSSOverrides(brand),
    });

    return new Response(html, {
        status: 200,
        headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Language': contentLanguage,
            'Cache-Control': `public, max-age=${COMPLIANCE_DEFAULTS.PAGE_CACHE_SECONDS}`,
        },
    });
}

export function handleTrustPage(request, env, tenant) {
    return pageResponse(request, env, tenant, COMPLIANCE_PAGES.TRUST, trustBody);
}

export function handlePrivacyPage(request, env, tenant) {
    return pageResponse(
        request,
        env,
        tenant,
        COMPLIANCE_PAGES.PRIVACY,
        (_workerUrl, contactEmail) => privacyBody(contactEmail)
    );
}

export function handleSecurityPage(request, env, tenant) {
    return pageResponse(request, env, tenant, COMPLIANCE_PAGES.SECURITY, securityBody);
}

export function handleDataPracticesPage(request, env, tenant) {
    return pageResponse(request, env, tenant, COMPLIANCE_PAGES.DATA_PRACTICES, () =>
        dataPracticesBody()
    );
}

export function handleConsentPage(request, env, tenant) {
    return pageResponse(request, env, tenant, COMPLIANCE_PAGES.CONSENT, consentBody);
}

export function handleStatusPage(request, env, tenant) {
    return pageResponse(request, env, tenant, COMPLIANCE_PAGES.STATUS, statusBody);
}

export function handleStatusJson(request, env, tenant) {
    const payload = buildStatusJsonPayload(request, env, tenant);
  const corsHeaders = buildStatusFeedCorsHeaders(request, env);
    return new Response(JSON.stringify(payload), {
        status: 200,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': `public, max-age=${COMPLIANCE_DEFAULTS.PAGE_CACHE_SECONDS}`,
      ...corsHeaders,
        },
    });
}

export function handleStatusJsonOptions(request, env) {
  const normalizedRequest =
    request || new Request('https://visibility.clodo.dev/status.json', { method: 'OPTIONS' });
  const corsHeaders = buildStatusFeedCorsHeaders(normalizedRequest, env || {});
    return new Response(null, {
        status: 204,
        headers: {
            'Cache-Control': `public, max-age=${COMPLIANCE_DEFAULTS.PAGE_CACHE_SECONDS}`,
      ...corsHeaders,
        },
    });
}

export function handleSitemapXml(request) {
  const xml = buildSitemapXml(request);
  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': `public, max-age=${COMPLIANCE_DEFAULTS.PAGE_CACHE_SECONDS}`,
    },
  });
}

export function handleChangelogPage(request, env, tenant) {
    return pageResponse(request, env, tenant, COMPLIANCE_PAGES.CHANGELOG, changelogBody);
}

export function handleMethodologyPage(request, env, tenant) {
    return pageResponse(request, env, tenant, COMPLIANCE_PAGES.METHODOLOGY, methodologyBody);
}

export function handleEvidencePage(request, env, tenant) {
    return pageResponse(request, env, tenant, COMPLIANCE_PAGES.EVIDENCE, evidenceBody);
}

export function handleSecurityTxt(request, env, tenant) {
    const workerUrl = new URL(request.url).origin;
    const brand = resolveBrand(env, tenant);
    const contactEmail = contactEmailFromBrand(brand, env);
    const expires = new Date(Date.now() + TTL.OAUTH_TOKEN * 1000)
        .toISOString()
        .replace(/\.\d{3}Z$/, 'Z');
    const body = [
        `Contact: mailto:${contactEmail}`,
        `Policy: ${workerUrl}${COMPLIANCE_PATHS.SECURITY}`,
        `Acknowledgments: ${workerUrl}${COMPLIANCE_PATHS.TRUST}`,
        `Preferred-Languages: ${COMPLIANCE_DEFAULTS.SECURITY_TXT_LANGUAGES}`,
        `Expires: ${expires}`,
    ].join('\n') + '\n';

    return new Response(body, {
        status: 200,
        headers: {
            'Content-Type': 'text/plain; charset=utf-8',
            'Cache-Control': 'public, max-age=86400',
        },
    });
}

async function hashIp(ip) {
    const value = safeString(ip, 80) || 'unknown';
    try {
        const data = new TextEncoder().encode(value);
        const digest = await crypto.subtle.digest('SHA-256', data);
        return Array.from(new Uint8Array(digest))
            .map((byte) => byte.toString(16).padStart(2, '0'))
            .join('');
    } catch {
        return 'hash-unavailable';
    }
}

export async function handleConsentCapture(request, env) {
    let body = null;
    try {
        body = await request.json();
    } catch {
        return jsonResponse({ success: false, error: 'Invalid JSON body' }, 400);
    }

    if (body?.disclosuresAccepted !== true) {
        return jsonResponse({ success: false, error: 'disclosuresAccepted must be true' }, 400);
    }

    const scope = resolveConsentScope(body.scope);
    const policyVersion =
        safeString(body.policyVersion || COMPLIANCE_POLICY_VERSION, CONSENT_FIELD_LIMITS.POLICY_VERSION) ||
        COMPLIANCE_POLICY_VERSION;
    const page = safePath(body.page || '/');
    const consentId =
        typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `consent_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const entry = {
        consentId,
        acceptedAt: new Date().toISOString(),
        policyVersion,
        scope,
        page,
        origin: new URL(request.url).origin,
        userAgent: safeString(request.headers.get('User-Agent'), CONSENT_FIELD_LIMITS.USER_AGENT) || 'unknown',
        locale: safeString(request.headers.get('Accept-Language'), CONSENT_FIELD_LIMITS.LOCALE) || 'unknown',
        referrer: safeString(request.headers.get('Referer'), CONSENT_FIELD_LIMITS.REFERRER),
        ipHash: await hashIp(request.headers.get('CF-Connecting-IP')),
    };

    const kv = env?.KV_ANALYTICS;
    if (kv?.put && kv?.get) {
        let recent = [];
        try {
            const existing = await kv.get(CONSENT_LOG.RECENT_KEY, 'json');
            if (Array.isArray(existing)) {
                recent = existing;
            }
        } catch {
            recent = [];
        }

        recent.push(entry);
        if (recent.length > CONSENT_LOG.MAX_ENTRIES) {
            recent = recent.slice(-CONSENT_LOG.MAX_ENTRIES);
        }

        await kv.put(CONSENT_LOG.RECENT_KEY, JSON.stringify(recent), {
            expirationTtl: TTL.OAUTH_TOKEN,
        });
        await kv.put(`compliance:consent:${consentId}`, JSON.stringify(entry), {
            expirationTtl: TTL.OAUTH_TOKEN,
        });
    }

    logJourneyEvent(env, 'anonymous', JOURNEY_EVENTS.CONSENT_RECORDED, {
        detail: scope,
        page,
    }).catch(() => { });

    return jsonResponse({
        success: true,
        consentId,
        policyVersion,
    });
}
