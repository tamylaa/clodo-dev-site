/**
 * Communications settings section renderer.
 */

import {
    IN_APP_MESSAGE_STYLE_VALUES,
    PUSH_PROVIDER_VALUES,
    TOOLTIP_TONE_VALUES,
    WEBHOOK_EVENT_NAME_MODE_VALUES,
} from '../config/communications.mjs';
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

export function renderCommunicationsSection({
    brandProductName = 'Client Brand',
    communicationsModel = {
        coverage: { fullyTemplated: false, configuredTemplateCount: 0, totalTemplateCount: 4 },
        email: { senderDisplayName: '' },
        inApp: { bannerStyle: 'brand' },
        webhooks: { sampleEventName: 'partner.event' },
        push: { enabled: false, provider: 'none' },
    },
    instanceCommunications = {
        email: { templates: { onboarding: {}, passwordReset: {}, billing: {}, alerts: {} } },
        inApp: {},
        webhooks: {},
        push: {},
    },
    canManageInstanceBranding = false,
    communicationsRiskNotice = '',
    communicationsNextStepItems = '',
} = {}) {
    const templates = instanceCommunications.email?.templates || {
        onboarding: {},
        passwordReset: {},
        billing: {},
        alerts: {},
    };

    return `
    <div class="section" id="communications-section">
      <div class="section-header">
        <span class="section-title">📣 Communications &amp; Notifications Control</span>
        <span class="badge ${communicationsModel.coverage.fullyTemplated && communicationsModel.webhooks.partnerSafeEvents ? 'on' : 'off'}">${communicationsModel.coverage.fullyTemplated ? 'Templates ready' : `${communicationsModel.coverage.configuredTemplateCount}/${communicationsModel.coverage.totalTemplateCount} templates customised`}</span>
      </div>
      <div class="source-desc">
        Control the tenant-facing email voice, in-app banner copy, public webhook naming, and branded push posture from one white-label communications plane.
      </div>
      <div class="source-impact">
        <strong>Email sender:</strong> ${escapeHtml(communicationsModel.email.senderDisplayName || brandProductName)} &middot; <strong>In-app style:</strong> ${escapeHtml(formatStatusLabel(communicationsModel.inApp.bannerStyle, 'Brand'))} &middot; <strong>Public events:</strong> ${escapeHtml(communicationsModel.webhooks.sampleEventName)} &middot; <strong>Push:</strong> ${escapeHtml(communicationsModel.push.enabled ? formatStatusLabel(communicationsModel.push.provider, 'Configured') : 'Disabled')}
      </div>
      <div class="data-note" style="margin-top:0.75rem;">
        Use this section to suppress vendor-authored copy, ship partner-safe webhook names, and prepare branded onboarding / billing / alert messages for enterprise tenants.
      </div>
      ${communicationsRiskNotice}

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem; margin-top:1rem;">
        <div class="field-group">
          <label>Email sender display name</label>
          <input type="text" id="comm-email-sender-name" placeholder="${escapeHtml(brandProductName || 'Client Success Team')}" value="${escapeHtml(instanceCommunications.email?.senderDisplayName || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
        </div>
        <div class="field-group">
          <label>Reply-to address</label>
          <input type="email" id="comm-email-reply-to" placeholder="support@clientbrand.com" value="${escapeHtml(instanceCommunications.email?.replyToAddress || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
        </div>
      </div>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem;">
        <div class="field-group">
          <label>Footer message</label>
          <input type="text" id="comm-email-footer-text" placeholder="You are receiving this because your team enabled visibility alerts." value="${escapeHtml(instanceCommunications.email?.footerText || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
        </div>
        <div class="field-group">
          <label>Legal / compliance footer</label>
          <input type="text" id="comm-email-legal-footer-text" placeholder="© ClientBrand. All rights reserved." value="${escapeHtml(instanceCommunications.email?.legalFooterText || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
        </div>
      </div>

      <label style="display:flex; align-items:center; gap:0.75rem; padding:0.75rem; background:var(--bg); border:1px solid var(--border); border-radius:8px; cursor:pointer; margin-bottom:1rem;">
        <input type="checkbox" id="comm-email-suppress-platform-footer" ${instanceCommunications.email?.suppressPlatformFooter ? 'checked' : ''} ${!canManageInstanceBranding ? 'disabled' : ''} style="width:18px;height:18px;accent-color:var(--accent);cursor:pointer;" />
        <div>
          <div style="font-weight:600;font-size:0.9rem;color:var(--text);">Suppress default platform footer</div>
          <div style="font-size:0.8rem;color:var(--text-muted);">Prevents generic platform-origin messaging from showing in white-label emails.</div>
        </div>
      </label>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:1rem;align-items:start;">
        <div class="field-group">
          <label>Onboarding email override</label>
          <input type="text" id="comm-template-onboarding-subject" placeholder="Welcome to ClientBrand visibility alerts" value="${escapeHtml(templates.onboarding?.subject || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
          <textarea id="comm-template-onboarding-headline" rows="2" placeholder="Your onboarding headline" style="width:100%; resize:vertical; margin-top:0.5rem; font-family:var(--font-mono,monospace);" ${!canManageInstanceBranding ? 'disabled' : ''}>${escapeHtml(templates.onboarding?.headline || '')}</textarea>
        </div>
        <div class="field-group">
          <label>Password reset email override</label>
          <input type="text" id="comm-template-password-reset-subject" placeholder="Reset your ClientBrand password" value="${escapeHtml(templates.passwordReset?.subject || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
          <textarea id="comm-template-password-reset-headline" rows="2" placeholder="Your reset/recovery headline" style="width:100%; resize:vertical; margin-top:0.5rem; font-family:var(--font-mono,monospace);" ${!canManageInstanceBranding ? 'disabled' : ''}>${escapeHtml(templates.passwordReset?.headline || '')}</textarea>
        </div>
        <div class="field-group">
          <label>Billing email override</label>
          <input type="text" id="comm-template-billing-subject" placeholder="Your ClientBrand plan update" value="${escapeHtml(templates.billing?.subject || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
          <textarea id="comm-template-billing-headline" rows="2" placeholder="Your billing headline" style="width:100%; resize:vertical; margin-top:0.5rem; font-family:var(--font-mono,monospace);" ${!canManageInstanceBranding ? 'disabled' : ''}>${escapeHtml(templates.billing?.headline || '')}</textarea>
        </div>
        <div class="field-group">
          <label>Alert email override</label>
          <input type="text" id="comm-template-alerts-subject" placeholder="Action needed from ClientBrand" value="${escapeHtml(templates.alerts?.subject || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
          <textarea id="comm-template-alerts-headline" rows="2" placeholder="Your alert headline" style="width:100%; resize:vertical; margin-top:0.5rem; font-family:var(--font-mono,monospace);" ${!canManageInstanceBranding ? 'disabled' : ''}>${escapeHtml(templates.alerts?.headline || '')}</textarea>
        </div>
      </div>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem; margin-top:1rem;">
        <div class="field-group">
          <label>In-app banner style</label>
          <select id="comm-inapp-banner-style" ${!canManageInstanceBranding ? 'disabled' : ''}>
            ${IN_APP_MESSAGE_STYLE_VALUES.map((value) => `<option value="${value}" ${instanceCommunications.inApp?.bannerStyle === value ? 'selected' : ''}>${escapeHtml(formatStatusLabel(value, 'Brand'))}</option>`).join('')}
          </select>
        </div>
        <div class="field-group">
          <label>Tooltip tone</label>
          <select id="comm-inapp-tooltip-tone" ${!canManageInstanceBranding ? 'disabled' : ''}>
            ${TOOLTIP_TONE_VALUES.map((value) => `<option value="${value}" ${instanceCommunications.inApp?.tooltipTone === value ? 'selected' : ''}>${escapeHtml(formatStatusLabel(value, 'Guided'))}</option>`).join('')}
          </select>
        </div>
      </div>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem;">
        <div class="field-group">
          <label>Setup banner title</label>
          <input type="text" id="comm-inapp-setup-title" placeholder="Finish your ClientBrand setup" value="${escapeHtml(instanceCommunications.inApp?.setupBannerTitle || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
        </div>
        <div class="field-group">
          <label>Welcome headline</label>
          <input type="text" id="comm-inapp-welcome-headline" placeholder="Welcome to ClientBrand" value="${escapeHtml(instanceCommunications.inApp?.welcomeHeadline || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
        </div>
      </div>

      <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:1rem; align-items:start;">
        <div class="field-group">
          <label>Dismiss label</label>
          <input type="text" id="comm-inapp-dismiss-label" placeholder="Got it" value="${escapeHtml(instanceCommunications.inApp?.dismissLabel || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
        </div>
        <div class="field-group">
          <label>Support CTA label</label>
          <input type="text" id="comm-inapp-support-cta" placeholder="Contact support" value="${escapeHtml(instanceCommunications.inApp?.supportCtaLabel || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
        </div>
        <label style="display:flex; align-items:center; gap:0.75rem; padding:0.75rem; background:var(--bg); border:1px solid var(--border); border-radius:8px; cursor:pointer; margin-top:1.6rem;">
          <input type="checkbox" id="comm-inapp-suppress-vendor" ${instanceCommunications.inApp?.suppressVendorMessages ? 'checked' : ''} ${!canManageInstanceBranding ? 'disabled' : ''} style="width:18px;height:18px;accent-color:var(--accent);cursor:pointer;" />
          <div>
            <div style="font-weight:600;font-size:0.9rem;color:var(--text);">Suppress vendor-authored hints</div>
          </div>
        </label>
      </div>

      <div class="field-group">
        <label>Setup banner body</label>
        <textarea id="comm-inapp-setup-body" rows="3" placeholder="Guide the tenant through the last setup steps in their own voice..." style="width:100%; resize:vertical; font-family:var(--font-mono,monospace);" ${!canManageInstanceBranding ? 'disabled' : ''}>${escapeHtml(instanceCommunications.inApp?.setupBannerBody || '')}</textarea>
      </div>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem; margin-top:1rem;">
        <div class="field-group">
          <label>Public event naming mode</label>
          <select id="comm-webhook-event-mode" ${!canManageInstanceBranding ? 'disabled' : ''}>
            ${WEBHOOK_EVENT_NAME_MODE_VALUES.map((value) => `<option value="${value}" ${instanceCommunications.webhooks?.eventNameMode === value ? 'selected' : ''}>${escapeHtml(formatStatusLabel(value, 'Partner Safe'))}</option>`).join('')}
          </select>
        </div>
        <div class="field-group">
          <label>Public event namespace</label>
          <input type="text" id="comm-webhook-namespace" placeholder="clientbrand" value="${escapeHtml(instanceCommunications.webhooks?.eventNamespace || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
        </div>
      </div>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem; margin-top:1rem;">
        <div class="field-group">
          <label>Public sender name</label>
          <input type="text" id="comm-webhook-sender-name" placeholder="ClientBrand" value="${escapeHtml(instanceCommunications.webhooks?.publicSenderName || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
        </div>
        <div class="field-group">
          <label>Public base URL</label>
          <input type="text" id="comm-webhook-base-url" placeholder="https://api.clientbrand.com" value="${escapeHtml(instanceCommunications.webhooks?.publicBaseUrl || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
        </div>
      </div>

      <label style="display:flex; align-items:center; gap:0.75rem; padding:0.75rem; background:var(--bg); border:1px solid var(--border); border-radius:8px; cursor:pointer; margin:1rem 0;">
        <input type="checkbox" id="comm-webhook-hide-vendor" ${instanceCommunications.webhooks?.hideVendorMetadata !== false ? 'checked' : ''} ${!canManageInstanceBranding ? 'disabled' : ''} style="width:18px;height:18px;accent-color:var(--accent);cursor:pointer;" />
        <div>
          <div style="font-weight:600;font-size:0.9rem;color:var(--text);">Hide vendor metadata from public webhook payloads</div>
        </div>
      </label>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem; margin-top:1rem;">
        <div class="field-group">
          <label>Enable branded push foundation</label>
          <select id="comm-push-provider" ${!canManageInstanceBranding ? 'disabled' : ''}>
            ${PUSH_PROVIDER_VALUES.map((value) => `<option value="${value}" ${instanceCommunications.push?.provider === value ? 'selected' : ''}>${escapeHtml(formatStatusLabel(value, 'None'))}</option>`).join('')}
          </select>
        </div>
        <div class="field-group">
          <label>Push sender name</label>
          <input type="text" id="comm-push-sender-name" placeholder="ClientBrand Alerts" value="${escapeHtml(instanceCommunications.push?.senderName || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
        </div>
      </div>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem;">
        <div class="field-group">
          <label>Push icon URL</label>
          <input type="text" id="comm-push-icon-url" placeholder="https://clientbrand.com/icon.png" value="${escapeHtml(instanceCommunications.push?.iconUrl || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
        </div>
        <div class="field-group">
          <label>Deep-link base URL</label>
          <input type="text" id="comm-push-deeplink-base" placeholder="clientbrand://" value="${escapeHtml(instanceCommunications.push?.deepLinkBaseUrl || '')}" ${!canManageInstanceBranding ? 'disabled' : ''} />
        </div>
      </div>

      <div style="display:grid;grid-template-columns:1fr 1fr;gap:1rem;align-items:start;">
        <div class="field-group">
          <label>Next communications rollout steps</label>
          <div style="padding:0.85rem;background:var(--bg);border:1px solid var(--border);border-radius:8px;font-size:0.8rem;line-height:1.55;">
            ${communicationsNextStepItems ? `<ul style="margin:0 0 0 1rem;display:grid;gap:0.4rem;">${communicationsNextStepItems}</ul>` : '<div style="color:var(--text-muted);">No immediate communications blockers detected.</div>'}
          </div>
        </div>
        <div class="field-group">
          <label>Push rollout notes</label>
          <textarea id="comm-push-notes" rows="4" placeholder="Document any push-provider provisioning notes or rollout constraints..." style="width:100%; resize:vertical; font-family:var(--font-mono,monospace);" ${!canManageInstanceBranding ? 'disabled' : ''}>${escapeHtml(instanceCommunications.push?.notes || '')}</textarea>
        </div>
      </div>
    </div>`;
}
