// @ts-check
/**
 * Canonical test tenant brand config for visual regression testing.
 *
 * Values are chosen to be visually distinctive and impossible to confuse
 * with platform defaults or real tenant data.
 *
 * COMMITTED TO REPO — changing this file invalidates all baseline screenshots.
 * If you need to update this, run `npm run test:visual:update` to regenerate baselines.
 */

export const TEST_TENANT_ID = 'visual-test-tenant-001'

export const TEST_BRAND = {
    productName: 'AcmeTest Platform',
    tagline: 'Visual test tenant — do not deploy',
    primaryColor: '#E53E3E',        // bright red — unmistakable in screenshots
    secondaryColor: '#2B6CB0',      // deep blue
    accentColor: '#2B6CB0',
    accentHoverColor: '#2B6CB0',
    accentBgColor: '#FFF5F5',
    successColor: '#38A169',
    errorColor: '#E53E3E',
    warningColor: '#D69E2E',
    emailHeaderGradient: 'linear-gradient(135deg, #E53E3E, #2B6CB0)',
    logoUrl: '/test-assets/acme-test-logo.svg',
    faviconUrl: '/test-assets/acme-test-favicon.svg',
    logoGlyph: '◈',
    fontFamily: '',                  // empty — use system font, avoids network dependency
    fontCssImport: '',
    allowUnsafeCustomJs: false,
    emailFromName: 'AcmeTest Support',
    emailFromAddr: 'support@acmetest.visual-test.invalid',
    emailReplyTo: 'noreply@acmetest.visual-test.invalid',
    copyrightHolder: 'AcmeTest Corp',
    dashboardTitle: 'AcmeTest Dashboard',
    userAgent: 'VisualTestBot/1.0',
}

export const TEST_EMAIL_SENDER = {
    fromName: 'AcmeTest Support',
    fromAddress: 'support@acmetest.visual-test.invalid',
    subjectPrefix: '[AcmeTest]',
    replyToAddress: 'noreply@acmetest.visual-test.invalid',
}

export const TEST_DOMAIN_CONTROL = {
    appHostname: 'acmetest.visual-test.invalid',
    appOrigin: 'https://acmetest.visual-test.invalid',
    docsUrl: 'https://docs.acmetest.visual-test.invalid',
    supportEmail: 'support@acmetest.visual-test.invalid',
    helpCenterUrl: 'https://help.acmetest.visual-test.invalid',
}

// The full config object as the worker expects it from KV
export const TEST_TENANT_CONFIG = {
    branding: TEST_BRAND,
    emailSender: TEST_EMAIL_SENDER,
    domainControl: TEST_DOMAIN_CONTROL,
}

/**
 * Serialised for the X-Test-Brand header.
 * Safe to compute at module load time — no runtime side-effects.
 */
export const TEST_BRAND_HEADER = Buffer.from(
    JSON.stringify({ tenantId: TEST_TENANT_ID, config: TEST_TENANT_CONFIG })
).toString('base64')
