/**
 * Tests — Cockpit UI Components
 *
 * All 5 exported functions are pure (data → HTML string). No mocks needed.
 * Covers every conditional branch: setup status, credit levels, plan status,
 * upgrade nudge scenarios, first-run banner.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../../src/i18n/index.mjs', () => ({
  t: vi.fn((key, params) => {
    // Return a predictable string including the key and params for assertion
    if (params) return `${key}:${JSON.stringify(params)}`;
    return key;
  }),
}));

vi.mock('../../src/utils/sanitize.mjs', () => ({
  escapeHtml: vi.fn((s) => s),
  sanitizeUrl: vi.fn((s) => s),
}));

vi.mock('@internal/cloudflare-wl-platform/brand', () => ({
  PLATFORM_DEFAULTS: {
    productName: 'TestProduct',
    docsUrl: 'https://docs.test.com',
    supportEmail: 'support@test.com',
    socialUrl: 'https://x.com/test',
    socialHandle: '@test',
    feedbackEmail: 'feedback@test.com',
    siteUrl: 'https://test.com',
  },
}));

// app-brand.mjs spreads from PLATFORM_DEFAULTS — mock it here so cockpit-ui-components
// reads test values instead of production app brand defaults.
vi.mock('../../src/config/app-brand.mjs', () => ({
  APP_BRAND_DEFAULTS: {
    productName: 'TestProduct',
    docsUrl: 'https://docs.test.com',
    supportEmail: 'support@test.com',
    socialUrl: 'https://x.com/test',
    socialHandle: '@test',
    feedbackEmail: 'feedback@test.com',
    siteUrl: 'https://test.com',
  },
}));

import {
  buildSetupStatusBanner,
  buildCreditBadge,
  buildSupportFooter,
  buildUpgradeNudge,
  buildFirstRunBanner,
} from '../../src/assets/cockpit-ui-components.mjs';

// ═══════════════════════════════════════════════════════════════════════
// buildSetupStatusBanner
// ═══════════════════════════════════════════════════════════════════════

describe('buildSetupStatusBanner', () => {
  const workerUrl = 'https://visibility.clodo.dev';
  const siteUrl = 'https://example.com';
  const email = 'user@test.com';

  it('returns empty string when all sources are connected', () => {
    const sources = { gsc: true, bing: true, cloudflare: true, ai: true, pageSpeed: true, contentAudit: true };
    const result = buildSetupStatusBanner(workerUrl, siteUrl, email, sources);
    expect(result).toBe('');
  });

  it('renders banner when some sources are missing', () => {
    const sources = { gsc: true, bing: false, cloudflare: false, ai: true, pageSpeed: false, contentAudit: false };
    const result = buildSetupStatusBanner(workerUrl, siteUrl, email, sources);
    expect(result).toContain('setup-banner');
    expect(result).toContain('setup-pill connected');
    expect(result).toContain('setup-pill missing');
    expect(result).toContain('2/6'); // connectedCount/totalCount in ring label
  });

  it('renders banner when NO sources are connected', () => {
    const sources = { gsc: false, bing: false, cloudflare: false, ai: false, pageSpeed: false, contentAudit: false };
    const result = buildSetupStatusBanner(workerUrl, siteUrl, email, sources);
    expect(result).toContain('0/6');
    // 0% < 50 → warning color
    expect(result).toContain('var(--warning,#f59e0b)');
  });

  it('uses accent color when >= 50% connected', () => {
    const sources = { gsc: true, bing: true, cloudflare: true, ai: false, pageSpeed: false, contentAudit: false };
    const result = buildSetupStatusBanner(workerUrl, siteUrl, email, sources);
    expect(result).toContain('3/6');
    expect(result).toContain('var(--accent,#3b82f6)');
  });

  it('includes settings and billing links with encoded siteUrl', () => {
    const sources = { gsc: false, bing: false, cloudflare: false, ai: false, pageSpeed: false, contentAudit: false };
    const result = buildSetupStatusBanner(workerUrl, siteUrl, email, sources);
    expect(result).toContain(`${workerUrl}/my/settings?site=${encodeURIComponent(siteUrl)}`);
    expect(result).toContain(`${workerUrl}/my/billing?site=${encodeURIComponent(siteUrl)}`);
  });

  it('renders pills for each source with checkmark or circle', () => {
    const sources = { gsc: true, bing: false, cloudflare: false, ai: false, pageSpeed: false, contentAudit: false };
    const result = buildSetupStatusBanner(workerUrl, siteUrl, email, sources);
    // ✓ for connected, ○ for missing
    expect(result).toContain('✓');
    expect(result).toContain('○');
  });

  it('renders dismiss button', () => {
    const sources = { gsc: false, bing: false, cloudflare: false, ai: false, pageSpeed: false, contentAudit: false };
    const result = buildSetupStatusBanner(workerUrl, siteUrl, email, sources);
    expect(result).toContain('setup-banner-dismiss');
    expect(result).toContain('&times;');
  });

  it('honors custom in-app communications copy', () => {
    const sources = { gsc: false, bing: false, cloudflare: false, ai: false, pageSpeed: false, contentAudit: false };
    const result = buildSetupStatusBanner(workerUrl, siteUrl, email, sources, {
      productName: 'ClientBrand',
    }, {
      inApp: {
        bannerStyle: 'minimal',
        setupBannerTitle: 'Complete your ClientBrand setup',
        setupBannerBody: 'Connect your final data source to go live.',
        supportCtaLabel: 'Need help?'
      }
    });
    expect(result).toContain('Complete your ClientBrand setup');
    expect(result).toContain('Connect your final data source to go live.');
    expect(result).toContain('Need help?');
  });

  it('suppresses platform setup banner when vendor messages are disabled', () => {
    const sources = { gsc: false, bing: true, cloudflare: false, ai: false, pageSpeed: false, contentAudit: false };
    const result = buildSetupStatusBanner(workerUrl, siteUrl, email, sources, {}, {
      inApp: {
        suppressVendorMessages: true,
      },
    });
    expect(result).toBe('');
  });
});

// ═══════════════════════════════════════════════════════════════════════
// buildCreditBadge
// ═══════════════════════════════════════════════════════════════════════

describe('buildCreditBadge', () => {
  const workerUrl = 'https://visibility.clodo.dev';
  const siteUrl = 'https://example.com';

  it('renders credit bar with zero credits warning (active)', () => {
    const subStatus = { credits: 0, plan: 'starter', active: true, remainingDays: 20 };
    const result = buildCreditBadge(workerUrl, siteUrl, subStatus);
    expect(result).toContain('credit-status-bar');
    expect(result).toContain('var(--danger,#ef4444)'); // 0 credits = danger color
    expect(result).toContain('credits.noCredits');
    expect(result).toContain('credits.topUp');
  });

  it('renders low credits warning when credits <= 5', () => {
    const subStatus = { credits: 3, plan: 'growth', active: true, remainingDays: 20 };
    const result = buildCreditBadge(workerUrl, siteUrl, subStatus);
    expect(result).toContain('var(--warning,#f59e0b)'); // low = warning color
    expect(result).toContain('credits.lowCredits');
  });

  it('renders normal credits badge when credits > 5', () => {
    const subStatus = { credits: 50, plan: 'pro', active: true, remainingDays: 30 };
    const result = buildCreditBadge(workerUrl, siteUrl, subStatus);
    expect(result).toContain('var(--accent,#3b82f6)'); // normal = accent color
    expect(result).not.toContain('credit-warning');
  });

  it('renders expiry warning when remainingDays <= 3', () => {
    const subStatus = { credits: 10, plan: 'growth', active: true, remainingDays: 2 };
    const result = buildCreditBadge(workerUrl, siteUrl, subStatus);
    expect(result).toContain('credits.expiring');
    expect(result).toContain('credits.renew');
  });

  it('renders expired plan warning when inactive and not free', () => {
    const subStatus = { credits: 10, plan: 'expired', active: false, remainingDays: 0 };
    const result = buildCreditBadge(workerUrl, siteUrl, subStatus);
    expect(result).toContain('credits.planExpired');
    expect(result).toContain('credits.reactivate');
  });

  it('renders trial plan label', () => {
    const subStatus = { credits: 20, plan: 'trial', active: true, remainingDays: 10 };
    const result = buildCreditBadge(workerUrl, siteUrl, subStatus);
    expect(result).toContain('billing.plan.trial');
  });

  it('renders base plan as "pro" label', () => {
    const subStatus = { credits: 20, plan: 'base', active: true, remainingDays: 10 };
    const result = buildCreditBadge(workerUrl, siteUrl, subStatus);
    expect(result).toContain('billing.plan.pro');
  });

  it('renders expired plan label', () => {
    const subStatus = { credits: 0, plan: 'expired', active: false, remainingDays: 0 };
    const result = buildCreditBadge(workerUrl, siteUrl, subStatus);
    expect(result).toContain('billing.plan.expired');
  });

  it('renders free plan label for unknown plan', () => {
    const subStatus = { credits: 0, plan: 'unknown_xyz', active: false, remainingDays: 0 };
    const result = buildCreditBadge(workerUrl, siteUrl, subStatus);
    expect(result).toContain('billing.plan.free');
  });

  it('handles missing siteUrl (no query param)', () => {
    const subStatus = { credits: 10, plan: 'free', active: false, remainingDays: 0 };
    const result = buildCreditBadge(workerUrl, null, subStatus);
    expect(result).toContain(`${workerUrl}/my/billing`);
    expect(result).not.toContain('?site=');
  });

  it('includes remaining days in badge when active', () => {
    const subStatus = { credits: 10, plan: 'growth', active: true, remainingDays: 15 };
    const result = buildCreditBadge(workerUrl, siteUrl, subStatus);
    expect(result).toContain('15d');
  });

  it('renders both low credits and expiring warnings together', () => {
    const subStatus = { credits: 2, plan: 'growth', active: true, remainingDays: 1 };
    const result = buildCreditBadge(workerUrl, siteUrl, subStatus);
    expect(result).toContain('credits.lowCredits');
    expect(result).toContain('credits.expiring');
  });

  it('defaults to 0 credits and free plan if not provided', () => {
    const subStatus = {};
    const result = buildCreditBadge(workerUrl, siteUrl, subStatus);
    expect(result).toContain('0');
    expect(result).toContain('billing.plan.free');
  });

  it('does NOT show expiring warning when remainingDays > 3', () => {
    const subStatus = { credits: 10, plan: 'growth', active: true, remainingDays: 10 };
    const result = buildCreditBadge(workerUrl, siteUrl, subStatus);
    expect(result).not.toContain('credits.expiring');
  });

  it('active plan with 0 remainingDays does not trigger expiring warning', () => {
    const subStatus = { credits: 10, plan: 'growth', active: true, remainingDays: 0 };
    const result = buildCreditBadge(workerUrl, siteUrl, subStatus);
    expect(result).not.toContain('credits.expiring');
  });

  it('shows success plan color when active', () => {
    const subStatus = { credits: 10, plan: 'growth', active: true, remainingDays: 20 };
    const result = buildCreditBadge(workerUrl, siteUrl, subStatus);
    expect(result).toContain('var(--success,#10b981)');
  });

  it('shows warning plan color when expired', () => {
    const subStatus = { credits: 0, plan: 'expired', active: false, remainingDays: 0 };
    const result = buildCreditBadge(workerUrl, siteUrl, subStatus);
    expect(result).toContain('var(--warning,#f59e0b)');
  });

  it('shows tertiary plan color when inactive and not expired', () => {
    const subStatus = { credits: 0, plan: 'free', active: false, remainingDays: 0 };
    const result = buildCreditBadge(workerUrl, siteUrl, subStatus);
    expect(result).toContain('var(--text-tertiary,#64748b)');
  });
});

// ═══════════════════════════════════════════════════════════════════════
// buildSupportFooter
// ═══════════════════════════════════════════════════════════════════════

describe('buildSupportFooter', () => {
  const workerUrl = 'https://visibility.clodo.dev';

  it('renders footer with all links', () => {
    const result = buildSupportFooter(workerUrl, 'https://example.com');
    expect(result).toContain('cockpit-support-footer');
    expect(result).toContain('Docs');
    expect(result).toContain('Support');
    expect(result).toContain('Feedback');
    expect(result).toContain('Settings');
  });

  it('includes site query param when siteUrl provided', () => {
    const result = buildSupportFooter(workerUrl, 'https://example.com');
    expect(result).toContain('?site=');
  });

  it('omits site query param when siteUrl is null', () => {
    const result = buildSupportFooter(workerUrl, null);
    expect(result).toContain(`${workerUrl}/my/settings`);
    expect(result).not.toContain('?site=');
  });

  it('uses custom brand defaults', () => {
    const brand = {
      docsUrl: 'https://custom-docs.com',
      supportEmail: 'custom@support.com',
      socialUrl: 'https://x.com/custom',
      socialHandle: '@custom',
      feedbackEmail: 'custom@feedback.com',
      productName: 'CustomProduct',
    };
    const result = buildSupportFooter(workerUrl, null, brand);
    expect(result).toContain('https://custom-docs.com');
    expect(result).toContain('custom@support.com');
    expect(result).toContain('@custom');
    expect(result).toContain('custom@feedback.com');
  });

  it('uses PLATFORM_DEFAULTS when no brand provided', () => {
    const result = buildSupportFooter(workerUrl, null);
    expect(result).toContain('https://docs.test.com');
    expect(result).toContain('support@test.com');
    expect(result).toContain('@test');
  });
});

// ═══════════════════════════════════════════════════════════════════════
// buildUpgradeNudge
// ═══════════════════════════════════════════════════════════════════════

describe('buildUpgradeNudge', () => {
  const workerUrl = 'https://visibility.clodo.dev';
  const siteUrl = 'https://example.com';

  it('returns empty string when no nudge condition is met', () => {
    const subStatus = { credits: 20, plan: 'pro', active: true, remainingDays: 30 };
    const result = buildUpgradeNudge(workerUrl, siteUrl, subStatus);
    expect(result).toBe('');
  });

  it('returns empty for free plan with credits (not expired)', () => {
    const subStatus = { credits: 10, plan: 'free', active: false, remainingDays: 0 };
    const result = buildUpgradeNudge(workerUrl, siteUrl, subStatus);
    expect(result).toBe('');
  });

  it('shows expired plan nudge', () => {
    const subStatus = { credits: 0, plan: 'expired', active: false, remainingDays: 0 };
    const result = buildUpgradeNudge(workerUrl, siteUrl, subStatus);
    expect(result).toContain('upgrade-nudge');
    expect(result).toContain('plan has expired');
    expect(result).toContain('Reactivate now');
    expect(result).toContain('#dc2626'); // red gradient
  });

  it('shows trial ending nudge when <= 3 days', () => {
    const subStatus = { credits: 10, plan: 'trial', active: true, remainingDays: 2 };
    const result = buildUpgradeNudge(workerUrl, siteUrl, subStatus);
    expect(result).toContain('2 days left on trial');
    expect(result).toContain('Upgrade to Pro');
    expect(result).toContain('#f59e0b'); // amber gradient
  });

  it('shows singular "day" for 1 day remaining on trial', () => {
    const subStatus = { credits: 10, plan: 'trial', active: true, remainingDays: 1 };
    const result = buildUpgradeNudge(workerUrl, siteUrl, subStatus);
    expect(result).toContain('1 day left on trial');
    expect(result).not.toContain('1 days');
  });

  it('shows credits depleted nudge when active with 0 credits', () => {
    const subStatus = { credits: 0, plan: 'growth', active: true, remainingDays: 20 };
    const result = buildUpgradeNudge(workerUrl, siteUrl, subStatus);
    expect(result).toContain('AI credits depleted');
    expect(result).toContain('Top up');
  });

  it('shows low credits nudge when active with 1-3 credits', () => {
    const subStatus = { credits: 2, plan: 'growth', active: true, remainingDays: 20 };
    const result = buildUpgradeNudge(workerUrl, siteUrl, subStatus);
    expect(result).toContain('2 AI credits remaining');
    expect(result).toContain('Top up');
    expect(result).toContain('#3b82f6'); // blue gradient for low credits
  });

  it('shows singular "credit" for 1 credit remaining', () => {
    const subStatus = { credits: 1, plan: 'growth', active: true, remainingDays: 20 };
    const result = buildUpgradeNudge(workerUrl, siteUrl, subStatus);
    expect(result).toContain('1 AI credit remaining');
    expect(result).not.toContain('1 AI credits');
  });

  it('does NOT show nudge for trial with > 3 days remaining', () => {
    const subStatus = { credits: 10, plan: 'trial', active: true, remainingDays: 10 };
    const result = buildUpgradeNudge(workerUrl, siteUrl, subStatus);
    expect(result).toBe('');
  });

  it('does NOT show nudge for active plan with > 3 credits', () => {
    const subStatus = { credits: 10, plan: 'growth', active: true, remainingDays: 20 };
    const result = buildUpgradeNudge(workerUrl, siteUrl, subStatus);
    expect(result).toBe('');
  });

  it('includes billing link with site param', () => {
    const subStatus = { credits: 0, plan: 'expired', active: false, remainingDays: 0 };
    const result = buildUpgradeNudge(workerUrl, siteUrl, subStatus);
    expect(result).toContain(`${workerUrl}/my/billing?site=${encodeURIComponent(siteUrl)}`);
  });

  it('handles missing siteUrl', () => {
    const subStatus = { credits: 0, plan: 'expired', active: false, remainingDays: 0 };
    const result = buildUpgradeNudge(workerUrl, null, subStatus);
    expect(result).toContain(`${workerUrl}/my/billing`);
    expect(result).not.toContain('?site=');
  });

  it('expired takes priority even if other conditions met', () => {
    // expired + active false — first condition wins
    const subStatus = { credits: 0, plan: 'expired', active: false, remainingDays: 0 };
    const result = buildUpgradeNudge(workerUrl, siteUrl, subStatus);
    expect(result).toContain('plan has expired');
  });

  it('includes dismiss button', () => {
    const subStatus = { credits: 0, plan: 'expired', active: false, remainingDays: 0 };
    const result = buildUpgradeNudge(workerUrl, siteUrl, subStatus);
    expect(result).toContain('&times;');
    expect(result).toContain('nudgeSlideIn');
  });

  it('defaults credits to 0 and plan to free', () => {
    const subStatus = {};
    const result = buildUpgradeNudge(workerUrl, siteUrl, subStatus);
    // active is falsy, plan is free → no nudge
    expect(result).toBe('');
  });
});

// ═══════════════════════════════════════════════════════════════════════
// buildFirstRunBanner
// ═══════════════════════════════════════════════════════════════════════

describe('buildFirstRunBanner', () => {
  it('renders banner with headline and product name', () => {
    const result = buildFirstRunBanner('Your SEO is strong!', 'AXEO');
    expect(result).toContain('first-run-banner');
    expect(result).toContain('Welcome to AXEO!');
    expect(result).toContain('Your SEO is strong!');
  });

  it('uses default headline when none provided', () => {
    const result = buildFirstRunBanner(null, 'AXEO');
    expect(result).toContain('Your first insight is loading…');
  });

  it('uses default headline for empty string', () => {
    const result = buildFirstRunBanner('', 'AXEO');
    expect(result).toContain('Your first insight is loading…');
  });

  it('renders 4-step onboarding guide', () => {
    const result = buildFirstRunBanner('Headline', 'AXEO');
    expect(result).toContain('Read your insight');
    expect(result).toContain('Take the action');
    expect(result).toContain('Measure the impact');
    expect(result).toContain('Repeat');
  });

  it('includes dismiss button wiring', () => {
    const result = buildFirstRunBanner('Hello', 'AXEO');
    expect(result).toContain('Got it');
    expect(result).toContain('data-action="dismissFirstRunBanner"');
    expect(result).not.toContain('function dismissFirstRun');
  });

  it('includes slide-down animation', () => {
    const result = buildFirstRunBanner('Hello', 'AXEO');
    expect(result).toContain('firstRunSlideDown');
  });

  it('suppresses default welcome banner when vendor messaging is disabled', () => {
    const result = buildFirstRunBanner('Hello', 'AXEO', {
      inApp: {
        suppressVendorMessages: true,
      },
    });
    expect(result).toBe('');
  });
});
