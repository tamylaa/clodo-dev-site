/**
 * Branding / white-label settings section renderer.
 *
 * Keeps the large branding form and preview markup out of `user-settings.mjs`
 * while preserving the same runtime behavior and field IDs.
 */

import { escapeHtml } from '../utils/sanitize.mjs';

export function renderBrandingSection({
    brand = {},
    displayedBranding = {},
    displayedBrandingCount = 0,
    deployMode = 'dedicated',
    currentHost = '',
    workerUrl = '',
    siteDomain = '',
    canManageInstanceBranding = false,
    activeBrandScope = 'personal',
    ownerSummary = 'Not configured yet',
} = {}) {
    return `
    <!-- Branding & White-Label Section -->
    <div class="section" id="branding-section">
      <div class="section-header">
        <span class="section-title">🎨 Branding Controls</span>
        <span class="badge ${displayedBrandingCount ? 'on' : 'off'}">${displayedBrandingCount ? 'Custom' : 'Default'}</span>
      </div>
      <div class="source-desc">
        <strong>True white-labelling belongs to the product instance and its domain.</strong> Use the instance scope when you are publishing the customer-facing brand for this deployment. Use personal scope only for your own cockpit/workspace presentation.
      </div>
      <div class="source-impact">
        <strong>Deployment model:</strong> ${escapeHtml(deployMode)} &middot; <strong>Current app host:</strong> ${escapeHtml(currentHost || workerUrl)} &middot; <strong>Tracked site:</strong> ${escapeHtml(siteDomain)}
      </div>
      <div class="scope-grid">
        <div class="scope-card">
          <strong>🏢 Instance white-label</strong>
          <div class="meta">Applies across the branded product instance: logo, favicon, emails, exports, social cards, and public pages on this deployment.</div>
        </div>
        <div class="scope-card">
          <strong>🧑 Personal workspace</strong>
          <div class="meta">Applies only to your signed-in cockpit experience and preview layer. This is personalization, not white-labelling.</div>
        </div>
      </div>

      <div class="field-group">
        <label>Branding Target</label>
        <select id="brand-scope">
          ${canManageInstanceBranding ? `<option value="instance" ${activeBrandScope === 'instance' ? 'selected' : ''}>Publish as instance white-label (domain-wide)</option>` : ''}
          <option value="personal" ${activeBrandScope === 'personal' ? 'selected' : ''}>Save as personal workspace branding</option>
        </select>
        <div class="hint" id="brand-scope-hint">${canManageInstanceBranding ? `Instance publishing is enabled for this account. Owner contacts: ${ownerSummary}.` : 'Only the instance owner/admin can publish true white-label branding for this deployment. You can still save personal workspace branding here.'}</div>
      </div>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem;">
        <div class="field-group">
          <label>Product Name</label>
          <input type="text" id="brand-name" placeholder="${escapeHtml(brand.productName)}" value="${escapeHtml(displayedBranding?.productName || '')}" maxlength="50" />
          <div class="hint">Main product label across the cockpit, emails, and exports.</div>
        </div>
        <div class="field-group">
          <label>Tagline</label>
          <input type="text" id="brand-tagline" placeholder="${escapeHtml(brand.tagline || '')}" value="${escapeHtml(displayedBranding?.tagline || '')}" maxlength="120" />
          <div class="hint">Short helper line used in branded headers and previews.</div>
        </div>
      </div>

      <div class="field-group">
        <label>Logo URL or Upload</label>
        <div style="display:flex; gap:0.5rem; align-items:center;">
          <input type="url" id="brand-logo" placeholder="https://example.com/logo.svg" value="${escapeHtml(displayedBranding?.logoUrl || '')}" style="flex:1;" />
          <label class="btn btn-outline" style="font-size:0.8rem; white-space:nowrap; cursor:pointer;">
            Upload
            <input type="file" id="brand-logo-upload" accept="image/png,image/svg+xml,image/*" style="display:none;" />
          </label>
        </div>
        <div class="hint">Supports hosted SVG/PNG assets or direct uploads stored as a data URL.</div>
      </div>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem;">
        <div class="field-group">
          <label>Favicon URL or Upload</label>
          <div style="display:flex; gap:0.5rem; align-items:center;">
            <input type="url" id="brand-favicon" placeholder="https://example.com/favicon.png" value="${escapeHtml(displayedBranding?.faviconUrl || '')}" style="flex:1;" />
            <label class="btn btn-outline" style="font-size:0.8rem; white-space:nowrap; cursor:pointer;">
              Upload
              <input type="file" id="brand-favicon-upload" accept="image/png,image/svg+xml,image/*" style="display:none;" />
            </label>
          </div>
          <div class="hint">Used for the browser tab icon.</div>
        </div>
        <div class="field-group">
          <label>Open Graph Image URL or Upload</label>
          <div style="display:flex; gap:0.5rem; align-items:center;">
            <input type="url" id="brand-og-image" placeholder="https://example.com/og-card.png" value="${escapeHtml(displayedBranding?.ogImageUrl || '')}" style="flex:1;" />
            <label class="btn btn-outline" style="font-size:0.8rem; white-space:nowrap; cursor:pointer;">
              Upload
              <input type="file" id="brand-og-image-upload" accept="image/png,image/jpeg,image/webp,image/svg+xml,image/*" style="display:none;" />
            </label>
          </div>
          <div class="hint">Used for social preview cards and shared link unfurls.</div>
        </div>
      </div>

      <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem;">
        <div class="field-group">
          <label>Browser / Dashboard Title</label>
          <input type="text" id="brand-dashboard-title" placeholder="${escapeHtml(brand.dashboardTitle || 'SEO Analytics Dashboard')}" value="${escapeHtml(displayedBranding?.dashboardTitle || '')}" maxlength="100" />
          <div class="hint">Controls the browser tab title and main dashboard heading.</div>
        </div>
        <div class="field-group">
          <label>Report Footer Copy</label>
          <input type="text" id="brand-report-footer" placeholder="${escapeHtml(brand.reportFooter || 'Generated by Visibility Engine')}" value="${escapeHtml(displayedBranding?.reportFooter || '')}" maxlength="160" />
          <div class="hint">Shown on exported reports and HTML/PDF downloads.</div>
        </div>
      </div>

      <div class="field-group">
        <label>Support Email</label>
        <input type="email" id="brand-support-email" placeholder="${escapeHtml(brand.supportEmail)}" value="${escapeHtml(displayedBranding?.supportEmail || '')}" />
        <div class="hint">Displayed in email footers and help links.</div>
      </div>

      <div style="margin:1rem 0 0.5rem; font-weight:600; font-size:0.9rem; color:var(--text);">Full Color Palette</div>
      <div style="display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:1rem;">
        <div class="field-group">
          <label>Primary</label>
          <div style="display:flex; gap:0.5rem; align-items:center;">
            <input type="color" id="brand-primary-color" value="${escapeHtml(displayedBranding?.primaryColor || brand.primaryColor)}" style="width:40px;height:36px;padding:2px;border-radius:6px;cursor:pointer;" />
            <input type="text" id="brand-primary-hex" value="${escapeHtml(displayedBranding?.primaryColor || '')}" placeholder="${escapeHtml(brand.primaryColor)}" style="flex:1;" oninput="syncColorPicker(this.value, 'brand-primary-color')" />
          </div>
          <div class="hint">Primary buttons, nav highlights, and links.</div>
        </div>
        <div class="field-group">
          <label>Secondary</label>
          <div style="display:flex; gap:0.5rem; align-items:center;">
            <input type="color" id="brand-secondary-color" value="${escapeHtml(displayedBranding?.secondaryColor || brand.secondaryColor || '#8b5cf6')}" style="width:40px;height:36px;padding:2px;border-radius:6px;cursor:pointer;" />
            <input type="text" id="brand-secondary-hex" value="${escapeHtml(displayedBranding?.secondaryColor || '')}" placeholder="${escapeHtml(brand.secondaryColor || '#8b5cf6')}" style="flex:1;" oninput="syncColorPicker(this.value, 'brand-secondary-color')" />
          </div>
          <div class="hint">Gradients, secondary actions, and chart accents.</div>
        </div>
        <div class="field-group">
          <label>Accent</label>
          <div style="display:flex; gap:0.5rem; align-items:center;">
            <input type="color" id="brand-accent-color" value="${escapeHtml(displayedBranding?.accentColor || brand.accentColor || '#14b8a6')}" style="width:40px;height:36px;padding:2px;border-radius:6px;cursor:pointer;" />
            <input type="text" id="brand-accent-hex" value="${escapeHtml(displayedBranding?.accentColor || '')}" placeholder="${escapeHtml(brand.accentColor || '#14b8a6')}" style="flex:1;" oninput="syncColorPicker(this.value, 'brand-accent-color')" />
          </div>
          <div class="hint">Badges, chips, and supporting highlights.</div>
        </div>
        <div class="field-group">
          <label>Accent Background</label>
          <div style="display:flex; gap:0.5rem; align-items:center;">
            <input type="color" id="brand-accent-bg-color" value="${escapeHtml(displayedBranding?.accentBgColor || brand.accentBgColor)}" style="width:40px;height:36px;padding:2px;border-radius:6px;cursor:pointer;" />
            <input type="text" id="brand-accent-bg-hex" value="${escapeHtml(displayedBranding?.accentBgColor || '')}" placeholder="${escapeHtml(brand.accentBgColor)}" style="flex:1;" oninput="syncColorPicker(this.value, 'brand-accent-bg-color')" />
          </div>
          <div class="hint">Soft panels and muted highlight blocks.</div>
        </div>
        <div class="field-group">
          <label>Success</label>
          <div style="display:flex; gap:0.5rem; align-items:center;">
            <input type="color" id="brand-success-color" value="${escapeHtml(displayedBranding?.successColor || brand.successColor)}" style="width:40px;height:36px;padding:2px;border-radius:6px;cursor:pointer;" />
            <input type="text" id="brand-success-hex" value="${escapeHtml(displayedBranding?.successColor || '')}" placeholder="${escapeHtml(brand.successColor)}" style="flex:1;" oninput="syncColorPicker(this.value, 'brand-success-color')" />
          </div>
          <div class="hint">Positive states, confirmations, and progress wins.</div>
        </div>
        <div class="field-group">
          <label>Error</label>
          <div style="display:flex; gap:0.5rem; align-items:center;">
            <input type="color" id="brand-error-color" value="${escapeHtml(displayedBranding?.errorColor || brand.errorColor || '#ef4444')}" style="width:40px;height:36px;padding:2px;border-radius:6px;cursor:pointer;" />
            <input type="text" id="brand-error-hex" value="${escapeHtml(displayedBranding?.errorColor || '')}" placeholder="${escapeHtml(brand.errorColor || '#ef4444')}" style="flex:1;" oninput="syncColorPicker(this.value, 'brand-error-color')" />
          </div>
          <div class="hint">Errors, destructive actions, and alert states.</div>
        </div>
      </div>

      <div style="margin:1rem 0 0.5rem; font-weight:600; font-size:0.9rem; color:var(--text);">Typography</div>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem;">
        <div class="field-group">
          <label>Font Family</label>
          <input type="text" id="brand-font-family" placeholder="${escapeHtml(brand.fontFamily || '')}" value="${escapeHtml(displayedBranding?.fontFamily || '')}" maxlength="120" />
          <div class="hint">Example: <code>Inter, sans-serif</code> or <code>'DM Sans', sans-serif</code>.</div>
        </div>
        <div class="field-group">
          <label>Google Fonts CSS URL</label>
          <input type="url" id="brand-font-css-import" placeholder="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap" value="${escapeHtml(displayedBranding?.fontCssImport || '')}" />
          <div class="hint">Paste a Google Fonts stylesheet URL for hosted fonts.</div>
        </div>
      </div>

      <div class="field-group">
        <label>Uploaded Font File URL / Data URI</label>
        <div style="display:flex; gap:0.5rem; align-items:center;">
          <input type="text" id="brand-font-url" placeholder="Upload a WOFF/WOFF2/TTF/OTF file or paste its URL" value="${escapeHtml(displayedBranding?.fontUrl || '')}" style="flex:1;" />
          <label class="btn btn-outline" style="font-size:0.8rem; white-space:nowrap; cursor:pointer;">
            Upload
            <input type="file" id="brand-font-upload" accept=".woff,.woff2,.ttf,.otf,font/woff,font/woff2" style="display:none;" />
          </label>
        </div>
        <div class="hint">Useful when you want a private tenant font that also appears in exported HTML/PDF output.</div>
      </div>

      <div style="margin:1rem 0 0.5rem; font-weight:600; font-size:0.9rem; color:var(--text);">Custom CSS / JS (optional)</div>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:1rem;">
        <div class="field-group">
          <label>Custom CSS</label>
          <textarea id="brand-custom-css" rows="7" placeholder="/* Optional CSS for the selected scope */\n.hero-badge { border-radius: 999px; }" style="width:100%; resize:vertical; font-family:var(--font-mono,monospace);">${escapeHtml(displayedBranding?.customCss || '')}</textarea>
          <div class="hint">Applied according to the selected scope and previewed live below.</div>
        </div>
        <div class="field-group">
          <label>Custom JS</label>
          <textarea id="brand-custom-js" rows="7" placeholder="// Optional preview JS for the selected scope\npreview.querySelector('.cta').textContent = 'Published';" style="width:100%; resize:vertical; font-family:var(--font-mono,monospace);">${escapeHtml(displayedBranding?.customJs || '')}</textarea>
          <div class="hint">Preview runs only in the isolated iframe below. Public pages execute custom JS only when the trusted override is explicitly enabled.</div>
          <label style="display:flex; align-items:flex-start; gap:0.5rem; margin-top:0.5rem; font-size:0.85rem; color:var(--text-muted);">
            <input type="checkbox" id="brand-allow-unsafe-custom-js" ${displayedBranding?.allowUnsafeCustomJs ? 'checked' : ''} />
            <span>Enable trusted custom JS for public branded surfaces after owner review.</span>
          </label>
        </div>
      </div>

      <div style="margin-top:0.5rem; display:flex; gap:0.75rem; flex-wrap:wrap;">
        <button class="btn btn-outline btn-danger" style="font-size:0.8rem;" onclick="resetBranding()">🔄 Reset to Defaults</button>
      </div>

      <!-- Live Preview -->
      <div style="margin-top:1rem; padding:1rem; background:var(--bg); border:1px solid var(--border); border-radius:8px;">
        <div style="display:flex; justify-content:space-between; gap:0.75rem; align-items:center; margin-bottom:0.75rem; flex-wrap:wrap;">
          <div>
            <div style="font-size:0.8rem; color:var(--text-muted);">Live Preview</div>
            <div style="font-size:0.75rem; color:var(--text-muted);">Asset uploads, palette changes, font updates, and custom CSS/JS render here instantly before save.</div>
          </div>
          <div id="preview-tab-label" style="font-size:0.75rem; background:var(--bg-card); border:1px solid var(--border); padding:0.35rem 0.6rem; border-radius:999px;">Tab title preview</div>
        </div>
        <iframe id="brand-preview-frame" title="Brand preview" style="width:100%; min-height:320px; border:1px solid var(--border); border-radius:10px; background:#fff;"></iframe>
      </div>
    </div>`;
}
