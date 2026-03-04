/**
 * Escaping & Text Utils — Tests
 *
 * Validates rwStr() and truncate() from cockpit escaping module.
 * Key risk: rwStr() with nested objects, circular refs, arrays.
 */

import { describe, it, expect } from 'vitest';
import { rwStr, truncate } from '../../src/visualization/cockpit/utils/escaping.mjs';
import { esc } from '../../src/visualization/cockpit/utils/escaping.mjs';

// ── rwStr ────────────────────────────────────────────────────────────────────

describe('rwStr', () => {
  it('returns empty string for null', () => {
    expect(rwStr(null)).toBe('');
  });

  it('returns empty string for undefined', () => {
    expect(rwStr(undefined)).toBe('');
  });

  it('returns string as-is', () => {
    expect(rwStr('Hello world')).toBe('Hello world');
  });

  it('extracts .suggested from object', () => {
    expect(rwStr({ suggested: 'Better Title' })).toBe('Better Title');
  });

  it('extracts .rewrite from object', () => {
    expect(rwStr({ rewrite: 'Rewritten text' })).toBe('Rewritten text');
  });

  it('extracts .new from object', () => {
    expect(rwStr({ new: 'New version' })).toBe('New version');
  });

  it('extracts .text from object', () => {
    expect(rwStr({ text: 'Plain text' })).toBe('Plain text');
  });

  it('extracts .value from object', () => {
    expect(rwStr({ value: 42 })).toBe(42);
  });

  it('extracts .content from object', () => {
    expect(rwStr({ content: 'Body copy' })).toBe('Body copy');
  });

  it('extracts .title from object', () => {
    expect(rwStr({ title: 'Page Title' })).toBe('Page Title');
  });

  it('extracts .description from object', () => {
    expect(rwStr({ description: 'Meta desc' })).toBe('Meta desc');
  });

  it('follows priority order (suggested > rewrite > new > text)', () => {
    expect(rwStr({ suggested: 'A', rewrite: 'B' })).toBe('A');
    expect(rwStr({ rewrite: 'B', text: 'C' })).toBe('B');
    expect(rwStr({ new: 'N', text: 'T' })).toBe('N');
  });

  it('falls back to JSON.stringify for unknown object shapes', () => {
    expect(rwStr({ foo: 'bar' })).toBe('{"foo":"bar"}');
  });

  it('returns "0" for number 0', () => {
    expect(rwStr(0)).toBe('0');
  });

  it('returns "false" for boolean false', () => {
    expect(rwStr(false)).toBe('false');
  });

  it('handles array input (falls through to String())', () => {
    const result = rwStr([1, 2, 3]);
    expect(typeof result).toBe('string');
  });

  it('handles empty object → JSON.stringify', () => {
    expect(rwStr({})).toBe('{}');
  });
});

// ── truncate ─────────────────────────────────────────────────────────────────

describe('truncate', () => {
  it('returns full string when under max', () => {
    expect(truncate('hello', 10)).toBe('hello');
  });

  it('truncates with ellipsis at max', () => {
    const result = truncate('Hello World Foo Bar', 10);
    expect(result.length).toBe(10);
    expect(result).toMatch(/…$/);
  });

  it('returns empty string for null', () => {
    expect(truncate(null, 10)).toBe('');
  });

  it('returns empty string for undefined', () => {
    expect(truncate(undefined, 10)).toBe('');
  });

  it('returns empty string for empty string', () => {
    expect(truncate('', 10)).toBe('');
  });

  it('handles max exactly equal to length', () => {
    expect(truncate('12345', 5)).toBe('12345');
  });

  it('handles max of 1', () => {
    expect(truncate('hello', 1)).toBe('…');
  });
});

// ── esc (re-exported) ────────────────────────────────────────────────────────

describe('esc (re-exported from sanitize.mjs)', () => {
  it('escapes HTML characters', () => {
    expect(esc('<b>bold</b>')).toBe('&lt;b&gt;bold&lt;/b&gt;');
  });

  it('is the same function as escapeHtml from sanitize.mjs', async () => {
    const { escapeHtml } = await import('../../src/utils/sanitize.mjs');
    expect(esc).toBe(escapeHtml);
  });
});
