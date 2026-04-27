import { describe, it, expect } from 'vitest';
import { serveLoadingPage } from '../../src/render/shared/loading-entry.mjs';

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

    it('surfaces the normal GSC reporting delay during onboarding', async () => {
      const resp = serveLoadingPage(workerUrl, siteDomain, siteUrl);
      const html = await resp.text();
      expect(html).toContain('Google Search Console normally reports with a 2–3 day delay');
      expect(html).toContain('brand-new changes may take a couple of days to appear');
    });

    it('includes polling script targeting cockpit-data API', async () => {
      const resp = serveLoadingPage(workerUrl, siteDomain, siteUrl);
      const html = await resp.text();
      expect(html).toContain('/api/my/cockpit-data?site=');
      expect(html).toContain('checkData');
    });

    it('redirects to clean /my URL without _loading query residue', async () => {
      const resp = serveLoadingPage(workerUrl, siteDomain, siteUrl);
      const html = await resp.text();
      expect(html).toContain("window.location.href = 'https://visibility.clodo.dev/my' + (siteParam ? '?site=' + siteParam : '')");
      expect(html).not.toContain('_loading=1');
    });

    it('shows actionable recovery actions on error', async () => {
      const resp = serveLoadingPage(workerUrl, siteDomain, siteUrl);
      const html = await resp.text();
      expect(html).toContain('Reconnect Google');
      expect(html).toContain('Open dashboard');
      expect(html).toContain('You will not lose your setup progress.');
      expect(html).toContain('/api/oauth/google/initiate?provider=gsc');
    });

    it('includes explicit timeout, auth, and server failure branches', async () => {
      const resp = serveLoadingPage(workerUrl, siteDomain, siteUrl);
      const html = await resp.text();
      expect(html).toContain("showLoadingError('timeout')");
      expect(html).toContain("showLoadingError('auth')");
      expect(html).toContain("showLoadingError('server')");
      expect(html).toContain('Your Google connection needs attention');
      expect(html).toContain('We hit a temporary setup issue');
      expect(html).toContain('Setup needs one more step');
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

    it('preserves the selected site in reconnect and dashboard recovery links', async () => {
      const resp = serveLoadingPage(workerUrl, siteDomain, siteUrl);
      const html = await resp.text();
      expect(html).toContain('href="https://visibility.clodo.dev/my?site=sc-domain%3Aclodo.dev"');
      expect(html).toContain('returnUrl=%2Fmy%3Fsite%3Dsc-domain%253Aclodo.dev');
    });
  });
});
