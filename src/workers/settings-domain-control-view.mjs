/**
 * Domain-control settings section renderer.
 */

import {
    DOMAIN_CONTROL_STATUS_VALUES,
    EMAIL_AUTH_STATUS_VALUES,
} from '@internal/cloudflare-wl-platform/domain';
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

export function renderDomainControlSection({
    domainControlReady = false,
    domainControlSummary = 'Not configured yet',
    helpCenterSummary = 'Not configured yet',
    instanceDomainControl = {},
    canManageInstanceBranding = false,
    vendorLeakNotice = '',
    nextStepItems = '',
    dnsPreviewRecords = '',
} = {}) {
    return `
    <!-- Domain & Delivery Control Section -->
    <div class="section" id="domain-control-section">
      <div class="section-header">
        <span class="section-title">🌐 Domain &amp; Delivery Control</span>
        <span class="badge ${domainControlReady ? 'on' : 'off'}">${domainControlReady ? 'Configured' : 'In progress'}</span>
      </div>
      <div class="source-desc">
        Start shipping the true white-label domain layer here: define the customer-facing app host, branded help-centre URL, and authenticated sending-domain metadata for this deployment.
      </div>
      <div class="source-impact">
        <strong>Current state:</strong> App host: ${escapeHtml(domainControlSummary)} &middot; <strong>Help centre:</strong> ${escapeHtml(helpCenterSummary)} &middot; <strong>SSL:</strong> ${escapeHtml(formatStatusLabel(instanceDomainControl.sslStatus))} &middot; <strong>Email auth:</strong> ${escapeHtml(formatStatusLabel(instanceDomainControl.emailAuthStatus))}
      </div>
      <div class="data-note" id="domain-control-hint">
        ${canManageInstanceBranding ? 'These controls are saved at the instance level and are meant for the deployment/domain owner. Publish them alongside instance branding when you are ready to move traffic onto the branded host.' : 'Only instance owners/admins can edit domain-control settings. The current deployment values are shown here for visibility.'}
      </div>
      ${canManageInstanceBranding
            ? `<div style="display:flex;gap:0.75rem;align-items:center;justify-content:space-between;flex-wrap:wrap;margin:0.9rem 0 0.4rem;">
        <div class="hint" style="margin:0;max-width:520px;">Run a live reconcile against configured deployment secrets such as <code>CLOUDFLARE_API_TOKEN</code>, <code>CLOUDFLARE_ZONE_ID</code>, and your email-provider API key to auto-refresh the status fields.</div>
        <button class="btn btn-outline" type="button" id="domain-reconcile-btn" onclick="runDomainAutomationCheck()">🛰️ Run automated readiness check</button>
      </div>`
            : ''
        }
      ${vendorLeakNotice}

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem; margin-top:1rem;">
        <div class="field-group">
          <label>Custom App Hostname</label>
          <input type="text" id="domain-app-hostname" placeholder="app.clientbrand.com" value="${escapeHtml(instanceDomainControl.appHostname || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
          <div class="hint">Customer-facing hostname for the app/cockpit. Route it through your tenant hostname mapping and edge provider.</div>
        </div>
        <div class="field-group">
          <label>Public App Origin</label>
          <input type="text" id="domain-app-origin" placeholder="https://app.clientbrand.com" value="${escapeHtml(instanceDomainControl.appOrigin || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
          <div class="hint">Used in share links, emails, and public redirects once the branded hostname is live.</div>
        </div>
      </div>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem;">
        <div class="field-group">
          <label>Help Centre / Docs URL</label>
          <input type="text" id="domain-docs-url" placeholder="https://help.clientbrand.com" value="${escapeHtml(instanceDomainControl.docsUrl || instanceDomainControl.helpCenterUrl || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
          <div class="hint">Branded knowledge-base or documentation surface so customers never see the vendor docs domain.</div>
        </div>
        <div class="field-group">
          <label>Support Portal URL</label>
          <input type="text" id="domain-support-portal-url" placeholder="https://support.clientbrand.com" value="${escapeHtml(instanceDomainControl.supportPortalUrl || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
          <div class="hint">Optional dedicated support/help-desk URL for tickets or concierge support.</div>
        </div>
      </div>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem;">
        <div class="field-group">
          <label>Branded Support Email</label>
          <input type="email" id="domain-support-email" placeholder="support@clientbrand.com" value="${escapeHtml(instanceDomainControl.supportEmail || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
          <div class="hint">Shown in help/footer links and used as the preferred reply-to identity for branded emails.</div>
        </div>
        <div class="field-group">
          <label>Branded Sending Domain</label>
          <input type="text" id="domain-sending-domain" placeholder="updates.clientbrand.com" value="${escapeHtml(instanceDomainControl.sendingDomain || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
          <div class="hint">Operational sending-domain target for SPF/DKIM/DMARC alignment.</div>
        </div>
      </div>

      <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:1rem;">
        <div class="field-group">
          <label>Domain Status</label>
          <select id="domain-status" ${!canManageInstanceBranding ? 'disabled' : ''}>
            ${DOMAIN_CONTROL_STATUS_VALUES.map((value) => `<option value="${value}" ${instanceDomainControl.domainStatus === value ? 'selected' : ''}>${escapeHtml(formatStatusLabel(value))}</option>`).join('')}
          </select>
          <div class="hint">Track DNS onboarding / hostname cutover progress.</div>
        </div>
        <div class="field-group">
          <label>SSL Status</label>
          <select id="domain-ssl-status" ${!canManageInstanceBranding ? 'disabled' : ''}>
            ${DOMAIN_CONTROL_STATUS_VALUES.map((value) => `<option value="${value}" ${instanceDomainControl.sslStatus === value ? 'selected' : ''}>${escapeHtml(formatStatusLabel(value))}</option>`).join('')}
          </select>
          <div class="hint">Track certificate provisioning and renewal readiness.</div>
        </div>
        <div class="field-group">
          <label>Email Auth Status</label>
          <select id="domain-email-auth-status" ${!canManageInstanceBranding ? 'disabled' : ''}>
            ${EMAIL_AUTH_STATUS_VALUES.map((value) => `<option value="${value}" ${instanceDomainControl.emailAuthStatus === value ? 'selected' : ''}>${escapeHtml(formatStatusLabel(value))}</option>`).join('')}
          </select>
          <div class="hint">Track SPF/DKIM/DMARC rollout state for the sending domain.</div>
        </div>
      </div>

      <div class="field-group">
        <label>DNS Target / CNAME Destination</label>
        <input type="text" id="domain-dns-target" placeholder="visibility-analytics.your-account.workers.dev" value="${escapeHtml(instanceDomainControl.dnsTarget || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
        <div class="hint">Useful for custom-hostname onboarding instructions, runbooks, and tenant hand-off notes.</div>
      </div>

      <div class="field-group">
        <label>Operator Notes</label>
        <textarea id="domain-notes" rows="4" placeholder="Add rollout notes, verification state, or DNS instructions for this tenant..." style="width:100%; resize:vertical; font-family:var(--font-mono,monospace);" ${!canManageInstanceBranding ? 'disabled' : ''}>${escapeHtml(instanceDomainControl.notes || '')}</textarea>
        <div class="hint">Document the current status until full automated certificate and DNS workflows are wired in.</div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:1rem;align-items:start;">
        <div class="field-group">
          <label>Next rollout steps</label>
          <div style="padding:0.85rem;background:var(--bg);border:1px solid var(--border);border-radius:8px;font-size:0.8rem;line-height:1.55;">
            ${nextStepItems ? `<ul style="margin:0 0 0 1rem;display:grid;gap:0.4rem;">${nextStepItems}</ul>` : '<div style="color:var(--text-muted);">No outstanding rollout blockers detected.</div>'}
          </div>
        </div>
        <div class="field-group">
          <label>Recommended DNS records</label>
          <div style="display:grid;gap:0.5rem;">
            ${dnsPreviewRecords || '<div class="hint" style="padding:0.75rem;background:var(--bg);border:1px dashed var(--border);border-radius:8px;">Add a branded hostname or sending domain and the suggested DNS records will appear here.</div>'}
          </div>
        </div>
      </div>
    </div>`;
}
