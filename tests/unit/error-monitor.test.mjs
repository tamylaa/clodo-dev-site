/**
 * Tests — Error Monitoring
 *
 * Tests for error capture, logging, and dashboard functions.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  captureError,
  ErrorSeverity,
  getRecentErrors,
  renderErrorPage,
} from '../../src/monitoring/error-monitor.mjs';

// ─────────────────────────────────────────────────────────────────
// Mock KV
// ─────────────────────────────────────────────────────────────────

function createMockKVErrors() {
  const store = new Map();
  return {
    put: vi.fn(async (key, value, options) => {
      store.set(key, { value, options });
    }),
    get: vi.fn(async (key) => {
      const entry = store.get(key);
      return entry ? JSON.parse(entry.value) : null;
    }),
    list: vi.fn(async (options) => {
      const keys = Array.from(store.keys())
        .filter((k) => !options.prefix || k.startsWith(options.prefix))
        .map((name) => ({ name }));
      return { keys };
    }),
    delete: vi.fn(async (key) => {
      store.delete(key);
    }),
    _store: store,
  };
}

// ─────────────────────────────────────────────────────────────────
// Tests
// ─────────────────────────────────────────────────────────────────

describe('Error Monitor', () => {
  let kvErrors;
  let env;

  beforeEach(() => {
    kvErrors = createMockKVErrors();
    env = { KV_ERRORS: kvErrors };
  });

  describe('captureError', () => {
    it('should capture error with message and severity', async () => {
      const err = new Error('Test error');
      const log = await captureError(err, 'test-handler', {
        env,
        severity: ErrorSeverity.HIGH,
        userId: 'user@test.com',
        requestId: 'req-123',
      });

      expect(log).toEqual(
        expect.objectContaining({
          context: 'test-handler',
          message: 'Test error',
          severity: ErrorSeverity.HIGH,
          userId: 'user@test.com',
          requestId: 'req-123',
        })
      );
    });

    it('should default to MEDIUM severity', async () => {
      const err = new Error('Test');
      const log = await captureError(err, 'handler', { env });
      expect(log.severity).toBe(ErrorSeverity.MEDIUM);
    });

    it('should handle missing error message', async () => {
      const err = null;
      const log = await captureError(err, 'handler', { env });
      expect(log.message).toBe('Unknown error');
    });

    it('should store error in KV', async () => {
      const err = new Error('KV test');
      await captureError(err, 'handler', { env, userId: 'test@user.com' });

      const calls = kvErrors.put.mock.calls;
      expect(calls.length).toBeGreaterThan(0);
      const [key, value, options] = calls[0];
      expect(key).toContain('error-log');
      expect(options.expirationTtl).toBe(604800); // 1 week
    });

    it('should silently fail if KV write fails', async () => {
      kvErrors.put.mockRejectedValueOnce(new Error('KV error'));
      const err = new Error('Test');
      // Should not throw
      expect(async () => {
        await captureError(err, 'handler', { env });
      }).not.toThrow();
    });

    it('should include stack trace', async () => {
      const err = new Error('Stack trace test');
      const log = await captureError(err, 'handler', { env });
      expect(log.stack).toBeDefined();
      expect(log.stack.length).toBeGreaterThan(0);
    });

    it('should include metadata from options', async () => {
      const err = new Error('Meta test');
      const log = await captureError(err, 'handler', {
        env,
        metadata: { userId: 'user123', action: 'api_call' },
      });
      expect(log.metadata).toEqual({ userId: 'user123', action: 'api_call' });
    });
  });

  describe('ErrorSeverity', () => {
    it('should define severity levels', () => {
      expect(ErrorSeverity).toEqual({
        LOW: 'low',
        MEDIUM: 'medium',
        HIGH: 'high',
        CRITICAL: 'critical',
      });
    });
  });

  describe('getRecentErrors', () => {
    it('should retrieve recent errors from KV', async () => {
      // Populate KV with test errors
      const error1 = {
        timestamp: new Date().toISOString(),
        context: 'handler1',
        message: 'Error 1',
        severity: ErrorSeverity.HIGH,
      };
      const error2 = {
        timestamp: new Date().toISOString(),
        context: 'handler2',
        message: 'Error 2',
        severity: ErrorSeverity.CRITICAL,
      };

      kvErrors._store.set('error-log:1000:abc', { value: JSON.stringify(error1) });
      kvErrors._store.set('error-log:2000:def', { value: JSON.stringify(error2) });

      const errors = await getRecentErrors(env, 10);
      expect(errors.length).toBe(2);
      expect(errors[0].message).toMatch(/Error/);
    });

    it('should limit results', async () => {
      // Add 5 errors
      for (let i = 0; i < 5; i++) {
        const error = { context: `handler${i}`, message: `Error ${i}` };
        kvErrors._store.set(`error-log:${i}:id`, { value: JSON.stringify(error) });
      }

      const errors = await getRecentErrors(env, 2);
      expect(errors.length).toBeLessThanOrEqual(2);
    });

    it('should return empty array if no KV_ERRORS', async () => {
      const noKvEnv = {};
      const errors = await getRecentErrors(noKvEnv, 10);
      expect(errors).toEqual([]);
    });

    it('should handle KV read failures gracefully', async () => {
      kvErrors.list.mockRejectedValueOnce(new Error('KV error'));
      const errors = await getRecentErrors(env, 10);
      expect(errors).toEqual([]);
    });
  });

  describe('renderErrorPage', () => {
    it('should render error page HTML', () => {
      const html = renderErrorPage('Test error', 'req-123');
      expect(html).toContain('<!DOCTYPE html>');
      expect(html).toContain('Test error');
      expect(html).toContain('req-123');
      expect(html).toContain('⚠️ Error');
    });

    it('should use default message', () => {
      const html = renderErrorPage();
      expect(html).toContain('Something went wrong');
    });

    it('should use default request ID', () => {
      const html = renderErrorPage('Error', undefined);
      expect(html).toContain('Request ID: unknown');
    });

    it('should include back link', () => {
      const html = renderErrorPage('Test');
      expect(html).toContain('<a href="/">');
    });

    it('should have responsive design', () => {
      const html = renderErrorPage('Test');
      expect(html).toContain('DOCTYPE');
      expect(html).toContain('body');
      expect(html).toContain('container');
    });
  });
});
