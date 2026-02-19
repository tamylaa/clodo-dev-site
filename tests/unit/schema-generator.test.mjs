import { describe, it, expect } from 'vitest';
import {
  inferSchemaTypes,
  generateSchemaMarkup,
  generateAllSchemas,
  detectPlatform,
  getCMSInstructions
} from '../../src/analysis/schema-generator.mjs';

describe('Schema Generator', () => {

  // ── inferSchemaTypes ───────────────────────────────────────────────

  describe('inferSchemaTypes', () => {
    it('returns Article as default for generic pages', () => {
      const result = inferSchemaTypes({}, '/blog/my-post');
      expect(result.primary).toBe('Article');
    });

    it('detects HowTo from path slug', () => {
      const result = inferSchemaTypes({}, '/blog/how-to-deploy-workers');
      expect(result.primary).toBe('HowTo');
    });

    it('detects HowTo from title', () => {
      const el = { title: 'How to Set Up Edge Caching' };
      const result = inferSchemaTypes(el, '/blog/caching');
      expect(result.primary).toBe('HowTo');
    });

    it('detects FAQPage from question-like H2s', () => {
      const el = {
        h2s: ['What is edge computing?', 'How does it work?', 'Why use edge?']
      };
      const result = inferSchemaTypes(el, '/blog/edge');
      expect(result.primary).toBe('FAQPage');
    });

    it('detects FAQPage from slug containing faq', () => {
      const result = inferSchemaTypes({}, '/faq');
      expect(result.primary).toBe('FAQPage');
    });

    it('detects Review from comparison slug', () => {
      const result = inferSchemaTypes({}, '/blog/cloudflare-vs-fastly');
      expect(result.primary).toBe('Review');
    });

    it('always includes BreadcrumbList in secondary', () => {
      const result = inferSchemaTypes({}, '/blog/post');
      expect(result.secondary).toContain('BreadcrumbList');
    });

    it('does not duplicate primary in secondary', () => {
      const result = inferSchemaTypes({}, '/blog/how-to-guide');
      expect(result.secondary).not.toContain(result.primary);
    });
  });

  // ── generateSchemaMarkup ───────────────────────────────────────────

  describe('generateSchemaMarkup', () => {

    const basePageData = {
      url: 'https://example.com/blog/edge-computing',
      path: '/blog/edge-computing',
      title: 'Edge Computing: Complete Guide for 2026',
      description: 'Learn how edge computing reduces latency and improves performance.',
      h2s: ['What is Edge Computing?', 'How Does It Work?', 'Benefits of Edge', 'Getting Started'],
      wordCount: 1500,
      keywords: [{ query: 'edge computing', impressions: 500, position: 8.2 }]
    };

    it('generates valid Article JSON-LD', () => {
      const result = generateSchemaMarkup('Article', basePageData);
      expect(result).toContain('<script type="application/ld+json">');
      expect(result).toContain('</script>');

      const json = extractJson(result);
      expect(json['@context']).toBe('https://schema.org');
      expect(json['@type']).toBe('Article');
      expect(json.headline).toBe(basePageData.title);
      expect(json.url).toBe(basePageData.url);
      expect(json.wordCount).toBe(1500);
      expect(json.author['@type']).toBe('Organization');
    });

    it('generates valid FAQPage JSON-LD using H2s as questions', () => {
      const result = generateSchemaMarkup('FAQPage', basePageData);
      const json = extractJson(result);

      expect(json['@type']).toBe('FAQPage');
      expect(json.mainEntity).toBeInstanceOf(Array);
      expect(json.mainEntity.length).toBeGreaterThan(0);
      expect(json.mainEntity[0]['@type']).toBe('Question');
      expect(json.mainEntity[0].name).toBeTruthy();
      expect(json.mainEntity[0].acceptedAnswer['@type']).toBe('Answer');
    });

    it('generates valid HowTo JSON-LD using H2s as steps', () => {
      const result = generateSchemaMarkup('HowTo', basePageData);
      const json = extractJson(result);

      expect(json['@type']).toBe('HowTo');
      expect(json.name).toBe(basePageData.title);
      expect(json.step).toBeInstanceOf(Array);
      expect(json.step[0]['@type']).toBe('HowToStep');
      expect(json.step[0].position).toBe(1);
    });

    it('HowTo skips intro/conclusion headings', () => {
      const data = {
        ...basePageData,
        h2s: ['Introduction', 'Step 1: Install', 'Step 2: Configure', 'Conclusion']
      };
      const result = generateSchemaMarkup('HowTo', data);
      const json = extractJson(result);

      const stepNames = json.step.map(s => s.name);
      expect(stepNames).not.toContain('Introduction');
      expect(stepNames).not.toContain('Conclusion');
      expect(stepNames).toContain('Step 1: Install');
    });

    it('generates valid BreadcrumbList from path segments', () => {
      const result = generateSchemaMarkup('BreadcrumbList', basePageData);
      const json = extractJson(result);

      expect(json['@type']).toBe('BreadcrumbList');
      expect(json.itemListElement).toBeInstanceOf(Array);
      expect(json.itemListElement[0].name).toBe('Home');
      expect(json.itemListElement[0].position).toBe(1);
      // /blog/edge-computing → Home, Blog, Edge Computing: Complete Guide...
      expect(json.itemListElement.length).toBe(3);
    });

    it('generates valid Review JSON-LD', () => {
      const result = generateSchemaMarkup('Review', basePageData);
      const json = extractJson(result);

      expect(json['@type']).toBe('Review');
      expect(json.itemReviewed).toBeTruthy();
      expect(json.reviewRating).toBeTruthy();
    });

    it('handles empty page data gracefully', () => {
      const result = generateSchemaMarkup('Article', { url: '', path: '', title: '' });
      expect(result).toContain('<script type="application/ld+json">');
      const json = extractJson(result);
      expect(json['@type']).toBe('Article');
    });

    it('omits description when empty', () => {
      const result = generateSchemaMarkup('Article', { ...basePageData, description: '' });
      const json = extractJson(result);
      expect(json).not.toHaveProperty('description');
    });
  });

  // ── generateAllSchemas ─────────────────────────────────────────────

  describe('generateAllSchemas', () => {
    it('returns primary and BreadcrumbList at minimum', () => {
      const el = { title: 'Test Page', h2s: [], wordCount: 500 };
      const pageData = { url: 'https://example.com/test', path: '/test', title: 'Test Page' };
      const results = generateAllSchemas(el, pageData);

      expect(results.length).toBeGreaterThanOrEqual(2);
      expect(results[0].priority).toBe('required');
      expect(results.find(r => r.type === 'BreadcrumbList')).toBeTruthy();
      expect(results.find(r => r.type === 'BreadcrumbList').priority).toBe('recommended');
    });

    it('includes reason for each schema', () => {
      const results = generateAllSchemas({}, { url: 'https://example.com/test', path: '/test' });
      for (const r of results) {
        expect(r.reason).toBeTruthy();
        expect(r.markup).toContain('<script');
      }
    });

    it('detects FAQ + Article for question-heavy pages', () => {
      const el = {
        h2s: ['What is caching?', 'How does caching work?', 'When should I cache?'],
        title: 'Caching FAQ'
      };
      const results = generateAllSchemas(el, { url: 'https://example.com/faq', path: '/faq', h2s: el.h2s });
      const types = results.map(r => r.type);
      expect(types).toContain('FAQPage');
    });
  });
});

// ── Test Helper ──────────────────────────────────────────────────────

function extractJson(scriptTag) {
  const match = scriptTag.match(/<script[^>]*>([\s\S]*?)<\/script>/);
  return JSON.parse(match[1]);
}

// ── CMS Detection ───────────────────────────────────────────────────

describe('detectPlatform', () => {
  it('detects WordPress from generator meta', () => {
    expect(detectPlatform({ metaGenerator: 'WordPress 6.4' })).toBe('wordpress');
  });

  it('detects WordPress from wp-content in HTML', () => {
    expect(detectPlatform({ _rawHtmlSignals: 'wp-content' })).toBe('wordpress');
  });

  it('detects Shopify from signal', () => {
    expect(detectPlatform({ _rawHtmlSignals: 'cdn.shopify.com' })).toBe('shopify');
  });

  it('detects Webflow', () => {
    expect(detectPlatform({ _rawHtmlSignals: 'webflow' })).toBe('webflow');
  });

  it('detects Wix from generator', () => {
    expect(detectPlatform({ metaGenerator: 'Wix.com Website Builder' })).toBe('wix');
  });

  it('detects Squarespace', () => {
    expect(detectPlatform({ _rawHtmlSignals: 'squarespace' })).toBe('squarespace');
  });

  it('detects Astro', () => {
    expect(detectPlatform({ _rawHtmlSignals: 'astro-island' })).toBe('astro');
  });

  it('detects Next.js', () => {
    expect(detectPlatform({ _rawHtmlSignals: '__next' })).toBe('next');
  });

  it('detects Gatsby', () => {
    expect(detectPlatform({ _rawHtmlSignals: '___gatsby' })).toBe('gatsby');
  });

  it('returns custom for unknown platforms', () => {
    expect(detectPlatform({})).toBe('custom');
    expect(detectPlatform({ metaGenerator: '', _rawHtmlSignals: '' })).toBe('custom');
  });
});

// ── CMS Instructions ────────────────────────────────────────────────

describe('getCMSInstructions', () => {
  it('returns WordPress-specific steps', () => {
    const steps = getCMSInstructions('wordpress', 'Article');
    expect(steps.length).toBeGreaterThanOrEqual(3);
    expect(steps.some(s => s.includes('Yoast') || s.includes('Rank Math'))).toBe(true);
    expect(steps.some(s => s.includes('rich-results'))).toBe(true);
  });

  it('returns Shopify-specific steps', () => {
    const steps = getCMSInstructions('shopify', 'Product');
    expect(steps.length).toBeGreaterThanOrEqual(3);
    expect(steps.some(s => s.includes('theme.liquid'))).toBe(true);
  });

  it('returns Webflow-specific steps', () => {
    const steps = getCMSInstructions('webflow', 'FAQPage');
    expect(steps.some(s => s.includes('Designer'))).toBe(true);
  });

  it('returns Wix-specific steps', () => {
    const steps = getCMSInstructions('wix', 'Article');
    expect(steps.some(s => s.includes('SEO Tools') || s.includes('Wix Editor'))).toBe(true);
  });

  it('returns Squarespace-specific steps', () => {
    const steps = getCMSInstructions('squarespace', 'Article');
    expect(steps.some(s => s.includes('Code Injection'))).toBe(true);
  });

  it('returns Astro-specific steps', () => {
    const steps = getCMSInstructions('astro', 'Article');
    expect(steps.some(s => s.includes('astro') || s.includes('SchemaMarkup'))).toBe(true);
  });

  it('returns Next.js-specific steps', () => {
    const steps = getCMSInstructions('next', 'Article');
    expect(steps.some(s => s.includes('Head') || s.includes('metadata'))).toBe(true);
  });

  it('returns Gatsby-specific steps', () => {
    const steps = getCMSInstructions('gatsby', 'Article');
    expect(steps.some(s => s.includes('Helmet') || s.includes('gatsby'))).toBe(true);
  });

  it('returns generic steps for custom/unknown platforms', () => {
    const steps = getCMSInstructions('custom', 'Article');
    expect(steps.some(s => s.includes('<head>'))).toBe(true);
    expect(steps.some(s => s.includes('rich-results'))).toBe(true);
  });
});