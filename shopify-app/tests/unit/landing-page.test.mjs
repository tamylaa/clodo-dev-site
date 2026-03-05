/**
 * Tests for the public landing page renderer.
 */
import { describe, it, expect } from 'vitest';
import { renderLandingPage } from '../../src/frontend/landing-page.mjs';

describe('Landing Page', () => {
  const html = renderLandingPage('https://shopify-seo.clodo.dev');

  it('returns valid HTML document', () => {
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('</html>');
  });

  it('includes SEO meta tags', () => {
    expect(html).toContain('<meta name="description"');
    expect(html).toContain('<meta name="keywords"');
    expect(html).toContain('<link rel="canonical"');
    expect(html).toContain('og:title');
    expect(html).toContain('twitter:card');
  });

  it('includes hero with value proposition', () => {
    expect(html).toContain('how to <em>get more</em> from Google');
    expect(html).toContain('53%');
  });

  it('includes install CTA links', () => {
    expect(html).toContain('https://apps.shopify.com/shopifi-seo');
    expect(html).toContain('Install from Shopify App Store');
    expect(html).toContain('5-day');
    expect(html).toContain('free trial');
  });

  it('includes all three pricing cards', () => {
    expect(html).toContain('Starter');
    expect(html).toContain('Growth');
    expect(html).toContain('Pro');
    expect(html).toContain('$29');
    expect(html).toContain('$79');
    expect(html).toContain('$149');
    expect(html).toContain('Most Popular');
  });

  it('includes roadmap section', () => {
    expect(html).toContain('Weekly SEO Digest Email');
    expect(html).toContain('Your Store vs AI');
    expect(html).toContain('Auto-Apply SEO Fixes');
    expect(html).toContain('Revenue Attribution');
    expect(html).toContain('Coming Soon');
    expect(html).toContain('Planned');
  });

  it('includes feature blocks', () => {
    expect(html).toContain('SEO Health Score');
    expect(html).toContain('Live Page Crawl');
    expect(html).toContain('AI SEO Assistant');
    expect(html).toContain('Content Rewrites');
    expect(html).toContain('Core Web Vitals');
    expect(html).toContain('Schema Generator');
    expect(html).toContain('Improvement Records');
  });

  it('includes FAQ section', () => {
    expect(html).toContain('Frequently asked questions');
    expect(html).toContain('Shopify Analytics');
    expect(html).toContain('Booster SEO');
  });

  it('includes footer with legal links', () => {
    expect(html).toContain('/privacy');
    expect(html).toContain('/terms');
  });

  it('includes money-back guarantee messaging', () => {
    expect(html).toContain('money-back guarantee');
    expect(html).toContain('No credit card');
  });

  it('includes comparison section', () => {
    expect(html).toContain('30+');
    expect(html).toContain('60s');
  });
});
