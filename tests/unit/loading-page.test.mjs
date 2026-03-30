import { describe, it, expect } from 'vitest';
import { serveLoadingPage } from '../../src/workers/loading-page.mjs';

describe('loading-page.mjs', () => {

  describe('serveLoadingPage()', () => {
    const workerUrl = 'https://visibility.clodo.dev';
    const siteDomain = 'clodo.dev';
    const siteUrl = 'sc-domain:clodo.dev';

    it('returns a 200 HTML response', () => {
      const resp = serveLoadingPage(workerUrl, siteDomain, siteUrl);
      expect(resp.status).toBe(200);
      expect(resp.headers.get('Content-Type')).toBe('text/html');
    });

    it('sets no-cache headers', () => {
      const resp = serveLoadingPage(workerUrl, siteDomain, siteUrl);
      expect(resp.headers.get('Cache-Control')).toContain('no-store');
    });

    it('contains the site domain in the HTML', async () => {
      const resp = serveLoadingPage(workerUrl, siteDomain, siteUrl);
      const html = await resp.text();
      expect(html).toContain('clodo.dev');
    });

    it('contains progress step elements', async () => {
      const resp = serveLoadingPage(workerUrl, siteDomain, siteUrl);
      const html = await resp.text();
      expect(html).toContain('step-1');
      expect(html).toContain('step-2');
      expect(html).toContain('step-3');
      expect(html).toContain('step-4');
      expect(html).toContain('Connecting to Google Search Console');
      expect(html).toContain('Fetching search analytics');
    });

    it('includes polling script targeting cockpit-data API', async () => {
      const resp = serveLoadingPage(workerUrl, siteDomain, siteUrl);
      const html = await resp.text();
      expect(html).toContain('/api/my/cockpit-data?site=');
      expect(html).toContain('checkData');
    });

    it('includes _loading=1 in redirect URL to avoid re-showing interstitial', async () => {
      const resp = serveLoadingPage(workerUrl, siteDomain, siteUrl);
      const html = await resp.text();
      expect(html).toContain('_loading=1');
    });

    it('shows fallback reconnect guidance on error', async () => {
      const resp = serveLoadingPage(workerUrl, siteDomain, siteUrl);
      const html = await resp.text();
      expect(html).toContain('Something went wrong');
      expect(html).toContain('Reconnect account');
      expect(html).toContain('/api/oauth/google/initiate?provider=gsc');
    });

    it('escapes HTML entities in domain name for XSS prevention', async () => {
      const evilDomain = '<script>alert("xss")</script>';
      const resp = serveLoadingPage(workerUrl, evilDomain, siteUrl);
      const html = await resp.text();
      expect(html).not.toContain('<script>alert');
      expect(html).toContain('&lt;script&gt;');
    });

    it('URL-encodes the siteUrl parameter for fetch calls', async () => {
      const spacedUrl = 'https://my site.com/';
      const resp = serveLoadingPage(workerUrl, 'my site.com', spacedUrl);
      const html = await resp.text();
      expect(html).toContain(encodeURIComponent(spacedUrl));
    });
  });
});
