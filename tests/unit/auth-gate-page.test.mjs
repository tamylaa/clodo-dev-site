import { describe, it, expect } from 'vitest';
import { serveAuthGatePage } from '../../src/workers/auth-gate-page.mjs';

// ── Helpers ──────────────────────────────────────────────────────────────

function makeRequest(path = '/my') {
  return new Request(`https://visibility.clodo.dev${path}`);
}

// ── Tests ────────────────────────────────────────────────────────────────

describe('auth-gate-page.mjs', () => {

  describe('serveAuthGatePage() — default (no remember cookie)', () => {
    it('returns a 200 HTML response', () => {
      const resp = serveAuthGatePage(makeRequest());
      expect(resp.status).toBe(200);
      expect(resp.headers.get('Content-Type')).toContain('text/html');
    });

    it('contains OAuth connect button', async () => {
      const html = await serveAuthGatePage(makeRequest()).text();
      expect(html).toContain('Google Search Console');
    });

    it('shows error message when provided', async () => {
      const resp = serveAuthGatePage(makeRequest(), {
        errorMessage: 'Your session expired'
      });
      const html = await resp.text();
      expect(html).toContain('Your session expired');
      expect(html).toContain('error-msg');
    });

    it('shows reconnect button when reconnectUrl provided with error', async () => {
      const html = await serveAuthGatePage(makeRequest(), {
        errorMessage: 'Expired',
        reconnectUrl: '/api/oauth/google/initiate?provider=gsc'
      }).text();
      expect(html).toContain('Reconnect Google Account');
      expect(html).toContain('/api/oauth/google/initiate');
    });
  });

  describe('serveAuthGatePage() — returning user (with rememberedEmail)', () => {
    it('shows welcome-back page instead of marketing page', async () => {
      const resp = serveAuthGatePage(makeRequest(), {
        rememberedEmail: 'jane@gmail.com'
      });
      const html = await resp.text();
      expect(html).toContain('Welcome back');
      // Should NOT contain the full marketing page sign-up pitch
      // Should show masked email
      expect(html).toContain('j***@gmail.com');
    });

    it('includes quick-login form posting to /my/quick-login', async () => {
      const html = await serveAuthGatePage(makeRequest(), {
        rememberedEmail: 'user@site.com'
      }).text();
      expect(html).toContain('/my/quick-login');
    });

    it('includes "Not you?" link to /my/forget', async () => {
      const html = await serveAuthGatePage(makeRequest(), {
        rememberedEmail: 'user@site.com'
      }).text();
      expect(html).toContain('/my/forget');
    });

    it('falls back to full auth gate when error + rememberedEmail both set', async () => {
      const resp = serveAuthGatePage(makeRequest(), {
        rememberedEmail: 'user@x.com',
        errorMessage: 'Tokens expired'
      });
      const html = await resp.text();
      // Error takes precedence — show full auth gate with error, not welcome back
      expect(html).toContain('Tokens expired');
      expect(html).not.toContain('Welcome back');
    });
  });

  describe('maskEmail (tested via welcome-back page)', () => {
    const cases = [
      { email: 'jane@gmail.com', expected: 'j***@gmail.com' },
      { email: 'ab@short.io', expected: 'a***@short.io' },
      { email: 'x@tiny.dev', expected: 'x***@tiny.dev' },
      { email: 'longname@example.com', expected: 'l***@example.com' },
    ];

    for (const { email, expected } of cases) {
      it(`masks "${email}" as "${expected}"`, async () => {
        const html = await serveAuthGatePage(makeRequest(), {
          rememberedEmail: email
        }).text();
        expect(html).toContain(expected);
      });
    }
  });
});
