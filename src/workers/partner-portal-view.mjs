/**
 * Partner portal SPA view markup.
 *
 * Extracted from partner-routes so API route handlers remain focused on
 * business logic rather than embedded HTML/JS payload size.
 */

const PARTNER_PORTAL_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Partner Admin Portal</title>
  <style>
    *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f8fafc; color: #1e293b; min-height: 100vh; }
    header { background: #1e293b; color: #f8fafc; padding: 1rem 2rem; display: flex; align-items: center; justify-content: space-between; }
    header h1 { font-size: 1.2rem; font-weight: 600; letter-spacing: 0.01em; }
    header .badge { font-size: 0.7rem; background: #334155; border-radius: 4px; padding: 2px 8px; margin-left: 0.75rem; vertical-align: middle; }
    header a { color: #94a3b8; font-size: 0.8rem; text-decoration: none; }
    main { max-width: 1100px; margin: 2rem auto; padding: 0 1.5rem; }
    .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 8px; padding: 1.5rem; margin-bottom: 1.5rem; }
    .card h2 { font-size: 1rem; font-weight: 600; margin-bottom: 1rem; color: #0f172a; }
    label { display: block; font-size: 0.85rem; color: #475569; margin-bottom: 0.25rem; }
    input[type="password"], input[type="text"], select { width: 100%; padding: 0.6rem 0.8rem; border: 1px solid #cbd5e1; border-radius: 6px; font-size: 0.9rem; outline: none; background: #fff; }
    input:focus { border-color: #6366f1; box-shadow: 0 0 0 2px rgba(99,102,241,0.15); }
    button { cursor: pointer; border: none; border-radius: 6px; font-size: 0.875rem; font-weight: 500; padding: 0.55rem 1.1rem; transition: background 0.15s; }
    .btn-primary { background: #6366f1; color: #fff; }
    .btn-primary:hover { background: #4f46e5; }
    .btn-sm { padding: 0.35rem 0.75rem; font-size: 0.8rem; }
    .btn-outline { background: transparent; border: 1px solid #cbd5e1; color: #475569; }
    .btn-outline:hover { background: #f1f5f9; }
    .btn-danger { background: transparent; border: 1px solid #fca5a5; color: #dc2626; }
    .btn-danger:hover { background: #fef2f2; }
    #login, #app { }
    #app { display: none; }
    table { width: 100%; border-collapse: collapse; font-size: 0.875rem; }
    th { text-align: left; padding: 0.6rem 0.75rem; background: #f1f5f9; border-bottom: 1px solid #e2e8f0; font-weight: 600; color: #475569; font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.04em; }
    td { padding: 0.65rem 0.75rem; border-bottom: 1px solid #f1f5f9; vertical-align: middle; }
    tr:hover td { background: #f8fafc; }
    .env-badge { display: inline-block; border-radius: 4px; padding: 2px 8px; font-size: 0.75rem; font-weight: 500; }
    .env-production { background: #dcfce7; color: #15803d; }
    .env-sandbox { background: #fef9c3; color: #854d0e; }
    .status-msg { padding: 0.75rem 1rem; border-radius: 6px; margin-bottom: 1rem; font-size: 0.875rem; }
    .status-ok { background: #dcfce7; color: #166534; }
    .status-err { background: #fee2e2; color: #991b1b; }
    .loading { color: #94a3b8; font-style: italic; }
    .actions { display: flex; gap: 0.5rem; flex-wrap: wrap; }
    .detail-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 1rem; }
    .detail-item label { font-size: 0.75rem; color: #64748b; text-transform: uppercase; letter-spacing: 0.04em; margin-bottom: 0.25rem; }
    .detail-item span { font-size: 0.875rem; color: #0f172a; word-break: break-all; }
    .detail-item span.empty { color: #94a3b8; font-style: italic; }
    .modal-overlay { position: fixed; inset: 0; background: rgba(0,0,0,0.4); display: flex; align-items: center; justify-content: center; z-index: 100; }
    .modal { background: #fff; border-radius: 10px; padding: 1.75rem; width: 100%; max-width: 520px; max-height: 90vh; overflow-y: auto; }
    .modal h3 { font-size: 1rem; font-weight: 600; margin-bottom: 1rem; }
    .modal .field { margin-bottom: 0.9rem; }
    .modal footer { display: flex; justify-content: flex-end; gap: 0.5rem; margin-top: 1.25rem; }
    .separator { height: 1px; background: #e2e8f0; margin: 1rem 0; }
    .muted { color: #64748b; font-size: 0.8rem; }
    .danger-note { border: 1px solid #fecaca; background: #fff1f2; color: #9f1239; border-radius: 6px; padding: 0.7rem 0.8rem; font-size: 0.82rem; }
    .mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
    .audit-badge { display: inline-block; border-radius: 999px; padding: 0.25rem 0.75rem; font-size: 0.75rem; font-weight: 600; }
    .audit-badge-ok { background: #dcfce7; color: #166534; }
    .audit-badge-gap { background: #fef2f2; color: #991b1b; }
    .audit-surface { border: 1px solid #e2e8f0; border-radius: 8px; padding: 0.8rem; margin-bottom: 0.75rem; }
    .audit-surface h3 { font-size: 0.85rem; margin-bottom: 0.45rem; color: #334155; text-transform: uppercase; letter-spacing: 0.04em; }
    .audit-list { margin: 0; padding-left: 1rem; color: #334155; font-size: 0.86rem; }
    .audit-list li { margin-bottom: 0.35rem; }
    .sandbox-banner { border: 1px solid #facc15; background: #fef9c3; color: #713f12; border-radius: 8px; padding: 0.8rem 1rem; margin-bottom: 1rem; font-size: 0.88rem; }
    .checklist { display: grid; gap: 0.5rem; }
    .checklist-item { display: flex; align-items: center; gap: 0.5rem; font-size: 0.86rem; color: #334155; }
    .checklist-item.ok { color: #166534; }
    .checklist-item.missing { color: #991b1b; }
  </style>
</head>
<body>
<header>
  <span><h1 style="display:inline">Partner Admin<span class="badge">Portal</span></h1></span>
  <button class="btn-outline btn-sm" id="logoutBtn" style="display:none" onclick="logout()">Sign out</button>
</header>
<main>

<!-- Login -->
<div id="login" class="card" style="max-width:420px;margin:3rem auto">
  <h2>Sign in</h2>
  <div id="loginMsg"></div>
  <div class="field" style="margin-bottom:0.9rem">
    <label for="tokenInput">Partner access token</label>
    <input type="password" id="tokenInput" placeholder="Bearer ..." autocomplete="current-password">
  </div>
  <button class="btn-primary" onclick="doLogin()">Sign in</button>
</div>

<!-- App shell -->
<div id="app">
  <div id="statusMsg" style="display:none"></div>
  <div id="sandboxBanner" class="sandbox-banner" style="display:none"></div>

  <!-- Tenant list -->
  <div class="card">
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:1rem">
      <h2 style="margin:0">Managed tenants</h2>
      <button class="btn-outline btn-sm" onclick="loadTenants()">&#8635; Refresh</button>
    </div>
    <div id="tenantList"><span class="loading">Loading&hellip;</span></div>
  </div>

  <!-- Usage rollup -->
  <div class="card" id="rollupCard">
    <h2>Usage rollup</h2>
    <div id="rollupContent"><span class="loading">Loading&hellip;</span></div>
  </div>

  <!-- Mobile white-label audit -->
  <div class="card" id="mobileAuditCard">
    <div style="display:flex;align-items:center;justify-content:space-between;gap:0.75rem;flex-wrap:wrap;margin-bottom:1rem">
      <h2 style="margin:0">Mobile white-label audit</h2>
      <div style="display:flex;gap:0.5rem;align-items:center">
        <select id="mobileAuditTenant" style="min-width:240px" onchange="loadMobileAudit()"></select>
        <button class="btn-outline btn-sm" onclick="loadMobileAudit()">Run audit</button>
      </div>
    </div>
    <div id="mobileAuditContent"><span class="loading">Select a tenant to run the mobile audit.</span></div>
  </div>

  <!-- Partner onboarding readiness -->
  <div class="card" id="onboardingChecklistCard">
    <h2>Partner onboarding checklist</h2>
    <div id="onboardingChecklistContent"><span class="loading">Select a tenant to view readiness.</span></div>
  </div>
</div>

<!-- Branding edit modal -->
<div id="brandingModal" class="modal-overlay" style="display:none">
  <div class="modal">
    <h3>Edit branding - <span id="modalTenantId"></span></h3>
    <div class="field"><label>Product name</label><input type="text" id="bProductName"></div>
    <div class="field"><label>Product tagline</label><input type="text" id="bTagline"></div>
    <div class="separator"></div>
    <div class="field"><label>Docs URL</label><input type="text" id="bDocsUrl"></div>
    <div class="field"><label>Help centre URL</label><input type="text" id="bHelpCenterUrl"></div>
    <div class="field"><label>Support portal URL</label><input type="text" id="bSupportPortalUrl"></div>
    <div class="field"><label>Support email</label><input type="text" id="bSupportEmail"></div>
    <div class="field"><label>Status page URL</label><input type="text" id="bStatusPageUrl"></div>
    <div class="field"><label>Incident reporting URL</label><input type="text" id="bIncidentUrl"></div>
    <div class="field"><label>Onboarding guide URL</label><input type="text" id="bOnboardingUrl"></div>
    <div class="separator"></div>
    <h3 style="margin-bottom:0.75rem">Mobile onboarding</h3>
    <div class="field">
      <label style="display:flex;gap:0.45rem;align-items:flex-start">
        <input type="checkbox" id="mPwaEnabled" style="width:auto;margin-top:0.15rem">
        <span>Enable PWA for this tenant</span>
      </label>
    </div>
    <div class="field"><label>Platform</label>
      <select id="mPlatform">
        <option value="none">none</option>
        <option value="pwa">pwa</option>
        <option value="native-ios">native-ios</option>
        <option value="native-android">native-android</option>
        <option value="cross-platform">cross-platform</option>
      </select>
    </div>
    <div class="field"><label>PWA name</label><input type="text" id="mPwaName"></div>
    <div class="field"><label>PWA short name</label><input type="text" id="mPwaShortName"></div>
    <div class="field"><label>PWA icon 192 URL</label><input type="text" id="mPwaIconUrl192"></div>
    <div class="field"><label>PWA icon 512 URL</label><input type="text" id="mPwaIconUrl512"></div>
    <div class="field"><label>PWA theme color</label><input type="text" id="mPwaThemeColor" placeholder="#2563eb"></div>
    <div class="field"><label>Push sender name</label><input type="text" id="mPushSenderName"></div>
    <div class="field"><label>Push VAPID secret name</label><input type="text" id="mPushVapidPublicKey" placeholder="PUSH_VAPID_PUBLIC_KEY_PARTNER_A"></div>
    <div class="field"><label>App Store listing name</label><input type="text" id="mAppStoreName"></div>
    <div class="field"><label>App Store developer</label><input type="text" id="mAppStoreDeveloper"></div>
    <div class="field"><label>Apple App Store ID</label><input type="text" id="mAppStoreId"></div>
    <div class="field"><label>Google Play package ID</label><input type="text" id="mPlayStoreId"></div>
    <footer>
      <button class="btn-outline" onclick="closeBrandingModal()">Cancel</button>
      <button class="btn-primary" onclick="saveBranding()">Save</button>
    </footer>
  </div>
</div>

<!-- Config history modal -->
<div id="historyModal" class="modal-overlay" style="display:none">
  <div class="modal" style="max-width:880px">
    <h3>Config history - <span id="historyTenantId"></span></h3>
    <div class="field" style="display:flex;gap:0.6rem;align-items:flex-end">
      <div style="flex:1">
        <label for="historyScope">Optional scope filter</label>
        <input type="text" id="historyScope" placeholder="domain-control, branding, rollback...">
      </div>
      <button class="btn-outline btn-sm" onclick="reloadHistory()">Reload</button>
    </div>
    <div id="historyList"><span class="loading">Loading&hellip;</span></div>
    <footer>
      <button class="btn-outline" onclick="closeHistoryModal()">Close</button>
    </footer>
  </div>
</div>

<!-- Offboarding modal -->
<div id="offboardModal" class="modal-overlay" style="display:none">
  <div class="modal">
    <h3>Offboard tenant - <span id="offboardTenantId"></span></h3>
    <div class="danger-note" style="margin-bottom:0.9rem">
      This action is sensitive. Export a snapshot first, then confirm explicit consent.
    </div>
    <div class="field">
      <button class="btn-outline btn-sm" onclick="downloadOffboardingExport()">Download export bundle</button>
      <div class="muted" id="offboardExportHint" style="margin-top:0.35rem">Export not downloaded yet.</div>
    </div>
    <div class="field">
      <label for="offboardPhrase">Type confirmation phrase</label>
      <input type="text" id="offboardPhrase" class="mono" placeholder="OFFBOARD tenant-id">
    </div>
    <div class="field">
      <label style="display:flex;gap:0.45rem;align-items:flex-start">
        <input type="checkbox" id="offboardConsent" style="width:auto;margin-top:0.15rem">
        <span>I confirm this offboarding request is intentional and authorized.</span>
      </label>
    </div>
    <div class="field">
      <label style="display:flex;gap:0.45rem;align-items:flex-start">
        <input type="checkbox" id="offboardPurgeSkipped" style="width:auto;margin-top:0.15rem" checked>
        <span>Stage only (skip destructive purge now).</span>
      </label>
    </div>
    <footer>
      <button class="btn-outline" onclick="closeOffboardModal()">Cancel</button>
      <button class="btn-danger" onclick="submitOffboarding()">Confirm offboarding</button>
    </footer>
  </div>
</div>

<script>
let token = sessionStorage.getItem('partnerToken') || '';
let currentTenantId = null;
let historyTenantId = null;
let offboardTenantId = null;
let offboardExported = false;
let tenantListCache = [];

function apiHeaders() {
  return { 'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json' };
}

function showMsg(msg, ok = true) {
  const el = document.getElementById('statusMsg');
  el.style.display = 'block';
  el.className = 'status-msg ' + (ok ? 'status-ok' : 'status-err');
  el.textContent = msg;
  if (ok) setTimeout(() => { el.style.display = 'none'; }, 3500);
}

async function doLogin() {
  const raw = document.getElementById('tokenInput').value.trim();
  const val = raw.startsWith('Bearer ') ? raw.slice(7) : raw;
  if (!val) return;
  token = val;
  const res = await fetch('/api/partner/tenants', { headers: apiHeaders() });
  if (res.ok) {
    sessionStorage.setItem('partnerToken', token);
    document.getElementById('login').style.display = 'none';
    document.getElementById('app').style.display = 'block';
    document.getElementById('logoutBtn').style.display = '';
    loadTenants();
    loadRollup();
  } else {
    document.getElementById('loginMsg').innerHTML =
      '<div class="status-msg status-err">Invalid token or access denied.</div>';
  }
}

function logout() {
  sessionStorage.removeItem('partnerToken');
  location.reload();
}

async function loadTenants() {
  const container = document.getElementById('tenantList');
  container.innerHTML = '<span class="loading">Loading&hellip;</span>';
  try {
    const res = await fetch('/api/partner/tenants', { headers: apiHeaders() });
    const data = await res.json();
    if (!res.ok) { container.innerHTML = '<span style="color:#dc2626">' + (data.error||'Error') + '</span>'; return; }
    const tenants = data.tenants || [];
    tenantListCache = tenants;
    renderSandboxBanner(tenants);
    updateMobileAuditTenantOptions(tenants);
    renderOnboardingChecklist(tenants[0] || null);
    if (!tenants.length) { container.innerHTML = '<span class="loading">No tenants found.</span>'; return; }
    container.innerHTML = '<table><thead><tr><th>ID</th><th>Name</th><th>Domain</th><th>Environment</th><th>SLA</th><th>Actions</th></tr></thead><tbody>' +
      tenants.map(t => \`<tr>
        <td><code>\${esc(t.id)}</code></td>
        <td>\${esc(t.branding.productName || t.id)}</td>
        <td>\${esc(t.domain || '-')}</td>
        <td><span class="env-badge env-\${t.operations.environment}">\${t.operations.environment}</span></td>
        <td>\${t.operations.slaUptimeTarget}% / \${t.operations.slaResponseTimeMs}ms</td>
        <td class="actions">
          <button class="btn-outline btn-sm" onclick="openBranding('\${esc(t.id)}',\${JSON.stringify(t.branding).replace(/"/g,'&quot;')},\${JSON.stringify(t.operations).replace(/"/g,'&quot;')})">Branding</button>
          <button class="btn-outline btn-sm" onclick="viewUsage('\${esc(t.id)}')">Usage</button>
          <button class="btn-outline btn-sm" onclick="openHistory('\${esc(t.id)}')">History</button>
          <button class="btn-\${t.operations.environment==='sandbox'?'danger':'outline'} btn-sm" onclick="toggleSandbox('\${esc(t.id)}','\${t.operations.environment}')">
            \${t.operations.environment === 'sandbox' ? '&#128737; To production' : '&#9749; To sandbox'}
          </button>
          <button class="btn-danger btn-sm" onclick="openOffboard('\${esc(t.id)}')">Offboard</button>
        </td>
      </tr>\`).join('') +
      '</tbody></table>';
  } catch(e) {
    container.innerHTML = '<span style="color:#dc2626">Failed to load: ' + esc(e.message) + '</span>';
  }
}

async function loadRollup() {
  const el = document.getElementById('rollupContent');
  try {
    const res = await fetch('/api/partner/usage-rollup', { headers: apiHeaders() });
    const d = await res.json();
    if (!res.ok) { el.textContent = d.error || 'Error'; return; }
    const domainStatus = d.observability?.domainStatus || {};
    const sslStatus = d.observability?.sslStatus || {};
    const emailStatus = d.observability?.emailAuthStatus || {};
    const staleness = d.observability?.staleness || {};
    el.innerHTML = '<div class="detail-grid">' +
      item('Total tenants', d.totalTenants) +
      item('Sandbox tenants', d.sandboxTenants) +
      item('Production tenants', d.productionTenants) +
      item('Total AI calls (this month)', d.totalAiCalls) +
      item('Total AI tokens (this month)', d.totalAiTokens) +
      item('Domain active', domainStatus.active ?? 0) +
      item('Domain pending/provisioning', (domainStatus.pending_dns ?? 0) + (domainStatus.provisioning ?? 0)) +
      item('Domain errors', domainStatus.error ?? 0) +
      item('SSL active', sslStatus.active ?? 0) +
      item('SSL errors', sslStatus.error ?? 0) +
      item('Email auth active', emailStatus.active ?? 0) +
      item('Email auth pending/verifying', (emailStatus.pending_dns ?? 0) + (emailStatus.verifying ?? 0)) +
      item('Email auth errors', emailStatus.error ?? 0) +
      item('Fresh checks (<6h)', staleness.fresh ?? 0) +
      item('Stale checks (24h-72h)', staleness.stale ?? 0) +
      item('Critical stale (>72h)', staleness.critical ?? 0) +
      item('Never checked', staleness.never_checked ?? 0) +
      '</div>';
  } catch(e) { el.textContent = 'Failed: ' + e.message; }
}

function renderSandboxBanner(tenants) {
  const banner = document.getElementById('sandboxBanner');
  if (!banner) return;

  const sandboxTenants = (Array.isArray(tenants) ? tenants : []).filter((tenant) =>
    String(tenant?.operations?.environment || '').toLowerCase() === 'sandbox'
  );

  if (!sandboxTenants.length) {
    banner.style.display = 'none';
    banner.textContent = '';
    return;
  }

  banner.style.display = 'block';
  banner.textContent =
    sandboxTenants.length +
    ' tenant(s) are in sandbox mode. Mutating production routes remain blocked until promoted to production.';
}

function renderOnboardingChecklist(tenant) {
  const target = document.getElementById('onboardingChecklistContent');
  if (!target) return;

  if (!tenant) {
    target.innerHTML = '<span class="loading">Select a tenant to view readiness.</span>';
    return;
  }

  const checklist = tenant.onboardingChecklist || {};
  const sections = checklist.sections || {};
  const missing = Array.isArray(checklist.missingSections) ? checklist.missingSections : [];
  const order = ['onboarding', 'branding_setup', 'tenant_management', 'api_integration'];

  const rows = order
    .map((key) => {
      const ok = sections[key] === true;
      const cls = ok ? 'ok' : 'missing';
      const marker = ok ? '✓' : '⚠';
      return (
        '<div class="checklist-item ' +
        cls +
        '"><span>' +
        marker +
        '</span><span>' +
        esc(key) +
        '</span></div>'
      );
    })
    .join('');

  const gate = tenant.certificateGate || {};
  const gateMsg = gate.allowed
    ? '<div class="checklist-item ok"><span>✓</span><span>Production certificate gate is ready.</span></div>'
    : '<div class="checklist-item missing"><span>⚠</span><span>' + esc(gate.reason || 'Production certificate gate blocked') + '</span></div>';

  target.innerHTML =
    '<div class="checklist">' +
    rows +
    gateMsg +
    (missing.length
      ? '<div class="muted">Missing: ' + esc(missing.join(', ')) + '</div>'
      : '<div class="muted">All required onboarding sections are ready.</div>') +
    '</div>';
}

function item(label, val) {
  return \`<div class="detail-item"><label>\${esc(label)}</label><span>\${esc(String(val ?? '-'))}</span></div>\`;
}

function updateMobileAuditTenantOptions(tenants) {
  const select = document.getElementById('mobileAuditTenant');
  if (!select) return;

  const previous = select.value;
  if (!Array.isArray(tenants) || tenants.length === 0) {
    select.innerHTML = '<option value="">No tenants available</option>';
    document.getElementById('mobileAuditContent').innerHTML = '<span class="loading">No tenants available for audit.</span>';
    return;
  }

  select.innerHTML = tenants
    .map((tenant) => {
      const title = tenant.branding?.productName || tenant.id;
      return '<option value="' + esc(tenant.id) + '">' + esc(title + ' (' + tenant.id + ')') + '</option>';
    })
    .join('');

  if (previous && tenants.some((tenant) => tenant.id === previous)) {
    select.value = previous;
  }

  loadMobileAudit();
}

function renderAuditGaps(gaps) {
  if (!Array.isArray(gaps) || gaps.length === 0) {
    return '<div class="audit-badge audit-badge-ok">Mobile white-label verified</div>';
  }

  const grouped = {};
  for (const gap of gaps) {
    const surface = gap?.surface || 'general';
    grouped[surface] = grouped[surface] || [];
    grouped[surface].push(gap?.message || 'Missing mobile white-label requirement');
  }

  return (
    '<div class="audit-badge audit-badge-gap">Action required</div>' +
    Object.keys(grouped)
      .map((surface) => {
        const messages = grouped[surface]
          .map((message) => '<li>' + esc(message) + '</li>')
          .join('');
        return (
          '<section class="audit-surface">' +
          '<h3>' + esc(surface) + '</h3>' +
          '<ul class="audit-list">' + messages + '</ul>' +
          '</section>'
        );
      })
      .join('')
  );
}

async function loadMobileAudit() {
  const target = document.getElementById('mobileAuditContent');
  const select = document.getElementById('mobileAuditTenant');
  if (!target || !select) return;

  const tenantId = (select.value || '').trim();
  if (!tenantId) {
    target.innerHTML = '<span class="loading">Select a tenant to run the mobile audit.</span>';
    return;
  }

  target.innerHTML = '<span class="loading">Running mobile white-label audit&hellip;</span>';
  try {
    const res = await fetch('/api/admin/mobile/audit?tenantId=' + encodeURIComponent(tenantId), {
      headers: apiHeaders(),
    });
    const data = await res.json();
    if (!res.ok) {
      target.innerHTML = '<span style="color:#dc2626">' + esc(data.error || 'Audit failed') + '</span>';
      return;
    }

    target.innerHTML = '<div style="margin-bottom:0.6rem"><strong>' + esc(tenantId) + '</strong></div>' + renderAuditGaps(data.gaps || []);
  } catch (e) {
    target.innerHTML = '<span style="color:#dc2626">' + esc(e.message) + '</span>';
  }
}

async function viewUsage(tid) {
  const res = await fetch('/api/partner/tenants/' + encodeURIComponent(tid) + '/usage', { headers: apiHeaders() });
  const d = await res.json();
  if (!res.ok) { showMsg(d.error || 'Error', false); return; }
  alert('Usage for ' + tid + ':\\n' + JSON.stringify(d.usage, null, 2));
}

async function toggleSandbox(tid, current) {
  const next = current === 'sandbox' ? 'production' : 'sandbox';
  if (!confirm('Switch ' + tid + ' to ' + next + '?')) return;
  const res = await fetch('/api/partner/tenants/' + encodeURIComponent(tid) + '/sandbox', {
    method: 'POST', headers: apiHeaders(),
    body: JSON.stringify({ environment: next })
  });
  const d = await res.json();
  if (res.ok) { showMsg('Switched to ' + next); loadTenants(); }
  else showMsg(d.error || 'Error', false);
}

async function openBranding(tid, branding, ops) {
  currentTenantId = tid;
  document.getElementById('modalTenantId').textContent = tid;
  document.getElementById('bProductName').value = branding.productName || '';
  document.getElementById('bTagline').value = branding.productTagline || '';
  document.getElementById('bDocsUrl').value = branding.docsUrl || '';
  document.getElementById('bHelpCenterUrl').value = branding.helpCenterUrl || '';
  document.getElementById('bSupportPortalUrl').value = branding.supportPortalUrl || '';
  document.getElementById('bSupportEmail').value = branding.supportEmail || '';
  document.getElementById('bStatusPageUrl').value = branding.statusPageUrl || '';
  document.getElementById('bIncidentUrl').value = branding.incidentReportingUrl || '';
  document.getElementById('bOnboardingUrl').value = branding.onboardingUrl || '';

  document.getElementById('mPwaEnabled').checked = false;
  document.getElementById('mPlatform').value = 'none';
  document.getElementById('mPwaName').value = '';
  document.getElementById('mPwaShortName').value = '';
  document.getElementById('mPwaIconUrl192').value = '';
  document.getElementById('mPwaIconUrl512').value = '';
  document.getElementById('mPwaThemeColor').value = '';
  document.getElementById('mPushSenderName').value = '';
  document.getElementById('mPushVapidPublicKey').value = '';
  document.getElementById('mAppStoreName').value = '';
  document.getElementById('mAppStoreDeveloper').value = '';
  document.getElementById('mAppStoreId').value = '';
  document.getElementById('mPlayStoreId').value = '';

  try {
    const res = await fetch('/api/mobile/config?tenantId=' + encodeURIComponent(tid), {
      headers: apiHeaders(),
    });
    const data = await res.json();
    if (res.ok) {
      document.getElementById('mPwaEnabled').checked = Boolean(data.pwaEnabled);
      document.getElementById('mPlatform').value = data.platform || 'none';
      document.getElementById('mPwaName').value = data.pwaName || '';
      document.getElementById('mPwaShortName').value = data.pwaShortName || '';
      document.getElementById('mPwaIconUrl192').value = data.pwaIconUrl192 || '';
      document.getElementById('mPwaIconUrl512').value = data.pwaIconUrl512 || '';
      document.getElementById('mPwaThemeColor').value = data.pwaThemeColor || '';
      document.getElementById('mPushSenderName').value = data.pushSenderName || '';
      document.getElementById('mPushVapidPublicKey').value = data.pushVapidPublicKey || '';
      document.getElementById('mAppStoreName').value = data.appStoreName || '';
      document.getElementById('mAppStoreDeveloper').value = data.appStoreDeveloper || '';
      document.getElementById('mAppStoreId').value = data.appStoreId || '';
      document.getElementById('mPlayStoreId').value = data.playStoreId || '';
    }
  } catch (_) {
    // Non-fatal: partner can still save values manually.
  }

  document.getElementById('brandingModal').style.display = 'flex';
}

function closeBrandingModal() {
  document.getElementById('brandingModal').style.display = 'none';
  currentTenantId = null;
}

async function saveBranding() {
  const payload = {
    branding: {
      productName: document.getElementById('bProductName').value,
      productTagline: document.getElementById('bTagline').value,
    },
    domainControl: {
      docsUrl: document.getElementById('bDocsUrl').value,
      helpCenterUrl: document.getElementById('bHelpCenterUrl').value,
      supportPortalUrl: document.getElementById('bSupportPortalUrl').value,
      supportEmail: document.getElementById('bSupportEmail').value,
      statusPageUrl: document.getElementById('bStatusPageUrl').value,
      incidentReportingUrl: document.getElementById('bIncidentUrl').value,
      onboardingUrl: document.getElementById('bOnboardingUrl').value,
    },
    mobile: {
      pwaEnabled: document.getElementById('mPwaEnabled').checked,
      platform: document.getElementById('mPlatform').value,
      pwaName: document.getElementById('mPwaName').value,
      pwaShortName: document.getElementById('mPwaShortName').value,
      pwaIconUrl192: document.getElementById('mPwaIconUrl192').value,
      pwaIconUrl512: document.getElementById('mPwaIconUrl512').value,
      pwaThemeColor: document.getElementById('mPwaThemeColor').value,
      pushSenderName: document.getElementById('mPushSenderName').value,
      pushVapidPublicKey: document.getElementById('mPushVapidPublicKey').value,
      appStoreName: document.getElementById('mAppStoreName').value,
      appStoreDeveloper: document.getElementById('mAppStoreDeveloper').value,
      appStoreId: document.getElementById('mAppStoreId').value,
      playStoreId: document.getElementById('mPlayStoreId').value,
    },
  };
  const res = await fetch('/api/partner/tenants/' + encodeURIComponent(currentTenantId) + '/branding', {
    method: 'PATCH', headers: apiHeaders(), body: JSON.stringify(payload)
  });
  const d = await res.json();
  if (res.ok) { showMsg('Branding saved'); closeBrandingModal(); loadTenants(); }
  else showMsg(d.error || 'Failed to save', false);
}

function openHistory(tid) {
  historyTenantId = tid;
  document.getElementById('historyTenantId').textContent = tid;
  document.getElementById('historyScope').value = '';
  document.getElementById('historyModal').style.display = 'flex';
  loadConfigHistory(tid);
}

function closeHistoryModal() {
  document.getElementById('historyModal').style.display = 'none';
  historyTenantId = null;
}

function reloadHistory() {
  if (!historyTenantId) return;
  loadConfigHistory(historyTenantId);
}

async function loadConfigHistory(tid) {
  const scope = document.getElementById('historyScope').value.trim();
  const container = document.getElementById('historyList');
  container.innerHTML = '<span class="loading">Loading&hellip;</span>';

  const qs = new URLSearchParams({ limit: '20' });
  if (scope) qs.set('scope', scope);

  try {
    const res = await fetch('/api/partner/tenants/' + encodeURIComponent(tid) + '/config-history?' + qs.toString(), {
      headers: apiHeaders(),
    });
    const data = await res.json();
    if (!res.ok) {
      container.innerHTML = '<span style="color:#dc2626">' + esc(data.error || 'Failed to load history') + '</span>';
      return;
    }

    const rows = data.revisions || [];
    if (!rows.length) {
      container.innerHTML = '<span class="loading">No revisions found.</span>';
      return;
    }

    container.innerHTML = '<table><thead><tr><th>Revision</th><th>Scope</th><th>Actor</th><th>Created</th><th>Actions</th></tr></thead><tbody>' +
      rows.map(r => {
        const created = r.createdAt || r.createdAtIso || (r.createdAtMs ? new Date(r.createdAtMs).toISOString() : '');
        return '<tr>' +
          '<td><code>' + esc(r.revisionId || '') + '</code></td>' +
          '<td>' + esc(r.scope || r.category || '-') + '</td>' +
          '<td>' + esc(r.actor || 'system') + '</td>' +
          '<td>' + esc(created || '-') + '</td>' +
          '<td class="actions"><button class="btn-outline btn-sm" data-tid="' + encodeURIComponent(tid) + '" data-revision="' + encodeURIComponent(r.revisionId || '') + '" onclick="rollbackRevision(this.dataset.tid,this.dataset.revision)">Rollback</button></td>' +
        '</tr>';
      }).join('') +
      '</tbody></table>';
  } catch (e) {
    container.innerHTML = '<span style="color:#dc2626">' + esc(e.message) + '</span>';
  }
}

async function rollbackRevision(tidEncoded, revisionIdEncoded) {
  const tid = decodeURIComponent(tidEncoded || '');
  const revisionId = decodeURIComponent(revisionIdEncoded || '');
  if (!revisionId) return;
  if (!confirm('Rollback tenant ' + tid + ' to revision ' + revisionId + '?')) return;

  const res = await fetch('/api/partner/tenants/' + encodeURIComponent(tid) + '/config-history/' + encodeURIComponent(revisionId) + '/rollback', {
    method: 'POST',
    headers: apiHeaders(),
    body: JSON.stringify({ restoreMode: 'before' }),
  });
  const d = await res.json();
  if (res.ok) {
    showMsg('Rollback completed for ' + tid);
    loadConfigHistory(tid);
    loadTenants();
  } else {
    showMsg(d.error || 'Rollback failed', false);
  }
}

function openOffboard(tid) {
  offboardTenantId = tid;
  offboardExported = false;
  document.getElementById('offboardTenantId').textContent = tid;
  document.getElementById('offboardPhrase').value = '';
  document.getElementById('offboardConsent').checked = false;
  document.getElementById('offboardPurgeSkipped').checked = true;
  document.getElementById('offboardExportHint').textContent = 'Export not downloaded yet.';
  document.getElementById('offboardModal').style.display = 'flex';
}

function closeOffboardModal() {
  document.getElementById('offboardModal').style.display = 'none';
  offboardTenantId = null;
}

async function downloadOffboardingExport() {
  if (!offboardTenantId) return;
  const res = await fetch('/api/partner/tenants/' + encodeURIComponent(offboardTenantId) + '/offboarding-export', {
    headers: apiHeaders(),
  });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    showMsg(d.error || 'Failed to generate export', false);
    return;
  }

  const blob = await res.blob();
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = offboardTenantId + '-offboarding-export.json';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(href);
  offboardExported = true;
  document.getElementById('offboardExportHint').textContent = 'Export downloaded.';
}

async function submitOffboarding() {
  if (!offboardTenantId) return;

  const consent = document.getElementById('offboardConsent').checked;
  const phrase = document.getElementById('offboardPhrase').value.trim();
  const purgeSkipped = document.getElementById('offboardPurgeSkipped').checked;
  const expected = 'OFFBOARD ' + offboardTenantId;

  if (!consent) {
    showMsg('Consent checkbox is required', false);
    return;
  }
  if (phrase.toUpperCase() !== expected.toUpperCase()) {
    showMsg('Type the exact phrase: ' + expected, false);
    return;
  }

  const res = await fetch('/api/partner/tenants/' + encodeURIComponent(offboardTenantId) + '/offboard', {
    method: 'POST',
    headers: apiHeaders(),
    body: JSON.stringify({
      consent,
      confirmPhrase: phrase,
      purgeSkipped,
      exportAcknowledged: offboardExported,
    }),
  });

  const d = await res.json();
  if (res.ok) {
    showMsg(d.message || 'Offboarding action recorded');
    closeOffboardModal();
    loadTenants();
  } else {
    showMsg(d.error || 'Offboarding failed', false);
  }
}

function esc(s) {
  return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// Auto-login if token cached
if (token) {
  fetch('/api/partner/tenants', { headers: apiHeaders() }).then(r => {
    if (r.ok) {
      document.getElementById('login').style.display = 'none';
      document.getElementById('app').style.display = 'block';
      document.getElementById('logoutBtn').style.display = '';
      loadTenants();
      loadRollup();
    } else {
      sessionStorage.removeItem('partnerToken');
      token = '';
    }
  });
}
</script>
</body>
</html>`;

export { PARTNER_PORTAL_HTML };

