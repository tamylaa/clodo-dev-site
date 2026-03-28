/**
 * Codebase Hardening Tests
 *
 * Validates fixes for audit-discovered bugs:
 * 1. Credit TOCTOU race — db.batch() for atomic operations
 * 2. Service binding auth — tighter hostname + Origin heuristic
 * 3. Unguarded request.json() — try/catch at all endpoints
 * 4. Min amount enforcement — rejects sub-minimum charges
 * 5. Consolidator gsc.queries null crash — guarded with || []
 * 6. Credit pack silent default — errors instead of 50-credit fallback
 * 7. CORS origin reflection — allowlist-based
 * 8. JSON.parse safety — try/catch on DB metadata
 */

import { describe, it, expect, vi } from 'vitest';

// ─── 1. Credit Manager — batch() for atomicity ─────────────────────────────

describe('Credit Manager — atomic batch operations', () => {
  function createMockDB(balance = 100) {
    const statements = [];
    const db = {
      prepare: vi.fn((sql) => ({
        bind: vi.fn(function (...args) {
          statements.push({ sql, args });
          return this;
        }),
        run: vi.fn().mockResolvedValue({}),
        first: vi.fn().mockResolvedValue({ balance }),
      })),
      batch: vi.fn().mockResolvedValue([{}, {}]),
    };
    return { db, statements };
  }

  it('consumeCredits uses db.batch() for transaction safety', async () => {
    const { db } = createMockDB(100);
    const { consumeCredits } = await import('../../src/database/credit-manager.mjs');
    await consumeCredits(db, 'user@test.com', 10, 'test');
    expect(db.batch).toHaveBeenCalledTimes(1);
    // batch receives an array of prepared statements
    const batchArgs = db.batch.mock.calls[0][0];
    expect(Array.isArray(batchArgs)).toBe(true);
    expect(batchArgs.length).toBe(2);
  });

  it('addCredits uses db.batch() for transaction safety', async () => {
    const { db } = createMockDB(50);
    const { addCredits } = await import('../../src/database/credit-manager.mjs');
    await addCredits(db, 'user@test.com', 25, 'purchase', 'test');
    expect(db.batch).toHaveBeenCalledTimes(1);
  });

  it('consumeCredits rejects insufficient balance without batch', async () => {
    const { db } = createMockDB(5);
    const { consumeCredits } = await import('../../src/database/credit-manager.mjs');
    const result = await consumeCredits(db, 'user@test.com', 10, 'test');
    expect(result.success).toBe(false);
    expect(result.reason).toBe('Insufficient credits');
    expect(db.batch).not.toHaveBeenCalled();
  });

  it('consumeCredits rejects non-positive amounts', async () => {
    const { db } = createMockDB(100);
    const { consumeCredits } = await import('../../src/database/credit-manager.mjs');
    const result = await consumeCredits(db, 'user@test.com', 0, 'test');
    expect(result.success).toBe(false);
    expect(result.reason).toBe('Amount must be positive');
  });
});

// ─── 2. Service Binding Auth — tighter heuristic ────────────────────────────

describe('isServiceBindingOrAdmin — hardened auth', () => {
  let isServiceBindingOrAdmin;

  beforeAll(async () => {
    const mod = await import('../../src/workers/middleware.mjs');
    isServiceBindingOrAdmin = mod.isServiceBindingOrAdmin;
  });

  function mockRequest(hostname, headers = {}) {
    return {
      url: `https://${hostname}/admin`,
      headers: {
        get: (key) => headers[key] || null,
      },
    };
  }

  const env = { ADMIN_TOKEN: 'secret123' };

  it('grants access with valid admin token', () => {
    const req = mockRequest('visibility.clodo.dev', { Authorization: 'Bearer secret123' });
    expect(isServiceBindingOrAdmin(req, env)).toBe(true);
  });

  it('denies access from public hostname without token', () => {
    const req = mockRequest('visibility.clodo.dev');
    expect(isServiceBindingOrAdmin(req, env)).toBe(false);
  });

  it('denies access from workers.dev without token', () => {
    const req = mockRequest('visibility-analytics.wetechfounders.workers.dev');
    expect(isServiceBindingOrAdmin(req, env)).toBe(false);
  });

  it('grants access with trusted cf-worker header', () => {
    const req = mockRequest('internal-service', {
      'cf-worker': 'visibility-marketing',
    });
    expect(isServiceBindingOrAdmin(req, env)).toBe(true);
  });

  it('denies access from unknown hostname without trusted service header', () => {
    const req = mockRequest('some-random-host.com');
    expect(isServiceBindingOrAdmin(req, env)).toBe(false);
  });

  it('denies access with untrusted cf-worker header', () => {
    const req = mockRequest('some-random-host.com', {
      'cf-worker': 'evil-worker',
    });
    expect(isServiceBindingOrAdmin(req, env)).toBe(false);
  });

  it('grants access with INTERNAL_SECRET header', () => {
    const envWithSecret = { ADMIN_TOKEN: 'secret123', INTERNAL_SECRET: 'internal-xyz' };
    const req = mockRequest('visibility.clodo.dev', {
      'X-Internal-Secret': 'internal-xyz',
    });
    expect(isServiceBindingOrAdmin(req, envWithSecret)).toBe(true);
  });

  it('denies access with wrong INTERNAL_SECRET', () => {
    const envWithSecret = { ADMIN_TOKEN: 'secret123', INTERNAL_SECRET: 'internal-xyz' };
    const req = mockRequest('visibility.clodo.dev', {
      'X-Internal-Secret': 'wrong-secret',
    });
    expect(isServiceBindingOrAdmin(req, envWithSecret)).toBe(false);
  });
});

// ─── 3. CORS — allowlist-based origin reflection ────────────────────────────

describe('corsHeaders — allowlist enforcement', () => {
  let corsHeaders;

  beforeAll(async () => {
    const mod = await import('../../src/workers/middleware.mjs');
    corsHeaders = mod.corsHeaders;
  });

  function mockRequest(origin, url = 'https://visibility.clodo.dev/api/test') {
    return {
      url,
      headers: { get: (key) => key === 'Origin' ? origin : null },
    };
  }

  it('reflects allowed origin (own domain)', () => {
    const headers = corsHeaders(mockRequest('https://visibility.clodo.dev'));
    expect(headers['Access-Control-Allow-Origin']).toBe('https://visibility.clodo.dev');
  });

  it('reflects own workers.dev origin', () => {
    const headers = corsHeaders(mockRequest(
      'https://visibility-analytics.wetechfounders.workers.dev',
      'https://visibility-analytics.wetechfounders.workers.dev/api/test'
    ));
    expect(headers['Access-Control-Allow-Origin']).toBe('https://visibility-analytics.wetechfounders.workers.dev');
  });

  it('allows localhost for development', () => {
    const headers = corsHeaders(mockRequest('http://localhost:8787'));
    expect(headers['Access-Control-Allow-Origin']).toBe('http://localhost:8787');
  });

  it('does NOT reflect arbitrary origin', () => {
    const headers = corsHeaders(mockRequest('https://evil.com'));
    expect(headers['Access-Control-Allow-Origin']).not.toBe('https://evil.com');
  });

  it('does NOT use wildcard * for unknown origins', () => {
    const headers = corsHeaders(mockRequest('https://attacker.io'));
    expect(headers['Access-Control-Allow-Origin']).not.toBe('*');
  });
});

// ─── 5. Consolidator — gsc.queries null safety ─────────────────────────────

describe('Consolidator — gsc.queries null safety', () => {
  it('extractGSCSummary handles dailyTotals without queries', async () => {
    const { extractGSCSummary } = await import('../../src/consolidation/consolidator.mjs');

    // GSC data with dailyTotals but NO queries — used to crash with TypeError
    const gsc = {
      dailyTotals: [
        { date: '2024-01-01', clicks: 50, impressions: 1000, ctr: 0.05, position: 5 },
        { date: '2024-01-02', clicks: 60, impressions: 1200, ctr: 0.05, position: 4.8 },
      ],
    };

    const result = extractGSCSummary(gsc);
    expect(result).toBeDefined();
    expect(result.totalClicks).toBe(110);
    expect(result.queryCount).toBe(0);
    expect(result.highImpLowCtr).toEqual([]);
    expect(result.strikingDistance).toEqual([]);
  });

  it('extractGSCSummary handles queries=undefined', async () => {
    const { extractGSCSummary } = await import('../../src/consolidation/consolidator.mjs');

    const gsc = {
      dailyTotals: [{ date: '2024-01-01', clicks: 10, impressions: 200 }],
      queries: undefined,
    };

    expect(() => extractGSCSummary(gsc)).not.toThrow();
  });

  it('extractGSCSummary handles queries=null', async () => {
    const { extractGSCSummary } = await import('../../src/consolidation/consolidator.mjs');

    const gsc = {
      dailyTotals: [{ date: '2024-01-01', clicks: 10, impressions: 200 }],
      queries: null,
    };

    expect(() => extractGSCSummary(gsc)).not.toThrow();
  });
});

// ─── 4. Min amount enforcement (conceptual — verifies code has the check) ─

describe('Payment handler — minimum amount check', () => {
  it('MIN_AMOUNTS constant exists', async () => {
    const fs = await import('fs');
    const code = fs.readFileSync('src/workers/payment-handler.mjs', 'utf-8');
    // Verify the min-amount enforcement exists after the amount === 0 check
    expect(code).toContain('amount > 0 && amount < minAmount');
    // Ensure user-facing text is routed through i18n instead of inline literals.
    expect(code).toMatch(/getMessage\(['\"]AMOUNT_BELOW_MINIMUM['\"]/);
  });
});

// ─── 6. Credit pack — no silent 50-credit default ──────────────────────────

describe('Payment handler — credit pack lookup', () => {
  it('does not silently fallback to 50 credits', async () => {
    const fs = await import('fs');
    const code = fs.readFileSync('src/workers/payment-handler.mjs', 'utf-8');
    // The old code had `|| 50` as a silent fallback — should be gone
    const creditCaseMatch = code.match(/case 'credits':[\s\S]{0,1500}/);
    expect(creditCaseMatch).toBeTruthy();
    const creditCase = creditCaseMatch[0];
    expect(creditCase).not.toContain('|| 50');
    // Should have explicit error handling
    expect(creditCase).toContain('Cannot determine credits');
  });
});

// ─── 7. Unguarded request.json() — verify all endpoints are guarded ────────

describe('Request.json() safety — all endpoints guarded', () => {
  const filesToCheck = [
    'src/workers/payment-handler.mjs',
    'src/workers/oauth-handler.mjs',
    'src/workers/user-pages.mjs',
    'src/sharing/share-email.mjs',
    'src/sharing/share-events.mjs',
    'src/tenancy/tenant-api.mjs',
  ];

  for (const file of filesToCheck) {
    it(`${file} — no unguarded request.json()`, async () => {
      const fs = await import('fs');
      const code = fs.readFileSync(file, 'utf-8');
      const lines = code.split('\n');

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        // Skip if this is inside a .catch(() => ({})) pattern
        if (line.includes('request.json()') || line.includes('c.req.json()')) {
          // Check if it's in a try block or has .catch()
          const hasCatch = line.includes('.catch(');
          const prevLines = lines.slice(Math.max(0, i - 5), i).join(' ');
          const hasTry = prevLines.includes('try {') || prevLines.includes('try{') || line.includes('try {');
          // Also check if the line itself is a try statement
          const isTryLine = line.startsWith('try {') || line.startsWith('try{');
          const isGuarded = hasCatch || hasTry || isTryLine;

          if (!isGuarded) {
            // Allow if the line is inside a broader try block (check further back)
            const broaderContext = lines.slice(Math.max(0, i - 20), i).join(' ');
            const hasBroaderTry = broaderContext.includes('try {') || broaderContext.includes('try{');
            expect(hasBroaderTry).toBe(true);
          }
        }
      }
    });
  }
});

// ─── 8. JSON.parse safety in tenant API ─────────────────────────────────────

describe('Tenant API — JSON.parse safety', () => {
  it('_getTenant handles corrupted registry JSON', async () => {
    const fs = await import('fs');
    const code = fs.readFileSync('src/tenancy/tenant-api.mjs', 'utf-8');
    // Verify the JSON.parse in _getTenant is wrapped in try/catch
    const getTenantSection = code.match(/function _getTenant[\s\S]{0,800}/);
    expect(getTenantSection).toBeTruthy();
    const section = getTenantSection[0];
    expect(section).toContain('try');
    expect(section).toContain('JSON.parse(registryRaw)');
  });
});
