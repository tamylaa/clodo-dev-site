/**
 * Tests — Validation Middleware
 *
 * Tests for Hono middleware validation integration.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { z } from 'zod';
import {
  validateQueryParams,
  validateBody,
  validateKVRead,
  getKVValidated,
  putKVValidated,
  safeParseJSON,
} from '../../src/validation/middleware.mjs';

// ─────────────────────────────────────────────────────────────────
// Mock Context + KV
// ─────────────────────────────────────────────────────────────────

function createMockContext() {
  return {
    req: {
      query: (key) => new URLSearchParams().get(key),
      raw: {
        url: 'http://test.local/api?foo=bar',
      },
    },
    env: {
      KV_STORE: createMockKV(),
    },
  };
}

function createMockKV() {
  const store = new Map();
  return {
    get: vi.fn(async (key, format) => {
      const value = store.get(key);
      if (!value) return null;
      if (format === 'json') {
        return JSON.parse(value);
      }
      return value;
    }),
    put: vi.fn(async (key, value, options) => {
      store.set(key, typeof value === 'string' ? value : JSON.stringify(value));
    }),
    delete: vi.fn(async (key) => {
      store.delete(key);
    }),
    _store: store,
  };
}

// ─────────────────────────────────────────────────────────────────
// Test Schemas
// ─────────────────────────────────────────────────────────────────

const TestQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  search: z.string().optional(),
});

const TestBodySchema = z.object({
  name: z.string().min(1),
  email: z.string().email(),
  age: z.number().int().positive().optional(),
});

// ─────────────────────────────────────────────────────────────────
// Tests
// ─────────────────────────────────────────────────────────────────

describe('Validation Middleware', () => {
  let ctx;
  let kv;

  beforeEach(() => {
    ctx = createMockContext();
    kv = ctx.env.KV_STORE;
  });

  describe('validateQueryParams', () => {
    it('should return middleware function', () => {
      const middleware = validateQueryParams(TestQuerySchema);
      expect(typeof middleware).toBe('function');
    });
  });

  describe('validateBody', () => {
    it('should return middleware function', () => {
      const middleware = validateBody(TestBodySchema);
      expect(typeof middleware).toBe('function');
    });
  });

  describe('validateKVRead', () => {
    it('should validate KV data against schema', () => {
      const TestSchema = z.object({ id: z.string(), count: z.number() });
      const data = { id: 'test', count: 42 };

      const result = validateKVRead(data, TestSchema, 'test-key');
      expect(result).toEqual(data);
    });

    it('should throw error for invalid data', () => {
      const TestSchema = z.object({ id: z.string(), count: z.number() });
      const data = { id: 'test', count: 'not-a-number' };

      expect(() => validateKVRead(data, TestSchema, 'test-key')).toThrow();
    });

    it('should return null for missing data', () => {
      const TestSchema = z.object({ id: z.string() });
      const result = validateKVRead(null, TestSchema, 'test-key');
      expect(result).toBeNull();
    });
  });

  describe('getKVValidated', () => {
    it('should read and validate from KV', async () => {
      const TestSchema = z.object({ name: z.string() });
      const data = { name: 'test-data' };

      kv._store.set('test-key', JSON.stringify(data));

      const result = await getKVValidated(kv, 'test-key', TestSchema);
      expect(result).toEqual(data);
    });

    it('should return null for missing key', async () => {
      const TestSchema = z.object({ name: z.string() });
      const result = await getKVValidated(kv, 'nonexistent', TestSchema);
      expect(result).toBeNull();
    });

    it('should return null for invalid data', async () => {
      const TestSchema = z.object({ count: z.number() });
      kv._store.set('bad-data', JSON.stringify({ count: 'not-a-number' }));

      const result = await getKVValidated(kv, 'bad-data', TestSchema);
      expect(result).toBeNull();
    });

    it('should delete corrupted data from KV', async () => {
      const TestSchema = z.object({ expected: z.boolean() });
      kv._store.set('corrupt', JSON.stringify({ expected: 'yes' }));

      await getKVValidated(kv, 'corrupt', TestSchema);
      expect(kv.delete).toHaveBeenCalledWith('corrupt');
    });
  });

  describe('putKVValidated', () => {
    it('should validate and write to KV', async () => {
      const TestSchema = z.object({ id: z.string(), value: z.number() });
      const data = { id: 'test', value: 100 };

      await putKVValidated(kv, 'test-key', data, TestSchema);
      expect(kv.put).toHaveBeenCalledWith(
        'test-key',
        expect.stringContaining('test'),
        expect.any(Object)
      );
    });

    it('should throw error for invalid data', async () => {
      const TestSchema = z.object({ id: z.string(), value: z.number() });
      const data = { id: 'test', value: 'not-a-number' };

      await expect(putKVValidated(kv, 'test-key', data, TestSchema)).rejects.toThrow();
    });

    it('should include expiration options', async () => {
      const TestSchema = z.object({ id: z.string() });
      const data = { id: 'test' };

      await putKVValidated(kv, 'test-key', data, TestSchema, {
        expirationTtl: 3600,
      });

      const calls = kv.put.mock.calls;
      expect(calls[0][2].expirationTtl).toBe(3600);
    });

    it('should handle KV write failures', async () => {
      const TestSchema = z.object({ id: z.string() });
      const data = { id: 'test' };
      kv.put.mockRejectedValueOnce(new Error('KV error'));

      await expect(putKVValidated(kv, 'test-key', data, TestSchema)).rejects.toThrow();
    });
  });

  describe('safeParseJSON', () => {
    it('should parse valid JSON', () => {
      const TestSchema = z.object({ name: z.string() });
      const result = safeParseJSON('{"name":"test"}', TestSchema);
      expect(result).toEqual({ name: 'test' });
    });

    it('should return null for invalid JSON', () => {
      const TestSchema = z.object({ name: z.string() });
      const result = safeParseJSON('not json', TestSchema);
      expect(result).toBeNull();
    });

    it('should return null for mismatched schema', () => {
      const TestSchema = z.object({ name: z.string() });
      const result = safeParseJSON('{"name":123}', TestSchema);
      expect(result).toBeNull();
    });

    it('should log context on parse error', () => {
      const TestSchema = z.object({ name: z.string() });
      const consoleSpy = vi.spyOn(console, 'warn').mockImplementation();

      safeParseJSON('invalid', TestSchema, 'test-context');
      expect(consoleSpy).toHaveBeenCalled();

      consoleSpy.mockRestore();
    });

    it('should use default context', () => {
      const TestSchema = z.object({ name: z.string() });
      const consoleSpy = vi.spyOn(console, 'warn').mockImplementation();

      safeParseJSON('invalid', TestSchema);
      expect(consoleSpy).toHaveBeenCalled();
      const callArgs = consoleSpy.mock.calls[0][0];
      expect(callArgs).toContain('Failed to parse/validate');

      consoleSpy.mockRestore();
    });

    it('should parse complex nested objects', () => {
      const complexSchema = z.object({
        user: z.object({ name: z.string(), age: z.number() }),
        tags: z.array(z.string()),
      });

      const json = '{"user":{"name":"John","age":30},"tags":["a","b"]}';
      const result = safeParseJSON(json, complexSchema);

      expect(result).toEqual({
        user: { name: 'John', age: 30 },
        tags: ['a', 'b'],
      });
    });
  });
});
