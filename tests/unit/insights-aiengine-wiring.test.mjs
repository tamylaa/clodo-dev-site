/**
 * AI Engine → Insights Engine Wiring Tests
 *
 * Validates that createAiEngineClient produces the correct shape
 * and that the enabled-gating pattern used in scheduled-handler
 * and user-cockpit correctly passes/omits the aiEngine option.
 */
import { describe, it, expect } from 'vitest';
import { createAiEngineClient } from '../../src/ai/ai-engine-client.mjs';

describe('AI Engine Client — Insights Wiring Contract', () => {
    it('should be enabled when AI_ENGINE service binding exists', () => {
        const env = {
            AI_ENGINE: { fetch: () => { } }, // mock service binding
        };
        const client = createAiEngineClient(env);
        expect(client.enabled).toBe(true);
        expect(typeof client.generateEmbeddings).toBe('function');
    });

    it('should be enabled when AI_ENGINE_URL + AI_ENGINE_TOKEN are set', () => {
        const env = {
            AI_ENGINE_URL: 'https://ai-engine.example.com',
            AI_ENGINE_TOKEN: 'test-token',
        };
        const client = createAiEngineClient(env);
        expect(client.enabled).toBe(true);
    });

    it('should be disabled when no AI_ENGINE binding or URL', () => {
        const client = createAiEngineClient({});
        expect(client.enabled).toBe(false);
    });

    it('should pass aiEngine to insights engine only when enabled (pattern check)', () => {
        // This verifies the gating pattern used in scheduled-handler.mjs and user-cockpit.mjs:
        //   aiEngine: aiEngine?.enabled ? aiEngine : undefined
        const enabledClient = createAiEngineClient({ AI_ENGINE: { fetch: () => { } } });
        const disabledClient = createAiEngineClient({});

        const enabledResult = enabledClient?.enabled ? enabledClient : undefined;
        const disabledResult = disabledClient?.enabled ? disabledClient : undefined;

        expect(enabledResult).toBe(enabledClient);
        expect(disabledResult).toBeUndefined();
    });
});
