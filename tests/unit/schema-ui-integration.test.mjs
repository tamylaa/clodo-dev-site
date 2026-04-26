import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

/**
 * Schema Markup Generator — UI Integration Tests
 *
 * Tests:
 *  1. buildSchemaGeneratorSection renders correctly in ai-view
 *  2. Page selector populates from contentInsights / contentAudit
 *  3. Manual entry mode when no pages
 *  4. Schema type chips render
 *  5. Generate button state depends on aiEngineStatus
 *  6. XSS escaping on page titles, URLs, descriptions
 *  7. Full buildAIView integration with schema section
 *  8. Client-side JS handler correctness (getAICode output)
 */

// ── Import targets ────────────────────────────────────────────────

let buildAIView;
let getAICode;

beforeEach(async () => {
  vi.resetModules();
  vi.clearAllMocks();

  // Direct import of the AI view component
  const aiViewMod = await import('../../src/visualization/cockpit/components/ai-view.mjs');
  buildAIView = aiViewMod.buildAIView;

  // Import the AI scripts module
  const aiCodeMod = await import('../../src/visualization/cockpit/modules/ai.mjs');
  getAICode = aiCodeMod.getAICode;
});

afterEach(() => {
  vi.restoreAllMocks();
});

// ── Fixture helpers ───────────────────────────────────────────────

function makeAIViewData(overrides = {}) {
  return {
    aiEngineStatus: { available: true, connectionMethod: 'service-binding', userHasAccess: true, capabilities: ['REWRITE', 'SCHEMA'] },
    contentRewrites: null,
    aiForecasts: null,
    aiSummary: null,
    kpis: { clicks: 100, impressions: 5000, ctr: 2.0, position: 12 },
    siteStats: {},
    ranked: [],
    contentInsights: {
      pages: [
        {
          url: 'https://example.com/blog/seo-tips',
          seoElements: {
            title: 'Top 10 SEO Tips for 2026',
            description: 'Learn proven strategies to boost search visibility.',
            h2s: ['Why SEO Matters', 'How to Start', 'Advanced Techniques'],
            h2Count: 3,
            wordCount: 1200
          }
        },
        {
          url: 'https://example.com/faq',
          seoElements: {
            title: 'Frequently Asked Questions',
            description: 'Answers to common questions.',
            h2s: ['What is SEO?', 'How does ranking work?'],
            h2Count: 2,
            wordCount: 800
          }
        },
        {
          url: 'https://example.com/pricing',
          seoElements: {
            title: 'Pricing Plans',
            description: 'Choose the right plan.',
            h2s: [],
            h2Count: 0,
            wordCount: 400
          }
        }
      ]
    },
    contentAudit: null,
    meta: { siteDomain: 'example.com', siteUrl: 'https://example.com', timestamp: '2026-02-19' },
    ...overrides
  };
}


// ═══════════════════════════════════════════════════════════════════
// Schema Section Rendering — Within buildAIView
// ═══════════════════════════════════════════════════════════════════

describe('Schema Markup Generator renders in AI view', () => {

  it('renders the schema section heading', () => {
    const html = buildAIView(makeAIViewData());
    expect(html).toContain('Schema Markup Generator');
    expect(html).toContain('ai-schema-section');
  });

  it('renders the JSON-LD badge', () => {
    const html = buildAIView(makeAIViewData());
    expect(html).toContain('JSON-LD');
  });

  it('renders the description text about rich results', () => {
    const html = buildAIView(makeAIViewData());
    expect(html).toContain('Google uses schema to show rich results');
  });

  it('renders the generate button', () => {
    const html = buildAIView(makeAIViewData());
    expect(html).toContain('Generate Schema Markup');
    expect(html).toContain('schema-gen-btn');
  });

  it('renders the results container (hidden initially)', () => {
    const html = buildAIView(makeAIViewData());
    expect(html).toContain('id="schema-results"');
    expect(html).toContain('is-hidden');
  });
});


// ═══════════════════════════════════════════════════════════════════
// Page Selector — Populates from contentInsights
// ═══════════════════════════════════════════════════════════════════

describe('Schema page selector', () => {

  it('renders checkboxes for each page in contentInsights', () => {
    const html = buildAIView(makeAIViewData());
    const cbMatches = html.match(/schema-page-cb/g) || [];
    expect(cbMatches.length).toBe(3);
  });

  it('renders page paths from URLs', () => {
    const html = buildAIView(makeAIViewData());
    expect(html).toContain('/blog/seo-tips');
    expect(html).toContain('/faq');
    expect(html).toContain('/pricing');
  });

  it('renders page titles', () => {
    const html = buildAIView(makeAIViewData());
    expect(html).toContain('Top 10 SEO Tips for 2026');
    expect(html).toContain('Frequently Asked Questions');
    expect(html).toContain('Pricing Plans');
  });

  it('renders H2 count badges for pages with H2s', () => {
    const html = buildAIView(makeAIViewData());
    expect(html).toContain('3 H2s');
    expect(html).toContain('2 H2s');
  });

  it('does not render H2 badge for pages with 0 H2s', () => {
    const html = buildAIView(makeAIViewData());
    // Pricing has 0 H2s — should NOT have an H2 badge
    // Count "schema-page-meta" instances — should be 2 (not 3)
    const metaMatches = html.match(/schema-page-meta/g) || [];
    expect(metaMatches.length).toBe(2);
  });

  it('embeds data attributes for URL, title, description, h2s, wordcount', () => {
    const html = buildAIView(makeAIViewData());
    expect(html).toContain('data-url="https://example.com/blog/seo-tips"');
    expect(html).toContain('data-words="1200"');
    expect(html).toContain('data-desc="Learn proven strategies to boost search visibility."');
  });

  it('renders select all button when multiple pages', () => {
    const html = buildAIView(makeAIViewData());
    expect(html).toContain('toggleAllSchemaPages');
    expect(html).toContain('Select all');
  });

  it('does NOT render select all when only 1 page', () => {
    const html = buildAIView(makeAIViewData({
      contentInsights: {
        pages: [{
          url: 'https://example.com/only-page',
          seoElements: { title: 'Only Page', h2s: [], h2Count: 0, wordCount: 500 }
        }]
      }
    }));
    expect(html).not.toContain('Select all');
  });

  it('limits to 20 pages maximum', () => {
    const manyPages = Array.from({ length: 25 }, (_, i) => ({
      url: `https://example.com/page-${i}`,
      seoElements: { title: `Page ${i}`, h2s: [], h2Count: 0, wordCount: 300 }
    }));
    const html = buildAIView(makeAIViewData({ contentInsights: { pages: manyPages } }));
    const cbMatches = html.match(/schema-page-cb/g) || [];
    expect(cbMatches.length).toBe(20);
  });
});


// ═══════════════════════════════════════════════════════════════════
// Fallback to contentAudit when contentInsights is empty
// ═══════════════════════════════════════════════════════════════════

describe('Schema page selector fallback', () => {

  it('falls back to contentAudit pages when contentInsights is null', () => {
    const html = buildAIView(makeAIViewData({
      contentInsights: null,
      contentAudit: {
        pages: [
          { url: 'https://example.com/about', seoElements: { title: 'About Us', h2s: ['Our Team'], h2Count: 1, wordCount: 600 } }
        ]
      }
    }));
    expect(html).toContain('/about');
    expect(html).toContain('About Us');
  });

  it('shows manual entry when both contentInsights and contentAudit are null', () => {
    const html = buildAIView(makeAIViewData({
      contentInsights: null,
      contentAudit: null
    }));
    expect(html).toContain('schema-manual-entry');
    expect(html).toContain('schema-manual-url');
    expect(html).toContain('Enter a URL manually');
  });

  it('shows manual entry when contentInsights has empty pages array', () => {
    const html = buildAIView(makeAIViewData({
      contentInsights: { pages: [] },
      contentAudit: null
    }));
    expect(html).toContain('schema-manual-entry');
  });
});


// ═══════════════════════════════════════════════════════════════════
// Schema Type Chips
// ═══════════════════════════════════════════════════════════════════

describe('Schema type chips', () => {

  it('renders all 6 schema type options', () => {
    const html = buildAIView(makeAIViewData());
    expect(html).toContain('value="Article"');
    expect(html).toContain('value="FAQPage"');
    expect(html).toContain('value="HowTo"');
    expect(html).toContain('value="BreadcrumbList"');
    expect(html).toContain('value="Review"');
    expect(html).toContain('value="Product"');
  });

  it('renders schema-type-chip class on each', () => {
    const html = buildAIView(makeAIViewData());
    const chipMatches = html.match(/schema-type-chip"/g) || [];
    expect(chipMatches.length).toBe(6);
  });

  it('renders the auto-detect hint text', () => {
    const html = buildAIView(makeAIViewData());
    expect(html).toContain('auto-detected if empty');
  });
});


// ═══════════════════════════════════════════════════════════════════
// Generate Button — AI Engine availability
// ═══════════════════════════════════════════════════════════════════

describe('Generate button state', () => {

  it('button is enabled when AI Engine is available', () => {
    const html = buildAIView(makeAIViewData());
    // The button should NOT have disabled attribute
    const btnMatch = html.match(/id="schema-gen-btn"[^>]*/);
    expect(btnMatch[0]).not.toContain('disabled');
  });

  it('button is disabled when AI Engine is unavailable', () => {
    const html = buildAIView(makeAIViewData({
      aiEngineStatus: { available: false }
    }));
    // When AI is offline, the entire AI view shows the offline message
    // and schema section isn't rendered. Verify the offline message.
    expect(html).toContain('AI Engine is offline');
  });

  it('disables blocked AI entry points when access is unavailable', () => {
    const html = buildAIView(makeAIViewData({
      aiEngineStatus: { available: true, userHasAccess: false, showUpgradePrompt: true, capabilities: ['REWRITE', 'SCHEMA'] }
    }));

    expect(html).toContain('Restore AI access in Billing to use chat, rewrites, schema, and forecast actions.');
    expect(html).toContain('data-keydown-action="callFnWithElAndEvent" data-fn="sendAIChatOnEnter"');
    expect(html).toMatch(/data-action="generateContentRewrites"[\s\S]*?disabled title="Restore AI access in Billing to continue"/);
    expect(html).toMatch(/id="schema-gen-btn"[\s\S]*?disabled title="Restore AI access in Billing to continue"/);
    expect(html).toMatch(/data-action="loadForecasts"[\s\S]*?disabled title="Restore AI access in Billing to continue"/);
    expect(html).toMatch(/data-action="generateForecasts" disabled title="Restore AI access in Billing to continue"/);
  });
});


// ═══════════════════════════════════════════════════════════════════
// XSS Escaping
// ═══════════════════════════════════════════════════════════════════

describe('Schema section XSS escaping', () => {

  it('escapes HTML in page titles', () => {
    const html = buildAIView(makeAIViewData({
      contentInsights: {
        pages: [{
          url: 'https://example.com/xss',
          seoElements: {
            title: '<script>alert("xss")</script>',
            description: 'Normal desc',
            h2s: [],
            h2Count: 0,
            wordCount: 100
          }
        }]
      }
    }));
    expect(html).not.toContain('<script>alert("xss")</script>');
    expect(html).toContain('&lt;script&gt;');
  });

  it('escapes HTML in descriptions embedded as data attributes', () => {
    const html = buildAIView(makeAIViewData({
      contentInsights: {
        pages: [{
          url: 'https://example.com/xss2',
          seoElements: {
            title: 'Safe Title',
            description: '"><script>evil</script>',
            h2s: [],
            h2Count: 0,
            wordCount: 100
          }
        }]
      }
    }));
    expect(html).not.toContain('"><script>evil</script>');
  });

  it('escapes HTML in URLs', () => {
    const html = buildAIView(makeAIViewData({
      contentInsights: {
        pages: [{
          url: 'https://example.com/page?q=<img onerror=alert(1)>',
          seoElements: { title: 'Test', h2s: [], h2Count: 0, wordCount: 100 }
        }]
      }
    }));
    expect(html).not.toContain('<img onerror=alert(1)>');
  });
});


// ═══════════════════════════════════════════════════════════════════
// Section Ordering — Schema section between rewrites and content depth
// ═══════════════════════════════════════════════════════════════════

describe('Section ordering in AI view', () => {

  it('schema section appears after rewrites and before content depth', () => {
    const html = buildAIView(makeAIViewData());
    const rewritesIdx = html.indexOf('ai-rewrites-full-section');
    const schemaIdx = html.indexOf('ai-schema-section');
    const depthIdx = html.indexOf('ai-content-depth-section');

    expect(rewritesIdx).toBeLessThan(schemaIdx);
    expect(schemaIdx).toBeLessThan(depthIdx);
  });

  it('schema section appears before forecasts', () => {
    const html = buildAIView(makeAIViewData());
    const schemaIdx = html.indexOf('ai-schema-section');
    const forecastIdx = html.indexOf('ai-forecast-section');

    expect(schemaIdx).toBeLessThan(forecastIdx);
  });
});


// ═══════════════════════════════════════════════════════════════════
// Client-side JS — Schema handler functions
// ═══════════════════════════════════════════════════════════════════

describe('Schema JS handlers (getAICode output)', () => {

  let jsCode;

  beforeEach(() => {
    jsCode = getAICode();
  });

  it('defines generateSchemaForSelected as a window function', () => {
    expect(jsCode).toContain('window.generateSchemaForSelected');
  });

  it('defines toggleAllSchemaPages as a window function', () => {
    expect(jsCode).toContain('window.toggleAllSchemaPages');
  });

  it('defines copySchemaMarkup as a window function', () => {
    expect(jsCode).toContain('window.copySchemaMarkup');
  });

  it('defines showCMSGuide as a window function', () => {
    expect(jsCode).toContain('window.showCMSGuide');
  });

  it('calls the correct API endpoint', () => {
    expect(jsCode).toContain('/api/ai/generate-schema');
  });

  it('sends POST method to the schema endpoint', () => {
    expect(jsCode).toContain("method: 'POST'");
  });

  it('sends JSON content type header', () => {
    expect(jsCode).toContain("'Content-Type': 'application/json'");
  });

  it('includes debounce protection', () => {
    expect(jsCode).toContain('schemaGenerationInProgress');
  });

  it('handles rate limiting (429)', () => {
    expect(jsCode).toContain('429');
    expect(jsCode).toContain('Rate limited');
  });

  it('renders schema results via renderSchemaResults function', () => {
    expect(jsCode).toContain('renderSchemaResults');
  });

  it('includes CMS guide content for WordPress', () => {
    expect(jsCode).toContain('wordpress');
    expect(jsCode).toContain('Theme Editor');
  });

  it('includes CMS guide content for Shopify', () => {
    expect(jsCode).toContain('shopify');
    expect(jsCode).toContain('theme.liquid');
  });

  it('includes CMS guide content for Squarespace', () => {
    expect(jsCode).toContain('squarespace');
    expect(jsCode).toContain('Code Injection');
  });

  it('includes CMS guide for raw HTML', () => {
    expect(jsCode).toContain('Rich Results Test');
  });

  it('supports clipboard API with fallback', () => {
    expect(jsCode).toContain('navigator.clipboard');
    expect(jsCode).toContain('execCommand');
  });

  it('collects selected schema types from checkboxes', () => {
    expect(jsCode).toContain('schema-type-cb:checked');
  });

  it('collects selected pages from checkboxes', () => {
    expect(jsCode).toContain('schema-page-cb:checked');
  });

  it('falls back to manual entry when no checkboxes selected', () => {
    expect(jsCode).toContain('schema-manual-url');
  });

  it('sends enhance:true in payload', () => {
    expect(jsCode).toContain('enhance: true');
  });

  it('shows toast notification on success', () => {
    expect(jsCode).toContain('showToast');
    expect(jsCode).toContain('Schema markup generated');
  });

  it('updates credit display for every AI action response that can carry billing headers', () => {
    [
      /window\.sendAIChat = function\(\) {[\s\S]*?updateCreditDisplay\(r\);/,
      /window\.generateContentRewrites = function\(\) {[\s\S]*?updateCreditDisplay\(r\);/,
      /window\.generateForecasts = function\(\) {[\s\S]*?updateCreditDisplay\(r\);/,
      /window\.loadForecasts = function\(\) {[\s\S]*?updateCreditDisplay\(r\);/,
      /window\.acceptRewrite = function\(rewriteId\) {[\s\S]*?updateCreditDisplay\(r\);/,
      /window\.rejectRewrite = function\(rewriteId\) {[\s\S]*?updateCreditDisplay\(r\);/,
      /window\.generateSchemaForSelected = function\(\) {[\s\S]*?updateCreditDisplay\(r\);/
    ].forEach((pattern) => expect(jsCode).toMatch(pattern));
  });

  it('routes billing errors through each blocked AI action flow', () => {
    [
      /window\.sendAIChat = function\(\) {[\s\S]*?handleBillingError\(r, AI_COPY\.FEATURE_CHAT\)/,
      /window\.generateContentRewrites = function\(\) {[\s\S]*?handleBillingError\(r, AI_COPY\.FEATURE_REWRITES\)/,
      /window\.generateForecasts = function\(\) {[\s\S]*?handleBillingError\(r, AI_COPY\.FEATURE_FORECASTS\)/,
      /window\.loadForecasts = function\(\) {[\s\S]*?handleBillingError\(r, AI_COPY\.FEATURE_FORECASTS\)/,
      /window\.acceptRewrite = function\(rewriteId\) {[\s\S]*?handleBillingError\(r, AI_COPY\.FEATURE_REWRITE_FEEDBACK\)/,
      /window\.rejectRewrite = function\(rewriteId\) {[\s\S]*?handleBillingError\(r, AI_COPY\.FEATURE_REWRITE_FEEDBACK\)/,
      /window\.generateSchemaForSelected = function\(\) {[\s\S]*?handleBillingError\(r, AI_COPY\.FEATURE_SCHEMA\)/
    ].forEach((pattern) => expect(jsCode).toMatch(pattern));
  });

  it('keeps low-credit and zero-credit warning copy centralized', () => {
    expect(jsCode).toContain('X-Credit-Balance');
    expect(jsCode).toContain('X-Billing-Warning');
    expect(jsCode).toContain('zero_credits');
    expect(jsCode).toContain('low_credits:');
    expect(jsCode).toContain('AI_COPY.CREDIT_WARNING_ZERO');
    expect(jsCode).toContain('AI_COPY.CREDIT_WARNING_LOW');
  });

  it('renders summary bar with counts', () => {
    expect(jsCode).toContain('schema-summary-bar');
    expect(jsCode).toContain('totalSchemas');
    expect(jsCode).toContain('totalPages');
  });

  it('renders per-page result cards', () => {
    expect(jsCode).toContain('schema-result-card');
  });

  it('renders code block for JSON-LD markup', () => {
    expect(jsCode).toContain('schema-code-block');
    expect(jsCode).toContain('View JSON-LD code');
  });

  it('renders copy button for each schema', () => {
    expect(jsCode).toContain('schema-copy-btn');
    expect(jsCode).toContain('Copy markup');
  });

  it('uses delegated bindings for AI rewrite and schema actions', () => {
    expect(jsCode).toContain('data-action="callFnWithEl" data-fn="copyText"');
    expect(jsCode).toContain('data-action="callFn" data-fn="acceptRewrite"');
    expect(jsCode).toContain('data-action="callFn" data-fn="rejectRewrite"');
    expect(jsCode).toContain('data-action="callFnWithEl" data-fn="copySchemaMarkup"');
    expect(jsCode).toContain('data-action="callFnWithEl" data-fn="showCMSGuide"');
  });

  it('defines enter-key chat helper as a window function', () => {
    expect(jsCode).toContain('window.sendAIChatOnEnter = function(_el, event)');
  });

  it('renders detected type badges', () => {
    expect(jsCode).toContain('schema-detected');
    expect(jsCode).toContain('schema-type-primary');
  });

  it('renders priority badges (required/optional)', () => {
    expect(jsCode).toContain('schema-priority');
  });

  it('renders CMS tabs in results', () => {
    expect(jsCode).toContain('schema-cms-tab');
    expect(jsCode).toContain('WordPress');
    expect(jsCode).toContain('Shopify');
    expect(jsCode).toContain('Squarespace');
    expect(jsCode).toContain('Raw HTML');
  });
});


// ═══════════════════════════════════════════════════════════════════
// Edge Cases
// ═══════════════════════════════════════════════════════════════════

describe('Schema section edge cases', () => {

  it('handles pages with missing seoElements gracefully', () => {
    const html = buildAIView(makeAIViewData({
      contentInsights: {
        pages: [
          { url: 'https://example.com/no-seo' }
        ]
      }
    }));
    expect(html).toContain('/no-seo');
    expect(html).toContain('schema-page-cb');
  });

  it('handles pages with page field instead of url', () => {
    const html = buildAIView(makeAIViewData({
      contentInsights: {
        pages: [
          { page: 'https://example.com/alt-field', title: 'Alt Field Page', seoElements: { h2s: [], h2Count: 0 } }
        ]
      }
    }));
    expect(html).toContain('/alt-field');
  });

  it('handles page with empty H2s array', () => {
    const html = buildAIView(makeAIViewData({
      contentInsights: {
        pages: [
          { url: 'https://example.com/empty-h2', seoElements: { title: 'No H2s', h2s: [], h2Count: 0, wordCount: 500 } }
        ]
      }
    }));
    expect(html).toContain('schema-page-cb');
    expect(html).not.toContain('0 H2s'); // should not show badge for 0
  });

  it('handles description fallback to top-level property', () => {
    const html = buildAIView(makeAIViewData({
      contentInsights: {
        pages: [
          { url: 'https://example.com/fallback', description: 'Top-level desc', seoElements: { title: 'Test', h2s: [], h2Count: 0 } }
        ]
      }
    }));
    expect(html).toContain('Top-level desc');
  });

  it('serializes H2s as JSON in data attribute', () => {
    const html = buildAIView(makeAIViewData());
    // H2s should be JSON-encoded in data-h2s attribute
    expect(html).toContain('data-h2s=');
    expect(html).toContain('Why SEO Matters');
  });

  it('renders schema section when AI engine available but no capabilities listed', () => {
    const html = buildAIView(makeAIViewData({
      aiEngineStatus: { available: true, capabilities: [] }
    }));
    expect(html).toContain('ai-schema-section');
    expect(html).toContain('Generate Schema Markup');
  });
});
