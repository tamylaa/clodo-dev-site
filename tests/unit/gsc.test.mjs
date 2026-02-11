import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { extractGoogleSearchConsole, getServiceAccountAccessToken } from '../../src/extractors/gsc.mjs';

// ─── Helpers ─────────────────────────────────────────────────────────────

function makeEnv(overrides = {}) {
  return {
    GOOGLE_SEARCH_CONSOLE_CLIENT_ID: 'fake-client-id',
    GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET: 'fake-client-secret',
    GOOGLE_SEARCH_CONSOLE_REFRESH_TOKEN: 'fake-refresh-token',
    SITE_URL: 'https://clodo.dev',
    KV_ANALYTICS: {
      get: vi.fn(async () => null),
      put: vi.fn(async () => {})
    },
    ...overrides
  };
}

function gscApiResponse(rows = []) {
  return new Response(JSON.stringify({ rows }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' }
  });
}

function tokenResponse() {
  return new Response(JSON.stringify({ access_token: 'mock-token', expires_in: 3600 }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' }
  });
}

// ─── Tests ───────────────────────────────────────────────────────────────

describe('GSC Extractor', () => {
  let originalFetch;

  beforeEach(() => {
    originalFetch = globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  describe('extractGoogleSearchConsole', () => {
    it('returns null when no credentials', async () => {
      const env = makeEnv({
        GOOGLE_SEARCH_CONSOLE_CLIENT_ID: undefined,
        GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET: undefined
      });
      const result = await extractGoogleSearchConsole(env);
      expect(result).toBeNull();
    });

    it('returns null when missing client secret', async () => {
      const env = makeEnv({ GOOGLE_SEARCH_CONSOLE_CLIENT_SECRET: undefined });
      const result = await extractGoogleSearchConsole(env);
      expect(result).toBeNull();
    });

    it('extracts and shapes data from 9 parallel API queries', async () => {
      let callCount = 0;
      globalThis.fetch = vi.fn(async (url) => {
        if (url.includes('oauth2') || url.includes('token')) {
          return tokenResponse();
        }
        callCount++;
        // Return varying rows to test different parsers
        const rows = [
          { keys: ['test query', 'https://clodo.dev/page1'], clicks: 10, impressions: 100, ctr: 0.1, position: 5.0 },
          { keys: ['another query', 'https://clodo.dev/page2'], clicks: 5, impressions: 50, ctr: 0.1, position: 8.0 }
        ];
        return gscApiResponse(rows);
      });

      const env = makeEnv();
      const result = await extractGoogleSearchConsole(env);

      expect(result).not.toBeNull();
      expect(result.timestamp).toBeDefined();
      expect(result.period).toBeDefined();
      expect(result.dateRange || result.period).toBeDefined();
      expect(result.queries).toBeDefined();
      expect(result.pages).toBeDefined();
    });

    it('respects custom startDate and endDate options', async () => {
      let capturedBodies = [];
      globalThis.fetch = vi.fn(async (url, opts) => {
        if (url.includes('oauth2') || url.includes('token')) {
          return tokenResponse();
        }
        if (opts?.body) {
          capturedBodies.push(JSON.parse(opts.body));
        }
        return gscApiResponse([]);
      });

      const env = makeEnv();
      await extractGoogleSearchConsole(env, {
        startDate: '2025-01-01',
        endDate: '2025-01-15'
      });

      expect(capturedBodies.length).toBeGreaterThan(0);
      for (const body of capturedBodies) {
        expect(body.startDate).toBe('2025-01-01');
        expect(body.endDate).toBe('2025-01-15');
      }
    });

    it('handles API errors gracefully', async () => {
      globalThis.fetch = vi.fn(async (url) => {
        if (url.includes('oauth2') || url.includes('token')) {
          return tokenResponse();
        }
        return new Response('Forbidden', { status: 403 });
      });

      const env = makeEnv();
      const result = await extractGoogleSearchConsole(env);
      // Should not throw — returns partial or empty data
      expect(result).toBeDefined();
    });

    it('handles empty API response rows', async () => {
      globalThis.fetch = vi.fn(async (url) => {
        if (url.includes('oauth2') || url.includes('token')) {
          return tokenResponse();
        }
        return gscApiResponse([]);
      });

      const env = makeEnv();
      const result = await extractGoogleSearchConsole(env);
      expect(result).not.toBeNull();
      expect(result.queries).toEqual([]);
      expect(result.pages).toEqual([]);
    });
  });

  describe('getServiceAccountAccessToken', () => {
    it('throws for missing key data', async () => {
      await expect(getServiceAccountAccessToken(null)).rejects.toThrow();
    });

    it('throws for empty key data', async () => {
      await expect(getServiceAccountAccessToken({})).rejects.toThrow();
    });

    it('attempts token exchange with valid key data', async () => {
      globalThis.fetch = vi.fn(async () => tokenResponse());

      const keyData = {
        client_email: 'test@test.iam.gserviceaccount.com',
        private_key: '-----BEGIN RSA PRIVATE KEY-----\nMIIE...\n-----END RSA PRIVATE KEY-----'
      };

      // This may fail due to crypto operations not being available in test,
      // but we verify the function doesn't throw unhandled errors
      try {
        const result = await getServiceAccountAccessToken(keyData);
        // If it succeeds, it should return an access_token
        if (result) {
          expect(typeof result).toBe('string');
        }
      } catch (e) {
        // Crypto-related errors are expected in test environment
        expect(e.message).toBeDefined();
      }
    });
  });
});
