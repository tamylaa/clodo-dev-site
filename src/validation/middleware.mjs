/**
 * Validation Middleware — Hono Integration
 *
 * Middleware for validating request bodies, query params, and KV reads.
 * Usage: app.use(validateRequest(YourSchema))
 */

import { z } from 'zod';

/**
 * Create a Hono middleware for validating query parameters.
 * @param {z.ZodSchema} schema - Zod schema to validate against
 * @returns {Function} Hono middleware function
 */
export function validateQueryParams(schema) {
  return async (c, next) => {
    try {
      const url = new URL(c.req.url);
      const params = Object.fromEntries(url.searchParams);
      const validated = schema.parse(params);
      c.set('queryParams', validated);
      await next();
    } catch (err) {
      if (err instanceof z.ZodError) {
        const errors = err.errors.map((e) => `${e.path.join('.')}: ${e.message}`);
        return c.json(
          { error: 'Invalid query parameters', details: errors },
          { status: 400 }
        );
      }
      throw err;
    }
  };
}

/**
 * Create a Hono middleware for validating JSON request bodies.
 * @param {z.ZodSchema} schema - Zod schema to validate against
 * @returns {Function} Hono middleware function
 */
export function validateBody(schema) {
  return async (c, next) => {
    try {
      const body = await c.req.json();
      const validated = schema.parse(body);
      c.set('body', validated);
      await next();
    } catch (err) {
      if (err instanceof z.ZodError) {
        const errors = err.errors.map((e) => `${e.path.join('.')}: ${e.message}`);
        return c.json(
          { error: 'Invalid request body', details: errors },
          { status: 400 }
        );
      }
      if (err instanceof SyntaxError) {
        return c.json({ error: 'Invalid JSON' }, { status: 400 });
      }
      throw err;
    }
  };
}

/**
 * Validate a KV read result against a schema.
 * Throws descriptive error if validation fails.
 * @param {any} value - The value from KV
 * @param {z.ZodSchema} schema - Schema to validate against
 * @param {string} key - KV key (for error message context)
 * @returns {any} Validated value
 */
export function validateKVRead(value, schema, key = 'unknown') {
  if (value === null) {
    return null; // KV miss is fine
  }

  try {
    return schema.parse(value);
  } catch (err) {
    if (err instanceof z.ZodError) {
      const errors = err.errors.map((e) => `${e.path.join('.')}: ${e.message}`);
      console.error(`[Validation] KV read failed for key "${key}":`);
      console.error(errors.join('; '));
      console.debug(`Value was:`, JSON.stringify(value).slice(0, 200));
      throw new Error(
        `KV data corruption for key "${key}": ${errors.join('; ')}`
      );
    }
    throw err;
  }
}

/**
 * Safe guard: JSON.parse with validation.
 * Returns null on any error (no throw), logs for debugging.
 * @param {string} jsonStr - JSON string
 * @param {z.ZodSchema} schema - Schema to validate against
 * @param {string} context - Context for logging
 * @returns {any|null}
 */
export function safeParseJSON(jsonStr, schema, context = 'unknown') {
  try {
    if (!jsonStr) return null;
    const parsed = JSON.parse(jsonStr);
    return schema.parse(parsed);
  } catch (err) {
    console.warn(`[Validation] Failed to parse/validate ${context}:`, err.message);
    return null;
  }
}

/**
 * Create a wrapped KV.get() that validates on read.
 * Returns null on miss or validation failure (with logging).
 * @param {KVNamespace} namespace - KV namespace binding
 * @param {string} key - KV key
 * @param {z.ZodSchema} schema - Schema to validate
 * @returns {Promise<any|null>}
 */
export async function getKVValidated(namespace, key, schema) {
  try {
    const value = await namespace.get(key, 'json');
    if (!value) return null;
    return schema.parse(value);
  } catch (err) {
    if (err instanceof z.ZodError) {
      console.warn(`[Validation] KV corruption at key "${key}":`, err.message);
      // Optionally delete the corrupted key to prevent repeated errors
      try {
        await namespace.delete(key);
        console.log(`[Validation] Deleted corrupted KV key: ${key}`);
      } catch (delErr) {
        console.warn(`[Validation] Failed to delete corrupted key: ${delErr.message}`);
      }
      return null;
    }
    throw err;
  }
}

/**
 * Create a wrapped KV.put() that validates before writing.
 * Prevents writing invalid data to KV.
 * @param {KVNamespace} namespace - KV namespace binding
 * @param {string} key - KV key
 * @param {any} value - Value to write
 * @param {z.ZodSchema} schema - Schema to validate
 * @param {object} options - KV put options (expiration, etc.)
 * @throws Error if validation fails
 */
export async function putKVValidated(namespace, key, value, schema, options = {}) {
  try {
    const validated = schema.parse(value);
    await namespace.put(key, JSON.stringify(validated), options);
  } catch (err) {
    if (err instanceof z.ZodError) {
      const errors = err.errors.map((e) => `${e.path.join('.')}: ${e.message}`);
      throw new Error(
        `Cannot write invalid data to KV key "${key}": ${errors.join('; ')}`
      );
    }
    throw err;
  }
}
