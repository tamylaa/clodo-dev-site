/**
 * Auth / identity settings section renderer.
 */

import {
    AUTH_AUDIT_EXPORT_FORMAT_VALUES,
    AUTH_SESSION_SAME_SITE_VALUES,
    AUTH_SSO_MODE_VALUES,
    MFA_ENFORCEMENT_MODE_VALUES,
} from '../config/auth-identity.mjs';
import { escapeHtml } from '../utils/sanitize.mjs';

function formatStatusLabel(value, fallback = 'Unconfigured') {
    const normalized = String(value || fallback)
        .replace(/_/g, ' ')
        .trim();
    if (!normalized) {
        return fallback;
    }
    return normalized.replace(/\b\w/g, (char) => char.toUpperCase());
}

export function renderAuthIdentitySection({
    authIdentityModel = {
        sso: { configured: false, ready: false, modeLabel: 'OAuth baseline' },
        branding: { mfaRequired: false },
        accessControl: { roleCount: 0, customRoles: [], customPermissions: [] },
        audit: { exportFormat: 'jsonl' },
    },
    instanceAuthIdentity = {},
    canManageInstanceBranding = false,
    authIdentityRiskNotice = '',
    authNextStepItems = '',
    authIdentityCustomRolesJson = '[]',
    authIdentityCustomPermissionsText = '',
    tenantSiteId = '',
} = {}) {
    return `
    <div class="section" id="auth-identity-section">
      <div class="section-header">
        <span class="section-title">🔐 Auth &amp; Identity Control</span>
        <span class="badge ${authIdentityModel.sso.ready || !authIdentityModel.sso.configured ? 'on' : 'off'}">${authIdentityModel.sso.configured ? (authIdentityModel.sso.ready ? 'SSO scaffolded' : 'Needs SSO config') : 'OAuth baseline'}</span>
      </div>
      <div class="source-desc">
        Configure per-tenant enterprise auth posture: SSO readiness, MFA requirements, session-cookie behavior, branded recovery flows, and role/permission scaffolding.
      </div>
      <div class="source-impact">
        <strong>SSO:</strong> ${escapeHtml(authIdentityModel.sso.modeLabel)} &middot; <strong>MFA:</strong> ${escapeHtml(authIdentityModel.branding.mfaRequired ? 'Required' : 'Optional')} &middot; <strong>Roles:</strong> ${escapeHtml(String(authIdentityModel.accessControl.roleCount))} defined &middot; <strong>Audit export:</strong> ${escapeHtml(String(authIdentityModel.audit.exportFormat || 'jsonl').toUpperCase())}
      </div>
      <div class="data-note" style="margin-top:0.75rem;">
        This is the enterprise auth control plane for white-label tenants. Use it to prepare OIDC/SAML onboarding, domain-scoped cookies, and tenant-defined RBAC without mixing customer boundaries.
      </div>
      ${authIdentityRiskNotice}

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem; margin-top:1rem;">
        <div class="field-group">
          <label>SSO Mode</label>
          <select id="auth-sso-mode" ${!canManageInstanceBranding ? 'disabled' : ''}>
            ${AUTH_SSO_MODE_VALUES.map((value) => `<option value="${value}" ${instanceAuthIdentity.ssoMode === value ? 'selected' : ''}>${escapeHtml(formatStatusLabel(value, 'Disabled'))}</option>`).join('')}
          </select>
          <div class="hint">Choose OIDC or SAML when the tenant is ready for enterprise identity-provider onboarding.</div>
        </div>
        <div class="field-group">
          <label>MFA Enforcement</label>
          <select id="auth-mfa-enforcement" ${!canManageInstanceBranding ? 'disabled' : ''}>
            ${MFA_ENFORCEMENT_MODE_VALUES.map((value) => `<option value="${value}" ${instanceAuthIdentity.mfaEnforcement === value ? 'selected' : ''}>${escapeHtml(formatStatusLabel(value, 'Optional'))}</option>`).join('')}
          </select>
          <div class="hint">Require MFA for tenant owners/admins to reach the stricter enterprise bar.</div>
        </div>
      </div>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem;">
        <div class="field-group">
          <label>OIDC Discovery URL</label>
          <input type="text" id="auth-oidc-discovery-url" placeholder="https://login.clientbrand.com/.well-known/openid-configuration" value="${escapeHtml(instanceAuthIdentity.oidcDiscoveryUrl || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
        </div>
        <div class="field-group">
          <label>OIDC Client ID Secret</label>
          <input type="text" id="auth-oidc-client-id-secret" placeholder="OIDC_CLIENT_ID" value="${escapeHtml(instanceAuthIdentity.oidcClientIdSecret || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
        </div>
      </div>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem;">
        <div class="field-group">
          <label>OIDC Client Secret Name</label>
          <input type="text" id="auth-oidc-client-secret-secret" placeholder="OIDC_CLIENT_SECRET" value="${escapeHtml(instanceAuthIdentity.oidcClientSecretSecret || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
        </div>
        <div class="field-group">
          <label>SAML Entry Point</label>
          <input type="text" id="auth-saml-entry-point" placeholder="https://idp.clientbrand.com/sso" value="${escapeHtml(instanceAuthIdentity.samlEntryPoint || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
        </div>
      </div>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem;">
        <div class="field-group">
          <label>SAML Entity ID</label>
          <input type="text" id="auth-saml-entity-id" placeholder="urn:visibility:clientbrand" value="${escapeHtml(instanceAuthIdentity.samlEntityId || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
        </div>
        <div class="field-group">
          <label>SAML Certificate Secret</label>
          <input type="text" id="auth-saml-certificate-secret" placeholder="SAML_IDP_CERT" value="${escapeHtml(instanceAuthIdentity.samlCertificateSecret || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
        </div>
      </div>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem;">
        <div class="field-group">
          <label>Login Hostname</label>
          <input type="text" id="auth-login-hostname" placeholder="login.clientbrand.com" value="${escapeHtml(instanceAuthIdentity.loginHostname || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
        </div>
        <div class="field-group">
          <label>Password Reset URL</label>
          <input type="text" id="auth-password-reset-url" placeholder="https://login.clientbrand.com/reset-password" value="${escapeHtml(instanceAuthIdentity.passwordResetUrl || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
        </div>
      </div>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem;">
        <div class="field-group">
          <label>MFA Help URL</label>
          <input type="text" id="auth-mfa-help-url" placeholder="https://help.clientbrand.com/mfa" value="${escapeHtml(instanceAuthIdentity.mfaHelpUrl || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
        </div>
        <div class="field-group">
          <label>Session Cookie Domain</label>
          <input type="text" id="auth-session-cookie-domain" placeholder="clientbrand.com" value="${escapeHtml(instanceAuthIdentity.sessionCookieDomain || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
        </div>
      </div>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem;">
        <div class="field-group">
          <label>Cookie SameSite</label>
          <select id="auth-session-cookie-samesite" ${!canManageInstanceBranding ? 'disabled' : ''}>
            ${AUTH_SESSION_SAME_SITE_VALUES.map((value) => `<option value="${value}" ${instanceAuthIdentity.sessionCookieSameSite === value ? 'selected' : ''}>${escapeHtml(formatStatusLabel(value, 'Lax'))}</option>`).join('')}
          </select>
        </div>
        <div class="field-group">
          <label>Audit Export Format</label>
          <select id="auth-audit-export-format" ${!canManageInstanceBranding ? 'disabled' : ''}>
            ${AUTH_AUDIT_EXPORT_FORMAT_VALUES.map((value) => `<option value="${value}" ${instanceAuthIdentity.auditExportFormat === value ? 'selected' : ''}>${escapeHtml(String(value).toUpperCase())}</option>`).join('')}
          </select>
          <div class="hint"><code>JSONL</code> is recommended for SIEM pipelines, stream processing, and long-term compliance exports.</div>
        </div>
      </div>

      <div style="display:flex; flex-direction:column; gap:0.75rem; margin:0.75rem 0;">
        <label style="display:flex; align-items:center; gap:0.75rem; padding:0.75rem; background:var(--bg); border:1px solid var(--border); border-radius:8px; cursor:pointer;">
          <input type="checkbox" id="auth-session-cookie-secure-only" ${instanceAuthIdentity.sessionCookieSecureOnly !== false ? 'checked' : ''} ${!canManageInstanceBranding ? 'disabled' : ''} style="width:18px;height:18px;accent-color:var(--accent);cursor:pointer;" />
          <div>
            <div style="font-weight:600;font-size:0.9rem;color:var(--text);">Secure-only session cookies</div>
            <div style="font-size:0.8rem;color:var(--text-muted);">Recommended default for production and required when <code>SameSite=None</code> is used.</div>
          </div>
        </label>
      </div>

      <div class="field-group">
        <label>Login / MFA Help Text</label>
        <textarea id="auth-login-help-text" rows="3" placeholder="Add branded guidance for reset, MFA enrollment, or SSO onboarding contacts..." style="width:100%; resize:vertical; font-family:var(--font-mono,monospace);" ${!canManageInstanceBranding ? 'disabled' : ''}>${escapeHtml(instanceAuthIdentity.loginHelpText || '')}</textarea>
      </div>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem; align-items:start;">
        <div class="field-group">
          <label>Custom Role Definitions (JSON)</label>
          <textarea id="auth-role-definitions-json" rows="8" placeholder='[{"id":"partner_admin","label":"Partner Admin","permissions":["tenant.manage","auth.manage"]}]' style="width:100%; resize:vertical; font-family:var(--font-mono,monospace);" ${!canManageInstanceBranding ? 'disabled' : ''}>${escapeHtml(authIdentityCustomRolesJson)}</textarea>
        </div>
        <div class="field-group">
          <label>Custom Permission Sets</label>
          <textarea id="auth-custom-permissions" rows="8" placeholder="reports.export, incidents.manage, identity.review" style="width:100%; resize:vertical; font-family:var(--font-mono,monospace);" ${!canManageInstanceBranding ? 'disabled' : ''}>${escapeHtml(authIdentityCustomPermissionsText)}</textarea>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:1rem;align-items:start;">
        <div class="field-group">
          <label>Next auth rollout steps</label>
          <div style="padding:0.85rem;background:var(--bg);border:1px solid var(--border);border-radius:8px;font-size:0.8rem;line-height:1.55;">
            ${authNextStepItems ? `<ul style="margin:0 0 0 1rem;display:grid;gap:0.4rem;">${authNextStepItems}</ul>` : '<div style="color:var(--text-muted);">No immediate auth blockers detected.</div>'}
          </div>
        </div>
        <div class="field-group">
          <label>Compliance-friendly exports</label>
          <div style="display:grid;gap:0.6rem;">
            <div class="data-note" style="margin:0;">Export recent auth/OAuth events for SIEM ingestion, audit review, or offboarding evidence capture.</div>
            ${tenantSiteId && canManageInstanceBranding ? `<a class="btn btn-outline" href="/api/tenants/${encodeURIComponent(tenantSiteId)}/auth-events/export?format=jsonl" target="_blank">⬇️ Export auth events (JSONL)</a>` : '<div class="hint">Auth event export becomes available to instance owners/admins.</div>'}
          </div>
        </div>
      </div>
    </div>`;
}
