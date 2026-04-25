/**
 * Codebase Hardening Tests — Round 2
 *
 * Validates fixes for second-wave audit-discovered bugs:
 * 1. Open redirect in affiliate handler (?to= parameter)
 * 2. XSS in oauth-callback-router (returnUrl in <script>)
 * 3. Stack trace / error.message information disclosure
 * 4. returnUrl validation in OAuth initiation
 * 5. </script> breakout protection in oauth-integration
 * 6. Unbounded KV list() without limit
 * 7. Unbounded SQL SELECT without LIMIT
 * 8. renderErrorPage XSS fix
 */

import { describe, it, expect, vi } from 'vitest';
import fs from 'fs';

// ─── 1. Open redirect prevention in affiliate handler ───────────────────────

describe('Affiliate handler — open redirect prevention', () => {
  it('sanitizes absolute URL in ?to= parameter', () => {
    const code = fs.readFileSync('src/workers/affiliate-handler.mjs', 'utf-8');
    // Must validate landingPage is relative path, not absolute URL
    expect(code).toContain("rawLanding.startsWith('/')");
    expect(code).toContain("!rawLanding.startsWith('//')");
  });

  it('does not use raw user input for redirect URL', () => {
    const code = fs.readFileSync('src/workers/affiliate-handler.mjs', 'utf-8');
    // Should NOT have: const landingPage = url.searchParams.get('to')
    // Should have: const rawLanding = url.searchParams.get('to')
    const clickFn = code.match(/function handleAffiliateClick[\s\S]{0,500}/);
    expect(clickFn).toBeTruthy();
    expect(clickFn[0]).toContain('rawLanding');
  });

  it('defaults to /my for invalid landing page', () => {
    const code = fs.readFileSync('src/workers/affiliate-handler.mjs', 'utf-8');
    const clickFn = code.match(/function handleAffiliateClick[\s\S]{0,600}/);
    expect(clickFn[0]).toContain("? rawLanding : '/my'");
  });
});

// ─── 2. XSS prevention in OAuth callback router ────────────────────────────

describe('OAuth callback router — XSS prevention', () => {
  it('uses escapeJsString for returnUrl in <script> context', () => {
    const code = fs.readFileSync('src/oauth/oauth-callback-router.mjs', 'utf-8');
    // Must use escapeJsString(storedState.returnUrl) instead of raw interpolation
    expect(code).toContain("escapeJsString(storedState.returnUrl || '/')");
    // Must NOT have raw string interpolation of returnUrl in JS
    expect(code).not.toMatch(/returnUrl: '\$\{storedState\.returnUrl/);
  });

  it('uses escapeJsString for provider in postMessage', () => {
    const code = fs.readFileSync('src/oauth/oauth-callback-router.mjs', 'utf-8');
    expect(code).toContain('escapeJsString(provider)');
    // Must NOT have raw '${provider}' in JS context
    expect(code).not.toMatch(/provider: '\$\{provider\}'/);
  });

  it('posts to origin instead of wildcard *', () => {
    const code = fs.readFileSync('src/oauth/oauth-callback-router.mjs', 'utf-8');
    // Must use window.location.origin, not '*'
    expect(code).toContain('window.location.origin');
    expect(code).not.toContain("}, '*')");
  });

  it('validates returnUrl is a relative path', () => {
    const code = fs.readFileSync('src/oauth/oauth-callback-router.mjs', 'utf-8');
    const initFn = code.match(/function initiateOAuth[\s\S]{0,600}/);
    expect(initFn).toBeTruthy();
    expect(initFn[0]).toContain('rawReturnUrl');
    expect(initFn[0]).toContain("!rawReturnUrl.startsWith('//')");
  });
});

// ─── 3. Error information disclosure prevention ─────────────────────────────

describe('Error information disclosure — no stack/message leaks', () => {
  it('analyze.mjs does not leak error.stack to client', () => {
    const code = fs.readFileSync('src/workers/analyze.mjs', 'utf-8');
    expect(code).not.toContain('stack: error.stack');
    // Should have generic error message
    expect(code).toContain("'Analysis pipeline failed'");
  });

  it('dashboard-actions.mjs does not leak error.message to client', () => {
    const code = fs.readFileSync('src/api/dashboard-actions.mjs', 'utf-8');
    // The outer catch should use generic message
    expect(code).toContain("error: 'Internal server error'");
    // Should NOT have raw error.message in response JSON
    const responseLeaks = code.match(/JSON\.stringify\(\{[^}]*error: (?:error|err)\.message/g);
    expect(responseLeaks).toBeNull();
  });

  it('api-routes.mjs does not leak error.message in AI route catches', () => {
    const code = fs.readFileSync('src/workers/routes/api-routes.mjs', 'utf-8');
    // Check the catch blocks in AI routes don't leak
    const aiCatchBlocks = code.match(/catch \(error\)[\s\S]{0,200}?error\.message/g) || [];
    // Filter to only response-facing leaks (not console.error)
    const responseLeaks = aiCatchBlocks.filter(block =>
      block.includes('jsonResp') || block.includes('JSON.stringify')
    );
    expect(responseLeaks.length).toBe(0);
  });

  it('cockpit-data-api.mjs uses generic error', () => {
    const code = fs.readFileSync('src/api/cockpit-data-api.mjs', 'utf-8');
    const catchBlock = code.match(/catch \(error\)[\s\S]{0,300}/);
    expect(catchBlock).toBeTruthy();
    expect(catchBlock[0]).toContain("'Internal server error'");
    expect(catchBlock[0]).not.toMatch(/error: error\.message/);
  });

  it('oauth-handler.mjs uses generic OAuth error', () => {
    const code = fs.readFileSync('src/auth/oauth-handler.mjs', 'utf-8');
    expect(code).toContain("'OAuth initiation failed'");
  });

  it('user-cockpit.mjs does not leak error.message to HTML', () => {
    const code = fs.readFileSync('src/api/user-cockpit-handler.mjs', 'utf-8');
    expect(code).not.toContain('Something went wrong: ${error.message}');
    expect(code).toContain('Something went wrong. Please try again.');
  });

  it('health-routes.mjs does not leak error.message', () => {
    const code = fs.readFileSync('src/workers/routes/health-routes.mjs', 'utf-8');
    // The JSON response body should use generic message, not error.message
    const responseBlock = code.match(/JSON\.stringify\(\{[\s\S]{0,300}unhealthy[\s\S]{0,300}\}\)/);
    expect(responseBlock).toBeTruthy();
    expect(responseBlock[0]).toContain("error: 'Health check failed'");
    expect(responseBlock[0]).not.toContain('error: error.message');
  });

  it('scheduled-handler.mjs does not send stack traces to logger', () => {
    const code = fs.readFileSync('src/workers/scheduled-handler.mjs', 'utf-8');
    expect(code).not.toContain('stack: error.stack');
  });
});

// ─── 4. OAuth integration — returnUrl validation & script breakout ──────────

describe('OAuth integration — returnUrl validation', () => {
  it('validates returnUrl safety (relative + same-origin absolute only)', () => {
    const code = fs.readFileSync('src/oauth/oauth-integration.mjs', 'utf-8');
    expect(code).toContain('rawReturnUrl');
    expect(code).toContain("candidate.startsWith('/') && !candidate.startsWith('//')");
    expect(code).toContain('parsedReturnUrl.origin === appOrigin');
  });

  it('protects against </script> breakout via escapeJsString', () => {
    const code = fs.readFileSync('src/oauth/oauth-integration.mjs', 'utf-8');
    // Must use escapeJsString for safe inline JS output (handles </script> breakout internally)
    expect(code).toContain('escapeJsString(');
  });
});

describe('OAuth first-connect enrichment marker flow', () => {
  it('uses done marker key for idempotent enrichment gate', () => {
    const code = fs.readFileSync('src/auth/oauth-handler.mjs', 'utf-8');
    expect(code).toContain('COCKPIT_CACHE.FIRST_CONNECT_DONE_SUFFIX');
    expect(code).toContain("shouldRunFirstConnectEnrichment = doneMarker !== '1'");
  });

  it('writes completion markers and clears pending marker after enrichment', () => {
    const code = fs.readFileSync('src/auth/oauth-handler.mjs', 'utf-8');
    expect(code).toContain('COCKPIT_CACHE.FIRST_CONNECT_TS_SUFFIX');
    expect(code).toContain('COCKPIT_CACHE.FIRST_CONNECT_PENDING_SUFFIX');
    expect(code).toContain('firstConnectPendingKey');
    expect(code).toContain('KV_ANALYTICS.delete(firstConnectPendingKey)');
  });
});

// ─── 5. Unbounded KV list() calls — now have limits ─────────────────────────

describe('KV list() calls — bounded with limits', () => {
  const filesToCheck = [
    { file: 'src/storage/history-manager.js', pattern: /\.list\(\{[^}]*\}/g },
    { file: 'src/storage/contact-manager.js', pattern: /\.list\(\{[^}]*\}/g },
    { file: 'src/monitoring/error-monitor.mjs', pattern: /\.list\(\{[^}]*\}/g },
    { file: 'src/workers/routes/admin-routes.mjs', pattern: /\.list\(\{[^}]*\}/g },
  ];

  for (const { file, pattern } of filesToCheck) {
    it(`${file} — all .list() calls have limit parameter`, () => {
      const code = fs.readFileSync(file, 'utf-8');
      const listCalls = code.match(pattern) || [];
      expect(listCalls.length).toBeGreaterThan(0);
      for (const call of listCalls) {
        expect(call).toContain('limit');
      }
    });
  }
});

// ─── 6. Unbounded SQL — affiliate query has LIMIT ───────────────────────────

describe('Affiliate handler — bounded SQL queries', () => {
  it('SELECT * FROM affiliates has LIMIT', () => {
    const code = fs.readFileSync('src/workers/affiliate-handler.mjs', 'utf-8');
    const selectAll = code.match(/SELECT \* FROM affiliates ORDER BY[\s\S]{0,100}/);
    expect(selectAll).toBeTruthy();
    expect(selectAll[0]).toContain('LIMIT');
  });
});

// ─── 7. renderErrorPage XSS fix ────────────────────────────────────────────

describe('AI engine test — renderErrorPage XSS fix', () => {
  it('uses esc() for message in error page HTML', () => {
    const code = fs.readFileSync('src/workers/ai-engine-test.mjs', 'utf-8');
    const errorPage = code.match(/function renderErrorPage[\s\S]{0,800}/);
    expect(errorPage).toBeTruthy();
    expect(errorPage[0]).toContain('esc(message)');
    // Should not have raw unescaped ${message} in HTML (but esc(message) is fine)
    const rawMessageInHtml = errorPage[0].match(/\$\{message\}/);
    expect(rawMessageInHtml).toBeNull();
  });
});
