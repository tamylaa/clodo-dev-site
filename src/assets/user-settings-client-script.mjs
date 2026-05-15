/**
 * Shared client-side script renderer for `/my/settings`.
 *
 * Extracts the large in-page branding preview / save / rollback helpers out of
 * `user-settings.mjs` while preserving the existing DOM contract and behavior.
 */

export function renderSettingsClientScript({
  workerUrl = '',
  userEmail = '',
  brand = {},
  activeBrandScope = 'personal',
  canManageInstanceBranding = false,
  tenantSiteId = '',
  brandingState = { instance: {}, personal: {} },
} = {}) {
  const resolvedBrand = brand || {};
  const brandingStateJson = JSON.stringify(brandingState || { instance: {}, personal: {} }).replace(
    /</g,
    '\\u003c'
  );

  return `<script>
    async function saveSettings() {
      const btn = document.getElementById('save-btn');
      btn.disabled = true; btn.textContent = 'Saving...';
      try {
        const settings = {
          cloudflareToken: document.getElementById('cf-token').value.trim(),
          cloudflareZoneId: document.getElementById('cf-zone').value.trim(),
          aiApiKey: document.getElementById('ai-key').value.trim(),
          pageSpeedApiKey: document.getElementById('psi-key').value.trim(),
          bingApiKey: document.getElementById('bing-key').value.trim(),
          ga4PropertyId: document.getElementById('ga4-property').value.trim(),
          vercelToken: document.getElementById('vercel-token').value.trim(),
          vercelProjectId: document.getElementById('vercel-project').value.trim(),
          vercelTeamId: document.getElementById('vercel-team').value.trim(),
          netlifyToken: document.getElementById('netlify-token').value.trim(),
          netlifySiteId: document.getElementById('netlify-site').value.trim(),
          shopifyDomain: document.getElementById('shopify-domain').value.trim(),
          shopifyAccessToken: document.getElementById('shopify-token').value.trim(),
          timezone: document.getElementById('sched-tz').value,
          reportHour: parseInt(document.getElementById('sched-hour').value, 10),
          emailPrefs: {
            lifecycle: document.getElementById('pref-lifecycle').checked,
            productUpdates: document.getElementById('pref-product').checked,
            seoTips: document.getElementById('pref-seo').checked,
            creditAlerts: document.getElementById('pref-credits').checked,
          },
          brandingScope: getActiveBrandScope(),
          branding: captureBrandingFromForm(),
          domainControl: captureDomainControlFromForm(),
          tenantIsolation: getActiveBrandScope() === 'instance' ? captureTenantIsolationFromForm() : undefined,
          authIdentity: getActiveBrandScope() === 'instance' ? captureAuthIdentityFromForm() : undefined,
          communications: getActiveBrandScope() === 'instance' ? captureCommunicationsFromForm() : undefined
        };
        if (settings.branding) {
          Object.keys(settings.branding).forEach(k => { if (settings.branding[k] === undefined) delete settings.branding[k]; });
          if (Object.keys(settings.branding).length === 0) delete settings.branding;
        }
        if (settings.domainControl) {
          Object.keys(settings.domainControl).forEach(k => { if (settings.domainControl[k] === undefined) delete settings.domainControl[k]; });
          if (Object.keys(settings.domainControl).length === 0) delete settings.domainControl;
        }
        if (settings.tenantIsolation) {
          Object.keys(settings.tenantIsolation).forEach(k => { if (settings.tenantIsolation[k] === undefined) delete settings.tenantIsolation[k]; });
          if (Object.keys(settings.tenantIsolation).length === 0) delete settings.tenantIsolation;
        }
        if (settings.authIdentity) {
          Object.keys(settings.authIdentity).forEach(k => { if (settings.authIdentity[k] === undefined) delete settings.authIdentity[k]; });
          if (Object.keys(settings.authIdentity).length === 0) delete settings.authIdentity;
        }
        if (settings.communications) {
          Object.keys(settings.communications).forEach(k => { if (settings.communications[k] === undefined) delete settings.communications[k]; });
          if (Object.keys(settings.communications).length === 0) delete settings.communications;
        }
        brandingState[getActiveBrandScope()] = settings.branding || {};
        const resp = await fetch(${JSON.stringify(`${workerUrl}/my/settings`)}, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(settings)
        });
        if (!resp.ok) throw new Error('Save failed');
        const toast = document.getElementById('toast');
        toast.textContent = 'Settings saved!';
        toast.classList.add('show');
        setTimeout(() => toast.classList.remove('show'), 3000);
      } catch (e) {
        alert('Failed to save: ' + e.message);
      } finally {
        btn.disabled = false; btn.textContent = '💾 Save Settings';
      }
    }

    async function rollbackConfigRevision(revisionId) {
      if (!canPublishInstanceBranding || !tenantSiteId || !revisionId) return;
      if (!confirm('Restore the last saved deployment state before this change? This will overwrite the current instance branding and domain-control settings.')) {
        return;
      }

      var rollbackButton = null;
      document.querySelectorAll('[data-rollback-revision]').forEach(function(button) {
        if (button.getAttribute('data-rollback-revision') === String(revisionId)) {
          rollbackButton = button;
        }
      });
      if (rollbackButton) {
        rollbackButton.disabled = true;
        rollbackButton.textContent = 'Restoring...';
      }

      try {
        const resp = await fetch('/api/tenants/' + encodeURIComponent(tenantSiteId) + '/config-history/' + encodeURIComponent(revisionId) + '/rollback', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Actor-Email': ${JSON.stringify(userEmail)}
          },
          body: JSON.stringify({ restoreMode: 'before' })
        });
        const data = await resp.json().catch(function() { return {}; });
        if (!resp.ok) throw new Error(data.error || 'Restore failed');
        const toast = document.getElementById('toast');
        toast.textContent = 'Previous deployment state restored';
        toast.classList.add('show');
        setTimeout(() => toast.classList.remove('show'), 3000);
        setTimeout(function() { window.location.reload(); }, 700);
      } catch (e) {
        alert('Failed to restore config: ' + e.message);
      } finally {
        if (rollbackButton) {
          rollbackButton.disabled = false;
          rollbackButton.textContent = 'Restore previous state';
        }
      }
    }

    async function runDomainAutomationCheck() {
      if (!canPublishInstanceBranding || !tenantSiteId) return;
      var button = document.getElementById('domain-reconcile-btn');
      if (button) {
        button.disabled = true;
        button.textContent = 'Checking...';
      }

      try {
        const resp = await fetch('/api/tenants/' + encodeURIComponent(tenantSiteId) + '/domain-control/reconcile?apply=1', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Actor-Email': ${JSON.stringify(userEmail)}
          },
          body: JSON.stringify({ apply: true })
        });
        const data = await resp.json().catch(function() { return {}; });
        if (!resp.ok) throw new Error(data.error || 'Automation check failed');
        const toast = document.getElementById('toast');
        toast.textContent = 'Domain-control readiness refreshed';
        toast.classList.add('show');
        setTimeout(() => toast.classList.remove('show'), 3000);
        setTimeout(function() { window.location.reload(); }, 700);
      } catch (e) {
        alert('Failed to run readiness check: ' + e.message);
      } finally {
        if (button) {
          button.disabled = false;
          button.textContent = '🛰️ Run automated readiness check';
        }
      }
    }

    function syncColorPicker(hex, pickerId) {
      if (/^#[0-9a-fA-F]{6}$/.test(hex)) {
        var picker = document.getElementById(pickerId);
        if (picker) picker.value = hex;
      }
      updateBrandPreview();
    }

    function bindColorPair(pickerId, textId) {
      var picker = document.getElementById(pickerId);
      var text = document.getElementById(textId);
      if (!picker || !text) return;
      picker.addEventListener('input', function() {
        text.value = this.value;
        updateBrandPreview();
      });
      text.addEventListener('input', updateBrandPreview);
    }

    function bindFileUpload(inputId, targetId, maxBytes) {
      var input = document.getElementById(inputId);
      var target = document.getElementById(targetId);
      if (!input || !target) return;
      input.addEventListener('change', function() {
        var file = this.files && this.files[0];
        if (!file) return;
        if (file.size > maxBytes) {
          alert('Please keep uploaded brand assets under ' + Math.round(maxBytes / 1024) + ' KB for faster previews.');
          this.value = '';
          return;
        }
        var reader = new FileReader();
        reader.onload = function() {
          target.value = String(reader.result || '');
          updateBrandPreview();
        };
        reader.onerror = function() {
          alert('Failed to read the selected file.');
        };
        reader.readAsDataURL(file);
      });
    }

    function getFieldValue(id, fallback) {
      var el = document.getElementById(id);
      if (!el) return fallback || '';
      var value = typeof el.value === 'string' ? el.value.trim() : '';
      return value || fallback || '';
    }

    function setFieldValue(id, value, fallback) {
      var el = document.getElementById(id);
      if (!el) return;
      el.value = typeof value === 'string' && value.length ? value : (fallback || '');
    }

    var brandingState = ${brandingStateJson};
    var canPublishInstanceBranding = ${canManageInstanceBranding ? 'true' : 'false'};
    var tenantSiteId = ${JSON.stringify(tenantSiteId)};
    var lastBrandScope = ${JSON.stringify(activeBrandScope)};

    function getActiveBrandScope() {
      var select = document.getElementById('brand-scope');
      if (!select) return canPublishInstanceBranding ? 'instance' : 'personal';
      return select.value === 'instance' && canPublishInstanceBranding ? 'instance' : 'personal';
    }

    function captureBrandingFromForm() {
      var branding = {
        productName: document.getElementById('brand-name').value.trim() || undefined,
        tagline: document.getElementById('brand-tagline').value.trim() || undefined,
        logoUrl: document.getElementById('brand-logo').value.trim() || undefined,
        faviconUrl: document.getElementById('brand-favicon').value.trim() || undefined,
        ogImageUrl: document.getElementById('brand-og-image').value.trim() || undefined,
        dashboardTitle: document.getElementById('brand-dashboard-title').value.trim() || undefined,
        reportFooter: document.getElementById('brand-report-footer').value.trim() || undefined,
        primaryColor: document.getElementById('brand-primary-hex').value.trim() || undefined,
        secondaryColor: document.getElementById('brand-secondary-hex').value.trim() || undefined,
        accentColor: document.getElementById('brand-accent-hex').value.trim() || undefined,
        accentBgColor: document.getElementById('brand-accent-bg-hex').value.trim() || undefined,
        successColor: document.getElementById('brand-success-hex').value.trim() || undefined,
        errorColor: document.getElementById('brand-error-hex').value.trim() || undefined,
        supportEmail: document.getElementById('brand-support-email').value.trim() || undefined,
        fontFamily: document.getElementById('brand-font-family').value.trim() || undefined,
        fontCssImport: document.getElementById('brand-font-css-import').value.trim() || undefined,
        fontUrl: document.getElementById('brand-font-url').value.trim() || undefined,
        customCss: document.getElementById('brand-custom-css').value.trim() || undefined,
        customJs: document.getElementById('brand-custom-js').value.trim() || undefined,
        allowUnsafeCustomJs: document.getElementById('brand-allow-unsafe-custom-js').checked === true,
      };
      Object.keys(branding).forEach(function(key) {
        if (branding[key] === undefined) delete branding[key];
      });
      return Object.keys(branding).length ? branding : undefined;
    }

    function captureDomainControlFromForm() {
      var domainControl = {
        appHostname: document.getElementById('domain-app-hostname').value.trim() || undefined,
        appOrigin: document.getElementById('domain-app-origin').value.trim() || undefined,
        docsUrl: document.getElementById('domain-docs-url').value.trim() || undefined,
        supportPortalUrl: document.getElementById('domain-support-portal-url').value.trim() || undefined,
        supportEmail: document.getElementById('domain-support-email').value.trim() || undefined,
        sendingDomain: document.getElementById('domain-sending-domain').value.trim() || undefined,
        dnsTarget: document.getElementById('domain-dns-target').value.trim() || undefined,
        domainStatus: document.getElementById('domain-status').value !== 'unconfigured' ? document.getElementById('domain-status').value : undefined,
        sslStatus: document.getElementById('domain-ssl-status').value !== 'unconfigured' ? document.getElementById('domain-ssl-status').value : undefined,
        emailAuthStatus: document.getElementById('domain-email-auth-status').value !== 'unconfigured' ? document.getElementById('domain-email-auth-status').value : undefined,
        notes: document.getElementById('domain-notes').value.trim() || undefined,
      };
      Object.keys(domainControl).forEach(function(key) {
        if (domainControl[key] === undefined) delete domainControl[key];
      });
      return Object.keys(domainControl).length ? domainControl : undefined;
    }

    function captureTenantIsolationFromForm() {
      var subtenantIds = (document.getElementById('tenant-subtenant-ids')?.value || '')
        .split(',')
        .map(function(item) { return item.trim(); })
        .filter(Boolean);
      var tenantIsolation = {
        organizationId: document.getElementById('tenant-organization-id').value.trim() || undefined,
        tenantRole: document.getElementById('tenant-role').value !== 'standalone' ? document.getElementById('tenant-role').value : undefined,
        masterTenantId: document.getElementById('tenant-master-id').value.trim() || undefined,
        subtenantIds: subtenantIds.length ? subtenantIds : undefined,
        dataIsolationMode: document.getElementById('tenant-isolation-mode').value !== 'strict' ? document.getElementById('tenant-isolation-mode').value : undefined,
        crossTenantLearningMode: document.getElementById('tenant-learning-mode').value !== 'disabled' ? document.getElementById('tenant-learning-mode').value : undefined,
        allowBenchmarking: document.getElementById('tenant-allow-benchmarking').checked ? true : undefined,
        requireExplicitConsent: document.getElementById('tenant-require-consent').checked ? undefined : false,
        notes: document.getElementById('tenant-isolation-notes').value.trim() || undefined,
      };
      Object.keys(tenantIsolation).forEach(function(key) {
        if (tenantIsolation[key] === undefined) delete tenantIsolation[key];
      });
      return Object.keys(tenantIsolation).length ? tenantIsolation : undefined;
    }

    function captureCommunicationsFromForm() {
      function captureTemplate(key) {
        var subject = document.getElementById('comm-template-' + key + '-subject');
        var headline = document.getElementById('comm-template-' + key + '-headline');
        var template = {
          subject: subject && subject.value.trim() ? subject.value.trim() : undefined,
          headline: headline && headline.value.trim() ? headline.value.trim() : undefined,
        };
        Object.keys(template).forEach(function(field) {
          if (template[field] === undefined) delete template[field];
        });
        return Object.keys(template).length ? template : undefined;
      }

      var templates = {
        onboarding: captureTemplate('onboarding'),
        passwordReset: captureTemplate('password-reset'),
        billing: captureTemplate('billing'),
        alerts: captureTemplate('alerts'),
      };
      Object.keys(templates).forEach(function(key) {
        if (!templates[key]) delete templates[key];
      });

      var communications = {
        email: {
          senderDisplayName: document.getElementById('comm-email-sender-name').value.trim() || undefined,
          replyToAddress: document.getElementById('comm-email-reply-to').value.trim() || undefined,
          footerText: document.getElementById('comm-email-footer-text').value.trim() || undefined,
          legalFooterText: document.getElementById('comm-email-legal-footer-text').value.trim() || undefined,
          suppressPlatformFooter: document.getElementById('comm-email-suppress-platform-footer').checked ? true : undefined,
          templates: Object.keys(templates).length ? templates : undefined,
        },
        inApp: {
          suppressVendorMessages: document.getElementById('comm-inapp-suppress-vendor').checked ? true : undefined,
          bannerStyle: document.getElementById('comm-inapp-banner-style').value !== 'brand' ? document.getElementById('comm-inapp-banner-style').value : undefined,
          tooltipTone: document.getElementById('comm-inapp-tooltip-tone').value !== 'guided' ? document.getElementById('comm-inapp-tooltip-tone').value : undefined,
          setupBannerTitle: document.getElementById('comm-inapp-setup-title').value.trim() || undefined,
          setupBannerBody: document.getElementById('comm-inapp-setup-body').value.trim() || undefined,
          welcomeHeadline: document.getElementById('comm-inapp-welcome-headline').value.trim() || undefined,
          dismissLabel: document.getElementById('comm-inapp-dismiss-label').value.trim() || undefined,
          supportCtaLabel: document.getElementById('comm-inapp-support-cta').value.trim() || undefined,
        },
        webhooks: {
          eventNameMode: document.getElementById('comm-webhook-event-mode').value !== 'partner_safe' ? document.getElementById('comm-webhook-event-mode').value : undefined,
          eventNamespace: document.getElementById('comm-webhook-namespace').value.trim() || undefined,
          publicSenderName: document.getElementById('comm-webhook-sender-name').value.trim() || undefined,
          publicBaseUrl: document.getElementById('comm-webhook-base-url').value.trim() || undefined,
          hideVendorMetadata: document.getElementById('comm-webhook-hide-vendor').checked ? undefined : false,
        },
        push: {
          enabled: document.getElementById('comm-push-enabled')?.checked
            ? true
            : document.getElementById('comm-push-provider')?.value !== 'none'
              ? true
              : undefined,
          provider: document.getElementById('comm-push-provider')?.value !== 'none'
            ? document.getElementById('comm-push-provider')?.value
            : undefined,
          senderName: document.getElementById('comm-push-sender-name')?.value.trim() || undefined,
          iconUrl: document.getElementById('comm-push-icon-url')?.value.trim() || undefined,
          deepLinkBaseUrl:
            document.getElementById('comm-push-deeplink-base')?.value.trim() ||
            document.getElementById('comm-push-deeplink')?.value.trim() ||
            undefined,
          mobileAppId: document.getElementById('comm-push-app-id')?.value.trim() || undefined,
          topicPrefix: document.getElementById('comm-push-topic-prefix')?.value.trim() || undefined,
          notes: document.getElementById('comm-push-notes')?.value.trim() || undefined,
        },
      };

      Object.keys(communications).forEach(function(key) {
        var section = communications[key];
        if (!section || typeof section !== 'object') return;
        Object.keys(section).forEach(function(field) {
          if (section[field] === undefined) delete section[field];
        });
        if (Object.keys(section).length === 0) delete communications[key];
      });

      return Object.keys(communications).length ? communications : undefined;
    }

    function captureAuthIdentityFromForm() {
      var customPermissions = (document.getElementById('auth-custom-permissions')?.value || '')
        .split(',')
        .map(function(item) { return item.trim(); })
        .filter(Boolean);
      var roleDefinitionsRaw = (document.getElementById('auth-role-definitions-json')?.value || '').trim();
      var roleDefinitions = undefined;
      if (roleDefinitionsRaw) {
        try {
          roleDefinitions = JSON.parse(roleDefinitionsRaw);
          if (!Array.isArray(roleDefinitions)) {
            throw new Error('Role definitions must be a JSON array.');
          }
        } catch (error) {
          throw new Error('Invalid custom role JSON: ' + error.message);
        }
      }

      var authIdentity = {
        ssoMode: document.getElementById('auth-sso-mode').value !== 'disabled' ? document.getElementById('auth-sso-mode').value : undefined,
        oidcDiscoveryUrl: document.getElementById('auth-oidc-discovery-url').value.trim() || undefined,
        oidcClientIdSecret: document.getElementById('auth-oidc-client-id-secret').value.trim() || undefined,
        oidcClientSecretSecret: document.getElementById('auth-oidc-client-secret-secret').value.trim() || undefined,
        samlEntryPoint: document.getElementById('auth-saml-entry-point').value.trim() || undefined,
        samlEntityId: document.getElementById('auth-saml-entity-id').value.trim() || undefined,
        samlCertificateSecret: document.getElementById('auth-saml-certificate-secret').value.trim() || undefined,
        loginHostname: document.getElementById('auth-login-hostname').value.trim() || undefined,
        loginHelpText: document.getElementById('auth-login-help-text').value.trim() || undefined,
        passwordResetUrl: document.getElementById('auth-password-reset-url').value.trim() || undefined,
        mfaHelpUrl: document.getElementById('auth-mfa-help-url').value.trim() || undefined,
        mfaEnforcement: document.getElementById('auth-mfa-enforcement').value !== 'optional' ? document.getElementById('auth-mfa-enforcement').value : undefined,
        sessionCookieDomain: document.getElementById('auth-session-cookie-domain').value.trim() || undefined,
        sessionCookieSameSite: document.getElementById('auth-session-cookie-samesite').value !== 'lax' ? document.getElementById('auth-session-cookie-samesite').value : undefined,
        sessionCookieSecureOnly: document.getElementById('auth-session-cookie-secure-only').checked ? undefined : false,
        roleDefinitions: roleDefinitions && roleDefinitions.length ? roleDefinitions : undefined,
        customPermissions: customPermissions.length ? customPermissions : undefined,
        auditExportFormat: document.getElementById('auth-audit-export-format').value !== 'jsonl' ? document.getElementById('auth-audit-export-format').value : undefined,
      };
      Object.keys(authIdentity).forEach(function(key) {
        if (authIdentity[key] === undefined) delete authIdentity[key];
      });
      return Object.keys(authIdentity).length ? authIdentity : undefined;
    }

    function updateBrandScopeHint() {
      var hint = document.getElementById('brand-scope-hint');
      if (!hint) return;
      if (getActiveBrandScope() === 'instance') {
        hint.textContent = 'Publishing in instance scope updates the deployment-level white-label brand for everyone who uses this host/domain.';
      } else {
        hint.textContent = canPublishInstanceBranding
          ? 'Personal scope only changes your own cockpit/workspace experience. It does not rebrand the product instance.'
          : 'Only the instance owner/admin can publish white-label branding. Your changes stay scoped to your workspace.';
      }
    }

    function populateBrandingForm(scope) {
      var values = brandingState[scope] || {};
      setFieldValue('brand-name', values.productName, '');
      setFieldValue('brand-tagline', values.tagline, '');
      setFieldValue('brand-logo', values.logoUrl, '');
      setFieldValue('brand-favicon', values.faviconUrl, '');
      setFieldValue('brand-og-image', values.ogImageUrl, '');
      setFieldValue('brand-dashboard-title', values.dashboardTitle, '');
      setFieldValue('brand-report-footer', values.reportFooter, '');
      setFieldValue('brand-support-email', values.supportEmail, '');
      setFieldValue('brand-font-family', values.fontFamily, '');
      setFieldValue('brand-font-css-import', values.fontCssImport, '');
      setFieldValue('brand-font-url', values.fontUrl, '');
      setFieldValue('brand-custom-css', values.customCss, '');
      setFieldValue('brand-custom-js', values.customJs, '');
      var allowUnsafeCustomJsCheckbox = document.getElementById('brand-allow-unsafe-custom-js');
      if (allowUnsafeCustomJsCheckbox) {
        allowUnsafeCustomJsCheckbox.checked = values.allowUnsafeCustomJs === true;
      }
      setFieldValue('brand-primary-hex', values.primaryColor, '');
      setFieldValue('brand-secondary-hex', values.secondaryColor, '');
      setFieldValue('brand-accent-hex', values.accentColor, '');
      setFieldValue('brand-accent-bg-hex', values.accentBgColor, '');
      setFieldValue('brand-success-hex', values.successColor, '');
      setFieldValue('brand-error-hex', values.errorColor, '');

      document.getElementById('brand-primary-color').value = values.primaryColor || ${JSON.stringify(resolvedBrand.primaryColor)};
      document.getElementById('brand-secondary-color').value = values.secondaryColor || ${JSON.stringify(resolvedBrand.secondaryColor || '#8b5cf6')};
      document.getElementById('brand-accent-color').value = values.accentColor || ${JSON.stringify(resolvedBrand.accentColor || '#14b8a6')};
      document.getElementById('brand-accent-bg-color').value = values.accentBgColor || ${JSON.stringify(resolvedBrand.accentBgColor)};
      document.getElementById('brand-success-color').value = values.successColor || ${JSON.stringify(resolvedBrand.successColor)};
      document.getElementById('brand-error-color').value = values.errorColor || ${JSON.stringify(resolvedBrand.errorColor || '#ef4444')};

      updateBrandScopeHint();
      updateBrandPreview();
    }

    function escapePreviewHtml(value) {
      return String(value || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function sanitizeEmbeddedContent(value) {
      return String(value || '')
        .replace(/<\\\/(style|script)/gi, '<\\\\/$1')
        .replace(/<script\\b/gi, '&lt;script')
        .replace(/javascript\\s*:/gi, 'blocked:');
    }

    bindColorPair('brand-primary-color', 'brand-primary-hex');
    bindColorPair('brand-secondary-color', 'brand-secondary-hex');
    bindColorPair('brand-accent-color', 'brand-accent-hex');
    bindColorPair('brand-accent-bg-color', 'brand-accent-bg-hex');
    bindColorPair('brand-success-color', 'brand-success-hex');
    bindColorPair('brand-error-color', 'brand-error-hex');

    bindFileUpload('brand-logo-upload', 'brand-logo', 512 * 1024);
    bindFileUpload('brand-favicon-upload', 'brand-favicon', 256 * 1024);
    bindFileUpload('brand-og-image-upload', 'brand-og-image', 768 * 1024);
    bindFileUpload('brand-font-upload', 'brand-font-url', 1024 * 1024);

    [
      'brand-name',
      'brand-tagline',
      'brand-logo',
      'brand-favicon',
      'brand-og-image',
      'brand-dashboard-title',
      'brand-report-footer',
      'brand-support-email',
      'brand-font-family',
      'brand-font-css-import',
      'brand-font-url',
      'brand-custom-css',
      'brand-custom-js'
    ].forEach(function(id) {
      var el = document.getElementById(id);
      if (el) el.addEventListener('input', updateBrandPreview);
    });

    var unsafeCustomJsToggle = document.getElementById('brand-allow-unsafe-custom-js');
    if (unsafeCustomJsToggle) {
      unsafeCustomJsToggle.addEventListener('change', updateBrandPreview);
    }

    var brandScopeSelect = document.getElementById('brand-scope');
    if (brandScopeSelect) {
      brandScopeSelect.addEventListener('change', function() {
        brandingState[lastBrandScope] = captureBrandingFromForm() || {};
        lastBrandScope = getActiveBrandScope();
        populateBrandingForm(lastBrandScope);
      });
    }

    function updateBrandPreview() {
      var defaults = {
        productName: ${JSON.stringify(resolvedBrand.productName)},
        tagline: ${JSON.stringify(resolvedBrand.tagline)},
        dashboardTitle: ${JSON.stringify(resolvedBrand.dashboardTitle || 'SEO Analytics Dashboard')},
        reportFooter: ${JSON.stringify(resolvedBrand.reportFooter || 'Generated by Visibility Engine')},
        primaryColor: ${JSON.stringify(resolvedBrand.primaryColor)},
        secondaryColor: ${JSON.stringify(resolvedBrand.secondaryColor || '#8b5cf6')},
        accentColor: ${JSON.stringify(resolvedBrand.accentColor || '#14b8a6')},
        accentBgColor: ${JSON.stringify(resolvedBrand.accentBgColor)},
        successColor: ${JSON.stringify(resolvedBrand.successColor)},
        errorColor: ${JSON.stringify(resolvedBrand.errorColor || '#ef4444')},
        fontFamily: ${JSON.stringify(resolvedBrand.fontFamily)}
      };

      var name = getFieldValue('brand-name', defaults.productName);
      var tagline = getFieldValue('brand-tagline', defaults.tagline);
      var dashboardTitle = getFieldValue('brand-dashboard-title', defaults.dashboardTitle || name);
      var reportFooter = getFieldValue('brand-report-footer', defaults.reportFooter);
      var primary = getFieldValue('brand-primary-hex', defaults.primaryColor);
      var secondary = getFieldValue('brand-secondary-hex', defaults.secondaryColor);
      var accent = getFieldValue('brand-accent-hex', defaults.accentColor);
      var accentBg = getFieldValue('brand-accent-bg-hex', defaults.accentBgColor);
      var success = getFieldValue('brand-success-hex', defaults.successColor);
      var error = getFieldValue('brand-error-hex', defaults.errorColor);
      var logo = getFieldValue('brand-logo', '');
      var favicon = getFieldValue('brand-favicon', logo);
      var ogImage = getFieldValue('brand-og-image', '');
      var fontFamily = getFieldValue('brand-font-family', defaults.fontFamily);
      var fontCssImport = getFieldValue('brand-font-css-import', '');
      var fontUrl = getFieldValue('brand-font-url', '');
      var customCss = sanitizeEmbeddedContent(document.getElementById('brand-custom-css')?.value || '');
      var customJs = sanitizeEmbeddedContent(document.getElementById('brand-custom-js')?.value || '');

      var previewLabel = document.getElementById('preview-tab-label');
      if (previewLabel) {
        previewLabel.textContent =
          (dashboardTitle || name) +
          (getActiveBrandScope() === 'instance' ? ' — instance preview' : ' — personal preview');
      }

      var fontImport = fontCssImport ? '@import url("' + escapePreviewHtml(fontCssImport) + '");' : '';
      var fontFace = fontUrl
        ? '@font-face{font-family:"TenantPreviewFont";src:url("' + escapePreviewHtml(fontUrl) + '");font-display:swap;}'
        : '';
      var effectiveFont = (fontUrl ? '"TenantPreviewFont", ' : '') + fontFamily;
      var faviconHref = favicon || logo;
      var logoMarkup = logo
        ? '<img src="' + escapePreviewHtml(logo) + '" alt="' + escapePreviewHtml(name) + '" style="width:32px;height:32px;border-radius:8px;object-fit:cover;">'
        : '<div style="width:32px;height:32px;border-radius:8px;background:linear-gradient(135deg,' + primary + ',' + secondary + ');display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;">◉</div>';
      var ogMarkup = ogImage
        ? '<img src="' + escapePreviewHtml(ogImage) + '" alt="Open Graph preview" style="width:100%;height:86px;object-fit:cover;border-radius:8px;">'
        : '<div style="height:86px;border-radius:8px;background:linear-gradient(135deg,' + primary + ',' + secondary + ');"></div>';

      var srcdoc = '<!DOCTYPE html><html lang="en"><head>' +
        '<meta charset="UTF-8">' +
        '<meta name="viewport" content="width=device-width, initial-scale=1">' +
        '<title>' + escapePreviewHtml(dashboardTitle || name) + '</title>' +
        (faviconHref ? '<link rel="icon" href="' + escapePreviewHtml(faviconHref) + '">' : '') +
        '<style>' +
          fontImport +
          fontFace +
          ':root{--primary:' + primary + ';--secondary:' + secondary + ';--accent:' + accent + ';--accent-bg:' + accentBg + ';--success:' + success + ';--error:' + error + ';}' +
          '*{box-sizing:border-box}body{margin:0;padding:16px;background:#f8fafc;color:#0f172a;font-family:' + effectiveFont + ';}' +
          '.shell{border:1px solid #e2e8f0;border-radius:14px;overflow:hidden;background:#fff;box-shadow:0 8px 24px rgba(15,23,42,0.08)}' +
          '.topbar{display:flex;align-items:center;gap:12px;padding:14px 16px;background:linear-gradient(135deg,' + primary + ',' + secondary + ');color:#fff}' +
          '.badge{margin-left:auto;background:' + accent + ';color:#06243a;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:700}' +
          '.body{padding:16px;display:grid;grid-template-columns:1.2fr 0.9fr;gap:12px}' +
          '.card{border:1px solid #e2e8f0;border-radius:12px;padding:12px;background:#fff}' +
          '.cta{display:inline-flex;align-items:center;justify-content:center;background:' + primary + ';color:#fff;border:none;border-radius:8px;padding:10px 14px;font-weight:700}' +
          '.pill{display:inline-block;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:600;background:' + accentBg + ';margin-right:6px}' +
          '.pill.success{color:' + success + '} .pill.error{color:' + error + '}' +
          '.meta{font-size:12px;color:#64748b} .title{font-size:18px;font-weight:700;margin:0 0 6px} .muted{font-size:13px;color:#475569}' +
          '.footer{border-top:1px solid #e2e8f0;padding:10px 16px;font-size:12px;color:#64748b;background:#f8fafc}' +
          '@media (max-width:720px){.body{grid-template-columns:1fr}}' +
          customCss +
        '</style></head><body>' +
        '<div id="preview-root" class="shell">' +
          '<div class="topbar">' +
            logoMarkup +
            '<div><div style="font-weight:700">' + escapePreviewHtml(name) + '</div><div style="font-size:12px;opacity:.9">' + escapePreviewHtml(tagline) + '</div></div>' +
            '<span class="badge">Accent</span>' +
          '</div>' +
          '<div class="body">' +
            '<div class="card">' +
              '<div class="meta">Browser tab</div>' +
              '<div class="title">' + escapePreviewHtml(dashboardTitle || name) + '</div>' +
              '<div class="muted">Buttons, badges, nav, and message states use your saved palette automatically.</div>' +
              '<div style="margin-top:12px">' +
                '<button class="cta">Sample CTA</button>' +
              '</div>' +
              '<div style="margin-top:12px">' +
                '<span class="pill">Accent background</span>' +
                '<span class="pill success">Success</span>' +
                '<span class="pill error">Error</span>' +
              '</div>' +
            '</div>' +
            '<div class="card">' +
              '<div class="meta">Open Graph preview</div>' +
              '<div style="margin-top:8px">' + ogMarkup + '</div>' +
              '<div style="font-size:13px;font-weight:700;margin-top:8px">' + escapePreviewHtml(name) + '</div>' +
              '<div class="meta">Favicon: ' + escapePreviewHtml(faviconHref ? 'custom' : 'default glyph') + '</div>' +
            '</div>' +
          '</div>' +
          '<div id="preview-error" class="footer">' + escapePreviewHtml(reportFooter) + '</div>' +
        '</div>' +
        '<script>try{const preview=document.getElementById("preview-root");' + customJs + '}catch(err){var note=document.getElementById("preview-error");if(note){note.textContent="Custom JS preview error: "+err.message;note.style.color="' + error + '";}}<\\/script>' +
        '</body></html>';

      var frame = document.getElementById('brand-preview-frame');
      if (frame) {
        frame.srcdoc = srcdoc;
      }
    }

    function resetBranding() {
      if (!confirm('Reset the current branding scope to platform defaults?')) return;
      brandingState[getActiveBrandScope()] = {};
      [
        'brand-name',
        'brand-tagline',
        'brand-logo',
        'brand-favicon',
        'brand-og-image',
        'brand-dashboard-title',
        'brand-report-footer',
        'brand-support-email',
        'brand-font-family',
        'brand-font-css-import',
        'brand-font-url',
        'brand-custom-css',
        'brand-custom-js',
        'brand-primary-hex',
        'brand-secondary-hex',
        'brand-accent-hex',
        'brand-accent-bg-hex',
        'brand-success-hex',
        'brand-error-hex'
      ].forEach(function(id) {
        var el = document.getElementById(id);
        if (el) el.value = '';
      });
      document.getElementById('brand-primary-color').value = ${JSON.stringify(resolvedBrand.primaryColor)};
      document.getElementById('brand-secondary-color').value = ${JSON.stringify(resolvedBrand.secondaryColor || '#8b5cf6')};
      document.getElementById('brand-accent-color').value = ${JSON.stringify(resolvedBrand.accentColor || '#14b8a6')};
      document.getElementById('brand-accent-bg-color').value = ${JSON.stringify(resolvedBrand.accentBgColor)};
      document.getElementById('brand-success-color').value = ${JSON.stringify(resolvedBrand.successColor)};
      document.getElementById('brand-error-color').value = ${JSON.stringify(resolvedBrand.errorColor || '#ef4444')};
      updateBrandPreview();
    }

    populateBrandingForm(lastBrandScope);

    // ── Developer & Agents: API key generation + MCP config copy ──────
    function _showAgentToast(msg) {
      var toast = document.getElementById('toast');
      if (!toast) return;
      toast.textContent = msg;
      toast.classList.add('show');
      setTimeout(function() { toast.classList.remove('show'); }, 3000);
    }

    async function generateAgentKey() {
      var btn = document.getElementById('gen-key-btn');
      if (btn) { btn.disabled = true; btn.textContent = 'Generating...'; }
      try {
        var resp = await fetch('/api/v1/auth/keys/rotate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({ label: 'Settings page key' })
        });
        var data = await resp.json().catch(function() { return {}; });
        if (resp.ok && data.key) {
          var display = document.getElementById('agent-key-display');
          var keyVal = document.getElementById('agent-key-value');
          if (keyVal) keyVal.textContent = data.key;
          if (display) display.style.display = 'block';
          _showAgentToast('API key generated — copy it now!');
        } else {
          _showAgentToast(data.error || 'Key generation failed');
        }
      } catch (err) {
        _showAgentToast('Network error — try again');
      } finally {
        if (btn) { btn.disabled = false; btn.textContent = 'Generate API Key'; }
      }
    }

    function copyMcpConfig() {
      var pre = document.getElementById('mcp-config-pre');
      if (!pre) return;
      var text = pre.textContent || pre.innerText;
      navigator.clipboard.writeText(text).then(function() {
        _showAgentToast('MCP config copied to clipboard!');
      }).catch(function() {
        _showAgentToast('Copy failed — select and copy manually');
      });
    }
  </script>`;
}
