/**
 * Tests for share links, Flow connector, metafield writer,
 * MCP server, product launch agent, case studies, agency dashboard,
 * LinkedIn content, and weekly digest.
 */
import { describe, it, expect } from 'vitest';

/* ── Shared mock helpers ──────────────────────────────────── */

function createMockEnv(initialData = {}) {
  const store = new Map();
  for (const [k, v] of Object.entries(initialData)) {
    store.set(k, typeof v === 'string' ? v : JSON.stringify(v));
  }
  return {
    APP_URL: 'https://shopify-seo.clodo.dev',
    SHOPIFY_API_VERSION: '2024-01',
    KV_SESSIONS: {
      get: async (key) => store.get(key) || null,
      put: async (key, value) => store.set(key, value),
      list: async () => ({ keys: [] }),
    },
    KV_SHOP_DATA: {
      get: async (key) => store.get(key) || null,
      put: async (key, value) => store.set(key, value),
    },
  };
}

/* ── Share Links ──────────────────────────────────────────── */

describe('Share Links', () => {
  it('createShareLink returns shareId and URL', async () => {
    const { createShareLink } = await import('../../src/sharing/share-links.mjs');
    const env = createMockEnv();
    const result = await createShareLink('test.myshopify.com', 'healthScore', { score: 85 }, env);
    expect(result.shareId).toBeDefined();
    expect(result.shareId.length).toBe(16);
    expect(result.shareUrl).toContain('/share/');
  });

  it('getShareData retrieves stored share', async () => {
    const { createShareLink, getShareData } = await import('../../src/sharing/share-links.mjs');
    const env = createMockEnv();
    const { shareId } = await createShareLink('test.myshopify.com', 'healthScore', { score: 85 }, env);
    const data = await getShareData(shareId, env);
    expect(data).not.toBeNull();
    expect(data.type).toBe('healthScore');
  });

  it('renderSharePage renders HTML for healthScore', async () => {
    const { renderSharePage } = await import('../../src/sharing/share-links.mjs');
    const html = renderSharePage({ type: 'healthScore', data: { score: 85, grade: 'A' }, shop: 'test.myshopify.com', createdAt: new Date().toISOString() });
    expect(html).toContain('<!DOCTYPE html');
    expect(html).toContain('85');
    expect(html).toContain('Want this for your store?');
  });

  it('renderSharePage handles null data', async () => {
    const { renderSharePage } = await import('../../src/sharing/share-links.mjs');
    const html = renderSharePage(null);
    expect(html).toContain('Link Expired');
  });

  it('handleCreateShare returns 400 without type', async () => {
    const { handleCreateShare } = await import('../../src/sharing/share-links.mjs');
    const env = createMockEnv();
    const response = await handleCreateShare('test.myshopify.com', {}, env);
    expect(response.status).toBe(400);
  });

  it('handleListShares returns empty list', async () => {
    const { handleListShares } = await import('../../src/sharing/share-links.mjs');
    const env = createMockEnv();
    const response = await handleListShares('test.myshopify.com', env);
    const body = await response.json();
    expect(body.shares).toEqual([]);
  });
});

/* ── Flow Connector ───────────────────────────────────────── */

describe('Flow Connector', () => {
  it('sendFlowTrigger stores audit trail', async () => {
    const { sendFlowTrigger } = await import('../../src/flow/connector.mjs');
    const env = createMockEnv({
      'session:test.myshopify.com': JSON.stringify({ accessToken: 'tok123' }),
    });
    await sendFlowTrigger('test.myshopify.com', 'seo_score_dropped', { drop: 15 }, env);
    const audit = await env.KV_SHOP_DATA.get('shop:test.myshopify.com:flow-triggers');
    const parsed = JSON.parse(audit);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].triggerId).toBe('seo_score_dropped');
  });

  it('checkScoreTriggers fires on significant drop', async () => {
    const { checkScoreTriggers } = await import('../../src/flow/connector.mjs');
    const env = createMockEnv({
      'session:test.myshopify.com': JSON.stringify({ accessToken: 'tok123' }),
    });
    const triggers = await checkScoreTriggers('test.myshopify.com', 80, 65, env);
    expect(triggers).toHaveLength(1);
    expect(triggers[0].triggerId).toBe('seo_score_dropped');
  });

  it('checkScoreTriggers fires on significant improvement', async () => {
    const { checkScoreTriggers } = await import('../../src/flow/connector.mjs');
    const env = createMockEnv({
      'session:test.myshopify.com': JSON.stringify({ accessToken: 'tok123' }),
    });
    const triggers = await checkScoreTriggers('test.myshopify.com', 50, 70, env);
    expect(triggers).toHaveLength(1);
    expect(triggers[0].triggerId).toBe('seo_score_improved');
  });

  it('handleFlowAction returns 400 without actionId', async () => {
    const { handleFlowAction } = await import('../../src/flow/connector.mjs');
    const env = createMockEnv();
    const response = await handleFlowAction('test.myshopify.com', {}, env);
    expect(response.status).toBe(400);
  });

  it('handleFlowAction handles run_extraction', async () => {
    const { handleFlowAction } = await import('../../src/flow/connector.mjs');
    const env = createMockEnv();
    const response = await handleFlowAction('test.myshopify.com', { actionId: 'run_extraction' }, env);
    const body = await response.json();
    expect(body.success).toBe(true);
  });

  it('handleGetAlerts returns empty list', async () => {
    const { handleGetAlerts } = await import('../../src/flow/connector.mjs');
    const env = createMockEnv();
    const response = await handleGetAlerts('test.myshopify.com', env);
    const body = await response.json();
    expect(body.alerts).toEqual([]);
  });
});

/* ── MCP Server ───────────────────────────────────────────── */

describe('MCP Server', () => {
  it('responds to initialize', async () => {
    const { handleMcpRequest } = await import('../../src/mcp/server.mjs');
    const env = createMockEnv();
    const response = await handleMcpRequest('test.myshopify.com', {
      jsonrpc: '2.0', method: 'initialize', id: 1,
    }, env);
    const body = await response.json();
    expect(body.result.serverInfo.name).toBe('shopifi-seo');
  });

  it('lists all tools', async () => {
    const { handleMcpRequest } = await import('../../src/mcp/server.mjs');
    const env = createMockEnv();
    const response = await handleMcpRequest('test.myshopify.com', {
      jsonrpc: '2.0', method: 'tools/list', id: 2,
    }, env);
    const body = await response.json();
    expect(body.result.tools.length).toBeGreaterThanOrEqual(7);
    const toolNames = body.result.tools.map(t => t.name);
    expect(toolNames).toContain('get_seo_health');
    expect(toolNames).toContain('get_product_scores');
    expect(toolNames).toContain('get_opportunities');
  });

  it('handles get_seo_health tool call', async () => {
    const { handleMcpRequest } = await import('../../src/mcp/server.mjs');
    const env = createMockEnv();
    const response = await handleMcpRequest('test.myshopify.com', {
      jsonrpc: '2.0', method: 'tools/call', id: 3,
      params: { name: 'get_seo_health', arguments: {} },
    }, env);
    const body = await response.json();
    expect(body.result.content).toBeDefined();
    expect(body.result.content[0].type).toBe('text');
  });

  it('returns error for unknown method', async () => {
    const { handleMcpRequest } = await import('../../src/mcp/server.mjs');
    const env = createMockEnv();
    const response = await handleMcpRequest('test.myshopify.com', {
      jsonrpc: '2.0', method: 'unknown/method', id: 4,
    }, env);
    const body = await response.json();
    expect(body.error).toBeDefined();
    expect(body.error.code).toBe(-32601);
  });

  it('returns error for invalid jsonrpc', async () => {
    const { handleMcpRequest } = await import('../../src/mcp/server.mjs');
    const env = createMockEnv();
    const response = await handleMcpRequest('test.myshopify.com', {
      method: 'initialize', id: 5,
    }, env);
    const body = await response.json();
    expect(body.error.code).toBe(-32600);
  });
});

/* ── Product Launch Agent ─────────────────────────────────── */

describe('Product Launch Agent', () => {
  it('analyzes new product and generates suggestions', async () => {
    const { handleNewProductLaunch } = await import('../../src/agents/product-launch.mjs');
    const env = createMockEnv();
    const product = {
      id: 123,
      title: 'New Widget',
      handle: 'new-widget',
      body_html: '<p>A great widget for testing purposes</p>',
      images: [{ id: 1, alt: '', src: 'img.jpg', position: 1 }],
      vendor: 'TestCo',
      product_type: 'Widget',
      tags: '',
      created_at: '2024-01-01T00:00:00Z',
      updated_at: '2024-01-01T00:00:00Z',
    };

    const report = await handleNewProductLaunch(product, 'test.myshopify.com', env);

    expect(report.productId).toBe(123);
    expect(report.actions.length).toBeGreaterThan(0);
    expect(report.analysis.hasSeoTitle).toBe(false);
    expect(report.analysis.hasSeoDescription).toBe(false);
  });

  it('stores launch report in KV', async () => {
    const { handleNewProductLaunch } = await import('../../src/agents/product-launch.mjs');
    const env = createMockEnv();
    const product = {
      id: 1, title: 'P', handle: 'p', body_html: '', images: [],
      vendor: '', product_type: '', tags: '',
      created_at: '2024-01-01T00:00:00Z', updated_at: '2024-01-01T00:00:00Z',
    };
    await handleNewProductLaunch(product, 'test.myshopify.com', env);
    const stored = await env.KV_SHOP_DATA.get('shop:test.myshopify.com:launch-reports');
    expect(stored).toBeTruthy();
    const reports = JSON.parse(stored);
    expect(reports).toHaveLength(1);
  });
});

/* ── Case Studies ─────────────────────────────────────────── */

describe('Case Studies', () => {
  it('generates case study from store data', async () => {
    const { generateCaseStudy } = await import('../../src/marketing/case-studies.mjs');
    const env = createMockEnv({
      'shop:test.myshopify.com:extraction-data': { healthScore: 75, products: [{ id: 1 }] },
      'shop:test.myshopify.com:improvement-records': [
        { summary: { totalImprovements: 5, totalRegressions: 1 }, diffs: [], recordedAt: '2024-01-01' },
      ],
    });

    const study = await generateCaseStudy('test.myshopify.com', env);
    expect(study.title).toContain('test');
    expect(study.metrics.totalImprovements).toBe(5);
    expect(study.metrics.currentScore).toBe(75);
  });

  it('handles empty improvement history', async () => {
    const { generateCaseStudy } = await import('../../src/marketing/case-studies.mjs');
    const env = createMockEnv();
    const study = await generateCaseStudy('test.myshopify.com', env);
    expect(study.metrics.totalImprovements).toBe(0);
  });

  it('renders case study HTML', async () => {
    const { renderCaseStudyHtml } = await import('../../src/marketing/case-studies.mjs');
    const html = renderCaseStudyHtml({
      title: 'Test Title', summary: 'Summary', metrics: { scoreImprovement: 20, totalImprovements: 10, daysSinceStart: 30, productCount: 50 },
      highlights: [{ product: 'P1', field: 'title', before: 'Old', after: 'New' }],
    });
    expect(html).toContain('Test Title');
    expect(html).toContain('20');
  });
});

/* ── Agency Dashboard ─────────────────────────────────────── */

describe('Agency Dashboard', () => {
  it('registers an agency', async () => {
    const { handleAgencyRegister } = await import('../../src/dashboard/agency.mjs');
    const env = createMockEnv();
    const response = await handleAgencyRegister('test.myshopify.com', { agencyName: 'TestAgency' }, env);
    const body = await response.json();
    expect(body.agency.name).toBe('TestAgency');
    expect(body.agency.stores).toContain('test.myshopify.com');
  });

  it('returns 400 without agencyName', async () => {
    const { handleAgencyRegister } = await import('../../src/dashboard/agency.mjs');
    const env = createMockEnv();
    const response = await handleAgencyRegister('test.myshopify.com', {}, env);
    expect(response.status).toBe(400);
  });

  it('returns 404 for unregistered agency dashboard', async () => {
    const { handleAgencyDashboard } = await import('../../src/dashboard/agency.mjs');
    const env = createMockEnv();
    const response = await handleAgencyDashboard('test.myshopify.com', env);
    expect(response.status).toBe(404);
  });
});

/* ── LinkedIn Content ─────────────────────────────────────── */

describe('LinkedIn Content', () => {
  it('generates tip post by default', async () => {
    const { generateLinkedInContent } = await import('../../src/marketing/linkedin-content.mjs');
    const env = createMockEnv({
      'shop:test.myshopify.com:extraction-data': { products: [{ id: 1, body_html: '' }] },
    });
    const content = await generateLinkedInContent('test.myshopify.com', 'tip', env);
    expect(content.type).toBe('tip');
    expect(content.text).toContain('#ecommerce');
    expect(content.hashtags).toContain('seo');
  });

  it('generates achievement post', async () => {
    const { generateLinkedInContent } = await import('../../src/marketing/linkedin-content.mjs');
    const env = createMockEnv({
      'shop:test.myshopify.com:extraction-data': { healthScore: 85, products: [] },
    });
    const content = await generateLinkedInContent('test.myshopify.com', 'achievement', env);
    expect(content.type).toBe('achievement');
    expect(content.text).toContain('85');
  });

  it('stores content generation history', async () => {
    const { generateLinkedInContent } = await import('../../src/marketing/linkedin-content.mjs');
    const env = createMockEnv({
      'shop:test.myshopify.com:extraction-data': { products: [] },
    });
    await generateLinkedInContent('test.myshopify.com', 'tip', env);
    const history = await env.KV_SHOP_DATA.get('shop:test.myshopify.com:linkedin-content');
    expect(history).toBeTruthy();
    expect(JSON.parse(history)).toHaveLength(1);
  });
});

/* ── Weekly Digest ────────────────────────────────────────── */

describe('Weekly Digest', () => {
  it('builds weekly digest with score', async () => {
    const { buildWeeklyDigest } = await import('../../src/email/weekly-digest.mjs');
    const env = createMockEnv({
      'shop:test.myshopify.com:analytics-data': JSON.stringify({
        healthScore: { score: 72 },
        products: [{ id: 1, title: 'P1' }],
        opportunities: [],
      }),
    });

    const digest = await buildWeeklyDigest('test.myshopify.com', env);
    expect(digest).toBeDefined();
    expect(digest.subject).toContain('SEO');
    expect(digest.html).toContain('72');
  });

  it('handles missing extraction data gracefully', async () => {
    const { buildWeeklyDigest } = await import('../../src/email/weekly-digest.mjs');
    const env = createMockEnv();
    const digest = await buildWeeklyDigest('test.myshopify.com', env);
    // Returns null when no analytics data
    expect(digest).toBeNull();
  });
});

/* ── Updated Billing Plans ────────────────────────────────── */

describe('Updated Billing Plans', () => {
  it('all plans have new feature flags', async () => {
    const { PLANS, hasFeature } = await import('../../src/billing/plans.mjs');

    // Starter: weeklyEmail + shareLinks enabled
    expect(hasFeature('starter', 'weeklyEmail')).toBe(true);
    expect(hasFeature('starter', 'shareLinks')).toBe(true);
    expect(hasFeature('starter', 'insightCards')).toBe(false);

    // Growth: insightCards + aiVisibilityReport enabled
    expect(hasFeature('growth', 'insightCards')).toBe(true);
    expect(hasFeature('growth', 'aiVisibilityReport')).toBe(true);
    expect(hasFeature('growth', 'metafieldWrites')).toBe(false);

    // Pro: all features enabled
    expect(hasFeature('pro', 'metafieldWrites')).toBe(true);
    expect(hasFeature('pro', 'flowConnector')).toBe(true);
    expect(hasFeature('pro', 'themeExtension')).toBe(true);
    expect(hasFeature('pro', 'mcpServer')).toBe(true);
  });

  it('FEATURE_MINIMUM_PLAN has new entries', async () => {
    const { FEATURE_MINIMUM_PLAN } = await import('../../src/billing/plans.mjs');
    expect(FEATURE_MINIMUM_PLAN.weeklyEmail).toBe('starter');
    expect(FEATURE_MINIMUM_PLAN.shareLinks).toBe('starter');
    expect(FEATURE_MINIMUM_PLAN.insightCards).toBe('growth');
    expect(FEATURE_MINIMUM_PLAN.metafieldWrites).toBe('pro');
    expect(FEATURE_MINIMUM_PLAN.flowConnector).toBe('pro');
    expect(FEATURE_MINIMUM_PLAN.mcpServer).toBe('pro');
  });
});
