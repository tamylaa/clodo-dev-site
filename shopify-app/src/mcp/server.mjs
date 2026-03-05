/**
 * MCP (Model Context Protocol) Server — AI tool integration.
 *
 * Exposes the Shopify SEO app capabilities as MCP tools that
 * AI assistants (Claude, GPT, etc.) can call to analyze and
 * optimize a merchant's store SEO.
 *
 * Tools exposed:
 *   - get_seo_health       — Get SEO health score and grade
 *   - get_product_scores   — Get per-product SEO scores
 *   - get_opportunities    — Get top SEO opportunities
 *   - get_ai_visibility    — Get AI visibility report
 *   - generate_seo_meta    — Generate SEO title/description
 *   - get_improvements     — Get improvement records
 *   - run_extraction       — Trigger fresh data extraction
 *
 * Protocol: JSON-RPC 2.0 over HTTP POST
 * Auth: Bearer token (shop's API key from app settings)
 *
 * @module mcp/server
 */

import { shopKey } from '../auth/oauth.mjs';
import { getSession } from '../auth/session.mjs';

/* ─── Tool definitions ────────────────────────────────────── */

const MCP_TOOLS = [
  {
    name: 'get_seo_health',
    description: 'Get the overall SEO health score, grade, and summary for a Shopify store',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
    },
  },
  {
    name: 'get_product_scores',
    description: 'Get SEO scores for individual products, sorted by worst first',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'Max products to return (default: 20)' },
        sortBy: { type: 'string', enum: ['score', 'title'], description: 'Sort field' },
      },
      required: [],
    },
  },
  {
    name: 'get_opportunities',
    description: 'Get the top SEO improvement opportunities for the store',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'Max opportunities to return (default: 10)' },
      },
      required: [],
    },
  },
  {
    name: 'get_ai_visibility',
    description: 'Get an AI visibility report showing how the store appears to AI systems',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
    },
  },
  {
    name: 'generate_seo_meta',
    description: 'Generate optimized SEO title and description for a product',
    inputSchema: {
      type: 'object',
      properties: {
        productId: { type: 'number', description: 'Shopify product ID' },
        style: { type: 'string', enum: ['professional', 'casual', 'luxury'], description: 'Writing style' },
      },
      required: ['productId'],
    },
  },
  {
    name: 'get_improvements',
    description: 'Get improvement records showing SEO changes over time',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'Max records to return (default: 20)' },
      },
      required: [],
    },
  },
  {
    name: 'run_extraction',
    description: 'Trigger a fresh data extraction for the store',
    inputSchema: {
      type: 'object',
      properties: {},
      required: [],
    },
  },
];

/* ─── MCP Protocol Handler ────────────────────────────────── */

/**
 * Handle MCP JSON-RPC requests.
 * POST /shopify/api/mcp
 *
 * @param {string} shop
 * @param {object} body - JSON-RPC 2.0 request
 * @param {object} env
 * @returns {Promise<Response>}
 */
export async function handleMcpRequest(shop, body, env) {
  const { jsonrpc, method, params, id } = body || {};

  if (jsonrpc !== '2.0') {
    return jsonRpcError(id, -32600, 'Invalid Request: jsonrpc must be "2.0"');
  }

  switch (method) {
    case 'initialize':
      return jsonRpcResult(id, {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: {
          name: 'shopifi-seo',
          version: '1.0.0',
        },
      });

    case 'tools/list':
      return jsonRpcResult(id, { tools: MCP_TOOLS });

    case 'tools/call':
      return handleToolCall(id, shop, params, env);

    default:
      return jsonRpcError(id, -32601, `Method not found: ${method}`);
  }
}

/**
 * Dispatch a tool call to the appropriate handler.
 */
async function handleToolCall(id, shop, params, env) {
  const { name, arguments: args = {} } = params || {};

  const handler = TOOL_HANDLERS[name];
  if (!handler) {
    return jsonRpcError(id, -32602, `Unknown tool: ${name}`);
  }

  try {
    const result = await handler(shop, args, env);
    return jsonRpcResult(id, {
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
    });
  } catch (err) {
    return jsonRpcError(id, -32000, err.message);
  }
}

/* ─── Tool implementations ────────────────────────────────── */

const TOOL_HANDLERS = {
  get_seo_health: handleGetSeoHealth,
  get_product_scores: handleGetProductScores,
  get_opportunities: handleGetOpportunities,
  get_ai_visibility: handleGetAIVisibility,
  generate_seo_meta: handleGenerateSeoMeta,
  get_improvements: handleGetImprovements,
  run_extraction: handleRunExtraction,
};

async function handleGetSeoHealth(shop, _args, env) {
  const raw = await env.KV_SHOP_DATA.get(shopKey(shop, 'extraction-data'));
  const data = raw ? JSON.parse(raw) : {};

  return {
    score: data.healthScore || 0,
    grade: data.grade || 'F',
    productCount: (data.products || []).length,
    extractedAt: data.extractedAt || null,
    summary: {
      withSeoTitle: (data.products || []).filter(p => (p.metafields_global_title_tag || '').length >= 20).length,
      withSeoDescription: (data.products || []).filter(p => (p.metafields_global_description_tag || '').length >= 50).length,
      totalImages: (data.products || []).reduce((s, p) => s + (p.images || []).length, 0),
    },
  };
}

async function handleGetProductScores(shop, args, env) {
  const raw = await env.KV_SHOP_DATA.get(shopKey(shop, 'extraction-data'));
  const data = raw ? JSON.parse(raw) : {};
  const products = data.products || [];
  const limit = args.limit || 20;

  const scored = products.map(p => {
    let score = 100;
    if ((p.metafields_global_title_tag || '').length < 20) score -= 25;
    if ((p.metafields_global_description_tag || '').length < 50) score -= 25;
    if ((p.body_html || '').length < 100) score -= 15;
    const images = p.images || [];
    const missingAlts = images.filter(i => !(i.alt || '').length).length;
    score -= Math.min(25, missingAlts * 5);
    if ((p.handle || '').length < 3) score -= 10;
    return {
      id: p.id,
      title: p.title,
      handle: p.handle,
      score: Math.max(0, score),
    };
  });

  scored.sort((a, b) => a.score - b.score);
  return { products: scored.slice(0, limit) };
}

async function handleGetOpportunities(shop, args, env) {
  const raw = await env.KV_SHOP_DATA.get(shopKey(shop, 'extraction-data'));
  const data = raw ? JSON.parse(raw) : {};
  const products = data.products || [];
  const limit = args.limit || 10;

  const opportunities = [];

  for (const p of products) {
    if ((p.metafields_global_title_tag || '').length < 20) {
      opportunities.push({
        type: 'missing_seo_title',
        productId: p.id,
        title: p.title,
        priority: 'high',
        impact: 'Titles are the #1 ranking signal for product pages',
      });
    }
    if ((p.metafields_global_description_tag || '').length < 50) {
      opportunities.push({
        type: 'missing_seo_description',
        productId: p.id,
        title: p.title,
        priority: 'high',
        impact: 'Meta descriptions drive click-through rates from search results',
      });
    }
    const images = p.images || [];
    const missingAlts = images.filter(i => !(i.alt || '').length).length;
    if (missingAlts > 0) {
      opportunities.push({
        type: 'missing_image_alt',
        productId: p.id,
        title: p.title,
        priority: 'medium',
        impact: `${missingAlts} images missing alt text — hurts accessibility and image search`,
      });
    }
  }

  opportunities.sort((a, b) => (a.priority === 'high' ? 0 : 1) - (b.priority === 'high' ? 0 : 1));
  return { opportunities: opportunities.slice(0, limit) };
}

async function handleGetAIVisibility(shop, _args, env) {
  const raw = await env.KV_SHOP_DATA.get(shopKey(shop, 'ai-visibility-report'));
  if (raw) return JSON.parse(raw);

  // Generate fresh report
  const { generateAIVisibilityReport } = await import('../analytics/ai-visibility.mjs');
  return generateAIVisibilityReport(shop, env);
}

async function handleGenerateSeoMeta(shop, args, env) {
  const { productId, style = 'professional' } = args;
  const raw = await env.KV_SHOP_DATA.get(shopKey(shop, 'extraction-data'));
  const data = raw ? JSON.parse(raw) : {};
  const product = (data.products || []).find(p => p.id === productId);

  if (!product) {
    throw new Error(`Product ${productId} not found in extraction data`);
  }

  const title = product.title || '';
  const vendor = product.vendor || '';
  const type = product.product_type || '';
  const body = (product.body_html || '').replace(/<[^>]*>/g, '').trim();

  let seoTitle, seoDescription;

  switch (style) {
    case 'luxury':
      seoTitle = `${title} | Premium ${type} by ${vendor}`.substring(0, 60);
      seoDescription = `Discover the exquisite ${title}. ${body.substring(0, 100)}. Shop luxury ${type.toLowerCase()} at ${vendor}.`.substring(0, 155);
      break;
    case 'casual':
      seoTitle = `${title} - ${type} | ${vendor}`.substring(0, 60);
      seoDescription = `Check out ${title}! ${body.substring(0, 100)}. Great ${type.toLowerCase()} from ${vendor}.`.substring(0, 155);
      break;
    default: // professional
      seoTitle = `${title} - ${type} | ${vendor}`.substring(0, 60);
      seoDescription = `${title}. ${body.substring(0, 100)}. Shop ${type.toLowerCase()} by ${vendor}.`.substring(0, 155);
  }

  return {
    productId,
    currentTitle: product.metafields_global_title_tag || title,
    suggestedTitle: seoTitle,
    currentDescription: product.metafields_global_description_tag || '',
    suggestedDescription: seoDescription,
    style,
  };
}

async function handleGetImprovements(shop, args, env) {
  const limit = args.limit || 20;
  const raw = await env.KV_SHOP_DATA.get(shopKey(shop, 'improvement-records'));
  const records = raw ? JSON.parse(raw) : [];
  return { records: records.slice(0, limit) };
}

async function handleRunExtraction(shop, _args, env) {
  const { KV_TTL } = await import('../config/constants.mjs');
  await env.KV_SHOP_DATA.put(
    shopKey(shop, 'extraction-requested'),
    JSON.stringify({ requestedAt: new Date().toISOString(), source: 'mcp' }),
    { expirationTtl: KV_TTL.EXTRACTION_COMPLETE }
  );
  return { queued: true, message: 'Extraction will run on next cron cycle' };
}

/* ─── JSON-RPC helpers ────────────────────────────────────── */

function jsonRpcResult(id, result) {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id, result }), {
    headers: { 'Content-Type': 'application/json' },
  });
}

function jsonRpcError(id, code, message) {
  return new Response(
    JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }),
    { headers: { 'Content-Type': 'application/json' } }
  );
}
