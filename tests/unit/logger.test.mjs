import { afterEach, describe, expect, it, vi } from 'vitest';

import { createLogger } from '../../src/platform/logger.mjs';

describe('platform logger', () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    it('TEST 1 — PII is redacted', () => {
        const previousNodeEnv = process.env.NODE_ENV;
        process.env.NODE_ENV = 'development';

        const spy = vi.spyOn(console, 'log').mockImplementation(() => { });
        const logger = createLogger({ shopId: 'shop-123', service: 'unit-test' });

        logger.info('auth_failed', {
            email: 'owner@example.com',
            apiKey: 'key_abc123',
            phone: '+12345678',
            message: 'login blocked',
        });

        expect(spy).toHaveBeenCalledTimes(1);
        const payload = JSON.parse(spy.mock.calls[0][0]);

        expect(payload.event).toBe('auth_failed');
        expect(payload.shopId).toBe('shop-123');
        expect(payload.email).toBe('[REDACTED]');
        expect(payload.apiKey).toBe('[REDACTED]');
        expect(payload.phone).toBe('[REDACTED]');
        expect(payload.message).toBe('login blocked');

        process.env.NODE_ENV = previousNodeEnv;
    });

    it('TEST 2 — test environment produces no output', () => {
        const previousNodeEnv = process.env.NODE_ENV;
        process.env.NODE_ENV = 'test';

        const spy = vi.spyOn(console, 'log').mockImplementation(() => { });
        const logger = createLogger({ shopId: 'shop-123' });

        logger.info('workflow_started', { step: 'analysis' });
        expect(spy).toHaveBeenCalledTimes(0);

        process.env.NODE_ENV = previousNodeEnv;
    });
});
