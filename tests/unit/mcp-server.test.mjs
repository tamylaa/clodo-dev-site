import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
    handleMCPRequest,
    getToolDefinitions,
    ERROR_CODES,
    JSONRPC_VERSION,
    MCP_PROTOCOL_VERSION,
} from '../../src/agent/mcp/mcp-server.mjs';
import { MCP_TOOL_NAMES } from '../../src/config/agent-execution-constants.mjs';

// ── Helpers ──────────────────────────────────────────────────────────────

function makeKV(store = new Map()) {
    return {
        get: vi.fn(async (key, opts) => {
            const raw = store.get(key);
            if (!raw) return null;
            if (opts?.type === 'json') return typeof raw === 'string' ? JSON.parse(raw) : raw;
            return raw;
        }),
        put: vi.fn(async (key, value) => store.set(key, value)),
        delete: vi.fn(async (key) => store.delete(key)),
    };
}

function makeEnv(kv) {
    return { KV_ANALYTICS: kv };
}

function makeJsonRpcRequest(method, params = {}, id = 1) {
    return new Request('https://test.example/mcp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
    });
}

async function parseResponse(response) {
    return response.json();
}

// ── Tests ────────────────────────────────────────────────────────────────

describe('MCP Server', () => {
    let kv;
    let env;

    beforeEach(() => {
        kv = makeKV();
        env = makeEnv(kv);
    });

    describe('getToolDefinitions', () => {
        it('returns all 14 tool definitions', () => {
            const tools = getToolDefinitions();
            expect(tools).toHaveLength(14);
            const names = tools.map((t) => t.name);
            for (const name of Object.values(MCP_TOOL_NAMES)) {
                expect(names).toContain(name);
            }
        });

        it('every tool has name, description, and inputSchema', () => {
            const tools = getToolDefinitions();
            for (const tool of tools) {
                expect(tool.name).toBeTruthy();
                expect(tool.description).toBeTruthy();
                expect(tool.inputSchema).toBeDefined();
                expect(tool.inputSchema.type).toBe('object');
                expect(tool.inputSchema.required).toContain('siteId');
            }
        });
    });

    describe('handleMCPRequest — protocol', () => {
        it('returns parse error for invalid JSON', async () => {
            const req = new Request('https://test.example/mcp', {
                method: 'POST',
                body: 'not json',
            });
            const res = await handleMCPRequest(req, env, kv);
            expect(res.status).toBe(400);
            const body = await parseResponse(res);
            expect(body.error.code).toBe(ERROR_CODES.PARSE_ERROR);
        });

        it('returns invalid request for wrong jsonrpc version', async () => {
            const req = new Request('https://test.example/mcp', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ jsonrpc: '1.0', id: 1, method: 'initialize' }),
            });
            const res = await handleMCPRequest(req, env, kv);
            expect(res.status).toBe(400);
            const body = await parseResponse(res);
            expect(body.error.code).toBe(ERROR_CODES.INVALID_REQUEST);
        });

        it('returns method not found for unknown methods', async () => {
            const req = makeJsonRpcRequest('unknown/method');
            const res = await handleMCPRequest(req, env, kv);
            const body = await parseResponse(res);
            expect(body.error.code).toBe(ERROR_CODES.METHOD_NOT_FOUND);
        });

        it('returns 204 for notifications/initialized', async () => {
            const req = makeJsonRpcRequest('notifications/initialized');
            const res = await handleMCPRequest(req, env, kv);
            expect(res.status).toBe(204);
        });
    });

    describe('handleMCPRequest — initialize', () => {
        it('returns server info and capabilities', async () => {
            const req = makeJsonRpcRequest('initialize');
            const res = await handleMCPRequest(req, env, kv);
            const body = await parseResponse(res);
            expect(body.jsonrpc).toBe(JSONRPC_VERSION);
            expect(body.id).toBe(1);
            expect(body.result.protocolVersion).toBe(MCP_PROTOCOL_VERSION);
            expect(body.result.capabilities.tools).toBeDefined();
            expect(body.result.serverInfo.name).toBe('visibility-analytics-mcp');
        });
    });

    describe('handleMCPRequest — tools/list', () => {
        it('returns all tool definitions', async () => {
            const req = makeJsonRpcRequest('tools/list');
            const res = await handleMCPRequest(req, env, kv);
            const body = await parseResponse(res);
            expect(body.result.tools).toHaveLength(14);
        });
    });

    describe('handleMCPRequest — tools/call', () => {
        it('returns error for missing tool name', async () => {
            const req = makeJsonRpcRequest('tools/call', {});
            const res = await handleMCPRequest(req, env, kv);
            const body = await parseResponse(res);
            expect(body.error.code).toBe(ERROR_CODES.INVALID_PARAMS);
        });

        it('returns error for unknown tool', async () => {
            const req = makeJsonRpcRequest('tools/call', {
                name: 'nonexistent_tool',
                arguments: { siteId: 'test' },
            });
            const res = await handleMCPRequest(req, env, kv);
            const body = await parseResponse(res);
            expect(body.error.code).toBe(ERROR_CODES.METHOD_NOT_FOUND);
        });

        it('returns error when siteId is missing', async () => {
            const req = makeJsonRpcRequest('tools/call', {
                name: MCP_TOOL_NAMES.GET_INSIGHTS,
                arguments: {},
            });
            const res = await handleMCPRequest(req, env, kv);
            const body = await parseResponse(res);
            expect(body.error).toBeDefined();
        });

        it('dispatches get_insights tool', async () => {
            kv.get.mockResolvedValueOnce({
                insights: [
                    { type: 'missing-schema', severity: 'high', title: 'Missing Schema' },
                    { type: 'slow-page', severity: 'low', title: 'Slow Page' },
                ],
            });

            const req = makeJsonRpcRequest('tools/call', {
                name: MCP_TOOL_NAMES.GET_INSIGHTS,
                arguments: { siteId: 'test@example.com' },
            });
            const res = await handleMCPRequest(req, env, kv);
            const body = await parseResponse(res);
            expect(body.result.isError).toBe(false);
            const content = JSON.parse(body.result.content[0].text);
            expect(content.count).toBe(2);
        });

        it('dispatches get_automation_policy tool', async () => {
            kv.get.mockResolvedValueOnce({
                enabled: true,
                approvalMode: 'semi_auto',
            });

            const req = makeJsonRpcRequest('tools/call', {
                name: MCP_TOOL_NAMES.GET_POLICY,
                arguments: { siteId: 'test@example.com' },
            });
            const res = await handleMCPRequest(req, env, kv);
            const body = await parseResponse(res);
            expect(body.result.isError).toBe(false);
            const content = JSON.parse(body.result.content[0].text);
            expect(content.policy.enabled).toBe(true);
        });

        it('dispatches update_automation_policy tool', async () => {
            kv.get.mockResolvedValueOnce(null);

            const req = makeJsonRpcRequest('tools/call', {
                name: MCP_TOOL_NAMES.UPDATE_POLICY,
                arguments: { siteId: 'test@example.com', enabled: true, approvalMode: 'full_auto' },
            });
            const res = await handleMCPRequest(req, env, kv);
            const body = await parseResponse(res);
            expect(body.result.isError).toBe(false);
            const content = JSON.parse(body.result.content[0].text);
            expect(content.policy.enabled).toBe(true);
            expect(content.policy.approvalMode).toBe('full_auto');
            expect(kv.put).toHaveBeenCalled();
        });

        it('dispatches get_impact_ledger tool', async () => {
            // The dispatch calls execution-queue.mjs which reads KV
            // First call: getLedger reads exec-ledger:test@example.com
            kv.get.mockResolvedValueOnce([]);

            const req = makeJsonRpcRequest('tools/call', {
                name: MCP_TOOL_NAMES.GET_IMPACT,
                arguments: { siteId: 'test@example.com' },
            });
            const res = await handleMCPRequest(req, env, kv);
            const body = await parseResponse(res);
            expect(body.result.isError).toBe(false);
        });
    });
});
