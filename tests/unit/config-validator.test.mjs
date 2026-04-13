import { describe, it, expect } from 'vitest';
import { validateConfig, assertValidConfig } from '../../src/config/config-validator.mjs';
import { mergeWithDefaults } from '../../src/config/customer-config.schema.mjs';

// Helper: build a valid config for testing
function validConfig(overrides = {}) {
  return mergeWithDefaults({
    site: { id: 'test-site', domain: 'test.com', siteUrl: 'sc-domain:test.com', name: 'Test Site' },
    ...overrides,
  });
}

// ─── Basic Validation ────────────────────────────────────────────────────────

describe('validateConfig', () => {
  it('accepts a fully valid config', () => {
    const result = validateConfig(validConfig());
    expect(result.valid).toBe(true);
    expect(result.errors).toHaveLength(0);
  });

  it('rejects null config', () => {
    const result = validateConfig(null);
    expect(result.valid).toBe(false);
    expect(result.errors[0].message).toMatch(/non-null object/);
  });

  it('rejects undefined config', () => {
    const result = validateConfig(undefined);
    expect(result.valid).toBe(false);
  });

  it('rejects empty string config', () => {
    const result = validateConfig('');
    expect(result.valid).toBe(false);
  });
});


// ─── Required Fields ─────────────────────────────────────────────────────────

describe('required fields', () => {
  it('errors when site.id is empty', () => {
    const config = validConfig();
    config.site.id = '';
    const result = validateConfig(config);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.field === 'site.id')).toBe(true);
  });

  it('errors when site.domain is missing', () => {
    const config = validConfig();
    config.site.domain = '';
    const result = validateConfig(config);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.field === 'site.domain')).toBe(true);
  });

  it('errors when site.siteUrl is missing', () => {
    const config = validConfig();
    config.site.siteUrl = '';
    const result = validateConfig(config);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.field === 'site.siteUrl')).toBe(true);
  });

  it('errors when site.name is missing', () => {
    const config = validConfig();
    config.site.name = '';
    const result = validateConfig(config);
    expect(result.valid).toBe(false);
    expect(result.errors.some(e => e.field === 'site.name')).toBe(true);
  });

  it('errors when all required fields are missing (defaults)', () => {
    const config = mergeWithDefaults({});
    const result = validateConfig(config);
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThanOrEqual(4);
  });
});


// ─── siteUrl Format ──────────────────────────────────────────────────────────

describe('siteUrl format', () => {
  it('accepts sc-domain: prefix', () => {
    const result = validateConfig(validConfig({ site: { siteUrl: 'sc-domain:test.com' } }));
    expect(result.errors.filter(e => e.field === 'site.siteUrl')).toHaveLength(0);
  });

  it('accepts https:// prefix', () => {
    const result = validateConfig(validConfig({ site: { siteUrl: 'https://test.com' } }));
    expect(result.errors.filter(e => e.field === 'site.siteUrl')).toHaveLength(0);
  });

  it('accepts http:// prefix', () => {
    const result = validateConfig(validConfig({ site: { siteUrl: 'http://test.com' } }));
    expect(result.errors.filter(e => e.field === 'site.siteUrl')).toHaveLength(0);
  });

  it('rejects bare domain without prefix', () => {
    const result = validateConfig(validConfig({ site: { siteUrl: 'test.com' } }));
    expect(result.errors.some(e => e.field === 'site.siteUrl')).toBe(true);
  });
});


// ─── Domain Format ───────────────────────────────────────────────────────────

describe('domain format', () => {
  it('accepts bare domain', () => {
    const result = validateConfig(validConfig({ site: { domain: 'example.com' } }));
    expect(result.errors.filter(e => e.field === 'site.domain')).toHaveLength(0);
  });

  it('errors if domain contains protocol', () => {
    const result = validateConfig(validConfig({ site: { domain: 'https://example.com' } }));
    expect(result.errors.some(e => e.field === 'site.domain')).toBe(true);
  });

  it('errors if domain contains path', () => {
    const result = validateConfig(validConfig({ site: { domain: 'example.com/path' } }));
    expect(result.errors.some(e => e.field === 'site.domain')).toBe(true);
  });
});


describe('domain control validation', () => {
  it('accepts valid domain-control settings', () => {
    const result = validateConfig(validConfig({
      domainControl: {
        appHostname: 'app.example.com',
        appOrigin: 'https://app.example.com',
        docsUrl: 'https://help.example.com',
        supportPortalUrl: 'https://support.example.com',
        supportEmail: 'support@example.com',
        sendingDomain: 'updates.example.com',
        domainStatus: 'pending_dns',
        sslStatus: 'provisioning',
        emailAuthStatus: 'active',
      },
    }));
    expect(result.errors.filter(e => e.field.startsWith('domainControl.'))).toHaveLength(0);
  });

  it('errors when appHostname is given as a URL', () => {
    const result = validateConfig(validConfig({
      domainControl: { appHostname: 'https://app.example.com' },
    }));
    expect(result.errors.some(e => e.field === 'domainControl.appHostname')).toBe(true);
  });

  it('errors on invalid domain-control status values', () => {
    const result = validateConfig(validConfig({
      domainControl: { domainStatus: 'waiting-on-dns' },
    }));
    expect(result.errors.some(e => e.field === 'domainControl.domainStatus')).toBe(true);
  });

  it('warns when docsUrl is not a full URL', () => {
    const result = validateConfig(validConfig({
      domainControl: { docsUrl: 'help.example.com' },
    }));
    expect(result.warnings.some(w => w.field === 'domainControl.docsUrl')).toBe(true);
  });
});

describe('split domain validation parity', () => {
  it('warns on invalid domainRouting and domainBranding URLs', () => {
    const result = validateConfig(validConfig({
      domainRouting: {
        appOrigin: 'app.clientbrand.com',
      },
      domainBranding: {
        docsUrl: 'help.clientbrand.com',
      },
    }));

    expect(result.warnings.some(w => w.field === 'domainRouting.appOrigin')).toBe(true);
    expect(result.warnings.some(w => w.field === 'domainBranding.docsUrl')).toBe(true);
  });

  it('errors on invalid split domain status values', () => {
    const result = validateConfig(validConfig({
      domainRouting: {
        domainStatus: 'waiting_forever',
      },
      domainBranding: {
        emailAuthStatus: 'unknown_status',
      },
    }));

    expect(result.errors.some(e => e.field === 'domainRouting.domainStatus')).toBe(true);
    expect(result.errors.some(e => e.field === 'domainBranding.emailAuthStatus')).toBe(true);
  });
});

describe('branding sandbox capability validation', () => {
  it('warns when customJsSandboxCapabilities is not an array', () => {
    const result = validateConfig(validConfig({
      branding: {
        customJsSandboxCapabilities: 'allow-scripts',
      },
    }));

    expect(result.warnings.some(w => w.field === 'branding.customJsSandboxCapabilities')).toBe(true);
  });
});

describe('auth identity validation', () => {
  it('accepts valid auth identity settings', () => {
    const result = validateConfig(validConfig({
      authIdentity: {
        ssoMode: 'oidc',
        oidcDiscoveryUrl: 'https://login.example.com/.well-known/openid-configuration',
        oidcClientIdSecret: 'OIDC_CLIENT_ID',
        mfaEnforcement: 'required',
        sessionCookieDomain: 'app.example.com',
        sessionCookieSameSite: 'none',
        auditExportFormat: 'jsonl',
        roleDefinitions: [
          {
            id: 'partner_admin',
            label: 'Partner Admin',
            permissions: ['tenant.manage', 'auth.manage'],
          },
        ],
        customPermissions: ['reports.export'],
      },
    }));
    expect(result.errors.filter(e => e.field.startsWith('authIdentity.'))).toHaveLength(0);
  });

  it('errors on invalid auth identity enum values', () => {
    const result = validateConfig(validConfig({
      authIdentity: {
        ssoMode: 'oauth2',
        sessionCookieSameSite: 'relaxed',
      },
    }));
    expect(result.errors.some(e => e.field === 'authIdentity.ssoMode')).toBe(true);
    expect(result.errors.some(e => e.field === 'authIdentity.sessionCookieSameSite')).toBe(true);
  });

  it('warns when SameSite=None is configured without secure-only cookies', () => {
    const result = validateConfig(validConfig({
      authIdentity: {
        sessionCookieSameSite: 'none',
        sessionCookieSecureOnly: false,
      },
    }));
    expect(result.warnings.some(w => w.field === 'authIdentity.sessionCookieSecureOnly')).toBe(true);
  });
});

describe('branding hardening validation', () => {
  it('warns when custom JS is set without explicit unsafe opt-in', () => {
    const result = validateConfig(validConfig({
      branding: {
        customJs: "document.body.dataset.brand='unsafe';",
      },
    }));
    expect(result.warnings.some(w => w.field === 'branding.customJs')).toBe(true);
  });

  it('warns when large inline asset blobs are stored directly in branding config', () => {
    const result = validateConfig(validConfig({
      branding: {
        logoUrl: `data:image/png;base64,${'a'.repeat(25000)}`,
      },
    }));
    expect(result.warnings.some(w => w.field === 'branding.logoUrl')).toBe(true);
  });

  it('warns when branding svg assets contain active scripting content', () => {
    const svg = Buffer.from(
      "<svg xmlns='http://www.w3.org/2000/svg'><script>alert('x')</script></svg>"
    ).toString('base64');

    const result = validateConfig(validConfig({
      branding: {
        logoUrl: `data:image/svg+xml;base64,${svg}`,
      },
    }));

    expect(result.warnings.some(w => w.field === 'branding.logoUrl')).toBe(true);
  });

  it('warns when customJs includes blocked dynamic-eval constructs', () => {
    const result = validateConfig(validConfig({
      branding: {
        allowUnsafeCustomJs: true,
        customJs: "eval('boom')",
      },
    }));

    expect(result.warnings.some(w => w.field === 'branding.customJs')).toBe(true);
  });
});

describe('billing reseller validation', () => {
  it('accepts valid reseller billing settings', () => {
    const result = validateConfig(validConfig({
      billingReseller: {
        mode: 'reseller',
        vendorVisibility: 'hidden',
        portalMode: 'external',
        partnerPortalUrl: 'https://billing.clientbrand.com',
        partnerSupportEmail: 'billing@clientbrand.com',
        resellerMarginMode: 'fixed_pct',
        defaultMarkupPercent: 25,
        usageReportingEnabled: true,
        downstreamInvoiceFormat: 'csv',
      },
    }));
    expect(result.errors.filter(e => e.field.startsWith('billingReseller.'))).toHaveLength(0);
  });

  it('warns when an external partner portal is enabled without a URL', () => {
    const result = validateConfig(validConfig({
      billingReseller: {
        mode: 'reseller',
        portalMode: 'external',
        partnerPortalUrl: '',
      },
    }));
    expect(result.warnings.some(w => w.field === 'billingReseller.partnerPortalUrl')).toBe(true);
  });

  it('warns when custom price-book mode is enabled without an active D1 record reference', () => {
    const result = validateConfig(validConfig({
      billingReseller: {
        mode: 'reseller',
        resellerMarginMode: 'custom_pricebook',
        activePriceBookId: '',
      },
    }));
    expect(result.warnings.some(w => w.field === 'billingReseller.activePriceBookId')).toBe(true);
  });
});


// ─── Enum Validations ────────────────────────────────────────────────────────

describe('enum validations', () => {
  it('accepts valid platform values', () => {
    for (const platform of ['shopify', 'wordpress', 'webflow', 'wix', 'custom']) {
      const result = validateConfig(validConfig({ site: { platform } }));
      expect(result.errors.filter(e => e.field === 'site.platform')).toHaveLength(0);
    }
  });

  it('rejects invalid platform', () => {
    const result = validateConfig(validConfig({ site: { platform: 'squarespace' } }));
    expect(result.errors.some(e => e.field === 'site.platform')).toBe(true);
  });

  it('accepts valid auth methods', () => {
    for (const method of ['service_account', 'oauth']) {
      const result = validateConfig(validConfig({ credentials: { gscAuthMethod: method } }));
      expect(result.errors.filter(e => e.field === 'credentials.gscAuthMethod')).toHaveLength(0);
    }
  });

  it('rejects invalid auth method', () => {
    const result = validateConfig(validConfig({ credentials: { gscAuthMethod: 'api_key' } }));
    expect(result.errors.some(e => e.field === 'credentials.gscAuthMethod')).toBe(true);
  });

  it('accepts valid email providers', () => {
    for (const provider of ['brevo', 'sendgrid', 'mailgun', 'resend']) {
      const result = validateConfig(validConfig({ email: { provider } }));
      expect(result.errors.filter(e => e.field === 'email.provider')).toHaveLength(0);
    }
  });

  it('rejects invalid email provider', () => {
    const result = validateConfig(validConfig({ email: { provider: 'outlook' } }));
    expect(result.errors.some(e => e.field === 'email.provider')).toBe(true);
  });

  it('accepts valid themes', () => {
    for (const theme of ['light', 'dark']) {
      const result = validateConfig(validConfig({ branding: { theme } }));
      expect(result.errors.filter(e => e.field === 'branding.theme')).toHaveLength(0);
    }
  });

  it('rejects invalid theme', () => {
    const result = validateConfig(validConfig({ branding: { theme: 'solarized' } }));
    expect(result.errors.some(e => e.field === 'branding.theme')).toBe(true);
  });

  it('validates Shopify tier only when platform is shopify', () => {
    // Invalid tier with non-shopify platform = no error on shopify.planTier
    const result = validateConfig(validConfig({
      site: { platform: 'wordpress' },
      shopify: { planTier: 'invalid' }
    }));
    expect(result.errors.filter(e => e.field === 'shopify.planTier')).toHaveLength(0);

    // Invalid tier with shopify platform = error
    const result2 = validateConfig(validConfig({
      site: { platform: 'shopify' },
      shopify: { planTier: 'invalid' }
    }));
    expect(result2.errors.some(e => e.field === 'shopify.planTier')).toBe(true);
  });
});


// ─── Numeric Validations ────────────────────────────────────────────────────

describe('numeric validations', () => {
  it('warns on out-of-range thresholds', () => {
    const result = validateConfig(validConfig({
      thresholds: { minImpressions: 999999 }
    }));
    expect(result.warnings.some(w => w.field === 'thresholds.minImpressions')).toBe(true);
  });

  it('errors on non-numeric threshold', () => {
    const config = validConfig();
    config.thresholds.minImpressions = 'lots';
    const result = validateConfig(config);
    expect(result.errors.some(e => e.field === 'thresholds.minImpressions')).toBe(true);
  });

  it('warns on very high retention days', () => {
    const result = validateConfig(validConfig({
      pipeline: { retentionDays: 5000 }
    }));
    expect(result.warnings.some(w => w.field === 'pipeline.retentionDays')).toBe(true);
  });

  it('warns on very low extraction timeout', () => {
    const result = validateConfig(validConfig({
      pipeline: { extractionTimeout: 100 }
    }));
    expect(result.warnings.some(w => w.field === 'pipeline.extractionTimeout')).toBe(true);
  });
});


// ─── Scoring Weights ─────────────────────────────────────────────────────────

describe('scoring weights', () => {
  it('no warnings when weights sum to 1.0', () => {
    const result = validateConfig(validConfig({
      scoring: {
        positionWeight: 0.3,
        ctrWeight: 0.25,
        impressionsWeight: 0.2,
        trendWeight: 0.15,
        contentQualityWeight: 0.1,
      }
    }));
    expect(result.warnings.filter(w => w.field === 'scoring')).toHaveLength(0);
  });

  it('warns when weights sum far from 1.0', () => {
    const result = validateConfig(validConfig({
      scoring: {
        positionWeight: 0.8,
        ctrWeight: 0.8,
        impressionsWeight: 0.8,
        trendWeight: 0.8,
        contentQualityWeight: 0.8,
      }
    }));
    expect(result.warnings.some(w => w.field === 'scoring')).toBe(true);
  });

  it('errors on negative weight', () => {
    const result = validateConfig(validConfig({
      scoring: { positionWeight: -0.5 }
    }));
    expect(result.errors.some(e => e.field === 'scoring')).toBe(true);
  });

  it('errors on weight > 1', () => {
    const result = validateConfig(validConfig({
      scoring: { ctrWeight: 1.5 }
    }));
    expect(result.errors.some(e => e.field === 'scoring')).toBe(true);
  });
});


// ─── Email Validations ───────────────────────────────────────────────────────

describe('email validations', () => {
  it('errors on invalid fromAddress', () => {
    const result = validateConfig(validConfig({
      email: { fromAddress: 'not-an-email' }
    }));
    expect(result.errors.some(e => e.field === 'email.fromAddress')).toBe(true);
  });

  it('warns only once for invalid communications reply-to address', () => {
    const result = validateConfig(validConfig({
      communications: { email: { replyToAddress: 'not-an-email' } }
    }));
    expect(result.warnings.filter(w => w.field === 'communications.email.replyToAddress')).toHaveLength(1);
  });

  it('accepts valid fromAddress', () => {
    const result = validateConfig(validConfig({
      email: { fromAddress: 'analytics@example.com' }
    }));
    expect(result.errors.filter(e => e.field === 'email.fromAddress')).toHaveLength(0);
  });

  it('errors on invalid notification recipient', () => {
    const result = validateConfig(validConfig({
      notifications: { channels: { email: { enabled: true, recipient: 'bad' } } }
    }));
    expect(result.errors.some(e => e.field.includes('recipient'))).toBe(true);
  });
});


// ─── Shopify Cross-Validation ────────────────────────────────────────────────

describe('Shopify cross-validation', () => {
  it('warns when platform is shopify but shopDomain not set', () => {
    const result = validateConfig(validConfig({
      site: { platform: 'shopify' },
      shopify: { shopDomain: '' }
    }));
    expect(result.warnings.some(w => w.field === 'shopify.shopDomain')).toBe(true);
  });

  it('warns when platform is shopify but shopify data source not enabled', () => {
    const result = validateConfig(validConfig({
      site: { platform: 'shopify' },
      dataSources: { shopify: false }
    }));
    expect(result.warnings.some(w => w.field === 'dataSources.shopify')).toBe(true);
  });

  it('no shopify warnings when platform is not shopify', () => {
    const result = validateConfig(validConfig({
      site: { platform: 'wordpress' }
    }));
    expect(result.warnings.filter(w => w.field.includes('shopify'))).toHaveLength(0);
  });
});


// ─── Color Validations ──────────────────────────────────────────────────────

describe('color validations', () => {
  it('accepts hex colors', () => {
    const result = validateConfig(validConfig({ branding: { primaryColor: '#ff0000' } }));
    expect(result.warnings.filter(w => w.field === 'branding.primaryColor')).toHaveLength(0);
  });

  it('accepts rgb colors', () => {
    const result = validateConfig(validConfig({ branding: { primaryColor: 'rgb(255, 0, 0)' } }));
    expect(result.warnings.filter(w => w.field === 'branding.primaryColor')).toHaveLength(0);
  });

  it('warns on invalid color format', () => {
    const result = validateConfig(validConfig({ branding: { primaryColor: 'red' } }));
    expect(result.warnings.some(w => w.field === 'branding.primaryColor')).toBe(true);
  });
});


// ─── assertValidConfig ──────────────────────────────────────────────────────

describe('assertValidConfig', () => {
  it('returns config when valid', () => {
    const config = validConfig();
    expect(assertValidConfig(config)).toBe(config);
  });

  it('throws when config has errors', () => {
    const config = mergeWithDefaults({}); // Missing required fields
    expect(() => assertValidConfig(config)).toThrow(/Invalid customer configuration/);
  });

  it('includes all error messages in thrown error', () => {
    const config = mergeWithDefaults({});
    try {
      assertValidConfig(config);
    } catch (e) {
      expect(e.message).toContain('site.id');
      expect(e.message).toContain('site.domain');
      expect(e.message).toContain('site.siteUrl');
      expect(e.message).toContain('site.name');
    }
  });
});


// ─── Language/Country Warnings ──────────────────────────────────────────────

describe('language/country', () => {
  it('accepts valid language codes', () => {
    for (const lang of ['en', 'de', 'fr', 'ja']) {
      const result = validateConfig(validConfig({ site: { language: lang } }));
      expect(result.warnings.filter(w => w.field === 'site.language')).toHaveLength(0);
    }
  });

  it('warns on invalid language code', () => {
    const result = validateConfig(validConfig({ site: { language: 'english' } }));
    expect(result.warnings.some(w => w.field === 'site.language')).toBe(true);
  });

  it('accepts valid country codes', () => {
    for (const country of ['US', 'DE', 'GB', 'JP']) {
      const result = validateConfig(validConfig({ site: { country } }));
      expect(result.warnings.filter(w => w.field === 'site.country')).toHaveLength(0);
    }
  });

  it('warns on invalid country code', () => {
    const result = validateConfig(validConfig({ site: { country: 'usa' } }));
    expect(result.warnings.some(w => w.field === 'site.country')).toBe(true);
  });
});
