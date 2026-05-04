/**
 * MCP Server — JSON-RPC 2.0 compliant tool server for agent clients.
 *
 * Implements a minimal Model Context Protocol server over HTTP POST.
 * Tools wrap existing API endpoints so any MCP-compatible agent (Claude, etc.)
 * can interact with the visibility analytics system programmatically.
 *
 * Transport: HTTP POST → JSON-RPC 2.0 request → JSON-RPC 2.0 response.
 * Auth: Inherits from the Worker request context (session cookie or API key).
 */

import { MCP_TOOL_NAMES } from '../../config/agent-execution-constants.mjs';
import { getMessage } from '../../config/i18n-messages.mjs';
import { SERVICE_NAMES } from '../../config/service-names.mjs';
import { createLogger } from '../../platform/logger.mjs';
import { t } from '../../i18n/index.mjs';

const log = createLogger({ service: SERVICE_NAMES.MCP_SERVER, component: 'mcp-server' });

// ── JSON-RPC constants ───────────────────────────────────────────────────

const JSONRPC_VERSION = '2.0';
const MCP_PROTOCOL_VERSION = '2024-11-05';

const ERROR_CODES = Object.freeze({
  PARSE_ERROR: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL_ERROR: -32603,
});

// ── Tool definitions (MCP schema) ────────────────────────────────────────

function _buildToolDefinitions() {
  return [
    {
      name: MCP_TOOL_NAMES.GET_INSIGHTS,
      description: t(`mcp.tool.${MCP_TOOL_NAMES.GET_INSIGHTS}`),
      inputSchema: {
        type: 'object',
        properties: {
          siteId: { type: 'string', description: 'Site identifier (email or domain)' },
          severity: {
            type: 'string',
            enum: ['critical', 'high', 'medium', 'low', 'info'],
            description: 'Filter by minimum severity',
          },
          limit: { type: 'number', description: 'Max results (default 50)' },
        },
        required: ['siteId'],
      },
    },
    {
      name: MCP_TOOL_NAMES.GET_RECOMMENDATIONS,
      description: t(`mcp.tool.${MCP_TOOL_NAMES.GET_RECOMMENDATIONS}`),
      inputSchema: {
        type: 'object',
        properties: {
          siteId: { type: 'string', description: 'Site identifier' },
          category: { type: 'string', description: 'Filter by category' },
        },
        required: ['siteId'],
      },
    },
    {
      name: MCP_TOOL_NAMES.GET_QUEUE,
      description: t(`mcp.tool.${MCP_TOOL_NAMES.GET_QUEUE}`),
      inputSchema: {
        type: 'object',
        properties: {
          siteId: { type: 'string', description: 'Site identifier' },
          status: {
            type: 'string',
            enum: ['pending_approval', 'in_flight', 'active', 'all'],
            description: 'Filter by queue status group',
          },
        },
        required: ['siteId'],
      },
    },
    {
      name: MCP_TOOL_NAMES.APPROVE_ACTION,
      description: t(`mcp.tool.${MCP_TOOL_NAMES.APPROVE_ACTION}`),
      inputSchema: {
        type: 'object',
        properties: {
          siteId: { type: 'string', description: 'Site identifier' },
          itemId: { type: 'string', description: 'Queue item ID to approve' },
        },
        required: ['siteId', 'itemId'],
      },
    },
    {
      name: MCP_TOOL_NAMES.REJECT_ACTION,
      description: t(`mcp.tool.${MCP_TOOL_NAMES.REJECT_ACTION}`),
      inputSchema: {
        type: 'object',
        properties: {
          siteId: { type: 'string', description: 'Site identifier' },
          itemId: { type: 'string', description: 'Queue item ID to reject' },
          reason: { type: 'string', description: 'Optional rejection reason' },
        },
        required: ['siteId', 'itemId'],
      },
    },
    {
      name: MCP_TOOL_NAMES.EXECUTE_ACTION,
      description: t(`mcp.tool.${MCP_TOOL_NAMES.EXECUTE_ACTION}`),
      inputSchema: {
        type: 'object',
        properties: {
          siteId: { type: 'string', description: 'Site identifier' },
          itemId: { type: 'string', description: 'Queue item ID to execute' },
        },
        required: ['siteId', 'itemId'],
      },
    },
    {
      name: MCP_TOOL_NAMES.ROLLBACK_ACTION,
      description: t(`mcp.tool.${MCP_TOOL_NAMES.ROLLBACK_ACTION}`),
      inputSchema: {
        type: 'object',
        properties: {
          siteId: { type: 'string', description: 'Site identifier' },
          itemId: { type: 'string', description: 'Queue item ID to rollback' },
        },
        required: ['siteId', 'itemId'],
      },
    },
    {
      name: MCP_TOOL_NAMES.GET_IMPACT,
      description: t(`mcp.tool.${MCP_TOOL_NAMES.GET_IMPACT}`),
      inputSchema: {
        type: 'object',
        properties: {
          siteId: { type: 'string', description: 'Site identifier' },
        },
        required: ['siteId'],
      },
    },
    {
      name: MCP_TOOL_NAMES.GET_ANALYTICS,
      description: t(`mcp.tool.${MCP_TOOL_NAMES.GET_ANALYTICS}`),
      inputSchema: {
        type: 'object',
        properties: {
          siteId: { type: 'string', description: 'Site identifier' },
          period: {
            type: 'string',
            enum: ['7d', '28d', '90d'],
            description: 'Time period',
          },
        },
        required: ['siteId'],
      },
    },
    {
      name: MCP_TOOL_NAMES.GET_GROWTH_PATHS,
      description: t(`mcp.tool.${MCP_TOOL_NAMES.GET_GROWTH_PATHS}`),
      inputSchema: {
        type: 'object',
        properties: {
          siteId: { type: 'string', description: 'Site identifier' },
        },
        required: ['siteId'],
      },
    },
    {
      name: MCP_TOOL_NAMES.ASK_AI,
      description: t(`mcp.tool.${MCP_TOOL_NAMES.ASK_AI}`),
      inputSchema: {
        type: 'object',
        properties: {
          siteId: { type: 'string', description: 'Site identifier' },
          question: { type: 'string', description: 'Natural language question about the site' },
        },
        required: ['siteId', 'question'],
      },
    },
    {
      name: MCP_TOOL_NAMES.EXPORT_DATA,
      description: t(`mcp.tool.${MCP_TOOL_NAMES.EXPORT_DATA}`),
      inputSchema: {
        type: 'object',
        properties: {
          siteId: { type: 'string', description: 'Site identifier' },
          format: {
            type: 'string',
            enum: ['json', 'csv'],
            description: 'Export format',
          },
        },
        required: ['siteId'],
      },
    },
    {
      name: MCP_TOOL_NAMES.GET_POLICY,
      description: t(`mcp.tool.${MCP_TOOL_NAMES.GET_POLICY}`),
      inputSchema: {
        type: 'object',
        properties: {
          siteId: { type: 'string', description: 'Site identifier' },
        },
        required: ['siteId'],
      },
    },
    {
      name: MCP_TOOL_NAMES.UPDATE_POLICY,
      description: t(`mcp.tool.${MCP_TOOL_NAMES.UPDATE_POLICY}`),
      inputSchema: {
        type: 'object',
        properties: {
          siteId: { type: 'string', description: 'Site identifier' },
          enabled: { type: 'boolean', description: 'Enable/disable automation' },
          approvalMode: {
            type: 'string',
            enum: ['manual', 'semi_auto', 'full_auto'],
            description: 'Approval mode',
          },
          dailyLimit: { type: 'number', description: 'Max actions per day' },
          cooldownMinutes: { type: 'number', description: 'Min minutes between actions' },
        },
        required: ['siteId'],
      },
    },
    {
      name: MCP_TOOL_NAMES.GET_SITE_SUMMARY,
      description: t(`mcp.tool.${MCP_TOOL_NAMES.GET_SITE_SUMMARY}`),
      inputSchema: {
        type: 'object',
        properties: {
          siteId: { type: 'string', description: 'Site identifier' },
        },
        required: ['siteId'],
      },
    },
  ];
}

// ── Tool dispatch ────────────────────────────────────────────────────────

async function _dispatchTool(env, kv, toolName, params) {
  if (!params.siteId) {
    throw { code: ERROR_CODES.INVALID_PARAMS, message: getMessage('MCP_SITE_ID_REQUIRED') };
  }

  const scope = params.siteId;

  switch (toolName) {
    case MCP_TOOL_NAMES.GET_INSIGHTS: {
      const { listActive } = await import('../execution-queue.mjs');
      const key = `insights:${scope}`;
      const raw = await kv.get(key, { type: 'json' });
      let insights = raw?.insights || raw || [];
      if (params.severity) {
        const levels = ['critical', 'high', 'medium', 'low', 'info'];
        const minIdx = levels.indexOf(params.severity);
        if (minIdx >= 0) {
          insights = insights.filter((i) => levels.indexOf(i.severity) <= minIdx);
        }
      }
      if (params.limit) {
        insights = insights.slice(0, params.limit);
      }
      return { insights, count: insights.length };
    }

    case MCP_TOOL_NAMES.GET_RECOMMENDATIONS: {
      const key = `recommendations:${scope}`;
      const raw = await kv.get(key, { type: 'json' });
      let recs = raw?.recommendations || raw || [];
      if (params.category) {
        recs = recs.filter((r) => r.category === params.category);
      }
      return { recommendations: recs, count: recs.length };
    }

    case MCP_TOOL_NAMES.GET_QUEUE: {
      const { listActive, listPendingApproval, listInFlight } =
        await import('../execution-queue.mjs');
      if (params.status === 'pending_approval') {
        return { items: await listPendingApproval(kv, scope) };
      }
      if (params.status === 'in_flight') {
        return { items: await listInFlight(kv, scope) };
      }
      return { items: await listActive(kv, scope) };
    }

    case MCP_TOOL_NAMES.APPROVE_ACTION: {
      const { approveItem } = await import('../orchestrator.mjs');
      return approveItem(env, kv, scope, params.itemId);
    }

    case MCP_TOOL_NAMES.REJECT_ACTION: {
      const { rejectItem } = await import('../orchestrator.mjs');
      return rejectItem(env, kv, scope, params.itemId, params.reason);
    }

    case MCP_TOOL_NAMES.EXECUTE_ACTION: {
      const { getItem } = await import('../execution-queue.mjs');
      const { executeItem } = await import('../orchestrator.mjs');
      const item = await getItem(kv, scope, params.itemId);
      if (!item) {
        throw { code: ERROR_CODES.INVALID_PARAMS, message: getMessage('QUEUE_ITEM_NOT_FOUND') };
      }
      return executeItem(env, kv, scope, item);
    }

    case MCP_TOOL_NAMES.ROLLBACK_ACTION: {
      const { rollbackItem } = await import('../orchestrator.mjs');
      return rollbackItem(env, kv, scope, params.itemId);
    }

    case MCP_TOOL_NAMES.GET_IMPACT: {
      const { getLedger, computeCumulativeImpact } = await import('../execution-queue.mjs');
      const ledger = await getLedger(kv, scope);
      const impact = computeCumulativeImpact(ledger);
      return { ledger, impact };
    }

    case MCP_TOOL_NAMES.GET_ANALYTICS: {
      const key = `consolidated:${scope}`;
      const data = await kv.get(key, { type: 'json' });
      return data || { error: 'No analytics data found' };
    }

    case MCP_TOOL_NAMES.GET_GROWTH_PATHS: {
      const key = `growth-paths:${scope}`;
      const data = await kv.get(key, { type: 'json' });
      return data || { paths: [] };
    }

    case MCP_TOOL_NAMES.GET_SITE_SUMMARY: {
      const { distillAgentContext } = await import('../../api/agent-context-distiller.mjs');
      const [consolidated, aiResult, insights, growthPaths] = await Promise.all([
        kv.get(`consolidated:${scope}`, { type: 'json' }).catch(() => null),
        kv.get(`recommendations:${scope}`, { type: 'json' }).catch(() => null),
        kv.get(`insights:${scope}`, { type: 'json' }).catch(() => null),
        kv.get(`growth-paths:${scope}`, { type: 'json' }).catch(() => null),
      ]);
      return distillAgentContext({
        siteId: scope,
        siteUrl: env?.SITE_URL || '',
        consolidated,
        aiResult,
        insights,
        growthPaths,
        agentActionsUrl: `${env?.SITE_URL || ''}/api/my/agent-context?siteId=${encodeURIComponent(scope)}`,
      });
    }

    case MCP_TOOL_NAMES.ASK_AI: {
      // Build a lean analytics context from KV data before calling the AI engine.
      const { distillAgentContext } = await import('../../api/agent-context-distiller.mjs');
      const [consolidatedAsk, aiResultAsk, insightsAsk] = await Promise.all([
        kv.get(`consolidated:${scope}`, { type: 'json' }).catch(() => null),
        kv.get(`recommendations:${scope}`, { type: 'json' }).catch(() => null),
        kv.get(`insights:${scope}`, { type: 'json' }).catch(() => null),
      ]);
      const askContext = distillAgentContext({
        siteId: scope,
        siteUrl: env?.SITE_URL || '',
        consolidated: consolidatedAsk,
        aiResult: aiResultAsk,
        insights: insightsAsk,
      });

      const { AiEngineClient } = await import('../../ai/ai-engine-client.mjs');
      const aiEngine = new AiEngineClient(env);
      if (!aiEngine.enabled) {
        return { answer: 'AI engine is not configured for this deployment.', question: params.question };
      }
      const aiResp = await aiEngine.converse(params.question, askContext);
      const answer =
        aiResp?.response || aiResp?.message || aiResp?.reply || aiResp?.text || aiResp?.content || '';
      return { answer: answer || 'No response from AI engine.', question: params.question };
    }

    case MCP_TOOL_NAMES.EXPORT_DATA: {
      const key = `consolidated:${scope}`;
      const data = await kv.get(key, { type: 'json' });
      return { format: params.format || 'json', data: data || {} };
    }

    case MCP_TOOL_NAMES.GET_POLICY: {
      const policyKey = `automation-policy:${scope}`;
      const policy = await kv.get(policyKey, { type: 'json' });
      return { policy: policy || { enabled: false, approvalMode: 'manual' } };
    }

    case MCP_TOOL_NAMES.UPDATE_POLICY: {
      const policyKey = `automation-policy:${scope}`;
      const existing = (await kv.get(policyKey, { type: 'json' })) || {};
      const updated = { ...existing };
      if (params.enabled !== undefined) {
        updated.enabled = params.enabled;
      }
      if (params.approvalMode) {
        updated.approvalMode = params.approvalMode;
      }
      if (params.dailyLimit !== undefined) {
        updated.dailyLimit = params.dailyLimit;
      }
      if (params.cooldownMinutes !== undefined) {
        updated.cooldownMinutes = params.cooldownMinutes;
      }
      updated.updatedAt = Date.now();
      await kv.put(policyKey, JSON.stringify(updated));
      return { policy: updated };
    }

    default:
      throw { code: ERROR_CODES.METHOD_NOT_FOUND, message: getMessage('MCP_TOOL_NOT_FOUND') };
  }
}

// ── JSON-RPC helpers ─────────────────────────────────────────────────────

function _jsonRpcSuccess(id, result) {
  return {
    jsonrpc: JSONRPC_VERSION,
    id,
    result,
  };
}

function _jsonRpcError(id, code, message, data) {
  const err = { jsonrpc: JSONRPC_VERSION, id: id ?? null, error: { code, message } };
  if (data !== undefined) {
    err.error.data = data;
  }
  return err;
}

// ── MCP protocol methods ─────────────────────────────────────────────────

function _handleInitialize(id) {
  return _jsonRpcSuccess(id, {
    protocolVersion: MCP_PROTOCOL_VERSION,
    capabilities: {
      tools: { listChanged: false },
    },
    serverInfo: {
      name: 'visibility-analytics-mcp',
      version: '1.0.0',
    },
  });
}

function _handleToolsList(id) {
  return _jsonRpcSuccess(id, { tools: _buildToolDefinitions() });
}

async function _handleToolsCall(id, params, env, kv) {
  const { name, arguments: args } = params || {};
  if (!name) {
    return _jsonRpcError(id, ERROR_CODES.INVALID_PARAMS, getMessage('MCP_INVALID_PARAMS'));
  }

  const validTools = Object.values(MCP_TOOL_NAMES);
  if (!validTools.includes(name)) {
    return _jsonRpcError(id, ERROR_CODES.METHOD_NOT_FOUND, getMessage('MCP_TOOL_NOT_FOUND'));
  }

  try {
    const result = await _dispatchTool(env, kv, name, args || {});
    return _jsonRpcSuccess(id, {
      content: [{ type: 'text', text: JSON.stringify(result) }],
      isError: false,
    });
  } catch (err) {
    if (err.code && err.message) {
      return _jsonRpcError(id, err.code, err.message);
    }
    log.error('MCP tool dispatch error', { tool: name, error: err.message || err });
    return _jsonRpcError(id, ERROR_CODES.INTERNAL_ERROR, 'Tool execution failed');
  }
}

// ── Main handler ─────────────────────────────────────────────────────────

/**
 * Handle an MCP JSON-RPC request.
 *
 * @param {Request} request — incoming HTTP request with JSON-RPC body
 * @param {object} env — Worker env bindings
 * @param {object} kv — KV namespace
 * @returns {Response} JSON-RPC response
 */
export async function handleMCPRequest(request, env, kv) {
  let body;
  try {
    body = await request.json();
  } catch {
    return new Response(
      JSON.stringify(_jsonRpcError(null, ERROR_CODES.PARSE_ERROR, 'Parse error')),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const { jsonrpc, id, method, params } = body;

  if (jsonrpc !== JSONRPC_VERSION) {
    return new Response(
      JSON.stringify(_jsonRpcError(id, ERROR_CODES.INVALID_REQUEST, 'Invalid JSON-RPC version')),
      { status: 400, headers: { 'Content-Type': 'application/json' } }
    );
  }

  let result;
  switch (method) {
    case 'initialize':
      result = _handleInitialize(id);
      break;
    case 'tools/list':
      result = _handleToolsList(id);
      break;
    case 'tools/call':
      result = await _handleToolsCall(id, params, env, kv);
      break;
    case 'notifications/initialized':
      // Acknowledgement — no response needed for notifications
      return new Response(null, { status: 204 });
    default:
      result = _jsonRpcError(id, ERROR_CODES.METHOD_NOT_FOUND, `Unknown method: ${method}`);
  }

  return new Response(JSON.stringify(result), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

/**
 * Get tool definitions (for external use, e.g. OpenAPI).
 */
export function getToolDefinitions() {
  return _buildToolDefinitions();
}

export { ERROR_CODES, JSONRPC_VERSION, MCP_PROTOCOL_VERSION };
