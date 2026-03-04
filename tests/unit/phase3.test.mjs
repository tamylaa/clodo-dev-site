/**
 * Phase 3 Tests — Sanitization, Rate Limiting, Tour, First-Run Banner
 */

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// ═════════════════════════════════════════════════════════════════════════════
// P3.5 — Input Sanitization
// ═════════════════════════════════════════════════════════════════════════════

describe('P3.5 — Input Sanitization (src/utils/sanitize.mjs)', () => {
  let escapeHtml, escapeJsString, escapeAttr, sanitizeColor, sanitizeUrl, esc;

  it('module loads', async () => {
    const mod = await import('../../src/utils/sanitize.mjs');
    escapeHtml = mod.escapeHtml;
    escapeJsString = mod.escapeJsString;
    escapeAttr = mod.escapeAttr;
    sanitizeColor = mod.sanitizeColor;
    sanitizeUrl = mod.sanitizeUrl;
    esc = mod.esc;
    expect(escapeHtml).toBeTypeOf('function');
  });

  it('escapeHtml escapes all 5 dangerous characters', () => {
    expect(escapeHtml('&<>"\'test')).toBe('&amp;&lt;&gt;&quot;&#39;test');
  });

  it('escapeHtml handles null/undefined safely', () => {
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(undefined)).toBe('');
    expect(escapeHtml(0)).toBe('0');
  });

  it('esc is an alias for escapeHtml', () => {
    expect(esc).toBe(escapeHtml);
  });

  it('escapeJsString escapes JS string delimiters', () => {
    const result = escapeJsString("it's a \"test\" with\nnewline");
    expect(result).toContain("\\'");
    expect(result).toContain('\\"');
    expect(result).toContain('\\n');
    expect(result).not.toContain('\n');
  });

  it('escapeJsString prevents </script> breakout', () => {
    const result = escapeJsString('</script><script>alert(1)</script>');
    expect(result).toContain('<\\/script>');
    expect(result).not.toMatch(/<\/script>/);
  });

  it('escapeAttr is same as escapeHtml', () => {
    expect(escapeAttr('<img onerror=alert(1)>')).toBe('&lt;img onerror=alert(1)&gt;');
  });

  it('sanitizeColor allows valid hex colors', () => {
    expect(sanitizeColor('#3b82f6')).toBe('#3b82f6');
    expect(sanitizeColor('#FFF')).toBe('#FFF');
    expect(sanitizeColor('#00000080')).toBe('#00000080');
  });

  it('sanitizeColor allows named CSS colors', () => {
    expect(sanitizeColor('red')).toBe('red');
    expect(sanitizeColor('cornflowerblue')).toBe('cornflowerblue');
  });

  it('sanitizeColor rejects injection attempts', () => {
    expect(sanitizeColor("'; alert(1); '")).toBe('#3b82f6');
    expect(sanitizeColor('expression(alert(1))')).toBe('#3b82f6');
    expect(sanitizeColor('')).toBe('#3b82f6');
    expect(sanitizeColor(null)).toBe('#3b82f6');
  });

  it('sanitizeColor uses custom fallback', () => {
    expect(sanitizeColor('invalid!', '#000')).toBe('#000');
  });

  it('sanitizeUrl allows valid URLs', () => {
    expect(sanitizeUrl('https://example.com')).toBe('https://example.com');
    expect(sanitizeUrl('http://example.com')).toBe('http://example.com');
    expect(sanitizeUrl('mailto:test@example.com')).toBe('mailto:test@example.com');
    expect(sanitizeUrl('/relative/path')).toBe('/relative/path');
  });

  it('sanitizeUrl rejects dangerous protocols', () => {
    expect(sanitizeUrl('javascript:alert(1)')).toBe('#');
    expect(sanitizeUrl('data:text/html,<script>alert(1)</script>')).toBe('#');
    expect(sanitizeUrl('vbscript:execute')).toBe('#');
    expect(sanitizeUrl('')).toBe('#');
    expect(sanitizeUrl(null)).toBe('#');
  });

  it('sanitizeUrl rejects protocol-relative URLs', () => {
    expect(sanitizeUrl('//evil.com')).toBe('#');
  });
});

describe('P3.5 — Consolidated escapeHtml re-exports work', () => {
  it('sanitize.mjs exports escapeHtml directly (deprecated middleware re-export removed)', async () => {
    const { escapeHtml } = await import('../../src/utils/sanitize.mjs');
    expect(escapeHtml('<script>')).toBe('&lt;script&gt;');
    // Now includes single-quote escaping from centralized module
    expect(escapeHtml("'")).toBe('&#39;');
  });

  it('cockpit escaping.mjs re-exports esc', async () => {
    const { esc } = await import('../../src/visualization/cockpit/utils/escaping.mjs');
    expect(esc('<script>')).toBe('&lt;script&gt;');
    expect(esc("'")).toBe('&#39;');
  });
});


// ═════════════════════════════════════════════════════════════════════════════
// P3.4 — Rate Limiting Middleware
// ═════════════════════════════════════════════════════════════════════════════

describe('P3.4 — Rate Limiting', () => {
  let matchRateLimitTier, getClientIp, rateLimitMiddleware, RATE_LIMIT_TIERS;

  it('module loads', async () => {
    const mod = await import('../../src/workers/rate-limiter.mjs');
    matchRateLimitTier = mod.matchRateLimitTier;
    getClientIp = mod.getClientIp;
    rateLimitMiddleware = mod.rateLimitMiddleware;
    RATE_LIMIT_TIERS = mod.RATE_LIMIT_TIERS;
    expect(matchRateLimitTier).toBeTypeOf('function');
    expect(RATE_LIMIT_TIERS).toBeInstanceOf(Array);
  });

  it('matchRateLimitTier returns correct tier for API routes', () => {
    const tier = matchRateLimitTier('/api/my/cockpit-data');
    expect(tier).toBeTruthy();
    expect(tier.maxRequests).toBe(60);
    expect(tier.windowSeconds).toBe(60);
  });

  it('matchRateLimitTier returns tighter limits for OAuth', () => {
    const tier = matchRateLimitTier('/api/oauth/callback');
    expect(tier).toBeTruthy();
    expect(tier.maxRequests).toBe(30);
  });

  it('matchRateLimitTier returns tightest limits for billing', () => {
    const tier = matchRateLimitTier('/my/billing/checkout');
    expect(tier).toBeTruthy();
    expect(tier.maxRequests).toBe(10);
  });

  it('matchRateLimitTier returns tightest for /trigger', () => {
    const tier = matchRateLimitTier('/trigger');
    expect(tier).toBeTruthy();
    expect(tier.maxRequests).toBe(5);
  });

  it('matchRateLimitTier excludes /health', () => {
    expect(matchRateLimitTier('/health')).toBeNull();
  });

  it('matchRateLimitTier excludes static assets', () => {
    expect(matchRateLimitTier('/cockpit.css')).toBeNull();
    expect(matchRateLimitTier('/cockpit.js')).toBeNull();
  });

  it('matchRateLimitTier excludes /cockpit (demo)', () => {
    expect(matchRateLimitTier('/cockpit')).toBeNull();
  });

  it('matchRateLimitTier excludes landing page', () => {
    expect(matchRateLimitTier('/')).toBeNull();
  });

  it('matchRateLimitTier excludes webhooks (signature-verified)', () => {
    expect(matchRateLimitTier('/api/webhooks/stripe')).toBeNull();
    expect(matchRateLimitTier('/api/webhooks/razorpay')).toBeNull();
  });

  it('matchRateLimitTier returns tier for /my/ routes', () => {
    const tier = matchRateLimitTier('/my/settings');
    expect(tier).toBeTruthy();
    expect(tier.maxRequests).toBe(60);
  });

  it('getClientIp extracts from CF-Connecting-IP', () => {
    const req = new Request('https://example.com', {
      headers: { 'CF-Connecting-IP': '1.2.3.4' },
    });
    expect(getClientIp(req)).toBe('1.2.3.4');
  });

  it('getClientIp falls back to X-Forwarded-For', () => {
    const req = new Request('https://example.com', {
      headers: { 'X-Forwarded-For': '5.6.7.8, 9.10.11.12' },
    });
    expect(getClientIp(req)).toBe('5.6.7.8');
  });

  it('getClientIp returns unknown when no headers', () => {
    const req = new Request('https://example.com');
    expect(getClientIp(req)).toBe('unknown');
  });

  it('rateLimitMiddleware returns a function', () => {
    const mw = rateLimitMiddleware();
    expect(mw).toBeTypeOf('function');
  });
});


// ═════════════════════════════════════════════════════════════════════════════
// P3.1 — Guided Tour
// ═════════════════════════════════════════════════════════════════════════════

describe('P3.1 — Guided Tour Module', () => {
  it('getGuidedTourCode returns client-side JS string', async () => {
    const { getGuidedTourCode } = await import('../../src/visualization/cockpit/modules/guided-tour.mjs');
    const code = getGuidedTourCode();
    expect(code).toBeTypeOf('string');
    expect(code.length).toBeGreaterThan(500);
  });

  it('guided tour JS includes all 4 tab targets', async () => {
    const { getGuidedTourCode } = await import('../../src/visualization/cockpit/modules/guided-tour.mjs');
    const code = getGuidedTourCode();
    expect(code).toContain('#tab-pulse');
    expect(code).toContain('#tab-action');
    expect(code).toContain('#tab-explore');
    expect(code).toContain('#tab-ai');
  });

  it('guided tour JS checks authContext for demo detection', async () => {
    const { getGuidedTourCode } = await import('../../src/visualization/cockpit/modules/guided-tour.mjs');
    const code = getGuidedTourCode();
    expect(code).toContain('isAuthenticated');
  });

  it('guided tour JS uses localStorage for dismissal', async () => {
    const { getGuidedTourCode } = await import('../../src/visualization/cockpit/modules/guided-tour.mjs');
    const code = getGuidedTourCode();
    expect(code).toContain('cockpit-tour-dismissed');
    expect(code).toContain('localStorage');
  });

  it('guided tour JS has keyboard support', async () => {
    const { getGuidedTourCode } = await import('../../src/visualization/cockpit/modules/guided-tour.mjs');
    const code = getGuidedTourCode();
    expect(code).toContain('Escape');
    expect(code).toContain('keydown');
  });
});


// ═════════════════════════════════════════════════════════════════════════════
// P3.2 — First-Run Banner
// ═════════════════════════════════════════════════════════════════════════════

describe('P3.2 — First-Run Banner', () => {
  it('buildFirstRunBanner returns HTML with welcome message', async () => {
    const { buildFirstRunBanner } = await import('../../src/workers/cockpit-ui-components.mjs');
    const html = buildFirstRunBanner('Your traffic grew 25%', 'Visibility Analytics');
    expect(html).toContain('first-run-banner');
    expect(html).toContain('Welcome to Visibility Analytics!');
    expect(html).toContain('Your traffic grew 25%');
  });

  it('buildFirstRunBanner escapes XSS in headline', async () => {
    const { buildFirstRunBanner } = await import('../../src/workers/cockpit-ui-components.mjs');
    const html = buildFirstRunBanner('<script>alert(1)</script>', 'Test');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('buildFirstRunBanner escapes XSS in product name', async () => {
    const { buildFirstRunBanner } = await import('../../src/workers/cockpit-ui-components.mjs');
    const html = buildFirstRunBanner('headline', '<img onerror=alert(1)>');
    expect(html).not.toContain('<img onerror');
    expect(html).toContain('&lt;img');
  });

  it('buildFirstRunBanner has dismiss button with JS handler', async () => {
    const { buildFirstRunBanner } = await import('../../src/workers/cockpit-ui-components.mjs');
    const html = buildFirstRunBanner('test', 'Product');
    expect(html).toContain('dismissFirstRun');
    expect(html).toContain('Got it');
  });

  it('buildFirstRunBanner shows the feedback loop steps', async () => {
    const { buildFirstRunBanner } = await import('../../src/workers/cockpit-ui-components.mjs');
    const html = buildFirstRunBanner('test', 'Product');
    expect(html).toContain('Read your insight');
    expect(html).toContain('Take the action');
    expect(html).toContain('Measure the impact');
    expect(html).toContain('Repeat');
  });

  it('buildFirstRunBanner handles empty headline', async () => {
    const { buildFirstRunBanner } = await import('../../src/workers/cockpit-ui-components.mjs');
    const html = buildFirstRunBanner('', 'Product');
    expect(html).toContain('Your first insight is loading');
  });
});


// ═════════════════════════════════════════════════════════════════════════════
// P3.3 — CI/CD Workflows (structural validation)
// ═════════════════════════════════════════════════════════════════════════════

describe('P3.3 — CI/CD Workflow Files', () => {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  const root = resolve(__dirname, '../../');

  it('deploy.yml exists and uses Node 22', () => {
    const content = readFileSync(resolve(root, '.github/workflows/deploy.yml'), 'utf8');
    expect(content).toContain("node-version: '22'");
    expect(content).not.toContain("node-version: '18'");
  });

  it('deploy.yml includes lint, format-check, type-check steps', () => {
    const content = readFileSync(resolve(root, '.github/workflows/deploy.yml'), 'utf8');
    expect(content).toContain('npm run lint');
    expect(content).toContain('npm run format:check');
    expect(content).toContain('npm run type-check');
  });

  it('test.yml triggers on push and PR', () => {
    const content = readFileSync(resolve(root, '.github/workflows/test.yml'), 'utf8');
    expect(content).toContain('push:');
    expect(content).toContain('pull_request:');
    expect(content).toContain("node-version: '22'");
  });

  it('e2e.yml uses Node 22 and has no duplicated workflow', () => {
    const content = readFileSync(resolve(root, '.github/workflows/e2e.yml'), 'utf8');
    expect(content).toContain("node-version: '22'");
    // Should not have duplicate "name:" at top level (bug we fixed)
    const names = content.match(/^name:/gm);
    expect(names).toHaveLength(1);
  });

  it('README.md has CI/CD badges', () => {
    const content = readFileSync(resolve(root, 'README.md'), 'utf8');
    expect(content).toContain('badge.svg');
    expect(content).toContain('tamylaa/visibility-analytics');
  });
});
